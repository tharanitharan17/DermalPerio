"""
Server-side SQLite persistence for anonymized participant records and research
statistics/correlation. Never stores raw fingerprint images or biometric templates.
"""
from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sqlite3
from typing import Any

DEFAULT_PARTICIPANTS_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "participants.db"
CANONICAL_INSTITUTION = "SRI VENKATESHWARAA DENTAL COLLEGE"
LEGACY_INSTITUTION_PLACEHOLDERS = (
    "Sri Venkateshwara Dental Hospital",
    "Government Dental College & Hospital",
    "Institutional Dental Hospital",
    "Approved Dental Institution",
)

STUDY_GROUP_LABELS = {
    "I": "Group I — Healthy",
    "II": "Group II — Gingivitis",
    "III": "Group III — Periodontitis",
}
VALID_GROUPS = ("I", "II", "III")
VALID_PERIO_STATUSES = ("Healthy", "Gingivitis", "Periodontitis")
VALID_PATTERNS = ("Loop", "Whorl", "Arch", "Inconclusive", "Unclear", "Unknown")
VALID_SUSCEPTIBILITY = ("Low", "Medium", "High")


def _db_path() -> Path:
    env_path = os.getenv("DERMALPERIO_PARTICIPANTS_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_PARTICIPANTS_DB_PATH


def _connect() -> sqlite3.Connection:
    path = _db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    return conn


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def init_participants_db() -> None:
    with closing(_connect()) as conn:
        with conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS participants (
                    id TEXT PRIMARY KEY,
                    study_group TEXT NOT NULL CHECK (study_group IN ('I', 'II', 'III')),
                    age INTEGER NOT NULL CHECK (age BETWEEN 18 AND 40),
                    gender TEXT NOT NULL,
                    institution TEXT NOT NULL,
                    category TEXT CHECK (category IN ('case', 'control')),
                    status TEXT NOT NULL,
                    eligible INTEGER NOT NULL DEFAULT 0,
                    consent_obtained INTEGER NOT NULL DEFAULT 0,
                    periodontal_status TEXT,
                    pattern TEXT,
                    susceptibility TEXT,
                    record_json TEXT NOT NULL,
                    created_by TEXT NOT NULL,
                    updated_by TEXT,
                    updated_at TEXT NOT NULL
                )
                """
            )
            existing_cols = {
                r["name"] for r in conn.execute("PRAGMA table_info(participants)").fetchall()
            }
            if "updated_by" not in existing_cols:
                conn.execute("ALTER TABLE participants ADD COLUMN updated_by TEXT")

            conn.execute("DROP INDEX IF EXISTS idx_participants_reference_number")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_participants_group ON participants(study_group)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_participants_status ON participants(status)")

            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS group_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    participant_id TEXT NOT NULL,
                    previous_group TEXT,
                    new_group TEXT NOT NULL CHECK (new_group IN ('I', 'II', 'III')),
                    changed_by TEXT NOT NULL,
                    changed_at TEXT NOT NULL,
                    reason TEXT NOT NULL DEFAULT ''
                )
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_group_history_pid ON group_history(participant_id)")

            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS field_audit_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    participant_id TEXT NOT NULL,
                    field_name TEXT NOT NULL,
                    previous_value TEXT,
                    new_value TEXT,
                    changed_by TEXT NOT NULL,
                    changed_by_role TEXT NOT NULL,
                    changed_at TEXT NOT NULL,
                    reason TEXT NOT NULL DEFAULT ''
                )
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_field_audit_pid ON field_audit_history(participant_id)")

            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS schema_versions (
                    version INTEGER PRIMARY KEY,
                    applied_at TEXT NOT NULL,
                    description TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                INSERT OR IGNORE INTO schema_versions (version, applied_at, description)
                VALUES (2, ?, 'Added reference_number, updated_by, group_history, field_audit_history, and indexes')
                """,
                (_now_iso(),),
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS backups (
                    id TEXT PRIMARY KEY,
                    date TEXT NOT NULL,
                    file_ref TEXT NOT NULL,
                    authorized_by TEXT NOT NULL,
                    integrity_verified INTEGER NOT NULL DEFAULT 1,
                    restore_tested INTEGER NOT NULL DEFAULT 0,
                    notes TEXT NOT NULL
                )
                """
            )
            cnt = conn.execute("SELECT COUNT(*) AS c FROM participants").fetchone()["c"]
            if int(cnt) == 0:
                _seed_initial_participants(conn)
            _migrate_canonical_institution(conn)
            _migrate_remove_reference_number(conn)
            bcnt = conn.execute("SELECT COUNT(*) AS c FROM backups").fetchone()["c"]
            if int(bcnt) == 0:
                conn.execute(
                    """
                    INSERT INTO backups (id, date, file_ref, authorized_by, integrity_verified, restore_tested, notes)
                    VALUES ('B-001', ?, 'backup_baseline.enc', 'U-001', 1, 1, 'Encrypted baseline backup; excludes fingerprint images.')
                    """,
                    (_now_iso(),),
                )


def _migrate_canonical_institution(conn: sqlite3.Connection) -> None:
    """Idempotently standardize legacy placeholder institutions to CANONICAL_INSTITUTION."""
    v3 = conn.execute("SELECT 1 FROM schema_versions WHERE version = 3").fetchone()
    rows = conn.execute("SELECT id, institution, record_json FROM participants").fetchall()
    now = _now_iso()
    for r in rows:
        inst = (r["institution"] or "").strip()
        if inst in LEGACY_INSTITUTION_PLACEHOLDERS:
            rec = json.loads(r["record_json"])
            old_inst = rec.get("institution") or inst
            rec["institution"] = CANONICAL_INSTITUTION
            conn.execute(
                "UPDATE participants SET institution = ?, record_json = ? WHERE id = ?",
                (CANONICAL_INSTITUTION, json.dumps(rec), r["id"]),
            )
            _record_field_audit(
                conn,
                r["id"],
                "institution",
                old_inst,
                CANONICAL_INSTITUTION,
                "system",
                "System",
                now,
                "Standardized to Sri Venkateshwara Dental Hospital",
            )
    if not v3:
        conn.execute(
            """
            INSERT OR IGNORE INTO schema_versions (version, applied_at, description)
            VALUES (3, ?, 'Standardized study institution to SRI VENKATESHWARAA DENTAL COLLEGE')
            """,
            (now,),
        )


def _migrate_remove_reference_number(conn: sqlite3.Connection) -> None:
    """Idempotently remove obsolete reference_number column, index, and JSON keys."""
    v4 = conn.execute("SELECT 1 FROM schema_versions WHERE version = 4").fetchone()
    conn.execute("DROP INDEX IF EXISTS idx_participants_reference_number")
    rows = conn.execute("SELECT id, record_json FROM participants").fetchall()
    for r in rows:
        rec = json.loads(r["record_json"])
        if "referenceNumber" in rec:
            rec.pop("referenceNumber", None)
            conn.execute(
                "UPDATE participants SET record_json = ? WHERE id = ?",
                (json.dumps(rec), r["id"]),
            )
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(participants)").fetchall()}
    if "reference_number" in cols:
        conn.execute("ALTER TABLE participants DROP COLUMN reference_number")
    if not v4:
        conn.execute(
            """
            INSERT OR IGNORE INTO schema_versions (version, applied_at, description)
            VALUES (4, ?, 'Removed obsolete reference_number column, index, and JSON field')
            """,
            (_now_iso(),),
        )


def _seed_initial_participants(conn: sqlite3.Connection) -> None:
    patterns = ("Whorl", "Loop", "Arch")
    perio = ("Healthy", "Gingivitis", "Periodontitis")
    groups = ("I", "II", "III")
    now = _now_iso()
    n = 1
    for g in groups:
        for i in range(6):
            p_status = perio[i % 3]
            pattern = patterns[(i + (0 if g == "I" else 1 if g == "II" else 2)) % 3]
            is_case = p_status != "Healthy"
            susc = "High" if p_status == "Periodontitis" else "Medium" if p_status == "Gingivitis" else "Low"
            age = 20 + ((n * 3) % 20)
            pid = f"PD-{n:03d}"
            rec = {
                "id": pid,
                "group": g,
                "registrationDate": now,
                "age": age,
                "gender": "Female" if n % 2 else "Male",
                "institution": CANONICAL_INSTITUTION,
                "category": "case" if is_case else "control",
                "eligibility": {
                    "ageInRange": True,
                    "caseOrControl": "case" if is_case else "control",
                    "writtenConsent": True,
                    "exclusion": {
                        "systemicDisease": False,
                        "diabetes": False,
                        "hypertension": False,
                        "recentPerioTreatment": False,
                        "noConsent": False,
                    },
                    "eligible": True,
                },
                "consent": {
                    "obtained": True,
                    "date": now[:10],
                    "documentRef": f"IC-{pid}",
                    "researcherId": "U-002",
                    "dataUsageExplained": True,
                    "privacyExplained": True,
                    "voluntaryConfirmed": True,
                },
                "periodontal": {
                    "status": p_status,
                    "caseControl": 1 if is_case else 0,
                    "clinicalNotes": "Baseline record.",
                    "examinationDate": now[:10],
                    "examinerId": "U-003",
                    "plaqueFindings": "Minimal" if p_status == "Healthy" else "Moderate",
                    "gingivalCondition": "Firm" if p_status == "Healthy" else "Inflamed",
                    "bleeding": "None" if p_status == "Healthy" else "Localized" if p_status == "Gingivitis" else "Generalized",
                    "pocketFindings": "4-6 mm" if p_status == "Periodontitis" else "≤ 3 mm",
                    "observations": "",
                },
                "fingerprint": {
                    "pattern": pattern,
                    "qualityScore": 78 + (n % 15),
                    "quality": "Good",
                    "extracted": True,
                    "processingDate": now,
                    "algorithmVersion": "fm220-iso-1.2.0",
                    "manuallyCorrected": False,
                },
                "susceptibility": susc,
                "status": "Completed",
                "createdBy": "U-002",
                "updatedAt": now,
            }
            conn.execute(
                """
                INSERT INTO participants (
                    id, study_group, age, gender, institution, category, status,
                    eligible, consent_obtained, periodontal_status, pattern, susceptibility,
                    record_json, created_by, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, 'U-002', ?)
                """,
                (
                    pid, g, age, rec["gender"], rec["institution"], rec["category"], "Completed",
                    p_status, pattern, susc, json.dumps(rec), now,
                ),
            )
            n += 1


def _enrich_participant(rec: dict[str, Any]) -> dict[str, Any]:
    g = rec.get("group")
    if g in STUDY_GROUP_LABELS:
        rec["groupLabel"] = STUDY_GROUP_LABELS[g]
    return rec


def list_participants(role: str) -> list[dict[str, Any]]:
    init_participants_db()
    with closing(_connect()) as conn:
        rows = conn.execute("SELECT record_json, updated_by FROM participants ORDER BY id").fetchall()
    out = []
    for r in rows:
        rec = json.loads(r["record_json"])
        rec.pop("referenceNumber", None)
        if r["updated_by"] is not None and "updatedBy" not in rec:
            rec["updatedBy"] = r["updated_by"]
        _enrich_participant(rec)
        if role == "Statistician":
            rec.pop("createdBy", None)
            rec.pop("updatedBy", None)
            if isinstance(rec.get("consent"), dict):
                rec["consent"].pop("researcherId", None)
            if isinstance(rec.get("periodontal"), dict):
                rec["periodontal"].pop("examinerId", None)
        out.append(rec)
    return out


def get_participant(participant_id: str, role: str) -> dict[str, Any] | None:
    init_participants_db()
    with closing(_connect()) as conn:
        row = conn.execute(
            "SELECT record_json, updated_by FROM participants WHERE id = ?",
            (participant_id,),
        ).fetchone()
    if not row:
        return None
    rec = json.loads(row["record_json"])
    rec.pop("referenceNumber", None)
    if row["updated_by"] is not None and "updatedBy" not in rec:
        rec["updatedBy"] = row["updated_by"]
    _enrich_participant(rec)
    if role == "Statistician":
        rec.pop("createdBy", None)
        rec.pop("updatedBy", None)
        if isinstance(rec.get("consent"), dict):
            rec["consent"].pop("researcherId", None)
        if isinstance(rec.get("periodontal"), dict):
            rec["periodontal"].pop("examinerId", None)
    return rec


def get_participant_history(participant_id: str) -> dict[str, Any]:
    init_participants_db()
    with closing(_connect()) as conn:
        g_rows = conn.execute(
            "SELECT id, previous_group, new_group, changed_by, changed_at, reason FROM group_history WHERE participant_id = ? ORDER BY changed_at DESC, id DESC",
            (participant_id,),
        ).fetchall()
        f_rows = conn.execute(
            "SELECT id, field_name, previous_value, new_value, changed_by, changed_by_role, changed_at, reason FROM field_audit_history WHERE participant_id = ? ORDER BY changed_at DESC, id DESC",
            (participant_id,),
        ).fetchall()
    return {
        "groupHistory": [
            {
                "id": r["id"],
                "previousGroup": r["previous_group"],
                "previousGroupLabel": STUDY_GROUP_LABELS.get(r["previous_group"], r["previous_group"]),
                "newGroup": r["new_group"],
                "newGroupLabel": STUDY_GROUP_LABELS.get(r["new_group"], r["new_group"]),
                "changedBy": r["changed_by"],
                "changedAt": r["changed_at"],
                "reason": r["reason"],
            }
            for r in g_rows
        ],
        "fieldHistory": [
            {
                "id": r["id"],
                "fieldName": r["field_name"],
                "previousValue": r["previous_value"],
                "newValue": r["new_value"],
                "changedBy": r["changed_by"],
                "changedByRole": r["changed_by_role"],
                "changedAt": r["changed_at"],
                "reason": r["reason"],
            }
            for r in f_rows
        ],
    }


def create_participant(
    *,
    group: str,
    age: int,
    gender: str,
    institution: str,
    category: str,
    created_by: str,
) -> dict[str, Any]:
    init_participants_db()
    if group not in VALID_GROUPS:
        raise ValueError("Invalid study group.")
    if age < 18 or age > 40:
        raise ValueError("Age must be between 18 and 40.")
    if category not in ("case", "control"):
        raise ValueError("Invalid category.")
    clean_institution = institution.strip() if institution else CANONICAL_INSTITUTION
    if clean_institution != CANONICAL_INSTITUTION:
        raise ValueError(f"Institution must be '{CANONICAL_INSTITUTION}'.")
    institution = CANONICAL_INSTITUTION

    now = _now_iso()
    with closing(_connect()) as conn:
        with conn:
            rows = conn.execute("SELECT id FROM participants").fetchall()
            nums = []
            for r in rows:
                try:
                    nums.append(int(str(r["id"]).replace("PD-", "")))
                except ValueError:
                    pass
            pid = f"PD-{(max(nums) if nums else 0) + 1:03d}"
            rec = {
                "id": pid,
                "group": group,
                "groupLabel": STUDY_GROUP_LABELS[group],
                "registrationDate": now,
                "age": age,
                "gender": gender,
                "institution": institution,
                "category": category,
                "eligibility": {
                    "ageInRange": True,
                    "caseOrControl": category,
                    "writtenConsent": False,
                    "exclusion": {
                        "systemicDisease": False,
                        "diabetes": False,
                        "hypertension": False,
                        "recentPerioTreatment": False,
                        "noConsent": False,
                    },
                    "eligible": False,
                },
                "consent": {
                    "obtained": False,
                    "date": "",
                    "documentRef": "",
                    "researcherId": "",
                    "dataUsageExplained": False,
                    "privacyExplained": False,
                    "voluntaryConfirmed": False,
                },
                "periodontal": {
                    "status": None,
                    "caseControl": None,
                    "clinicalNotes": "",
                    "examinationDate": "",
                    "examinerId": "",
                    "plaqueFindings": "",
                    "gingivalCondition": "",
                    "bleeding": "",
                    "pocketFindings": "",
                    "observations": "",
                },
                "fingerprint": {
                    "pattern": None,
                    "ridgeDensity": None,
                    "autoRidgeDensity": None,
                    "manualRidgeDensity": None,
                    "ridgeDensitySource": None,
                    "ridgeDensityCorrectedAt": None,
                    "ridgeDensityCorrectedBy": None,
                    "ridgeDensityCorrectionReason": None,
                    "minutiaeCount": None,
                    "ridgeFlow": None,
                    "ridgeFrequency": None,
                    "qualityScore": None,
                    "quality": None,
                    "extracted": False,
                    "processingDate": None,
                    "algorithmVersion": "fm220-iso-1.2.0",
                    "manuallyCorrected": False,
                },
                "susceptibility": None,
                "status": "EligibilityPending",
                "createdBy": created_by,
                "updatedBy": created_by,
                "updatedAt": now,
            }
            conn.execute(
                """
                INSERT INTO participants (
                    id, study_group, age, gender, institution, category, status,
                    eligible, consent_obtained, periodontal_status, pattern, susceptibility,
                    record_json, created_by, updated_by, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'EligibilityPending', 0, 0, NULL, NULL, NULL, ?, ?, ?, ?)
                """,
                (pid, group, age, gender, institution, category, json.dumps(rec), created_by, created_by, now),
            )
            conn.execute(
                """
                INSERT INTO group_history (participant_id, previous_group, new_group, changed_by, changed_at, reason)
                VALUES (?, NULL, ?, ?, ?, 'Initial participant registration')
                """,
                (pid, group, created_by, now),
            )
    return rec


def _record_field_audit(
    conn: sqlite3.Connection,
    participant_id: str,
    field_name: str,
    prev_val: Any,
    new_val: Any,
    actor_id: str,
    actor_role: str,
    now: str,
    reason: str,
) -> None:
    if prev_val == new_val:
        return
    conn.execute(
        """
        INSERT INTO field_audit_history (
            participant_id, field_name, previous_value, new_value,
            changed_by, changed_by_role, changed_at, reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            participant_id,
            field_name,
            "" if prev_val is None else str(prev_val),
            "" if new_val is None else str(new_val),
            actor_id,
            actor_role,
            now,
            reason,
        ),
    )


def update_participant(
    participant_id: str,
    patch: dict[str, Any],
    actor_role: str,
    actor_id: str = "system",
    reason: str = "",
) -> dict[str, Any]:
    init_participants_db()
    clean_reason = (reason or str(patch.get("_reason") or "")).strip()
    now = _now_iso()

    with closing(_connect()) as conn:
        with conn:
            row = conn.execute("SELECT record_json FROM participants WHERE id = ?", (participant_id,)).fetchone()
            if not row:
                raise KeyError("Participant not found.")
            rec = json.loads(row["record_json"])

            # Field-scoped RBAC enforcement
            if "periodontal" in patch and actor_role not in ("Researcher", "PrincipalInvestigator"):
                raise PermissionError("Only Researcher or Principal Investigator may modify periodontal findings.")
            if "group" in patch and actor_role not in ("Researcher", "PrincipalInvestigator", "Dentist"):
                raise PermissionError("Insufficient permissions to update study group.")

            # Validate demographic / institution fields if present
            if "age" in patch:
                try:
                    new_age = int(patch["age"])
                except (TypeError, ValueError) as exc:
                    raise ValueError("Age must be a valid integer between 18 and 40.") from exc
                if new_age < 18 or new_age > 40:
                    raise ValueError("Age must be between 18 and 40.")
                if new_age != rec.get("age"):
                    _record_field_audit(
                        conn, participant_id, "age", rec.get("age"), new_age,
                        actor_id, actor_role, now, clean_reason or "Demographic update",
                    )
                patch = dict(patch)
                patch["age"] = new_age

            if "gender" in patch:
                if patch["gender"] not in ("Male", "Female", "Other", "Undisclosed"):
                    raise ValueError("Invalid gender value.")
                if patch["gender"] != rec.get("gender"):
                    _record_field_audit(
                        conn, participant_id, "gender", rec.get("gender"), patch["gender"],
                        actor_id, actor_role, now, clean_reason or "Demographic update",
                    )

            if "category" in patch:
                if patch["category"] not in ("case", "control"):
                    raise ValueError("Invalid category. Must be 'case' or 'control'.")
                if patch["category"] != rec.get("category"):
                    _record_field_audit(
                        conn, participant_id, "category", rec.get("category"), patch["category"],
                        actor_id, actor_role, now, clean_reason or "Category update",
                    )

            if "institution" in patch:
                clean_inst = str(patch["institution"] or "").strip() or CANONICAL_INSTITUTION
                if clean_inst != CANONICAL_INSTITUTION:
                    raise ValueError(f"Institution must be '{CANONICAL_INSTITUTION}'.")
                if rec.get("institution") != CANONICAL_INSTITUTION:
                    _record_field_audit(
                        conn, participant_id, "institution", rec.get("institution"), CANONICAL_INSTITUTION,
                        actor_id, actor_role, now, clean_reason or "Standardized to canonical institution",
                    )
                patch = dict(patch)
                patch["institution"] = CANONICAL_INSTITUTION

            # Validate group if present
            if "group" in patch:
                new_group = patch["group"]
                if new_group not in VALID_GROUPS:
                    raise ValueError("Invalid study group. Must be I, II, or III.")
                old_group = rec.get("group")
                if old_group != new_group:
                    conn.execute(
                        """
                        INSERT INTO group_history (participant_id, previous_group, new_group, changed_by, changed_at, reason)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (participant_id, old_group, new_group, actor_id, now, clean_reason or "Manual group update"),
                    )
                    _record_field_audit(
                        conn, participant_id, "group", old_group, new_group, actor_id, actor_role, now,
                        clean_reason or "Manual group update",
                    )

            if "consent" in patch and isinstance(patch["consent"], dict):
                old_consent = dict(rec.get("consent") or {})
                merged_consent = {**old_consent, **patch["consent"]}
                if bool(old_consent.get("obtained")) != bool(merged_consent.get("obtained")):
                    _record_field_audit(
                        conn, participant_id, "consent.obtained",
                        bool(old_consent.get("obtained")), bool(merged_consent.get("obtained")),
                        actor_id, actor_role, now, clean_reason or "Consent status update",
                    )
                patch = dict(patch)
                patch["consent"] = merged_consent

            # Validate and preserve ridge density provenance
            if "fingerprint" in patch and isinstance(patch["fingerprint"], dict):
                old_fp = dict(rec.get("fingerprint") or {})
                new_fp = dict(old_fp)
                incoming_fp = patch["fingerprint"]

                if "pattern" in incoming_fp and incoming_fp["pattern"] is not None:
                    if incoming_fp["pattern"] not in VALID_PATTERNS:
                        raise ValueError("Invalid fingerprint pattern.")
                    if incoming_fp["pattern"] != old_fp.get("pattern"):
                        _record_field_audit(
                            conn, participant_id, "fingerprint.pattern",
                            old_fp.get("pattern"), incoming_fp["pattern"],
                            actor_id, actor_role, now, clean_reason or "Manual pattern update",
                        )

                # Separate automatic vs manual ridge density
                if "manualRidgeDensity" in incoming_fp or (
                    "ridgeDensity" in incoming_fp and incoming_fp.get("ridgeDensity") != old_fp.get("ridgeDensity")
                ):
                    manual_rd = incoming_fp.get("manualRidgeDensity", incoming_fp.get("ridgeDensity"))
                    if manual_rd is not None:
                        try:
                            manual_rd_val = float(manual_rd)
                        except (TypeError, ValueError) as exc:
                            raise ValueError("Ridge density must be a valid number.") from exc
                        if manual_rd_val < 0 or manual_rd_val > 200:
                            raise ValueError("Ridge density must be between 0 and 200.")
                        # Preserve autoRidgeDensity untouched
                        if "autoRidgeDensity" not in old_fp:
                            new_fp["autoRidgeDensity"] = old_fp.get("ridgeDensity")
                        new_fp["manualRidgeDensity"] = manual_rd_val
                        new_fp["ridgeDensity"] = manual_rd_val
                        new_fp["ridgeDensitySource"] = "manual_correction"
                        new_fp["ridgeDensityCorrectedAt"] = now
                        new_fp["ridgeDensityCorrectedBy"] = actor_id
                        new_fp["ridgeDensityCorrectionReason"] = clean_reason or "Manual ridge density update"
                        _record_field_audit(
                            conn, participant_id, "fingerprint.ridgeDensity",
                            old_fp.get("ridgeDensity"), manual_rd_val,
                            actor_id, actor_role, now, clean_reason or "Manual ridge density update",
                        )
                    else:
                        new_fp["manualRidgeDensity"] = None
                        new_fp["ridgeDensity"] = new_fp.get("autoRidgeDensity")
                        new_fp["ridgeDensitySource"] = "automatic" if new_fp.get("autoRidgeDensity") is not None else None

                for fk, fv in incoming_fp.items():
                    if fk in (
                        "ridgeDensity", "autoRidgeDensity", "manualRidgeDensity",
                        "ridgeDensitySource", "ridgeDensityCorrectedAt",
                        "ridgeDensityCorrectedBy", "ridgeDensityCorrectionReason",
                    ):
                        continue
                    new_fp[fk] = fv
                patch = dict(patch)
                patch["fingerprint"] = new_fp

            if "periodontal" in patch and isinstance(patch["periodontal"], dict):
                old_perio = (rec.get("periodontal") or {}).get("status")
                new_perio = patch["periodontal"].get("status")
                if new_perio is not None and new_perio not in VALID_PERIO_STATUSES:
                    raise ValueError("Invalid periodontal status.")
                if old_perio != new_perio:
                    _record_field_audit(
                        conn, participant_id, "periodontal.status",
                        old_perio, new_perio, actor_id, actor_role, now,
                        clean_reason or "Manual periodontal update",
                    )

            if "susceptibility" in patch and patch["susceptibility"] is not None:
                if patch["susceptibility"] not in VALID_SUSCEPTIBILITY:
                    raise ValueError("Invalid susceptibility category.")
                if patch["susceptibility"] != rec.get("susceptibility"):
                    _record_field_audit(
                        conn, participant_id, "susceptibility",
                        rec.get("susceptibility"), patch["susceptibility"],
                        actor_id, actor_role, now, clean_reason or "Susceptibility update",
                    )

            if "status" in patch and patch["status"] != rec.get("status"):
                _record_field_audit(
                    conn, participant_id, "status",
                    rec.get("status"), patch["status"],
                    actor_id, actor_role, now, clean_reason or "Record status update",
                )

            for k, v in patch.items():
                if k in ("id", "createdBy", "_reason", "groupLabel", "referenceNumber"):
                    continue
                rec[k] = v
            rec.pop("referenceNumber", None)

            rec["updatedAt"] = now
            rec["updatedBy"] = actor_id
            _enrich_participant(rec)

            eligible = 1 if rec.get("eligibility", {}).get("eligible") else 0
            consent = 1 if rec.get("consent", {}).get("obtained") else 0
            perio_status = rec.get("periodontal", {}).get("status")
            pattern = rec.get("fingerprint", {}).get("pattern")
            susc = rec.get("susceptibility")
            status = rec.get("status", "Draft")
            study_group = rec.get("group", "I")

            try:
                conn.execute(
                    """
                    UPDATE participants
                    SET study_group = ?, age = ?, gender = ?, institution = ?, category = ?,
                        status = ?, eligible = ?, consent_obtained = ?, periodontal_status = ?, pattern = ?,
                        susceptibility = ?, record_json = ?, updated_by = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        study_group, rec.get("age"), rec.get("gender"), rec.get("institution"), rec.get("category"),
                        status, eligible, consent, perio_status,
                        pattern, susc, json.dumps(rec), actor_id, now, participant_id,
                    ),
                )
            except sqlite3.IntegrityError as exc:
                raise ValueError("Database constraint violation.") from exc
    return rec


def get_statistics_summary() -> dict[str, Any]:
    rows = list_participants("PrincipalInvestigator")
    active = [r for r in rows if r.get("status") != "Withdrawn"]
    patterns = ("Whorl", "Loop", "Arch")
    statuses = ("Healthy", "Gingivitis", "Periodontitis")
    return {
        "totalParticipants": len(rows),
        "activeParticipants": len(active),
        "completedParticipants": sum(1 for r in active if r.get("status") in ("Completed", "Locked")),
        "patternDistribution": {p: sum(1 for r in active if r.get("fingerprint", {}).get("pattern") == p) for p in patterns},
        "periodontalDistribution": {s: sum(1 for r in active if r.get("periodontal", {}).get("status") == s) for s in statuses},
    }


def get_correlation_summary() -> dict[str, Any]:
    rows = list_participants("PrincipalInvestigator")
    active = [
        r for r in rows
        if r.get("status") != "Withdrawn"
        and r.get("fingerprint", {}).get("pattern") in ("Whorl", "Loop", "Arch")
        and r.get("periodontal", {}).get("status") in ("Healthy", "Gingivitis", "Periodontitis")
    ]
    patterns = ("Whorl", "Loop", "Arch")
    statuses = ("Healthy", "Gingivitis", "Periodontitis")
    matrix = {
        p: {s: sum(1 for r in active if r["fingerprint"]["pattern"] == p and r["periodontal"]["status"] == s) for s in statuses}
        for p in patterns
    }
    return {"n": len(active), "matrix": matrix}


def get_dashboard_summary() -> dict[str, Any]:
    rows = list_participants("PrincipalInvestigator")
    total = len(rows)
    groups_cfg = (("I", 50), ("II", 50), ("III", 50))
    groups = []
    for gid, target in groups_cfg:
        assigned = sum(1 for r in rows if r.get("group") == gid)
        completed = sum(1 for r in rows if r.get("group") == gid and r.get("status") in ("Completed", "Locked"))
        pct_of_total = round((assigned / total) * 100, 1) if total > 0 else 0.0
        groups.append({
            "id": gid,
            "name": STUDY_GROUP_LABELS[gid],
            "target": target,
            "assigned": assigned,
            "percentage": pct_of_total,
            "completed": completed,
            "remaining": max(0, target - completed),
            "progress": min(100, round((completed / target) * 100)),
        })
    total_completed = sum(1 for r in rows if r.get("status") in ("Completed", "Locked"))
    consent_completed = sum(1 for r in rows if r.get("consent", {}).get("obtained") and r.get("status") != "Withdrawn")
    eligible_count = sum(1 for r in rows if r.get("eligibility", {}).get("eligible") and r.get("status") != "Withdrawn")
    fp_completed = sum(1 for r in rows if r.get("fingerprint", {}).get("extracted") and r.get("status") != "Withdrawn")
    return {
        "total": total,
        "target": 150,
        "groups": groups,
        "overallProgress": min(100, round((total_completed / 150) * 100)),
        "consentCompleted": consent_completed,
        "eligibleCount": eligible_count,
        "fingerprintCompleted": fp_completed,
        "periodontal": {
            s: sum(1 for r in rows if r.get("periodontal", {}).get("status") == s)
            for s in ("Healthy", "Gingivitis", "Periodontitis")
        },
        "patterns": {
            p: sum(1 for r in rows if r.get("fingerprint", {}).get("pattern") == p)
            for p in ("Whorl", "Loop", "Arch", "Unclear", "Unknown")
        },
        "susceptibility": {
            s: sum(1 for r in rows if r.get("susceptibility") == s)
            for s in ("Low", "Medium", "High")
        },
        "pendingFingerprint": sum(1 for r in rows if not r.get("fingerprint", {}).get("extracted") and r.get("status") != "Withdrawn"),
        "pendingPeriodontal": sum(1 for r in rows if not r.get("periodontal", {}).get("status") and r.get("status") != "Withdrawn"),
    }


def save_fingerprint_summary(
    participant_id: str,
    captures: list[dict[str, Any]],
    actor_id: str = "system",
    actor_role: str = "Researcher",
) -> dict[str, Any]:
    if not captures:
        raise ValueError("No captures provided.")
    rec = get_participant(participant_id, "PrincipalInvestigator")
    if not rec:
        raise KeyError("Participant not found.")
    if not rec.get("consent", {}).get("obtained") or rec.get("status") in ("Ineligible", "Withdrawn"):
        raise PermissionError("Valid informed consent and active eligibility are required.")

    analyzed = [c for c in captures if c.get("status", "Analyzed") == "Analyzed"]
    if len(analyzed) < 10:
        raise ValueError(f"All 10 fingers must be successfully analyzed before completing the session (got {len(analyzed)}/10).")

    counts = {p: sum(1 for c in analyzed if c.get("pattern") == p) for p in ("Whorl", "Loop", "Arch")}
    max_count = max(counts.values())
    if max_count == 0:
        dominant = "Unclear"
    else:
        top = [p for p, cnt in counts.items() if cnt == max_count]
        dominant = top[0] if len(top) == 1 else "Unclear"

    avg_q = round(sum(float(c.get("qualityScore") or 0) for c in analyzed) / len(analyzed))
    confs = [float(c["confidence"]) for c in analyzed if c.get("confidence") is not None]
    avg_conf = round(sum(confs) / len(confs), 2) if confs else None
    subtypes = [str(c["patternSubtype"]) for c in analyzed if c.get("pattern") == dominant and c.get("patternSubtype")]
    dom_subtype = max(set(subtypes), key=subtypes.count) if subtypes else None
    existing_fp = dict(rec.get("fingerprint") or {})
    features = {
        "pattern": dominant,
        "patternSubtype": dom_subtype,
        "confidence": avg_conf,
        "patternSummaryRule": "Majority vote across analyzed fingers (ties or all-unclassified resolve to Unclear); experimental.",
        "completedFingers": len(analyzed),
        "autoRidgeDensity": existing_fp.get("autoRidgeDensity"),
        "manualRidgeDensity": existing_fp.get("manualRidgeDensity"),
        "ridgeDensity": existing_fp.get("manualRidgeDensity") if existing_fp.get("manualRidgeDensity") is not None else existing_fp.get("autoRidgeDensity"),
        "ridgeDensitySource": existing_fp.get("ridgeDensitySource"),
        "minutiaeCount": existing_fp.get("minutiaeCount"),
        "ridgeFlow": existing_fp.get("ridgeFlow"),
        "ridgeFrequency": existing_fp.get("ridgeFrequency"),
        "qualityScore": avg_q,
        "quality": "Good" if avg_q >= 75 else "Acceptable",
        "extracted": True,
        "processingDate": _now_iso(),
        "algorithmVersion": str(analyzed[0].get("algorithmVersion") or "fm220-iso-1.2.0"),
        "manuallyCorrected": False,
    }
    return update_participant(
        participant_id,
        {"fingerprint": features},
        actor_role,
        actor_id=actor_id,
        reason="10-finger session summary saved",
    )


def correct_fingerprint_pattern(
    participant_id: str,
    new_pattern: str,
    reason: str,
    actor_id: str = "system",
    actor_role: str = "Researcher",
) -> dict[str, Any]:
    if new_pattern not in VALID_PATTERNS:
        raise ValueError("Invalid pattern.")
    if not reason.strip():
        raise ValueError("Correction reason is required.")
    rec = get_participant(participant_id, "PrincipalInvestigator")
    if not rec:
        raise KeyError("Participant not found.")
    fp = dict(rec.get("fingerprint") or {})
    fp["pattern"] = new_pattern
    fp["manuallyCorrected"] = True
    fp["correctionReason"] = reason.strip()
    return update_participant(
        participant_id,
        {"fingerprint": fp},
        actor_role,
        actor_id=actor_id,
        reason=reason.strip(),
    )


def generate_prediction(participant_id: str, actor_id: str = "system", actor_role: str = "PrincipalInvestigator") -> str:
    rec = get_participant(participant_id, "PrincipalInvestigator")
    if not rec:
        raise KeyError("Participant not found.")
    raise ValueError(
        "No active locally trained ML model is loaded for automated susceptibility prediction. "
        "Train and activate a model in Model Training first, or record manual clinical findings separately."
    )


def list_backups() -> list[dict[str, Any]]:
    init_participants_db()
    with closing(_connect()) as conn:
        rows = conn.execute("SELECT * FROM backups ORDER BY id").fetchall()
    return [
        {
            "id": r["id"],
            "date": r["date"],
            "fileRef": r["file_ref"],
            "authorizedBy": r["authorized_by"],
            "integrityVerified": bool(r["integrity_verified"]),
            "restoreTested": bool(r["restore_tested"]),
            "notes": r["notes"],
        }
        for r in rows
    ]


def create_backup_entry(authorized_by: str) -> dict[str, Any]:
    init_participants_db()
    now = _now_iso()
    ts_tag = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    data_dir = _db_path().parent
    backups_root = data_dir / "backups"
    backups_root.mkdir(parents=True, exist_ok=True)

    with closing(_connect()) as conn:
        with conn:
            cnt = int(conn.execute("SELECT COUNT(*) AS c FROM backups").fetchone()["c"]) + 1
            bid = f"B-{cnt:03d}"
            while conn.execute("SELECT 1 FROM backups WHERE id = ?", (bid,)).fetchone():
                cnt += 1
                bid = f"B-{cnt:03d}"

    target_dir = backups_root / f"{bid}_{ts_tag}"
    target_dir.mkdir(parents=True, exist_ok=True)

    db_files = [
        ("participants.db", _db_path()),
        ("dermalperio_auth.db", Path(os.getenv("DERMALPERIO_AUTH_DB_PATH") or (data_dir / "dermalperio_auth.db"))),
        ("finger_analyses.db", Path(os.getenv("DERMALPERIO_FINGER_DB_PATH") or (data_dir / "finger_analyses.db"))),
    ]

    all_ok = True
    backed_up_names: list[str] = []
    for name, src_path in db_files:
        if src_path.exists():
            dst_path = target_dir / name
            with closing(sqlite3.connect(str(src_path))) as src_conn:
                with closing(sqlite3.connect(str(dst_path))) as dst_conn:
                    src_conn.backup(dst_conn)
                    chk = dst_conn.execute("PRAGMA integrity_check").fetchone()
                    if not chk or chk[0] != "ok":
                        all_ok = False
            backed_up_names.append(name)

    consent_dir = Path(os.getenv("DERMALPERIO_CONSENT_DIR") or (data_dir / "consent_documents"))
    consent_count = 0
    if consent_dir.exists():
        import shutil
        dst_consent = target_dir / "consent_documents"
        shutil.copytree(consent_dir, dst_consent, dirs_exist_ok=True)
        consent_count = sum(1 for p in dst_consent.rglob("*") if p.is_file())

    file_ref = str(target_dir.relative_to(data_dir)).replace("\\", "/")
    notes = f"Verified SQLite backup ({', '.join(backed_up_names)}; {consent_count} consent files). Excludes fingerprint images."

    with closing(_connect()) as conn:
        with conn:
            conn.execute(
                """
                INSERT INTO backups (id, date, file_ref, authorized_by, integrity_verified, restore_tested, notes)
                VALUES (?, ?, ?, ?, ?, 0, ?)
                """,
                (bid, now, file_ref, authorized_by, 1 if all_ok else 0, notes),
            )
    return {
        "id": bid,
        "date": now,
        "fileRef": file_ref,
        "authorizedBy": authorized_by,
        "integrityVerified": all_ok,
        "restoreTested": False,
        "notes": notes,
    }


def verify_backup_restore(backup_id: str) -> dict[str, Any]:
    init_participants_db()
    with closing(_connect()) as conn:
        row = conn.execute("SELECT * FROM backups WHERE id = ?", (backup_id,)).fetchone()
    if not row:
        raise KeyError("Backup not found.")
    data_dir = _db_path().parent
    bdir = (data_dir / row["file_ref"]).resolve()
    if not bdir.exists() or not bdir.is_dir():
        raise FileNotFoundError(f"Backup directory missing: {row['file_ref']}")

    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        for db_file in bdir.glob("*.db"):
            restored = tmp_path / db_file.name
            with closing(sqlite3.connect(str(db_file))) as src_conn:
                with closing(sqlite3.connect(str(restored))) as dst_conn:
                    src_conn.backup(dst_conn)
                    chk = dst_conn.execute("PRAGMA integrity_check").fetchone()
                    if not chk or chk[0] != "ok":
                        raise RuntimeError(f"Integrity check failed for {db_file.name}")

    with closing(_connect()) as conn:
        with conn:
            conn.execute("UPDATE backups SET restore_tested = 1, integrity_verified = 1 WHERE id = ?", (backup_id,))
    return {"id": backup_id, "restoreTested": True, "integrityVerified": True}


def get_model_metrics() -> list[dict[str, Any]]:
    init_participants_db()
    with closing(_connect()) as conn:
        tbl = conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='ml_models'").fetchone()
        if not tbl:
            return []
        rows = conn.execute("SELECT metrics_json, is_active FROM ml_models ORDER BY trained_at DESC").fetchall()
    out = []
    for r in rows:
        m = json.loads(r["metrics_json"])
        m["isActive"] = bool(r["is_active"])
        out.append(m)
    return out

