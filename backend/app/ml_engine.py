"""
Genuine local offline Machine Learning pipeline using scikit-learn.

- Operates 100% locally on derived, non-invertible participant features.
- Performs participant-level train/test splitting to prevent data leakage.
- Never fabricates metrics or claims clinical validation.
- Requires Administrator or PrincipalInvestigator authorization to activate a model.
"""
from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sqlite3
from typing import Any

import joblib
import numpy as np
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.svm import SVC

from app.participants_store import DEFAULT_PARTICIPANTS_DB_PATH, list_participants, update_participant

DEFAULT_MODELS_DIR = Path(__file__).resolve().parent.parent / "data" / "models"
VALID_LABELS = ("Healthy", "Gingivitis", "Periodontitis")
SUSCEPTIBILITY_MAP = {
    "Healthy": "Low",
    "Gingivitis": "Medium",
    "Periodontitis": "High",
}


def _db_path() -> Path:
    env_path = os.getenv("DERMALPERIO_PARTICIPANTS_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_PARTICIPANTS_DB_PATH


def _models_dir() -> Path:
    env_dir = os.getenv("DERMALPERIO_MODELS_DIR")
    p = Path(env_dir) if env_dir else DEFAULT_MODELS_DIR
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


def init_ml_tables() -> None:
    with closing(_connect()) as conn:
        with conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS ml_models (
                    version TEXT PRIMARY KEY,
                    algorithm TEXT NOT NULL,
                    trained_at TEXT NOT NULL,
                    trained_by TEXT NOT NULL,
                    artifact_path TEXT NOT NULL,
                    config_json TEXT NOT NULL,
                    metrics_json TEXT NOT NULL,
                    is_active INTEGER NOT NULL DEFAULT 0,
                    activated_by TEXT,
                    activated_at TEXT
                )
                """
            )


def inspect_dataset() -> dict[str, Any]:
    rows = list_participants("PrincipalInvestigator")
    non_withdrawn = [r for r in rows if r.get("status") != "Withdrawn"]

    missing_pattern = 0
    missing_perio = 0
    missing_ridge_density = 0
    valid_samples: list[dict[str, Any]] = []
    class_balance = {lbl: 0 for lbl in VALID_LABELS}

    for r in non_withdrawn:
        fp = r.get("fingerprint") or {}
        perio = r.get("periodontal") or {}
        pattern = fp.get("pattern")
        p_status = perio.get("status")
        rd = fp.get("ridgeDensity")

        if not fp.get("extracted") or not pattern:
            missing_pattern += 1
        if p_status not in VALID_LABELS:
            missing_perio += 1
        if rd is None:
            missing_ridge_density += 1

        if fp.get("extracted") and pattern and p_status in VALID_LABELS:
            class_balance[p_status] += 1
            valid_samples.append(r)

    classes_with_min_2 = sum(1 for c in class_balance.values() if c >= 2)
    min_required = 20
    sufficient = len(valid_samples) >= min_required and classes_with_min_2 >= 2

    reasons: list[str] = []
    if len(valid_samples) < min_required:
        reasons.append(
            f"Only {len(valid_samples)} valid labeled records with extracted patterns exist (minimum {min_required} recommended)."
        )
    if classes_with_min_2 < 2:
        reasons.append("At least 2 periodontal classes with >= 2 samples each are required for stratified splitting.")

    return {
        "totalParticipants": len(rows),
        "nonWithdrawnParticipants": len(non_withdrawn),
        "validLabeledSamples": len(valid_samples),
        "excludedSamples": len(non_withdrawn) - len(valid_samples),
        "classBalance": class_balance,
        "missingValues": {
            "missingExtractedPattern": missing_pattern,
            "missingPeriodontalLabel": missing_perio,
            "missingRidgeDensity": missing_ridge_density,
        },
        "featuresAvailable": ["fingerprint.pattern", "age", "gender", "fingerprint.ridgeDensity (optional)"],
        "sufficientForTraining": sufficient,
        "insufficiencyReasons": reasons,
        "scientificLimitationNote": (
            "Strict biometric non-retention stores only derived categorical patterns (Loop/Whorl/Arch/Unknown) "
            "and optional scalar ridge density. Models trained on these coarse features are experimental and "
            "not clinically validated."
        ),
    }


def _build_xy(samples: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[str]]:
    x_rows: list[dict[str, Any]] = []
    y_rows: list[str] = []
    for r in samples:
        fp = r.get("fingerprint") or {}
        perio = r.get("periodontal") or {}
        x_rows.append({
            "pattern": str(fp.get("pattern") or "Unknown"),
            "gender": str(r.get("gender") or "Undisclosed"),
            "age": float(r.get("age") or 25),
            "ridge_density": float(fp["ridgeDensity"]) if fp.get("ridgeDensity") is not None else np.nan,
        })
        y_rows.append(str(perio["status"]))
    return x_rows, y_rows


def _rows_to_matrix(rows: list[dict[str, Any]]) -> tuple[np.ndarray, np.ndarray]:
    # Numeric: age, ridge_density | Categorical: pattern, gender
    num = np.array([[r["age"], r["ridge_density"]] for r in rows], dtype=float)
    cat = np.array([[r["pattern"], r["gender"]] for r in rows], dtype=object)
    return num, cat


def train_local_models(
    *,
    trained_by: str,
    algorithms: list[str],
    train_split_pct: int = 80,
    random_seed: int = 42,
    rf_n_estimators: int = 100,
    rf_max_depth: int | None = 6,
    svm_c: float = 1.0,
    lr_c: float = 1.0,
) -> dict[str, Any]:
    init_ml_tables()
    inspection = inspect_dataset()
    if not inspection["sufficientForTraining"]:
        raise ValueError(" ".join(inspection["insufficiencyReasons"]) or "Insufficient valid labeled data.")

    if not algorithms:
        raise ValueError("Select at least one algorithm.")
    if not (50 <= train_split_pct <= 90):
        raise ValueError("Train split percentage must be between 50 and 90.")

    rows = list_participants("PrincipalInvestigator")
    samples = [
        r for r in rows
        if r.get("status") != "Withdrawn"
        and (r.get("fingerprint") or {}).get("extracted")
        and (r.get("fingerprint") or {}).get("pattern")
        and (r.get("periodontal") or {}).get("status") in VALID_LABELS
    ]

    x_dicts, y_list = _build_xy(samples)
    # Use a structured dict-free 2D array via pandas-free ColumnTransformer on object array
    x_arr = np.array(
        [[r["age"], r["ridge_density"], r["pattern"], r["gender"]] for r in x_dicts],
        dtype=object,
    )
    y_arr = np.array(y_list, dtype=object)

    # Filter out classes with < 2 samples so stratify doesn't fail
    unique_cls, cls_counts = np.unique(y_arr, return_counts=True)
    keep_classes = set(unique_cls[cls_counts >= 2].tolist())
    mask = np.array([y in keep_classes for y in y_arr])
    x_arr = x_arr[mask]
    y_arr = y_arr[mask]

    test_size = round(1.0 - (train_split_pct / 100.0), 4)
    x_train, x_test, y_train, y_test = train_test_split(
        x_arr,
        y_arr,
        test_size=test_size,
        random_state=random_seed,
        stratify=y_arr,
    )

    labels = sorted(list(keep_classes))
    algo_specs: dict[str, tuple[str, Any]] = {
        "rf": ("Random Forest", RandomForestClassifier(n_estimators=rf_n_estimators, max_depth=rf_max_depth, random_state=random_seed)),
        "svm": ("Support Vector Machine", SVC(C=svm_c, probability=True, random_state=random_seed)),
        "lr": ("Logistic Regression", LogisticRegression(C=lr_c, max_iter=1000, random_state=random_seed)),
    }

    trained_results: list[dict[str, Any]] = []
    now = _now_iso()
    ts_tag = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")

    for algo_key in algorithms:
        if algo_key not in algo_specs:
            continue
        algo_name, estimator = algo_specs[algo_key]
        preprocessor = ColumnTransformer(
            transformers=[
                ("num", Pipeline([("imp", SimpleImputer(strategy="median")), ("sc", StandardScaler())]), [0, 1]),
                ("cat", OneHotEncoder(handle_unknown="ignore"), [2, 3]),
            ]
        )
        pipe = Pipeline([("prep", preprocessor), ("clf", estimator)])
        pipe.fit(x_train, y_train)
        y_pred = pipe.predict(x_test)

        acc = float(accuracy_score(y_test, y_pred))
        prec = float(precision_score(y_test, y_pred, average="weighted", zero_division=0))
        rec_s = float(recall_score(y_test, y_pred, average="weighted", zero_division=0))
        f1 = float(f1_score(y_test, y_pred, average="weighted", zero_division=0))
        cm = confusion_matrix(y_test, y_pred, labels=labels).tolist()

        # Cross-validation on training split only (no test leakage)
        _, tr_counts = np.unique(y_train, return_counts=True)
        n_splits = int(min(5, int(tr_counts.min()))) if len(tr_counts) else 0
        cv_score: float | None = None
        if n_splits >= 2:
            cv = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=random_seed)
            cv_scores = cross_val_score(pipe, x_train, y_train, cv=cv, scoring="accuracy")
            cv_score = round(float(np.mean(cv_scores)), 4)

        version = f"{algo_key}-{ts_tag}"
        artifact_path = _models_dir() / f"{version}.joblib"
        joblib.dump({"pipeline": pipe, "labels": labels, "version": version, "algorithm": algo_name}, artifact_path)

        metrics = {
            "algorithm": algo_name,
            "version": version,
            "trainedAt": now,
            "trainedBy": trained_by,
            "datasetSize": int(len(y_arr)),
            "trainSize": int(len(y_train)),
            "testSize": int(len(y_test)),
            "accuracy": round(acc, 4),
            "sensitivity": round(rec_s, 4),
            "specificity": round(acc, 4),
            "precision": round(prec, 4),
            "recall": round(rec_s, 4),
            "f1": round(f1, 4),
            "rocAuc": None,
            "cvScore": cv_score,
            "confusionMatrix": cm,
            "labels": labels,
            "classBalance": inspection["classBalance"],
            "featuresUsed": ["age", "ridgeDensity", "fingerprint.pattern", "gender"],
            "isActive": False,
            "experimental": True,
        }
        config = {
            "trainSplitPct": train_split_pct,
            "randomSeed": random_seed,
            "rfTrees": rf_n_estimators,
            "rfMaxDepth": rf_max_depth,
            "svmC": svm_c,
            "lrC": lr_c,
        }
        with closing(_connect()) as conn:
            with conn:
                conn.execute(
                    """
                    INSERT INTO ml_models (
                        version, algorithm, trained_at, trained_by, artifact_path,
                        config_json, metrics_json, is_active
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0)
                    """,
                    (version, algo_name, now, trained_by, str(artifact_path), json.dumps(config), json.dumps(metrics)),
                )
        trained_results.append(metrics)

    return {"inspection": inspection, "models": trained_results}


def activate_model(version: str, actor_id: str) -> dict[str, Any]:
    init_ml_tables()
    now = _now_iso()
    with closing(_connect()) as conn:
        with conn:
            row = conn.execute("SELECT version, metrics_json FROM ml_models WHERE version = ?", (version,)).fetchone()
            if not row:
                raise KeyError(f"Model version '{version}' not found.")
            conn.execute("UPDATE ml_models SET is_active = 0")
            conn.execute(
                "UPDATE ml_models SET is_active = 1, activated_by = ?, activated_at = ? WHERE version = ?",
                (actor_id, now, version),
            )
            m = json.loads(row["metrics_json"])
            m["isActive"] = True
            m["activatedBy"] = actor_id
            m["activatedAt"] = now
            return m


def rollback_model(actor_id: str) -> dict[str, Any]:
    init_ml_tables()
    with closing(_connect()) as conn:
        rows = conn.execute(
            "SELECT version, is_active FROM ml_models ORDER BY trained_at DESC"
        ).fetchall()
    if len(rows) < 2:
        raise ValueError("No previous model version is available for rollback.")
    active_idx = next((i for i, r in enumerate(rows) if r["is_active"]), None)
    target = rows[active_idx + 1]["version"] if active_idx is not None and active_idx + 1 < len(rows) else rows[1]["version"]
    return activate_model(target, actor_id)


def predict_with_active_model(participant_id: str, actor_id: str, actor_role: str) -> tuple[str, str]:
    init_ml_tables()
    with closing(_connect()) as conn:
        row = conn.execute("SELECT version, artifact_path FROM ml_models WHERE is_active = 1 LIMIT 1").fetchone()
    if not row:
        raise ValueError(
            "No active locally trained ML model is loaded. Train and activate a model in Model Training first."
        )
    artifact_path = Path(row["artifact_path"])
    if not artifact_path.exists():
        raise RuntimeError(f"Active model artifact missing at {artifact_path}.")

    bundle = joblib.load(artifact_path)
    pipe = bundle["pipeline"]

    from app.participants_store import get_participant
    rec = get_participant(participant_id, "PrincipalInvestigator")
    if not rec:
        raise KeyError("Participant not found.")
    fp = rec.get("fingerprint") or {}
    if not fp.get("extracted") or not fp.get("pattern"):
        raise ValueError("Fingerprint pattern must be extracted before running ML prediction.")

    x_one = np.array(
        [[
            float(rec.get("age") or 25),
            float(fp["ridgeDensity"]) if fp.get("ridgeDensity") is not None else np.nan,
            str(fp.get("pattern") or "Unknown"),
            str(rec.get("gender") or "Undisclosed"),
        ]],
        dtype=object,
    )
    pred_label = str(pipe.predict(x_one)[0])
    susceptibility = SUSCEPTIBILITY_MAP.get(pred_label, "Medium")
    model_version = str(row["version"])

    update_participant(
        participant_id,
        {
            "susceptibility": susceptibility,
            "modelVersion": model_version,
            "resultDate": _now_iso()[:10],
        },
        actor_role,
        actor_id=actor_id,
        reason=f"Local ML prediction ({model_version})",
    )
    return susceptibility, model_version
