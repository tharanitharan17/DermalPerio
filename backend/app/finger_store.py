"""
Local SQLite persistence for 10-finger participant analysis records.

STRICT MINIMIZATION & NON-RETENTION POLICY:
Persists ONLY:
- Participant ID (participant_id)
- Finger position (finger_key, hand, finger)
- Derived pattern classification (pattern)
- Analysis timestamp (capture_timestamp, updated_at)
- Approved scalar quality score (quality_score, quality)
- Analysis status (status, analysis_status, sanitized error_message)
- Algorithm version and experimental classification indicator

NEVER persists:
- Fingerprint images, Base64 data, ISO records, WSQ data, biometric templates,
  minutiae coordinates/counts, feature maps/embeddings, scanner serials, or
  raw SDK error responses.
"""
from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
import os
from pathlib import Path
import sqlite3
from typing import Any

HANDS = ("Left", "Right")
FINGERS = ("Thumb", "Index", "Middle", "Ring", "Little")
CANONICAL_SLOTS: list[tuple[str, str, str]] = [
    (f"{hand}-{finger}", hand, finger) for hand in HANDS for finger in FINGERS
]

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "finger_analyses.db"

_ALLOWED_COLS = {
    "participant_id",
    "finger_key",
    "hand",
    "finger",
    "status",
    "capture_timestamp",
    "quality_score",
    "quality",
    "pattern",
    "pattern_subtype",
    "pattern_experimental",
    "confidence",
    "analysis_status",
    "error_message",
    "algorithm_version",
    "updated_at",
}


def _db_path() -> Path:
    env_path = os.getenv("DERMALPERIO_FINGER_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_DB_PATH


def _connect() -> sqlite3.Connection:
    path = _db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with closing(_connect()) as conn:
        with conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS finger_results (
                    participant_id TEXT NOT NULL,
                    finger_key TEXT NOT NULL,
                    hand TEXT NOT NULL,
                    finger TEXT NOT NULL,
                    status TEXT NOT NULL CHECK (status IN ('Pending', 'Analyzed', 'Failed')),
                    capture_timestamp TEXT,
                    quality_score INTEGER,
                    quality TEXT,
                    pattern TEXT,
                    pattern_subtype TEXT,
                    pattern_experimental INTEGER DEFAULT 1,
                    confidence REAL,
                    analysis_status TEXT,
                    error_message TEXT,
                    algorithm_version TEXT,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (participant_id, finger_key)
                )
                """
            )
            existing_cols = {
                r["name"] for r in conn.execute("PRAGMA table_info(finger_results)").fetchall()
            }
            if existing_cols and "pattern_subtype" not in existing_cols:
                conn.execute("ALTER TABLE finger_results ADD COLUMN pattern_subtype TEXT")
                existing_cols.add("pattern_subtype")
            if existing_cols and "confidence" not in existing_cols:
                conn.execute("ALTER TABLE finger_results ADD COLUMN confidence REAL")
                existing_cols.add("confidence")
            if existing_cols and existing_cols != _ALLOWED_COLS:
                conn.execute(
                    """
                    CREATE TABLE finger_results_min (
                        participant_id TEXT NOT NULL,
                        finger_key TEXT NOT NULL,
                        hand TEXT NOT NULL,
                        finger TEXT NOT NULL,
                        status TEXT NOT NULL CHECK (status IN ('Pending', 'Analyzed', 'Failed')),
                        capture_timestamp TEXT,
                        quality_score INTEGER,
                        quality TEXT,
                        pattern TEXT,
                        pattern_subtype TEXT,
                        pattern_experimental INTEGER DEFAULT 1,
                        confidence REAL,
                        analysis_status TEXT,
                        error_message TEXT,
                        algorithm_version TEXT,
                        updated_at TEXT NOT NULL,
                        PRIMARY KEY (participant_id, finger_key)
                    )
                    """
                )
                conn.execute(
                    """
                    INSERT INTO finger_results_min (
                        participant_id, finger_key, hand, finger, status,
                        capture_timestamp, quality_score, quality,
                        pattern, pattern_subtype, pattern_experimental, confidence,
                        analysis_status, error_message, algorithm_version, updated_at
                    )
                    SELECT
                        participant_id, finger_key, hand, finger, status,
                        capture_timestamp, quality_score, quality,
                        pattern, pattern_subtype, COALESCE(pattern_experimental, 1), confidence,
                        analysis_status, error_message, algorithm_version, updated_at
                    FROM finger_results
                    """
                )
                conn.execute("DROP TABLE finger_results")
                conn.execute("ALTER TABLE finger_results_min RENAME TO finger_results")


def upsert_finger_success(participant_id: str, result: dict[str, Any]) -> None:
    init_db()
    hand = str(result["hand"])
    finger = str(result["finger"])
    finger_key = f"{hand}-{finger}"
    now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    with closing(_connect()) as conn:
        with conn:
            conn.execute(
                """
                INSERT INTO finger_results (
                    participant_id, finger_key, hand, finger, status,
                    capture_timestamp, quality_score, quality,
                    pattern, pattern_subtype, pattern_experimental, confidence,
                    analysis_status, error_message,
                    algorithm_version, updated_at
                ) VALUES (
                    ?, ?, ?, ?, 'Analyzed',
                    ?, ?, ?,
                    ?, ?, ?, ?,
                    ?, NULL,
                    ?, ?
                )
                ON CONFLICT(participant_id, finger_key) DO UPDATE SET
                    status = 'Analyzed',
                    capture_timestamp = excluded.capture_timestamp,
                    quality_score = excluded.quality_score,
                    quality = excluded.quality,
                    pattern = excluded.pattern,
                    pattern_subtype = excluded.pattern_subtype,
                    pattern_experimental = excluded.pattern_experimental,
                    confidence = excluded.confidence,
                    analysis_status = excluded.analysis_status,
                    error_message = NULL,
                    algorithm_version = excluded.algorithm_version,
                    updated_at = excluded.updated_at
                """,
                (
                    participant_id,
                    finger_key,
                    hand,
                    finger,
                    result.get("processingDate") or now,
                    result.get("qualityScore"),
                    result.get("quality"),
                    result.get("pattern"),
                    result.get("patternSubtype"),
                    1 if result.get("patternExperimental", True) else 0,
                    result.get("confidence"),
                    result.get("analysisStatus") or "Completed",
                    result.get("algorithmVersion") or "",
                    now,
                ),
            )


def upsert_finger_failure(
    participant_id: str,
    hand: str,
    finger: str,
    sanitized_error: str,
) -> None:
    init_db()
    finger_key = f"{hand}-{finger}"
    now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    with closing(_connect()) as conn:
        with conn:
            conn.execute(
                """
                INSERT INTO finger_results (
                    participant_id, finger_key, hand, finger, status,
                    capture_timestamp, analysis_status, error_message, updated_at
                ) VALUES (
                    ?, ?, ?, ?, 'Failed',
                    ?, 'Failed', ?, ?
                )
                ON CONFLICT(participant_id, finger_key) DO UPDATE SET
                    status = 'Failed',
                    capture_timestamp = excluded.capture_timestamp,
                    analysis_status = 'Failed',
                    error_message = excluded.error_message,
                    updated_at = excluded.updated_at
                """,
                (participant_id, finger_key, hand, finger, now, sanitized_error, now),
            )


def get_participant_session(participant_id: str) -> dict[str, Any]:
    init_db()
    with closing(_connect()) as conn:
        rows = conn.execute(
            "SELECT * FROM finger_results WHERE participant_id = ?",
            (participant_id,),
        ).fetchall()

    by_key = {row["finger_key"]: dict(row) for row in rows}
    fingers_out: list[dict[str, Any]] = []
    completed = 0
    failed = 0
    pending = 0

    for finger_key, hand, finger in CANONICAL_SLOTS:
        rec = by_key.get(finger_key)
        if not rec:
            pending += 1
            fingers_out.append(
                {
                    "participantId": participant_id,
                    "fingerKey": finger_key,
                    "hand": hand,
                    "finger": finger,
                    "status": "Pending",
                    "captureTimestamp": None,
                    "qualityScore": None,
                    "quality": None,
                    "pattern": None,
                    "patternSubtype": None,
                    "patternExperimental": True,
                    "confidence": None,
                    "analysisStatus": "Pending",
                    "errorMessage": None,
                    "algorithmVersion": None,
                    "imageDiscarded": True,
                }
            )
            continue

        st = rec["status"]
        if st == "Analyzed":
            completed += 1
        elif st == "Failed":
            failed += 1
        else:
            pending += 1

        fingers_out.append(
            {
                "participantId": participant_id,
                "fingerKey": finger_key,
                "hand": rec["hand"],
                "finger": rec["finger"],
                "status": st,
                "captureTimestamp": rec["capture_timestamp"],
                "qualityScore": rec["quality_score"],
                "quality": rec["quality"],
                "pattern": rec["pattern"],
                "patternSubtype": rec.get("pattern_subtype"),
                "patternExperimental": bool(rec["pattern_experimental"]),
                "confidence": rec.get("confidence"),
                "analysisStatus": rec["analysis_status"],
                "errorMessage": rec["error_message"],
                "algorithmVersion": rec["algorithm_version"],
                "imageDiscarded": True,
            }
        )

    return {
        "participantId": participant_id,
        "totalRequired": 10,
        "completedCount": completed,
        "pendingCount": pending,
        "failedCount": failed,
        "progressPercent": round((completed / 10) * 100),
        "collectionCompleted": completed == 10,
        "fingers": fingers_out,
    }
