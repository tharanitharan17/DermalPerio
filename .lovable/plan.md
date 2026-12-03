This is a large research application. I'll build a complete **frontend** in TanStack Start with a clearly-labeled mock data layer, structured for a local Python (FastAPI) backend to slot in later. No cloud services, no Lovable Cloud.

## Scope of this build

**Design system**
- Deep blue primary, teal secondary, light grey surfaces, semantic success/warning/danger tokens (green/amber/red for Low/Medium/High susceptibility)
- Sidebar layout + top header, breadcrumb, professional institutional feel
- All colors as semantic tokens in `src/styles.css`

**Data layer (mock, clearly labeled)**
- `src/lib/api/*` — typed API client with the exact endpoints from section 26, backed by in-memory demo data
- Banner across app: "DEMO DATA — replace `src/lib/api` with local Python backend"
- TypeScript interfaces mirror the DB schema

**Auth & roles (client-side stub)**
- Login screen, role picker for demo, role-gated routes and menus for: Principal Investigator, Researcher, Dentist, Statistician, Administrator
- Session timeout + logout

**Pages (all 25 from section 34)**
1. Login
2. Dashboard (cards + charts via recharts)
3. Participant list (search, filter, status chips)
4. Register participant (anonymous PD-### ID auto-gen)
5. Eligibility screening (inclusion + exclusion, blocks on ineligible)
6. Informed consent
7. Periodontal assessment (dentist-only)
8. Fingerprint processing (upload/capture stub, in-memory only, image cleared after "extraction")
9. Extracted features (Whorl/Loop/Arch + numeric features, manual correction w/ audit reason)
10. Participant result (Low/Medium/High card, disclaimer)
11. Record review + lock
12. Statistical analysis
13. Correlation analysis (pattern × periodontal status cross-tab)
14. Dataset management
15. Model training (offline, config panel, validation gates)
16. Model performance (accuracy/sens/spec/precision/recall/F1, confusion matrix, ROC)
17. Reports & exports (CSV, SPSS-style CSV, printable PDF via window.print)
18. Withdrawal management
19. Audit logs (read-only)
20. Backup & recovery
21. User & role management
22. System settings (configurable institution list, group targets)
23. Security monitoring
24. Ethics & privacy
25. Help & user guide

**Fingerprint privacy enforcement (frontend)**
- Image held only in a `useRef` object URL, revoked immediately after "process"
- Never written to localStorage, IndexedDB, state persisted, or API payload after extraction
- Explicit confirmation UI: "Original fingerprint image has not been stored"

**Global constants (locked to protocol)**
- TOTAL = 150, GROUPS = 3 × 50, AGE_MIN=18, AGE_MAX=40
- Group cap enforcement on completion

**Deliverable docs** (in `/docs/` folder)
- `BACKEND_API.md` — full endpoint contracts + request/response TS interfaces
- `DB_SCHEMA.md` — SQLite schema, no image columns
- `FINGERPRINT_PIPELINE.md` — Python OpenCV preprocessing steps
- `INSTALL_LOCAL.md` — run instructions, firewall, env
- `PROJECT_STRUCTURE.md`

## Explicit non-goals (not in this build)
- No real Python backend code (spec only; app runs on TanStack Start dev server)
- No real ML training (dashboard shows demo metrics + gated training UI)
- No real biometric sensor integration (upload + "capture" stub)
- No actual encrypted SQLite (docs describe it; frontend uses in-memory mock)
- No real authentication backend (client stub; docs show how to wire local auth)

## Approach
Given size, I'll build in one pass: design system → layout/routing/roles → all pages with functional forms and mock data → docs. Reports print via browser print; CSV via Blob download. I will NOT wire Lovable Cloud (explicitly forbidden by requirements).

## Confirm before I start
Sound good? Or would you like me to prioritize a subset first (e.g. workflow pages 1–11 + dashboard, and stub the rest)?