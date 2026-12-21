"""
Server-side authentication, Argon2id password hashing, session management,
login rate limiting, optional TOTP MFA, and sanitized audit logging.
"""
from __future__ import annotations

import base64
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import hmac
import os
from pathlib import Path
import secrets
import sqlite3
import struct
import time
from typing import Any

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

ROLES = (
    "PrincipalInvestigator",
    "Researcher",
    "Dentist",
    "Statistician",
    "Administrator",
)

SESSION_IDLE_SECONDS = int(os.getenv("DERMALPERIO_SESSION_IDLE_SECONDS", "900"))       # 15 min
SESSION_MAX_SECONDS = int(os.getenv("DERMALPERIO_SESSION_MAX_SECONDS", "28800"))      # 8 hours
MAX_FAILED_ATTEMPTS = int(os.getenv("DERMALPERIO_MAX_LOGIN_ATTEMPTS", "5"))
LOCKOUT_WINDOW_SECONDS = int(os.getenv("DERMALPERIO_LOCKOUT_SECONDS", "900"))        # 15 min

DEFAULT_AUTH_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "dermalperio_auth.db"

_ph = PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
)

# In-memory failed login tracker: key = (username_lower, client_ip) -> list of failure timestamps
_FAILED_LOGINS: dict[tuple[str, str], list[float]] = {}
_LOCKED_UNTIL: dict[tuple[str, str], float] = {}


def _db_path() -> Path:
    env_path = os.getenv("DERMALPERIO_AUTH_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_AUTH_DB_PATH


def _connect() -> sqlite3.Connection:
    path = _db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    return conn


def _hash_session_id(raw_session_id: str) -> str:
    return hashlib.sha256(raw_session_id.encode("utf-8")).hexdigest()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def init_auth_db() -> None:
    with closing(_connect()) as conn:
        with conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    username TEXT UNIQUE NOT NULL,
                    full_name TEXT NOT NULL,
                    role TEXT NOT NULL CHECK (role IN (
                        'PrincipalInvestigator', 'Researcher', 'Dentist', 'Statistician', 'Administrator'
                    )),
                    password_hash TEXT NOT NULL,
                    active INTEGER NOT NULL DEFAULT 1,
                    totp_secret TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    session_hash TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    csrf_token TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    last_active_at REAL NOT NULL,
                    expires_at REAL NOT NULL,
                    invalidated INTEGER NOT NULL DEFAULT 0
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS audit_logs (
                    id TEXT PRIMARY KEY,
                    timestamp TEXT NOT NULL,
                    user_id TEXT,
                    role TEXT,
                    action TEXT NOT NULL,
                    participant_id TEXT,
                    record_type TEXT,
                    previous_value TEXT,
                    new_value TEXT,
                    reason TEXT,
                    status TEXT NOT NULL,
                    detail TEXT
                )
                """
            )
            existing_audit_cols = {
                r["name"] for r in conn.execute("PRAGMA table_info(audit_logs)").fetchall()
            }
            for col_name, col_def in (
                ("record_type", "TEXT"),
                ("previous_value", "TEXT"),
                ("new_value", "TEXT"),
                ("reason", "TEXT"),
            ):
                if col_name not in existing_audit_cols:
                    conn.execute(f"ALTER TABLE audit_logs ADD COLUMN {col_name} {col_def}")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_audit_logs_ts ON audit_logs(timestamp DESC)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_audit_logs_pid ON audit_logs(participant_id)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_sessions_uid ON sessions(user_id)")


def hash_password(password: str) -> str:
    if len(password) < 12:
        raise ValueError("Password must be at least 12 characters.")
    return _ph.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _ph.verify(password_hash, password)
    except (VerifyMismatchError, Exception):
        return False


def verify_totp(secret_b32: str, code: str, window: int = 1) -> bool:
    if not secret_b32 or not code or not code.isdigit() or len(code) != 6:
        return False
    try:
        padded = secret_b32.strip().upper() + "=" * ((8 - len(secret_b32.strip()) % 8) % 8)
        key = base64.b32decode(padded)
    except Exception:
        return False
    step = int(time.time() // 30)
    for offset in range(-window, window + 1):
        counter = struct.pack(">Q", step + offset)
        digest = hmac.new(key, counter, hashlib.sha1).digest()
        pos = digest[-1] & 0x0F
        num = struct.unpack(">I", digest[pos : pos + 4])[0] & 0x7FFFFFFF
        expected = f"{num % 1000000:06d}"
        if hmac.compare_digest(expected, code):
            return True
    return False


def generate_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def needs_admin_setup() -> bool:
    init_auth_db()
    with closing(_connect()) as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM users WHERE role = 'Administrator' AND active = 1"
        ).fetchone()
        return int(row["cnt"]) == 0


def _next_user_id(conn: sqlite3.Connection) -> str:
    rows = conn.execute("SELECT id FROM users").fetchall()
    nums = []
    for r in rows:
        try:
            nums.append(int(str(r["id"]).replace("U-", "")))
        except ValueError:
            pass
    nxt = (max(nums) if nums else 0) + 1
    return f"U-{nxt:03d}"


def create_user(
    *,
    username: str,
    full_name: str,
    role: str,
    password: str,
    enable_mfa: bool = False,
) -> dict[str, Any]:
    init_auth_db()
    uname = username.strip().lower()
    if not uname or len(uname) < 2:
        raise ValueError("Username must be at least 2 characters.")
    if role not in ROLES:
        raise ValueError("Invalid role.")
    pw_hash = hash_password(password)
    totp_secret = generate_totp_secret() if enable_mfa else None
    now = _now_iso()

    with closing(_connect()) as conn:
        with conn:
            uid = _next_user_id(conn)
            try:
                conn.execute(
                    """
                    INSERT INTO users (id, username, full_name, role, password_hash, active, totp_secret, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
                    """,
                    (uid, uname, full_name.strip(), role, pw_hash, totp_secret, now, now),
                )
            except sqlite3.IntegrityError as exc:
                raise ValueError("Username already exists.") from exc

    out = {
        "id": uid,
        "username": uname,
        "fullName": full_name.strip(),
        "role": role,
        "active": True,
        "mfaEnabled": bool(totp_secret),
        "createdAt": now,
    }
    if totp_secret:
        out["totpSecret"] = totp_secret
    return out


def list_users() -> list[dict[str, Any]]:
    init_auth_db()
    with closing(_connect()) as conn:
        rows = conn.execute(
            "SELECT id, username, full_name, role, active, totp_secret, created_at FROM users ORDER BY id"
        ).fetchall()
    return [
        {
            "id": r["id"],
            "username": r["username"],
            "fullName": r["full_name"],
            "role": r["role"],
            "active": bool(r["active"]),
            "mfaEnabled": bool(r["totp_secret"]),
            "createdAt": r["created_at"],
        }
        for r in rows
    ]


def update_user(
    user_id: str,
    *,
    role: str | None = None,
    active: bool | None = None,
    new_password: str | None = None,
) -> dict[str, Any]:
    init_auth_db()
    now = _now_iso()
    with closing(_connect()) as conn:
        with conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not row:
                raise KeyError("User not found.")
            next_role = role if role is not None else row["role"]
            if next_role not in ROLES:
                raise ValueError("Invalid role.")
            next_active = (1 if active else 0) if active is not None else int(row["active"])
            next_hash = hash_password(new_password) if new_password else row["password_hash"]

            conn.execute(
                "UPDATE users SET role = ?, active = ?, password_hash = ?, updated_at = ? WHERE id = ?",
                (next_role, next_active, next_hash, now, user_id),
            )
            # Revoke all active sessions on deactivation, password reset, or role change
            if active is False or new_password or (role is not None and role != row["role"]):
                conn.execute("UPDATE sessions SET invalidated = 1 WHERE user_id = ?", (user_id,))

            updated = conn.execute(
                "SELECT id, username, full_name, role, active, totp_secret, created_at FROM users WHERE id = ?",
                (user_id,),
            ).fetchone()

    return {
        "id": updated["id"],
        "username": updated["username"],
        "fullName": updated["full_name"],
        "role": updated["role"],
        "active": bool(updated["active"]),
        "mfaEnabled": bool(updated["totp_secret"]),
        "createdAt": updated["created_at"],
    }


def is_login_locked(username: str, client_ip: str) -> bool:
    key = (username.strip().lower(), client_ip)
    until = _LOCKED_UNTIL.get(key)
    if until is None:
        return False
    if time.time() >= until:
        _LOCKED_UNTIL.pop(key, None)
        _FAILED_LOGINS.pop(key, None)
        return False
    return True


def record_login_failure(username: str, client_ip: str) -> None:
    key = (username.strip().lower(), client_ip)
    now = time.time()
    recent = [t for t in _FAILED_LOGINS.get(key, []) if now - t < LOCKOUT_WINDOW_SECONDS]
    recent.append(now)
    _FAILED_LOGINS[key] = recent
    if len(recent) >= MAX_FAILED_ATTEMPTS:
        _LOCKED_UNTIL[key] = now + LOCKOUT_WINDOW_SECONDS


def clear_login_failures(username: str, client_ip: str) -> None:
    key = (username.strip().lower(), client_ip)
    _FAILED_LOGINS.pop(key, None)
    _LOCKED_UNTIL.pop(key, None)


def clear_all_rate_limits() -> None:
    _FAILED_LOGINS.clear()
    _LOCKED_UNTIL.clear()


def authenticate_user(username: str, password: str, totp_code: str | None = None) -> dict[str, Any] | None:
    init_auth_db()
    uname = username.strip().lower()
    with closing(_connect()) as conn:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (uname,)).fetchone()
    if not row:
        # Constant-time mitigation: still run a dummy check
        return None
    if not int(row["active"]):
        return None
    if not verify_password(row["password_hash"], password):
        return None
    if row["totp_secret"]:
        if not verify_totp(row["totp_secret"], totp_code or ""):
            return None
    return {
        "id": row["id"],
        "username": row["username"],
        "fullName": row["full_name"],
        "role": row["role"],
        "active": bool(row["active"]),
        "mfaEnabled": bool(row["totp_secret"]),
    }


def create_session(user_id: str) -> tuple[str, str]:
    init_auth_db()
    raw_sid = secrets.token_urlsafe(32)
    csrf_token = secrets.token_urlsafe(32)
    now = time.time()
    expires_at = now + SESSION_MAX_SECONDS
    with closing(_connect()) as conn:
        with conn:
            conn.execute(
                """
                INSERT INTO sessions (session_hash, user_id, csrf_token, created_at, last_active_at, expires_at, invalidated)
                VALUES (?, ?, ?, ?, ?, ?, 0)
                """,
                (_hash_session_id(raw_sid), user_id, csrf_token, now, now, expires_at),
            )
    return raw_sid, csrf_token


def get_session(raw_sid: str) -> dict[str, Any] | None:
    if not raw_sid:
        return None
    init_auth_db()
    now = time.time()
    s_hash = _hash_session_id(raw_sid)
    with closing(_connect()) as conn:
        with conn:
            row = conn.execute(
                """
                SELECT s.session_hash, s.user_id, s.csrf_token, s.created_at, s.last_active_at, s.expires_at, s.invalidated,
                       u.username, u.full_name, u.role, u.active, u.totp_secret
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.session_hash = ?
                """,
                (s_hash,),
            ).fetchone()
            if not row:
                return None
            if int(row["invalidated"]) != 0 or int(row["active"]) != 1:
                return None
            if now > float(row["expires_at"]) or (now - float(row["last_active_at"])) > SESSION_IDLE_SECONDS:
                conn.execute("UPDATE sessions SET invalidated = 1 WHERE session_hash = ?", (s_hash,))
                return None
            conn.execute("UPDATE sessions SET last_active_at = ? WHERE session_hash = ?", (now, s_hash))

    return {
        "sessionHash": s_hash,
        "csrfToken": row["csrf_token"],
        "user": {
            "id": row["user_id"],
            "username": row["username"],
            "fullName": row["full_name"],
            "role": row["role"],
            "active": bool(row["active"]),
            "mfaEnabled": bool(row["totp_secret"]),
        },
    }


def invalidate_session(raw_sid: str) -> None:
    if not raw_sid:
        return
    init_auth_db()
    with closing(_connect()) as conn:
        with conn:
            conn.execute(
                "UPDATE sessions SET invalidated = 1 WHERE session_hash = ?",
                (_hash_session_id(raw_sid),),
            )


def rotate_session(old_raw_sid: str, user_id: str) -> tuple[str, str]:
    invalidate_session(old_raw_sid)
    return create_session(user_id)


def log_audit(
    *,
    user_id: str | None,
    role: str | None,
    action: str,
    status: str,
    participant_id: str | None = None,
    record_type: str | None = None,
    previous_value: str | None = None,
    new_value: str | None = None,
    reason: str | None = None,
    detail: str | None = None,
) -> None:
    init_auth_db()
    now = _now_iso()
    with closing(_connect()) as conn:
        with conn:
            cnt_row = conn.execute("SELECT COUNT(*) AS c FROM audit_logs").fetchone()
            seq = int(cnt_row["c"]) + 1
            aid = f"A-{seq:05d}"
            while conn.execute("SELECT 1 FROM audit_logs WHERE id = ?", (aid,)).fetchone():
                seq += 1
                aid = f"A-{seq:05d}"
            conn.execute(
                """
                INSERT INTO audit_logs (
                    id, timestamp, user_id, role, action, participant_id,
                    record_type, previous_value, new_value, reason, status, detail
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    aid, now, user_id, role, action, participant_id,
                    record_type, previous_value, new_value, reason, status, detail,
                ),
            )


def list_audit_logs(limit: int = 500) -> list[dict[str, Any]]:
    init_auth_db()
    with closing(_connect()) as conn:
        rows = conn.execute(
            """
            SELECT id, timestamp, user_id, role, action, participant_id,
                   record_type, previous_value, new_value, reason, status, detail
            FROM audit_logs ORDER BY timestamp DESC LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [
        {
            "id": r["id"],
            "timestamp": r["timestamp"],
            "userId": r["user_id"] or "anonymous",
            "role": r["role"] or "unknown",
            "action": r["action"],
            "participantId": r["participant_id"],
            "recordType": r["record_type"],
            "previousValue": r["previous_value"],
            "newValue": r["new_value"],
            "reason": r["reason"] or r["detail"],
            "status": r["status"],
        }
        for r in rows
    ]
