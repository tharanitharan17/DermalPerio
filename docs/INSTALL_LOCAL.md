# Local Installation & Running

The application is designed for **local institutional use only**. Do not
expose to the public internet.

## Prerequisites
- Approved research workstation with full-disk encryption (LUKS / FileVault / BitLocker)
- Firewall permitting only 127.0.0.1 traffic to ports 8080 & 8000
- Node.js 20+ and Bun 1.0+
- Python 3.11+

## Frontend (this repo)

```bash
bun install
bun run dev              # http://localhost:8080
```

For production build:
```bash
bun run build
bun run preview
```

## Backend (FastAPI, in a sibling repo `dermalperio-backend/`)

```bash
python -m venv .venv && source .venv/bin/activate
pip install fastapi uvicorn python-multipart opencv-python-headless scikit-image \
            numpy scikit-learn passlib[argon2] pysqlcipher3 slowapi
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Environment (`.env`, **never committed**):
```
DERMALPERIO_DB_PATH=/opt/dermalperio/db/research.db
DERMALPERIO_DB_KEY=change-me-strong-passphrase
DERMALPERIO_JWT_SECRET=change-me-64-char-hex
DERMALPERIO_ALLOWED_ORIGINS=http://127.0.0.1:8080
```

## Wiring the frontend to the backend

Replace the body of every function in `src/lib/api.ts` with a real `fetch()`
call to `http://127.0.0.1:8000`. Preserve the return types.

## Firewall example (Linux, `ufw`)
```
ufw default deny incoming
ufw default deny outgoing
ufw allow out on lo
ufw allow in on lo
ufw enable
```

## Backup
- Nightly `scripts/backup.sh` writes an encrypted archive to an offline
  volume mounted on demand.
- Fingerprint images are **never** part of any backup.

## Uninstall / data destruction
- `scripts/wipe.sh` unmounts and shreds the encrypted SQLite volume.
- The application never wrote raw fingerprint images to disk.
