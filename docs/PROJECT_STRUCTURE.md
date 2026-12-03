# Project structure

```
dermalperio-frontend/                (this repo)
├── src/
│   ├── routes/                     # TanStack Router file-based routes
│   │   ├── __root.tsx              # shell, providers, head metadata
│   │   ├── index.tsx               # redirect to /dashboard or /login
│   │   ├── login.tsx
│   │   ├── _app.tsx                # authenticated layout (sidebar + header)
│   │   ├── _app.dashboard.tsx
│   │   ├── _app.participants.index.tsx
│   │   ├── _app.participants.new.tsx
│   │   ├── _app.participants.$id.tsx
│   │   ├── _app.eligibility.tsx
│   │   ├── _app.consent.tsx
│   │   ├── _app.periodontal.tsx
│   │   ├── _app.fingerprint.tsx
│   │   ├── _app.features.tsx
│   │   ├── _app.result.tsx
│   │   ├── _app.review.tsx
│   │   ├── _app.withdrawal.tsx
│   │   ├── _app.analysis.statistics.tsx
│   │   ├── _app.analysis.correlation.tsx
│   │   ├── _app.dataset.tsx
│   │   ├── _app.model.train.tsx
│   │   ├── _app.model.performance.tsx
│   │   ├── _app.reports.tsx
│   │   ├── _app.admin.audit.tsx
│   │   ├── _app.admin.backup.tsx
│   │   ├── _app.admin.users.tsx
│   │   ├── _app.admin.settings.tsx
│   │   ├── _app.admin.security.tsx
│   │   ├── _app.ethics.tsx
│   │   └── _app.help.tsx
│   ├── components/
│   │   ├── app-sidebar.tsx         # role-gated navigation
│   │   ├── app-layout.tsx          # header, breadcrumbs, demo banner
│   │   └── ui-primitives.tsx       # PageHeader, StatCard, ResearchDisclaimer
│   ├── lib/
│   │   ├── protocol.ts             # LOCKED protocol constants
│   │   ├── types.ts                # TypeScript research types
│   │   ├── store.ts                # in-memory DEMO store (replace w/ backend)
│   │   ├── api.ts                  # API client (swap fetches to FastAPI)
│   │   ├── auth.tsx                # client-side auth stub + session timeout
│   │   └── csv.ts                  # export helper
│   └── styles.css                  # design tokens (deep blue + teal + semantics)
└── docs/
    ├── BACKEND_API.md              # endpoint contracts
    ├── DB_SCHEMA.md                # SQLCipher schema (no image columns)
    ├── FINGERPRINT_PIPELINE.md     # local OpenCV preprocessing
    ├── INSTALL_LOCAL.md            # install, firewall, env
    └── PROJECT_STRUCTURE.md        # this file

dermalperio-backend/                 (sibling repo, separate)
├── app/
│   ├── main.py                     # FastAPI app
│   ├── auth.py                     # argon2 password, JWT
│   ├── db.py                       # SQLCipher connection
│   ├── models.py                   # dataclasses / SQLAlchemy
│   ├── fingerprint.py              # in-memory pipeline
│   ├── ml/                         # scikit-learn training + persisted models
│   ├── routes/                     # api routers matching BACKEND_API.md
│   └── audit.py
├── scripts/
│   ├── backup.sh
│   ├── restore.py
│   └── smoke_test.py
└── requirements.txt
```

## Replacing the mock data layer with the real backend

Every function in `src/lib/api.ts` currently reads/writes the in-memory
`store.ts`. To go live:

1. Point requests at the local backend (default `http://127.0.0.1:8000`).
2. Replace each function body with `fetch(...)` calls; keep return types.
3. Remove or archive `src/lib/store.ts`.
4. Add a `.env` with `VITE_API_BASE=http://127.0.0.1:8000` and read via
   `import.meta.env.VITE_API_BASE`.
5. Attach the auth token from `sessionStorage` to every request
   (`Authorization: Bearer ...`).
6. Remove the "Demo data layer" banner in `src/components/app-layout.tsx`.
