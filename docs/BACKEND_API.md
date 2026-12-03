# Local Backend API Contract

This frontend targets a **local** Python backend (FastAPI or Flask) running at
`http://127.0.0.1:8000`. No cloud services, no external biometric services,
no external AI.

## Auth
- All endpoints (except `/api/auth/login`) require a session cookie or short-lived JWT issued by the local backend.
- Role-based access control enforced server-side, matching the frontend menu.

## Endpoints

| Method | Path | Roles | Notes |
| ------ | ---- | ----- | ----- |
| POST | `/api/auth/login` | any | `{ username, password }` → `{ user, token }` |
| GET  | `/api/dashboard` | all | Aggregated counters, group progress, distributions |
| GET  | `/api/participants` | all | Query: `?group=&status=&q=` |
| POST | `/api/participants` | Researcher, PI | Creates anonymous record, returns `PD-###` |
| GET  | `/api/participants/{id}` | all | Anonymized record |
| PUT  | `/api/participants/{id}` | Researcher, PI, Dentist | Field-scoped by role |
| POST | `/api/participants/{id}/eligibility` | Researcher, PI | Enforces inclusion/exclusion |
| POST | `/api/participants/{id}/consent` | Researcher, PI | Requires all confirmations |
| POST | `/api/participants/{id}/periodontal-assessment` | Dentist, PI | Dentist-only edits |
| GET  | `/api/scanner/status` | Researcher, PI | `{ connected, deviceName }`. No credentials exposed. |
| POST | `/api/participants/{id}/fingerprint/capture` | Researcher, PI | Drives the local scanner. Raw scan stays in RAM; returns derived research fields only. See `SCANNER_INTEGRATION.md`. |
| POST | `/api/participants/{id}/fingerprint/release` | Researcher, PI | Wipes the in-memory scan buffer; `{ discarded: true }`. |
| POST | `/api/participants/{id}/fingerprint/process` | Researcher, PI | **multipart/form-data**. Image processed in memory. Response contains derived features only. No image is stored. Returns 200 + feature JSON. |
| GET  | `/api/participants/{id}/fingerprint/features` | all | Derived features only |
| POST | `/api/participants/{id}/prediction` | PI, Dentist, Researcher | Returns categorical `Low`/`Medium`/`High` — never raw probabilities |
| POST | `/api/model/train` | PI, Statistician | Body: `{ algorithms, split, seed, features }`. Runs offline. |
| GET  | `/api/model/status` | all | `{ status, version, trainedAt }` |
| GET  | `/api/model/metrics` | all | Accuracy, sensitivity, specificity, precision, recall, F1, ROC-AUC, CV score, confusion matrix |
| GET  | `/api/analysis/summary` | all | Descriptive statistics |
| GET  | `/api/analysis/correlation` | all | Pattern × periodontal cross-tab |
| GET  | `/api/export/csv?dataset=...` | PI, Statistician | Streams CSV; **no images** |
| GET  | `/api/export/report?type=...` | all | PDF stream |
| GET  | `/api/audit-logs` | Admin, PI | Read-only |
| POST | `/api/backup` | Admin, PI | Creates encrypted backup on offline volume |
| GET  | `/api/backup` | Admin, PI | Backup history |

## Fingerprint upload contract (`POST /api/participants/{id}/fingerprint/process`)

- `Content-Type: multipart/form-data`
- Field `file`: PNG/JPG/JPEG/BMP/TIFF, ≤ 8 MB
- Backend MUST:
  1. Load into memory only, never write raw bytes to disk outside a
     tmpfs-mounted scratch directory.
  2. Run preprocessing pipeline (see `FINGERPRINT_PIPELINE.md`).
  3. Extract features. Persist ONLY derived numeric features + pattern.
  4. Delete the temporary buffer immediately (`del img`, `gc.collect()`).
  5. Never log the image bytes.
  6. Never include the image in backups or exports.
- Response `200`:
  ```json
  {
    "pattern": "Loop",
    "ridge_density": 14,
    "minutiae_count": 52,
    "ridge_flow": 0.42,
    "ridge_frequency": 9.3,
    "quality": "Good",
    "quality_score": 84,
    "algorithm_version": "fp-1.0.0",
    "processing_date": "2026-07-25T09:12:03Z",
    "image_stored": false
  }
  ```
- Response `422` on Poor/Invalid quality → user must recapture; failed event is logged, image is discarded.

## Response conventions
- All timestamps ISO-8601 UTC.
- All participant identifiers are anonymized (`PD-###`). Names never appear.
- Errors: `{ error: string, code: string, details?: any }` with appropriate 4xx/5xx.
- Rate limiting: 60 req/min per user (recommend `slowapi` for FastAPI).
