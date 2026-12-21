"""
DermalPerio Local Hardware Integration & Security Backend (FastAPI).

- Binds to 127.0.0.1:8000.
- Enforces server-side Argon2id authentication, HttpOnly sessions, CSRF
  validation, login rate limiting, role-based access control (RBAC), sanitized
  audit logging, and strict fingerprint non-retention.
"""
from __future__ import annotations

import gc
import hmac
import logging
import os
from typing import Any, Literal

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from app.auth_store import (
    ROLES,
    authenticate_user,
    clear_login_failures,
    create_session,
    create_user,
    get_session,
    init_auth_db,
    invalidate_session,
    is_login_locked,
    list_audit_logs,
    list_users,
    log_audit,
    needs_admin_setup,
    record_login_failure,
    rotate_session,
    update_user,
)
from app.consent_store import (
    get_current_consent_document_meta,
    init_consent_tables,
    list_consent_document_history,
    mark_consent_withdrawn,
    read_consent_document_bytes,
    upload_consent_document,
)
from app.finger_store import get_participant_session, init_db, upsert_finger_failure, upsert_finger_success
from app.fm220_sdk import (
    CaptureFailedError,
    CaptureQualityError,
    SDKUnavailableError,
    ScannerDisconnectedError,
    capture_fingerprint,
    get_scanner_status,
    release_from_rd_service,
)
from app.iso_parser import UnusableBiometricError, extract_features_and_wipe
from app.ml_engine import (
    activate_model,
    init_ml_tables,
    inspect_dataset,
    predict_with_active_model,
    rollback_model,
    train_local_models,
)
from app.participants_store import (
    CANONICAL_INSTITUTION,
    create_backup_entry,
    create_participant,
    correct_fingerprint_pattern,
    generate_prediction,
    get_correlation_summary,
    get_dashboard_summary,
    get_model_metrics,
    get_participant,
    get_participant_history,
    get_statistics_summary,
    init_participants_db,
    list_backups,
    list_participants,
    save_fingerprint_summary,
    update_participant,
    verify_backup_restore,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("dermalperio.api")

SESSION_COOKIE_NAME = "dp_session"
IS_PRODUCTION = os.getenv("DERMALPERIO_ENV", "development").lower() == "production"
COOKIE_SECURE = IS_PRODUCTION or os.getenv("DERMALPERIO_COOKIE_SECURE", "false").lower() == "true"

ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv(
        "DERMALPERIO_ALLOWED_ORIGINS",
        "http://localhost:8080",
    ).split(",")
    if o.strip()
]

app = FastAPI(title="DermalPerio Local Research & Scanner API", version="0.3.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-CSRF-Token"],
)

init_auth_db()
init_db()
init_participants_db()
init_consent_tables()
init_ml_tables()


def _set_session_cookie(response: Response, raw_sid: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_sid,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        path="/",
    )


def _clear_session_cookie(response: Response) -> None:
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/", httponly=True, samesite="lax")


def _require_session(request: Request) -> dict[str, Any]:
    raw_sid = request.cookies.get(SESSION_COOKIE_NAME)
    sess = get_session(raw_sid or "")
    if not sess:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        csrf_hdr = request.headers.get("X-CSRF-Token") or ""
        if not hmac.compare_digest(csrf_hdr, sess["csrfToken"]):
            log_audit(
                user_id=sess["user"]["id"],
                role=sess["user"]["role"],
                action="security.csrf_rejected",
                status="failure",
                detail="Invalid or missing CSRF token",
            )
            raise HTTPException(status_code=403, detail="Invalid or missing CSRF token.")
    return sess


def _require_roles(*allowed_roles: str):
    def _dep(sess: dict[str, Any] = Depends(_require_session)) -> dict[str, Any]:
        user = sess["user"]
        if user["role"] not in allowed_roles:
            log_audit(
                user_id=user["id"],
                role=user["role"],
                action="authz.denied",
                status="failure",
                detail="Insufficient role permissions",
            )
            raise HTTPException(status_code=403, detail="Insufficient permissions.")
        return sess

    return _dep


# --- Request models ---
class BootstrapAdminBody(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    fullName: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=12, max_length=128)
    enableMfa: bool = False


class LoginBody(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)
    totpCode: str | None = None


class CreateUserBody(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    fullName: str = Field(min_length=2, max_length=120)
    role: Literal["PrincipalInvestigator", "Researcher", "Dentist", "Statistician", "Administrator"]
    password: str = Field(min_length=12, max_length=128)
    enableMfa: bool = False


class UpdateUserBody(BaseModel):
    role: Literal["PrincipalInvestigator", "Researcher", "Dentist", "Statistician", "Administrator"] | None = None
    active: bool | None = None
    newPassword: str | None = Field(default=None, min_length=12, max_length=128)


class CreateParticipantBody(BaseModel):
    group: Literal["I", "II", "III"]
    age: int = Field(ge=18, le=40)
    gender: Literal["Male", "Female", "Other", "Undisclosed"]
    institution: str = Field(default=CANONICAL_INSTITUTION, min_length=2, max_length=200)
    category: Literal["case", "control"]


class FingerSlotBody(BaseModel):
    hand: Literal["Left", "Right"]
    finger: Literal["Thumb", "Index", "Middle", "Ring", "Little"]


class SaveSessionBody(BaseModel):
    captures: list[dict[str, Any]]


class CorrectPatternBody(BaseModel):
    pattern: Literal["Whorl", "Loop", "Arch", "Inconclusive", "Unclear", "Unknown"]
    reason: str = Field(min_length=1, max_length=300)


class WithdrawConsentBody(BaseModel):
    reason: str = Field(min_length=2, max_length=300)
    retainData: bool = False
    notes: str = Field(default="", max_length=500)


class TrainModelsBody(BaseModel):
    algorithms: list[Literal["rf", "svm", "lr"]]
    trainSplitPct: int = Field(default=80, ge=50, le=90)
    randomSeed: int = Field(default=42, ge=0, le=999999)
    rfTrees: int = Field(default=100, ge=10, le=500)
    rfMaxDepth: int | None = Field(default=6, ge=1, le=50)
    svmC: float = Field(default=1.0, gt=0.0, le=100.0)
    lrC: float = Field(default=1.0, gt=0.0, le=100.0)


# --- Public health & setup-status ---
@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/auth/setup-status")
def auth_setup_status() -> dict[str, bool]:
    return {"needsAdminSetup": needs_admin_setup()}


@app.post("/api/auth/bootstrap-admin")
def bootstrap_admin(body: BootstrapAdminBody, response: Response) -> dict[str, Any]:
    if not needs_admin_setup():
        raise HTTPException(status_code=403, detail="Initial administrator already configured.")
    try:
        user = create_user(
            username=body.username,
            full_name=body.fullName,
            role="Administrator",
            password=body.password,
            enable_mfa=body.enableMfa,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    raw_sid, csrf_token = create_session(user["id"])
    _set_session_cookie(response, raw_sid)
    log_audit(user_id=user["id"], role="Administrator", action="auth.bootstrap_admin", status="success")
    return {"user": {k: v for k, v in user.items() if k != "totpSecret"}, "csrfToken": csrf_token, "totpSecret": user.get("totpSecret")}


@app.post("/api/auth/login")
def login(body: LoginBody, request: Request, response: Response) -> dict[str, Any]:
    client_ip = request.client.host if request.client else "unknown"
    if is_login_locked(body.username, client_ip):
        log_audit(user_id=None, role=None, action="auth.login_locked", status="failure", detail="Rate limit active")
        raise HTTPException(status_code=429, detail="Too many failed login attempts. Please try again later.")

    user = authenticate_user(body.username, body.password, body.totpCode)
    if not user:
        record_login_failure(body.username, client_ip)
        log_audit(user_id=None, role=None, action="auth.login", status="failure", detail="Invalid credentials")
        raise HTTPException(status_code=401, detail="Invalid credentials.")

    clear_login_failures(body.username, client_ip)
    raw_sid, csrf_token = create_session(user["id"])
    _set_session_cookie(response, raw_sid)
    log_audit(user_id=user["id"], role=user["role"], action="auth.login", status="success")
    return {"user": user, "csrfToken": csrf_token}


@app.get("/api/auth/me")
def me(sess: dict[str, Any] = Depends(_require_session)) -> dict[str, Any]:
    return {"user": sess["user"], "csrfToken": sess["csrfToken"]}


@app.post("/api/auth/logout")
def logout(request: Request, response: Response, sess: dict[str, Any] = Depends(_require_session)) -> dict[str, bool]:
    raw_sid = request.cookies.get(SESSION_COOKIE_NAME) or ""
    invalidate_session(raw_sid)
    _clear_session_cookie(response)
    log_audit(user_id=sess["user"]["id"], role=sess["user"]["role"], action="auth.logout", status="success")
    return {"loggedOut": True}


# --- Administrator endpoints (Administrator ONLY) ---
@app.get("/api/admin/users")
def admin_list_users(sess: dict[str, Any] = Depends(_require_roles("Administrator"))) -> list[dict[str, Any]]:
    return list_users()


@app.post("/api/admin/users")
def admin_create_user(body: CreateUserBody, sess: dict[str, Any] = Depends(_require_roles("Administrator"))) -> dict[str, Any]:
    try:
        user = create_user(
            username=body.username,
            full_name=body.fullName,
            role=body.role,
            password=body.password,
            enable_mfa=body.enableMfa,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="admin.user_create",
        status="success",
        detail=f"target={user['id']} role={user['role']}",
    )
    return user


@app.patch("/api/admin/users/{user_id}")
def admin_update_user(
    user_id: str,
    body: UpdateUserBody,
    request: Request,
    response: Response,
    sess: dict[str, Any] = Depends(_require_roles("Administrator")),
) -> dict[str, Any]:
    try:
        updated = update_user(user_id, role=body.role, active=body.active, new_password=body.newPassword)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    # If the admin changed their own role while active, rotate their session identifier
    if user_id == sess["user"]["id"] and updated["active"] and body.role is not None:
        old_sid = request.cookies.get(SESSION_COOKIE_NAME) or ""
        new_sid, _ = rotate_session(old_sid, user_id)
        _set_session_cookie(response, new_sid)

    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="admin.user_update",
        status="success",
        detail=f"target={user_id} active={updated['active']} role={updated['role']}",
    )
    return updated


@app.get("/api/admin/audit-logs")
def admin_audit_logs(sess: dict[str, Any] = Depends(_require_roles("Administrator", "PrincipalInvestigator"))) -> list[dict[str, Any]]:
    return list_audit_logs()


# --- Participant & Analysis endpoints ---
@app.get("/api/participants")
def api_list_participants(sess: dict[str, Any] = Depends(_require_roles(*ROLES))) -> list[dict[str, Any]]:
    return list_participants(sess["user"]["role"])


@app.get("/api/participants/{participant_id}")
def api_get_participant(participant_id: str, sess: dict[str, Any] = Depends(_require_roles(*ROLES))) -> dict[str, Any]:
    rec = get_participant(participant_id, sess["user"]["role"])
    if not rec:
        raise HTTPException(status_code=404, detail="Participant not found.")
    return rec


@app.post("/api/participants")
def api_create_participant(
    body: CreateParticipantBody,
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator")),
) -> dict[str, Any]:
    try:
        rec = create_participant(
            group=body.group,
            age=body.age,
            gender=body.gender,
            institution=body.institution,
            category=body.category,
            created_by=sess["user"]["id"],
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="participant.create",
        participant_id=rec["id"],
        status="success",
        new_value=f"group={body.group}",
    )
    return rec


@app.get("/api/participants/{participant_id}/history")
def api_participant_history(
    participant_id: str,
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator", "Dentist", "Administrator")),
) -> dict[str, Any]:
    rec = get_participant(participant_id, sess["user"]["role"])
    if not rec:
        raise HTTPException(status_code=404, detail="Participant not found.")
    return get_participant_history(participant_id)


@app.put("/api/participants/{participant_id}")
def api_update_participant(
    participant_id: str,
    patch: dict[str, Any],
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator", "Dentist")),
) -> dict[str, Any]:
    reason = str(patch.get("_reason") or "")
    try:
        rec = update_participant(
            participant_id,
            patch,
            sess["user"]["role"],
            actor_id=sess["user"]["id"],
            reason=reason,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="participant.update",
        participant_id=participant_id,
        status="success",
        reason=reason or None,
    )
    return rec


@app.get("/api/dashboard")
def api_dashboard(sess: dict[str, Any] = Depends(_require_roles(*ROLES))) -> dict[str, Any]:
    return get_dashboard_summary()


@app.get("/api/model/metrics")
def api_model_metrics(sess: dict[str, Any] = Depends(_require_roles(*ROLES))) -> list[dict[str, Any]]:
    return get_model_metrics()


@app.get("/api/model/inspect")
def api_model_inspect(
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator", "Statistician", "Administrator")),
) -> dict[str, Any]:
    return inspect_dataset()


@app.post("/api/model/train")
def api_model_train(
    body: TrainModelsBody,
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator", "Statistician")),
) -> dict[str, Any]:
    try:
        res = train_local_models(
            trained_by=sess["user"]["id"],
            algorithms=body.algorithms,
            train_split_pct=body.trainSplitPct,
            random_seed=body.randomSeed,
            rf_n_estimators=body.rfTrees,
            rf_max_depth=body.rfMaxDepth,
            svm_c=body.svmC,
            lr_c=body.lrC,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="model.train",
        status="success",
        detail=f"algos={','.join(body.algorithms)} split={body.trainSplitPct} seed={body.randomSeed}",
    )
    return res


@app.post("/api/model/{version}/activate")
def api_model_activate(
    version: str,
    sess: dict[str, Any] = Depends(_require_roles("Administrator", "PrincipalInvestigator")),
) -> dict[str, Any]:
    try:
        m = activate_model(version, sess["user"]["id"])
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="model.activate",
        status="success",
        new_value=version,
    )
    return m


@app.post("/api/model/rollback")
def api_model_rollback(
    sess: dict[str, Any] = Depends(_require_roles("Administrator", "PrincipalInvestigator")),
) -> dict[str, Any]:
    try:
        m = rollback_model(sess["user"]["id"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="model.rollback",
        status="success",
        new_value=m["version"],
    )
    return m


@app.get("/api/admin/backups")
def api_list_backups(sess: dict[str, Any] = Depends(_require_roles("Administrator", "PrincipalInvestigator"))) -> list[dict[str, Any]]:
    return list_backups()


@app.post("/api/admin/backups")
def api_create_backup(sess: dict[str, Any] = Depends(_require_roles("Administrator", "PrincipalInvestigator"))) -> dict[str, Any]:
    entry = create_backup_entry(sess["user"]["id"])
    log_audit(user_id=sess["user"]["id"], role=sess["user"]["role"], action="backup.create", status="success", new_value=entry["id"])
    return entry


@app.post("/api/admin/backups/{backup_id}/verify")
def api_verify_backup(backup_id: str, sess: dict[str, Any] = Depends(_require_roles("Administrator", "PrincipalInvestigator"))) -> dict[str, Any]:
    try:
        res = verify_backup_restore(backup_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (FileNotFoundError, RuntimeError) as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    log_audit(user_id=sess["user"]["id"], role=sess["user"]["role"], action="backup.verify_restore", status="success", new_value=backup_id)
    return res


@app.post("/api/participants/{participant_id}/consent/document")
async def api_upload_consent_document(
    participant_id: str,
    file: UploadFile = File(...),
    documentRef: str = Form(""),
    date: str = Form(""),
    dataUsageExplained: bool = Form(True),
    privacyExplained: bool = Form(True),
    voluntaryConfirmed: bool = Form(True),
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator", "Administrator")),
) -> dict[str, Any]:
    rec = get_participant(participant_id, sess["user"]["role"])
    if not rec:
        raise HTTPException(status_code=404, detail="Participant not found.")

    raw_bytes = await file.read()
    try:
        doc_meta = upload_consent_document(
            participant_id=participant_id,
            filename=file.filename or "consent",
            data=raw_bytes,
            document_ref=documentRef or rec.get("consent", {}).get("documentRef", ""),
            uploaded_by=sess["user"]["id"],
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    consent_patch = dict(rec.get("consent") or {})
    consent_patch.update({
        "obtained": True,
        "date": date or consent_patch.get("date") or doc_meta["uploadedAt"][:10],
        "documentRef": doc_meta["documentRef"] or consent_patch.get("documentRef") or doc_meta["id"],
        "researcherId": sess["user"]["id"],
        "dataUsageExplained": dataUsageExplained,
        "privacyExplained": privacyExplained,
        "voluntaryConfirmed": voluntaryConfirmed,
        "documentId": doc_meta["id"],
        "documentFilename": doc_meta["originalFilename"],
        "documentUploadedAt": doc_meta["uploadedAt"],
        "documentUploadedBy": sess["user"]["id"],
        "encryptedAtRest": doc_meta["encryptedAtRest"],
    })
    next_status = rec.get("status")
    if next_status in ("Draft", "EligibilityPending", "ConsentPending"):
        next_status = "PeriodontalPending"
    updated = update_participant(
        participant_id,
        {"consent": consent_patch, "status": next_status},
        sess["user"]["role"],
        actor_id=sess["user"]["id"],
        reason="Consent document uploaded" + (f" (replaced {doc_meta['previousDocumentId']})" if doc_meta.get("previousDocumentId") else ""),
    )
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="consent.document_upload",
        participant_id=participant_id,
        record_type="consent_document",
        previous_value=doc_meta.get("previousDocumentId"),
        new_value=doc_meta["id"],
        status="success",
        detail=f"mime={doc_meta['mimeType']} size={doc_meta['fileSize']} encrypted={doc_meta['encryptedAtRest']}",
    )
    return {"document": doc_meta, "participant": updated}


@app.get("/api/participants/{participant_id}/consent/document")
def api_get_consent_document_meta(
    participant_id: str,
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator", "Administrator")),
) -> dict[str, Any]:
    rec = get_participant(participant_id, sess["user"]["role"])
    if not rec:
        raise HTTPException(status_code=404, detail="Participant not found.")
    return {
        "current": get_current_consent_document_meta(participant_id),
        "history": list_consent_document_history(participant_id),
    }


@app.get("/api/participants/{participant_id}/consent/document/download")
def api_download_consent_document(
    participant_id: str,
    doc_id: str | None = None,
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator", "Administrator")),
) -> Response:
    rec = get_participant(participant_id, sess["user"]["role"])
    if not rec:
        raise HTTPException(status_code=404, detail="Participant not found.")
    try:
        data, mime_type, orig_name = read_consent_document_bytes(participant_id, doc_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="consent.document_view",
        participant_id=participant_id,
        record_type="consent_document",
        status="success",
        detail=f"doc_id={doc_id or 'current'}",
    )
    return Response(
        content=data,
        media_type=mime_type,
        headers={
            "Content-Disposition": f'inline; filename="{orig_name}"',
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.post("/api/participants/{participant_id}/consent/withdraw")
def api_withdraw_consent(
    participant_id: str,
    body: WithdrawConsentBody,
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator", "Administrator")),
) -> dict[str, Any]:
    rec = get_participant(participant_id, sess["user"]["role"])
    if not rec:
        raise HTTPException(status_code=404, detail="Participant not found.")
    mark_consent_withdrawn(participant_id)
    consent_patch = dict(rec.get("consent") or {})
    consent_patch["obtained"] = False
    consent_patch["withdrawnAt"] = rec.get("updatedAt")
    withdrawn_info = {
        "date": rec.get("updatedAt", "")[:10] or "unknown",
        "reason": body.reason.strip(),
        "retainData": body.retainData,
        "authorizedBy": sess["user"]["id"],
        "notes": body.notes.strip(),
    }
    updated = update_participant(
        participant_id,
        {"consent": consent_patch, "status": "Withdrawn", "withdrawn": withdrawn_info},
        sess["user"]["role"],
        actor_id=sess["user"]["id"],
        reason=f"Consent withdrawn: {body.reason.strip()}",
    )
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="consent.withdraw",
        participant_id=participant_id,
        record_type="consent",
        previous_value="Active",
        new_value="Withdrawn",
        reason=body.reason.strip(),
        status="success",
    )
    return updated


@app.post("/api/participants/{participant_id}/prediction")
def api_generate_prediction(
    participant_id: str,
    sess: dict[str, Any] = Depends(_require_roles("PrincipalInvestigator", "Researcher", "Dentist")),
) -> dict[str, str]:
    try:
        susc, version = predict_with_active_model(
            participant_id,
            actor_id=sess["user"]["id"],
            actor_role=sess["user"]["role"],
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="prediction.generate",
        participant_id=participant_id,
        new_value=f"{susc} ({version})",
        status="success",
    )
    return {"susceptibility": susc, "modelVersion": version}


@app.post("/api/participants/{participant_id}/fingerprint/session/save")
def api_save_fp_session(
    participant_id: str,
    body: SaveSessionBody,
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator")),
) -> dict[str, Any]:
    try:
        rec = save_fingerprint_summary(
            participant_id,
            body.captures,
            actor_id=sess["user"]["id"],
            actor_role=sess["user"]["role"],
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="fingerprint.session_save",
        participant_id=participant_id,
        status="success",
    )
    return rec


@app.post("/api/participants/{participant_id}/fingerprint/pattern-correction")
def api_correct_pattern(
    participant_id: str,
    body: CorrectPatternBody,
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator")),
) -> dict[str, Any]:
    try:
        rec = correct_fingerprint_pattern(
            participant_id,
            body.pattern,
            body.reason,
            actor_id=sess["user"]["id"],
            actor_role=sess["user"]["role"],
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="fingerprint.correctPattern",
        participant_id=participant_id,
        record_type="fingerprint.pattern",
        new_value=body.pattern,
        reason=body.reason,
        status="success",
    )
    return rec


@app.get("/api/analysis/statistics")
def api_statistics(sess: dict[str, Any] = Depends(_require_roles(*ROLES))) -> dict[str, Any]:
    return get_statistics_summary()


@app.get("/api/analysis/correlation")
def api_correlation(sess: dict[str, Any] = Depends(_require_roles(*ROLES))) -> dict[str, Any]:
    return get_correlation_summary()


# --- Scanner & 10-finger research endpoints (Researcher, PrincipalInvestigator ONLY) ---
@app.get("/api/scanner/status")
def scanner_status(sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator"))) -> dict[str, object]:
    try:
        return get_scanner_status()
    except SDKUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/participants/{participant_id}/fingerprint/session")
def get_session_route(
    participant_id: str,
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator", "Dentist", "Statistician")),
) -> dict[str, object]:
    rec = get_participant(participant_id, sess["user"]["role"])
    if not rec:
        raise HTTPException(status_code=404, detail="Participant not found.")
    return get_participant_session(participant_id)


@app.post("/api/participants/{participant_id}/fingerprint/capture")
def capture_finger(
    participant_id: str,
    body: FingerSlotBody,
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator")),
) -> dict[str, object]:
    rec = get_participant(participant_id, sess["user"]["role"])
    if not rec:
        raise HTTPException(status_code=404, detail="Participant not found.")
    if not rec.get("consent", {}).get("obtained") or rec.get("status") in ("Ineligible", "Withdrawn"):
        raise HTTPException(status_code=403, detail="Informed consent and active eligibility are required.")

    logger.info("Capture request validated: participant=%s hand=%s finger=%s", participant_id, body.hand, body.finger)
    stage = "sdk_capture"
    try:
        payload = capture_fingerprint(timeout_s=22.0)
        stage = "iso_decode_and_extract"
        result = extract_features_and_wipe(
            hand=body.hand,
            finger=body.finger,
            template_b64=payload.template_b64,
            iso_img_b64=payload.iso_img_b64,
            bmp_b64=payload.bmp_b64,
            raw_b64=payload.raw_b64,
            nfiq=payload.nfiq,
            width=payload.width,
            height=payload.height,
            dpi=payload.dpi,
        )
        upsert_finger_success(participant_id, result)
        log_audit(
            user_id=sess["user"]["id"],
            role=sess["user"]["role"],
            action="fingerprint.capture",
            participant_id=participant_id,
            status="success",
            detail=f"finger={body.hand}-{body.finger} quality={result.get('quality')}",
        )
        return result
    except ScannerDisconnectedError as exc:
        upsert_finger_failure(participant_id, body.hand, body.finger, "Scanner disconnected")
        log_audit(user_id=sess["user"]["id"], role=sess["user"]["role"], action="fingerprint.capture", participant_id=participant_id, status="failure", detail="Scanner disconnected")
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except (CaptureQualityError, UnusableBiometricError) as exc:
        upsert_finger_failure(participant_id, body.hand, body.finger, "Quality or decode rejected")
        log_audit(user_id=sess["user"]["id"], role=sess["user"]["role"], action="fingerprint.capture", participant_id=participant_id, status="failure", detail="Quality or decode rejected")
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except SDKUnavailableError as exc:
        upsert_finger_failure(participant_id, body.hand, body.finger, "SDK unavailable")
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except CaptureFailedError as exc:
        upsert_finger_failure(participant_id, body.hand, body.finger, "Capture failed")
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unhandled error at %s (%s)", stage, type(exc).__name__)
        upsert_finger_failure(participant_id, body.hand, body.finger, "Processing error")
        raise HTTPException(status_code=500, detail="Internal fingerprint processing error.") from exc
    finally:
        release_from_rd_service()
        gc.collect()


@app.post("/api/participants/{participant_id}/fingerprint/release")
def release_capture(
    participant_id: str,
    body: FingerSlotBody,
    sess: dict[str, Any] = Depends(_require_roles("Researcher", "PrincipalInvestigator")),
) -> dict[str, bool]:
    release_from_rd_service()
    gc.collect()
    log_audit(
        user_id=sess["user"]["id"],
        role=sess["user"]["role"],
        action="fingerprint.release",
        participant_id=participant_id,
        status="success",
    )
    return {"discarded": True}
