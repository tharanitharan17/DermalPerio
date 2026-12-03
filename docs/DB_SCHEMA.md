# Local Database Schema (SQLite / SQLCipher)

Use **SQLCipher** (encrypted SQLite) on the local research workstation.
Whole-disk encryption is assumed on top of this.

**No table stores fingerprint image bytes, thumbnails, base64, URLs or blobs.**

```sql
-- USERS
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN
    ('PrincipalInvestigator','Researcher','Dentist','Statistician','Administrator')),
  password_hash TEXT NOT NULL,   -- argon2 / bcrypt
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

-- PARTICIPANTS (anonymized only)
CREATE TABLE participants (
  id TEXT PRIMARY KEY,                     -- PD-###
  study_group TEXT NOT NULL CHECK (study_group IN ('I','II','III')),
  registration_date TEXT NOT NULL,
  age INTEGER NOT NULL CHECK (age BETWEEN 18 AND 40),
  gender TEXT,
  institution TEXT NOT NULL,
  category TEXT CHECK (category IN ('case','control')),
  status TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  updated_at TEXT NOT NULL
);

CREATE TABLE eligibility (
  participant_id TEXT PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  age_in_range INTEGER, written_consent INTEGER,
  excl_systemic INTEGER, excl_diabetes INTEGER, excl_hypertension INTEGER,
  excl_recent_perio INTEGER, excl_no_consent INTEGER,
  eligible INTEGER
);

CREATE TABLE consent (
  participant_id TEXT PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  obtained INTEGER NOT NULL, date TEXT NOT NULL,
  document_ref TEXT NOT NULL, researcher_id TEXT REFERENCES users(id),
  data_usage_explained INTEGER, privacy_explained INTEGER, voluntary_confirmed INTEGER
);

CREATE TABLE periodontal_assessment (
  participant_id TEXT PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  status TEXT CHECK (status IN ('Healthy','Gingivitis','Periodontitis')),
  case_control INTEGER CHECK (case_control IN (0,1)),
  clinical_notes TEXT,
  examination_date TEXT,
  examiner_id TEXT REFERENCES users(id),
  plaque_findings TEXT, gingival_condition TEXT, bleeding TEXT,
  pocket_findings TEXT, observations TEXT
);

CREATE TABLE fingerprint_features (
  participant_id TEXT PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  pattern TEXT CHECK (pattern IN ('Whorl','Loop','Arch','Unclear')),
  ridge_density REAL, minutiae_count INTEGER,
  ridge_flow REAL, ridge_frequency REAL,
  quality_score REAL, quality TEXT CHECK (quality IN ('Good','Acceptable','Poor','Invalid')),
  extracted INTEGER, processing_date TEXT,
  algorithm_version TEXT,
  manually_corrected INTEGER DEFAULT 0,
  correction_reason TEXT
  -- NO image, NO blob, NO thumbnail.
);

CREATE TABLE predictions (
  participant_id TEXT PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  susceptibility TEXT CHECK (susceptibility IN ('Low','Medium','High')),
  model_version TEXT NOT NULL,
  generated_at TEXT NOT NULL
);

CREATE TABLE withdrawals (
  participant_id TEXT PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  date TEXT NOT NULL, reason TEXT NOT NULL,
  retain_data INTEGER, authorized_by TEXT REFERENCES users(id), notes TEXT
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  participant_id TEXT,
  record_type TEXT,
  previous_value TEXT,
  new_value TEXT,
  reason TEXT,
  status TEXT
);

CREATE TABLE model_metrics (
  version TEXT PRIMARY KEY,
  algorithm TEXT NOT NULL, trained_at TEXT NOT NULL, trained_by TEXT REFERENCES users(id),
  dataset_size INTEGER, train_size INTEGER, test_size INTEGER,
  accuracy REAL, sensitivity REAL, specificity REAL, precision_ REAL, recall REAL,
  f1 REAL, roc_auc REAL, cv_score REAL,
  confusion_matrix TEXT  -- JSON
);

CREATE TABLE backups (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  file_ref TEXT NOT NULL,           -- offline encrypted volume filename
  authorized_by TEXT REFERENCES users(id),
  integrity_verified INTEGER, restore_tested INTEGER, notes TEXT
);
```

Indexes:
```sql
CREATE INDEX idx_participants_group ON participants(study_group);
CREATE INDEX idx_participants_status ON participants(status);
CREATE INDEX idx_audit_ts ON audit_logs(timestamp);
```
