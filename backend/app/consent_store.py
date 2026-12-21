"""
Secure local Informed Consent Document storage and management.

- Files are stored in a private directory (never served via public static URLs).
- Validates file size, extension, and magic-byte content (PDF, PNG, JPEG, WEBP).
- Uses safe UUID filenames and computes SHA-256 integrity digests.
- Encrypts document bytes at rest on Windows using DPAPI (CryptProtectData)
  when available; records encryption status honestly in metadata.
"""
from __future__ import annotations

from contextlib import closing
import ctypes
from ctypes import wintypes
from datetime import datetime, timezone
import hashlib
import os
from pathlib import Path
import re
import sqlite3
import sys
from typing import Any
import uuid

DEFAULT_CONSENT_DIR = Path(__file__).resolve().parent.parent / "data" / "consent_documents"
DEFAULT_PARTICIPANTS_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "participants.db"
MAX_CONSENT_FILE_BYTES = 10 * 1024 * 1024  # 10 MB

ALLOWED_MIME_BY_EXT = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}


def _db_path() -> Path:
    env_path = os.getenv("DERMALPERIO_PARTICIPANTS_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_PARTICIPANTS_DB_PATH


def _consent_dir() -> Path:
    env_dir = os.getenv("DERMALPERIO_CONSENT_DIR")
    p = Path(env_dir) if env_dir else DEFAULT_CONSENT_DIR
    p.mkdir(parents=True, exist_ok=True)
    return p


def _connect() -> sqlite3.Connection:
    path = _db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    return conn


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def init_consent_tables() -> None:
    with closing(_connect()) as conn:
        with conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS consent_documents (
                    id TEXT PRIMARY KEY,
                    participant_id TEXT NOT NULL,
                    original_filename TEXT NOT NULL,
                    stored_filename TEXT NOT NULL,
                    mime_type TEXT NOT NULL,
                    file_size INTEGER NOT NULL,
                    sha256_hash TEXT NOT NULL,
                    encrypted INTEGER NOT NULL DEFAULT 0,
                    document_ref TEXT NOT NULL DEFAULT '',
                    uploaded_by TEXT NOT NULL,
                    uploaded_at TEXT NOT NULL,
                    replaced_by TEXT,
                    is_current INTEGER NOT NULL DEFAULT 1,
                    status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Replaced', 'Withdrawn'))
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_consent_docs_pid ON consent_documents(participant_id, is_current)"
            )


def _detect_mime_from_magic(data: bytes) -> str | None:
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _sanitize_filename(name: str) -> str:
    base = Path(name or "consent").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned[:120] or "consent_document"


class _DATA_BLOB(ctypes.Structure):
    _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]


def _dpapi_protect(raw: bytes) -> bytes | None:
    if sys.platform != "win32" or os.getenv("DERMALPERIO_DISABLE_DPAPI") == "1":
        return None
    try:
        crypt32 = ctypes.windll.crypt32
        kernel32 = ctypes.windll.kernel32
        buf = ctypes.create_string_buffer(raw, len(raw))
        blob_in = _DATA_BLOB(len(raw), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
        blob_out = _DATA_BLOB()
        if not crypt32.CryptProtectData(ctypes.byref(blob_in), "DermalPerioConsent", None, None, None, 0, ctypes.byref(blob_out)):
            return None
        try:
            return ctypes.string_at(blob_out.pbData, blob_out.cbData)
        finally:
            kernel32.LocalFree(blob_out.pbData)
    except Exception:
        return None


def _dpapi_unprotect(enc: bytes) -> bytes | None:
    if sys.platform != "win32":
        return None
    try:
        crypt32 = ctypes.windll.crypt32
        kernel32 = ctypes.windll.kernel32
        buf = ctypes.create_string_buffer(enc, len(enc))
        blob_in = _DATA_BLOB(len(enc), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
        blob_out = _DATA_BLOB()
        if not crypt32.CryptUnprotectData(ctypes.byref(blob_in), None, None, None, None, 0, ctypes.byref(blob_out)):
            return None
        try:
            return ctypes.string_at(blob_out.pbData, blob_out.cbData)
        finally:
            kernel32.LocalFree(blob_out.pbData)
    except Exception:
        return None


def validate_consent_file(filename: str, data: bytes) -> tuple[str, str]:
    """Validate extension, size, and magic bytes. Returns (safe_original_name, verified_mime)."""
    if not data:
        raise ValueError("Uploaded file is empty.")
    if len(data) > MAX_CONSENT_FILE_BYTES:
        raise ValueError(f"File exceeds maximum allowed size ({MAX_CONSENT_FILE_BYTES // (1024 * 1024)} MB).")

    safe_name = _sanitize_filename(filename)
    ext = Path(safe_name).suffix.lower()
    expected_mime = ALLOWED_MIME_BY_EXT.get(ext)
    if not expected_mime:
        raise ValueError("Unsupported file extension. Allowed: PDF, PNG, JPG, JPEG, WEBP.")

    actual_mime = _detect_mime_from_magic(data)
    if not actual_mime:
        raise ValueError("File contents do not match a valid PDF, PNG, JPEG, or WEBP document.")
    if actual_mime != expected_mime:
        raise ValueError(f"File extension ({ext}) does not match file content ({actual_mime}).")

    return safe_name, actual_mime


def upload_consent_document(
    *,
    participant_id: str,
    filename: str,
    data: bytes,
    document_ref: str,
    uploaded_by: str,
) -> dict[str, Any]:
    init_consent_tables()
    safe_name, mime_type = validate_consent_file(filename, data)
    sha256_hex = hashlib.sha256(data).hexdigest()

    doc_id = f"CD-{uuid.uuid4().hex[:12].upper()}"
    ext = Path(safe_name).suffix.lower()
    stored_name = f"{participant_id}_{uuid.uuid4().hex}{ext}.dat"

    protected = _dpapi_protect(data)
    is_encrypted = protected is not None
    payload_to_write = protected if protected is not None else data

    target_path = (_consent_dir() / stored_name).resolve()
    if target_path.parent != _consent_dir().resolve():
        raise ValueError("Invalid storage path.")
    target_path.write_bytes(payload_to_write)

    now = _now_iso()
    previous_id: str | None = None

    with closing(_connect()) as conn:
        with conn:
            prev = conn.execute(
                "SELECT id FROM consent_documents WHERE participant_id = ? AND is_current = 1",
                (participant_id,),
            ).fetchone()
            if prev:
                previous_id = prev["id"]
                conn.execute(
                    "UPDATE consent_documents SET is_current = 0, status = 'Replaced', replaced_by = ? WHERE id = ?",
                    (doc_id, previous_id),
                )
            conn.execute(
                """
                INSERT INTO consent_documents (
                    id, participant_id, original_filename, stored_filename, mime_type,
                    file_size, sha256_hash, encrypted, document_ref, uploaded_by, uploaded_at,
                    replaced_by, is_current, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, 'Active')
                """,
                (
                    doc_id,
                    participant_id,
                    safe_name,
                    stored_name,
                    mime_type,
                    len(data),
                    sha256_hex,
                    1 if is_encrypted else 0,
                    document_ref.strip(),
                    uploaded_by,
                    now,
                ),
            )

    return {
        "id": doc_id,
        "participantId": participant_id,
        "originalFilename": safe_name,
        "mimeType": mime_type,
        "fileSize": len(data),
        "sha256Hash": sha256_hex,
        "encryptedAtRest": is_encrypted,
        "documentRef": document_ref.strip(),
        "uploadedBy": uploaded_by,
        "uploadedAt": now,
        "status": "Active",
        "previousDocumentId": previous_id,
    }


def _row_to_meta(r: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": r["id"],
        "participantId": r["participant_id"],
        "originalFilename": r["original_filename"],
        "mimeType": r["mime_type"],
        "fileSize": int(r["file_size"]),
        "sha256Hash": r["sha256_hash"],
        "encryptedAtRest": bool(r["encrypted"]),
        "documentRef": r["document_ref"],
        "uploadedBy": r["uploaded_by"],
        "uploadedAt": r["uploaded_at"],
        "replacedBy": r["replaced_by"],
        "isCurrent": bool(r["is_current"]),
        "status": r["status"],
    }


def get_current_consent_document_meta(participant_id: str) -> dict[str, Any] | None:
    init_consent_tables()
    with closing(_connect()) as conn:
        row = conn.execute(
            "SELECT * FROM consent_documents WHERE participant_id = ? AND is_current = 1",
            (participant_id,),
        ).fetchone()
    return _row_to_meta(row) if row else None


def list_consent_document_history(participant_id: str) -> list[dict[str, Any]]:
    init_consent_tables()
    with closing(_connect()) as conn:
        rows = conn.execute(
            "SELECT * FROM consent_documents WHERE participant_id = ? ORDER BY uploaded_at DESC",
            (participant_id,),
        ).fetchall()
    return [_row_to_meta(r) for r in rows]


def read_consent_document_bytes(participant_id: str, doc_id: str | None = None) -> tuple[bytes, str, str]:
    init_consent_tables()
    with closing(_connect()) as conn:
        if doc_id:
            row = conn.execute(
                "SELECT * FROM consent_documents WHERE participant_id = ? AND id = ?",
                (participant_id, doc_id),
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT * FROM consent_documents WHERE participant_id = ? AND is_current = 1",
                (participant_id,),
            ).fetchone()
    if not row:
        raise FileNotFoundError("Consent document not found.")

    path = (_consent_dir() / row["stored_filename"]).resolve()
    if path.parent != _consent_dir().resolve() or not path.exists():
        raise FileNotFoundError("Stored consent document file is missing.")

    raw_on_disk = path.read_bytes()
    if row["encrypted"]:
        plaintext = _dpapi_unprotect(raw_on_disk)
        if plaintext is None:
            raise RuntimeError("Unable to decrypt consent document.")
    else:
        plaintext = raw_on_disk

    digest = hashlib.sha256(plaintext).hexdigest()
    if digest != row["sha256_hash"]:
        raise RuntimeError("Consent document integrity check (SHA-256) failed.")

    return plaintext, row["mime_type"], row["original_filename"]


def mark_consent_withdrawn(participant_id: str) -> None:
    init_consent_tables()
    with closing(_connect()) as conn:
        with conn:
            conn.execute(
                "UPDATE consent_documents SET status = 'Withdrawn' WHERE participant_id = ? AND is_current = 1",
                (participant_id,),
            )
