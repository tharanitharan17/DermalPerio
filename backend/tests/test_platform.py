"""
Comprehensive automated test suite for DermalPerio Local Research Platform.

Uses isolated temporary SQLite databases and synthetic test fixtures.
Does NOT represent physical FM220U L1 hardware verification or clinical validation.
"""
from __future__ import annotations

import os
from pathlib import Path
import sqlite3
import sys

import pytest
from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))


@pytest.fixture()
def env_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("DERMALPERIO_AUTH_DB_PATH", str(tmp_path / "auth.db"))
    monkeypatch.setenv("DERMALPERIO_PARTICIPANTS_DB_PATH", str(tmp_path / "participants.db"))
    monkeypatch.setenv("DERMALPERIO_FINGER_DB_PATH", str(tmp_path / "finger.db"))
    monkeypatch.setenv("DERMALPERIO_CONSENT_DIR", str(tmp_path / "consent_docs"))
    monkeypatch.setenv("DERMALPERIO_MODELS_DIR", str(tmp_path / "models"))
    monkeypatch.setenv("DERMALPERIO_ENV", "development")

    from app.auth_store import clear_all_rate_limits, init_auth_db
    from app.consent_store import init_consent_tables
    from app.finger_store import init_db
    from app.main import app
    from app.ml_engine import init_ml_tables
    from app.participants_store import init_participants_db

    clear_all_rate_limits()
    init_auth_db()
    init_db()
    init_participants_db()
    init_consent_tables()
    init_ml_tables()

    return TestClient(app), tmp_path


def _login(client: TestClient, username: str, password: str) -> str:
    r = client.post("/api/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["csrfToken"]


def _bootstrap_and_seed_users(client: TestClient):
    r = client.post(
        "/api/auth/bootstrap-admin",
        json={"username": "admin1", "fullName": "Admin One", "password": "AdminPassword123!"},
    )
    assert r.status_code == 200, r.text
    csrf = r.json()["csrfToken"]

    roles = [
        ("pi1", "PI One", "PrincipalInvestigator", "PiPassword123!"),
        ("res1", "Researcher One", "Researcher", "ResPassword123!"),
        ("den1", "Dentist One", "Dentist", "DenPassword123!"),
        ("stat1", "Stat One", "Statistician", "StatPassword123!"),
    ]
    for uname, fname, role, pw in roles:
        cr = client.post(
            "/api/admin/users",
            headers={"X-CSRF-Token": csrf},
            json={"username": uname, "fullName": fname, "role": role, "password": pw},
        )
        assert cr.status_code == 200, cr.text
    return csrf


def test_auth_lifecycle_csrf_and_deactivation(env_client):
    client, _ = env_client
    csrf = _bootstrap_and_seed_users(client)

    # Logout
    r_out = client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf})
    assert r_out.status_code == 200
    assert client.get("/api/auth/me").status_code == 401

    # Invalid login
    assert client.post("/api/auth/login", json={"username": "admin1", "password": "wrong"}).status_code == 401

    # Valid login + CSRF rejection on missing header
    csrf_res = _login(client, "res1", "ResPassword123!")
    r_no_csrf = client.post(
        "/api/participants",
        json={"group": "I", "age": 25, "gender": "Female", "institution": "SRI VENKATESHWARAA DENTAL COLLEGE", "category": "control"},
    )
    assert r_no_csrf.status_code == 403

    # Deactivate res1 as admin
    csrf_adm = _login(client, "admin1", "AdminPassword123!")
    users = client.get("/api/admin/users").json()
    res_uid = next(u["id"] for u in users if u["username"] == "res1")
    r_deact = client.patch(
        f"/api/admin/users/{res_uid}",
        headers={"X-CSRF-Token": csrf_adm},
        json={"active": False},
    )
    assert r_deact.status_code == 200
    assert client.post("/api/auth/login", json={"username": "res1", "password": "ResPassword123!"}).status_code == 401


def test_authorization_matrix_participants_and_audit(env_client):
    client, _ = env_client
    _bootstrap_and_seed_users(client)

    # Statistician cannot create participants or modify periodontal
    _login(client, "stat1", "StatPassword123!")
    csrf_stat = client.get("/api/auth/me").json()["csrfToken"]
    assert client.post(
        "/api/participants",
        headers={"X-CSRF-Token": csrf_stat},
        json={"group": "I", "age": 24, "gender": "Male", "institution": "SRI VENKATESHWARAA DENTAL COLLEGE", "category": "control"},
    ).status_code == 403

    # Researcher creates participant without referenceNumber
    csrf_res = _login(client, "res1", "ResPassword123!")
    p1 = client.post(
        "/api/participants",
        headers={"X-CSRF-Token": csrf_res},
        json={
            "group": "I",
            "age": 24,
            "gender": "Male",
            "institution": "SRI VENKATESHWARAA DENTAL COLLEGE",
            "category": "control",
        },
    )
    assert p1.status_code == 200
    pid = p1.json()["id"]
    assert "referenceNumber" not in p1.json()
    assert p1.json()["groupLabel"] == "Group I — Healthy"
    assert p1.json()["consent"]["obtained"] is False

    # Researcher can modify periodontal findings, demographics, and status
    res_perio = client.put(
        f"/api/participants/{pid}",
        headers={"X-CSRF-Token": csrf_res},
        json={"periodontal": {"status": "Gingivitis", "caseControl": 1}, "age": 29, "_reason": "Researcher clinical update"},
    )
    assert res_perio.status_code == 200
    assert res_perio.json()["periodontal"]["status"] == "Gingivitis"
    assert res_perio.json()["age"] == 29

    # Dentist cannot modify periodontal findings
    csrf_den = _login(client, "den1", "DenPassword123!")
    den_perio = client.put(
        f"/api/participants/{pid}",
        headers={"X-CSRF-Token": csrf_den},
        json={"periodontal": {"status": "Gingivitis", "caseControl": 1}},
    )
    assert den_perio.status_code == 403
    assert "Only Researcher or Principal Investigator may modify periodontal findings." in den_perio.json()["detail"]

    # Researcher can modify periodontal, and manual group update preserves group history + ridge density provenance
    csrf_res = _login(client, "res1", "ResPassword123!")
    upd = client.put(
        f"/api/participants/{pid}",
        headers={"X-CSRF-Token": csrf_res},
        json={
            "group": "II",
            "periodontal": {"status": "Gingivitis", "caseControl": 1},
            "fingerprint": {"ridgeDensity": 14.5},
            "_reason": "Clinical re-evaluation",
        },
    )
    assert upd.status_code == 200
    body = upd.json()
    assert body["group"] == "II"
    assert body["groupLabel"] == "Group II — Gingivitis"
    assert body["fingerprint"]["manualRidgeDensity"] == 14.5
    assert body["fingerprint"]["ridgeDensitySource"] == "manual_correction"
    assert body["susceptibility"] is None  # Manual clinical update never overwrites AI prediction

    # Re-fetch confirms persistence
    fetched = client.get(f"/api/participants/{pid}").json()
    assert fetched["periodontal"]["status"] == "Gingivitis"
    assert fetched["group"] == "II"

    hist = client.get(f"/api/participants/{pid}/history").json()
    assert len(hist["groupHistory"]) >= 2
    assert any(f["fieldName"] == "fingerprint.ridgeDensity" for f in hist["fieldHistory"])


def test_consent_upload_validation_access_and_withdrawal(env_client):
    client, tmp_path = env_client
    _bootstrap_and_seed_users(client)
    csrf_res = _login(client, "res1", "ResPassword123!")

    p = client.post(
        "/api/participants",
        headers={"X-CSRF-Token": csrf_res},
        json={"group": "I", "age": 25, "gender": "Female", "institution": "SRI VENKATESHWARAA DENTAL COLLEGE", "category": "control"},
    ).json()
    pid = p["id"]
    assert p["consent"]["obtained"] is False

    # Reject invalid file magic bytes (fake PDF)
    bad = client.post(
        f"/api/participants/{pid}/consent/document",
        headers={"X-CSRF-Token": csrf_res},
        files={"file": ("bad.pdf", b"NOT_A_PDF", "application/pdf")},
        data={"documentRef": "IEC-1"},
    )
    assert bad.status_code == 400

    # Valid PNG upload
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
    ok = client.post(
        f"/api/participants/{pid}/consent/document",
        headers={"X-CSRF-Token": csrf_res},
        files={"file": ("consent.png", png_bytes, "image/png")},
        data={"documentRef": "IEC-1", "date": "2026-12-06"},
    )
    assert ok.status_code == 200
    assert ok.json()["participant"]["consent"]["obtained"] is True

    # Statistician forbidden from downloading consent doc
    _login(client, "stat1", "StatPassword123!")
    assert client.get(f"/api/participants/{pid}/consent/document/download").status_code == 403

    # Researcher can download verified copy
    csrf_res = _login(client, "res1", "ResPassword123!")
    dl = client.get(f"/api/participants/{pid}/consent/document/download")
    assert dl.status_code == 200
    assert dl.content == png_bytes

    # Withdraw consent blocks fingerprint capture
    wd = client.post(
        f"/api/participants/{pid}/consent/withdraw",
        headers={"X-CSRF-Token": csrf_res},
        json={"reason": "Participant requested withdrawal"},
    )
    assert wd.status_code == 200
    assert wd.json()["status"] == "Withdrawn"

    cap = client.post(
        f"/api/participants/{pid}/fingerprint/capture",
        headers={"X-CSRF-Token": csrf_res},
        json={"hand": "Left", "finger": "Thumb"},
    )
    assert cap.status_code == 403


def test_fingerprint_non_retention_and_ten_finger_rule(env_client):
    client, tmp_path = env_client
    _bootstrap_and_seed_users(client)
    csrf_res = _login(client, "res1", "ResPassword123!")

    p = client.post(
        "/api/participants",
        headers={"X-CSRF-Token": csrf_res},
        json={"group": "I", "age": 26, "gender": "Male", "institution": "SRI VENKATESHWARAA DENTAL COLLEGE", "category": "control"},
    ).json()
    pid = p["id"]
    client.put(
        f"/api/participants/{pid}",
        headers={"X-CSRF-Token": csrf_res},
        json={"consent": {"obtained": True, "date": "2026-12-06", "documentRef": "IEC-2", "researcherId": "res1", "dataUsageExplained": True, "privacyExplained": True, "voluntaryConfirmed": True}},
    )

    # Fewer than 10 analyzed fingers cannot complete session
    r_short = client.post(
        f"/api/participants/{pid}/fingerprint/session/save",
        headers={"X-CSRF-Token": csrf_res},
        json={"captures": [{"hand": "Left", "finger": "Thumb", "pattern": "Loop", "qualityScore": 85, "status": "Analyzed"}]},
    )
    assert r_short.status_code == 400

    # Verify finger_analyses.db schema contains zero biometric image/template columns
    con = sqlite3.connect(str(tmp_path / "finger.db"))
    cols = {r[1] for r in con.execute("PRAGMA table_info(finger_results)").fetchall()}
    con.close()
    forbidden = {"image", "raw_image", "bmp", "wsq", "iso", "template", "minutiae", "embedding"}
    assert not (cols & forbidden)


def test_ml_pipeline_and_backup_restore(env_client):
    client, _ = env_client
    _bootstrap_and_seed_users(client)
    csrf_pi = _login(client, "pi1", "PiPassword123!")

    # Dataset inspection on seeded 18 participants (< 20 valid samples)
    insp = client.get("/api/model/inspect").json()
    assert insp["totalParticipants"] == 18
    assert insp["sufficientForTraining"] is False

    # Add 2 more complete participants with consent, perio, and pattern so N=20
    for idx in range(2):
        p = client.post(
            "/api/participants",
            headers={"X-CSRF-Token": csrf_pi},
            json={"group": "I", "age": 23 + idx, "gender": "Female", "institution": "SRI VENKATESHWARAA DENTAL COLLEGE", "category": "control"},
        ).json()
        client.put(
            f"/api/participants/{p['id']}",
            headers={"X-CSRF-Token": csrf_pi},
            json={
                "periodontal": {"status": "Healthy", "caseControl": 0},
                "fingerprint": {"pattern": "Loop", "extracted": True},
            },
        )

    insp2 = client.get("/api/model/inspect").json()
    assert insp2["validLabeledSamples"] == 20
    assert insp2["sufficientForTraining"] is True

    # Train real scikit-learn models
    tr = client.post(
        "/api/model/train",
        headers={"X-CSRF-Token": csrf_pi},
        json={"algorithms": ["rf", "lr"], "trainSplitPct": 80, "randomSeed": 42},
    )
    assert tr.status_code == 200, tr.text
    models = tr.json()["models"]
    assert len(models) == 2
    v1 = models[0]["version"]

    # Activate model and run prediction
    act = client.post(f"/api/model/{v1}/activate", headers={"X-CSRF-Token": csrf_pi})
    assert act.status_code == 200
    assert act.json()["isActive"] is True

    pred = client.post("/api/participants/PD-001/prediction", headers={"X-CSRF-Token": csrf_pi})
    assert pred.status_code == 200
    assert pred.json()["modelVersion"] == v1

    # Rollback to previous model
    rb = client.post("/api/model/rollback", headers={"X-CSRF-Token": csrf_pi})
    assert rb.status_code == 200
    assert rb.json()["version"] != v1

    # Create real SQLite backup & verify restore
    bk = client.post("/api/admin/backups", headers={"X-CSRF-Token": csrf_pi})
    assert bk.status_code == 200
    bid = bk.json()["id"]
    assert bk.json()["integrityVerified"] is True
    vr = client.post(f"/api/admin/backups/{bid}/verify", headers={"X-CSRF-Token": csrf_pi})
    assert vr.status_code == 200
    assert vr.json()["restoreTested"] is True


def test_researcher_full_operational_access_and_security_boundaries(env_client):
    client, _ = env_client
    _bootstrap_and_seed_users(client)
    csrf_res = _login(client, "res1", "ResPassword123!")

    # Operational read endpoints all work for Researcher
    assert client.get("/api/dashboard").status_code == 200
    assert client.get("/api/participants").status_code == 200
    assert client.get("/api/participants/PD-001").status_code == 200
    assert client.get("/api/participants/PD-001/history").status_code == 200
    assert client.get("/api/analysis/statistics").status_code == 200
    assert client.get("/api/analysis/correlation").status_code == 200
    assert client.get("/api/model/metrics").status_code == 200
    assert client.get("/api/model/inspect").status_code == 200
    assert client.get("/api/participants/PD-001/fingerprint/session").status_code == 200

    # Researcher can register, edit demographics, periodontal, pattern, ridge density, susceptibility, status
    created = client.post(
        "/api/participants",
        headers={"X-CSRF-Token": csrf_res},
        json={
            "group": "I",
            "age": 22,
            "gender": "Female",
            "institution": "SRI VENKATESHWARAA DENTAL COLLEGE",
            "category": "control",
        },
    )
    assert created.status_code == 200
    pid = created.json()["id"]
    assert created.json()["institution"] == "SRI VENKATESHWARAA DENTAL COLLEGE"

    updated = client.put(
        f"/api/participants/{pid}",
        headers={"X-CSRF-Token": csrf_res},
        json={
            "group": "III",
            "age": 31,
            "gender": "Male",
            "category": "case",
            "status": "Completed",
            "periodontal": {"status": "Periodontitis", "caseControl": 1, "clinicalNotes": "Probing 5mm"},
            "fingerprint": {"pattern": "Whorl", "ridgeDensity": 16.2, "extracted": True},
            "susceptibility": "High",
            "_reason": "Full operational verification",
        },
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["group"] == "III"
    assert body["age"] == 31
    assert body["periodontal"]["status"] == "Periodontitis"
    assert body["fingerprint"]["pattern"] == "Whorl"
    assert body["fingerprint"]["manualRidgeDensity"] == 16.2
    assert body["fingerprint"]["ridgeDensitySource"] == "manual_correction"
    assert body["susceptibility"] == "High"

    # Researcher can train models when N >= 20
    p2 = client.post(
        "/api/participants",
        headers={"X-CSRF-Token": csrf_res},
        json={"group": "II", "age": 25, "gender": "Female", "institution": "SRI VENKATESHWARAA DENTAL COLLEGE", "category": "case"},
    ).json()
    client.put(
        f"/api/participants/{p2['id']}",
        headers={"X-CSRF-Token": csrf_res},
        json={"periodontal": {"status": "Gingivitis", "caseControl": 1}, "fingerprint": {"pattern": "Loop", "extracted": True}},
    )
    tr = client.post(
        "/api/model/train",
        headers={"X-CSRF-Token": csrf_res},
        json={"algorithms": ["rf"], "trainSplitPct": 80, "randomSeed": 42},
    )
    assert tr.status_code == 200

    # Security boundaries: Researcher CANNOT access admin/security endpoints
    assert client.get("/api/admin/users").status_code == 403
    assert client.post(
        "/api/admin/users",
        headers={"X-CSRF-Token": csrf_res},
        json={"username": "rogue", "fullName": "Rogue Admin", "role": "Administrator", "password": "RoguePassword123!"},
    ).status_code == 403
    assert client.patch(
        "/api/admin/users/U-001",
        headers={"X-CSRF-Token": csrf_res},
        json={"active": False},
    ).status_code == 403
    assert client.get("/api/admin/audit-logs").status_code == 403
    assert client.get("/api/admin/backups").status_code == 403
    assert client.post("/api/admin/backups", headers={"X-CSRF-Token": csrf_res}).status_code == 403


def test_canonical_institution_enforcement(env_client):
    client, _ = env_client
    _bootstrap_and_seed_users(client)
    csrf_res = _login(client, "res1", "ResPassword123!")

    # Reject non-canonical institution on create
    bad_create = client.post(
        "/api/participants",
        headers={"X-CSRF-Token": csrf_res},
        json={"group": "I", "age": 24, "gender": "Female", "institution": "Other Dental College", "category": "control"},
    )
    assert bad_create.status_code == 400

    # Default institution when omitted is canonical
    ok_create = client.post(
        "/api/participants",
        headers={"X-CSRF-Token": csrf_res},
        json={"group": "I", "age": 24, "gender": "Female", "category": "control"},
    )
    assert ok_create.status_code == 200
    assert ok_create.json()["institution"] == "SRI VENKATESHWARAA DENTAL COLLEGE"

    # Reject non-canonical institution on update
    pid = ok_create.json()["id"]
    bad_upd = client.put(
        f"/api/participants/{pid}",
        headers={"X-CSRF-Token": csrf_res},
        json={"institution": "Sri Venkateshwara Dental Hospital"},
    )
    assert bad_upd.status_code == 400
