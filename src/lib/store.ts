// In-memory demo store. CLEARLY LABELED as demo data.
// Replace with local Python (FastAPI) backend — see /docs/BACKEND_API.md.
import { PROTOCOL, type StudyGroup, type Pattern, type PeriodontalStatus, type Susceptibility } from "./protocol";
import type { AuditLog, BackupEntry, ModelMetrics, Participant, User } from "./types";

export const IS_DEMO = true;

const users: User[] = [
  { id: "U-001", username: "pi",     fullName: "Dr. P. Iyer",       role: "PrincipalInvestigator", active: true },
  { id: "U-002", username: "res",    fullName: "R. Menon",          role: "Researcher",            active: true },
  { id: "U-003", username: "dentist",fullName: "Dr. S. Kapoor",     role: "Dentist",               active: true },
  { id: "U-004", username: "stats",  fullName: "A. Rao",            role: "Statistician",          active: true },
  { id: "U-005", username: "admin",  fullName: "System Admin",      role: "Administrator",         active: true },
];

const audit: AuditLog[] = [];
const backups: BackupEntry[] = [
  { id: "B-001", date: new Date(Date.now() - 86400000 * 3).toISOString(), fileRef: "backup_2026_07_22.enc", authorizedBy: "U-005", integrityVerified: true, restoreTested: true, notes: "Weekly encrypted backup on offline drive." },
];

function seedParticipants(): Participant[] {
  const out: Participant[] = [];
  const patterns: Pattern[] = ["Whorl", "Loop", "Arch"];
  const perio: PeriodontalStatus[] = ["Healthy", "Gingivitis", "Periodontitis"];
  const groups: StudyGroup[] = ["I", "II", "III"];
  let n = 1;
  // demo: 18 participants — 6 per group, distributed across periodontal statuses
  for (const g of groups) {
    for (let i = 0; i < 6; i++) {
      const status = perio[i % 3];
      const pattern = patterns[(i + (g === "I" ? 0 : g === "II" ? 1 : 2)) % 3];
      const isCase = status !== "Healthy";
      const susc: Susceptibility =
        status === "Periodontitis" ? "High" : status === "Gingivitis" ? "Medium" : "Low";
      const age = 20 + ((n * 3) % 20);
      const id = `PD-${String(n).padStart(3, "0")}`;
      out.push({
        id,
        group: g,
        registrationDate: new Date(Date.now() - n * 3600_000 * 8).toISOString(),
        age,
        gender: n % 2 ? "Female" : "Male",
        institution: PROTOCOL.approvedInstitutions[0],
        category: isCase ? "case" : "control",
        eligibility: {
          ageInRange: true, caseOrControl: isCase ? "case" : "control", writtenConsent: true,
          exclusion: { systemicDisease: false, diabetes: false, hypertension: false, recentPerioTreatment: false, noConsent: false },
          eligible: true,
        },
        consent: {
          obtained: true, date: new Date().toISOString().slice(0,10), documentRef: `IC-${id}`,
          researcherId: "U-002", dataUsageExplained: true, privacyExplained: true, voluntaryConfirmed: true,
        },
        periodontal: {
          status, caseControl: isCase ? 1 : 0, clinicalNotes: "Demo record.",
          examinationDate: new Date().toISOString().slice(0,10), examinerId: "U-003",
          plaqueFindings: status === "Healthy" ? "Minimal" : "Moderate", gingivalCondition: status === "Healthy" ? "Firm" : "Inflamed",
          bleeding: status === "Healthy" ? "None" : status === "Gingivitis" ? "Localized" : "Generalized",
          pocketFindings: status === "Periodontitis" ? "4-6 mm" : "≤ 3 mm", observations: "",
        },
        fingerprint: {
          pattern, ridgeDensity: 12 + (n % 6), minutiaeCount: 45 + (n % 20),
          ridgeFlow: Math.round((0.3 + (n % 5) * 0.1) * 100) / 100,
          ridgeFrequency: Math.round((8 + (n % 3)) * 10) / 10,
          qualityScore: 78 + (n % 15), quality: "Good", extracted: true,
          processingDate: new Date().toISOString(), algorithmVersion: "fp-1.0.0",
          manuallyCorrected: false,
        },
        susceptibility: susc,
        status: "Completed",
        createdBy: "U-002",
        updatedAt: new Date().toISOString(),
      });
      n++;
    }
  }
  return out;
}

let participants: Participant[] = seedParticipants();
let auditRef: AuditLog[] = audit;
let auditReversed: AuditLog[] = auditRef.slice().reverse();
let backupsRef: BackupEntry[] = backups;

const modelMetrics: ModelMetrics[] = [
  { algorithm: "Random Forest", version: "rf-v1", trainedAt: new Date().toISOString(), trainedBy: "U-001",
    datasetSize: 150, trainSize: 120, testSize: 30, accuracy: 0.82, sensitivity: 0.79, specificity: 0.85,
    precision: 0.81, recall: 0.79, f1: 0.80, rocAuc: 0.87, cvScore: 0.80,
    confusionMatrix: [[13, 2], [3, 12]] },
  { algorithm: "Support Vector Machine", version: "svm-v1", trainedAt: new Date().toISOString(), trainedBy: "U-001",
    datasetSize: 150, trainSize: 120, testSize: 30, accuracy: 0.78, sensitivity: 0.75, specificity: 0.81,
    precision: 0.77, recall: 0.75, f1: 0.76, rocAuc: 0.83, cvScore: 0.76,
    confusionMatrix: [[12, 3], [4, 11]] },
  { algorithm: "Logistic Regression", version: "lr-v1", trainedAt: new Date().toISOString(), trainedBy: "U-001",
    datasetSize: 150, trainSize: 120, testSize: 30, accuracy: 0.74, sensitivity: 0.72, specificity: 0.76,
    precision: 0.73, recall: 0.72, f1: 0.72, rocAuc: 0.79, cvScore: 0.73,
    confusionMatrix: [[11, 4], [4, 11]] },
];

// Change listeners
const listeners = new Set<() => void>();
function notify() {
  dashboardCache = null;
  listeners.forEach((l) => l());
}
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

let dashboardCache: unknown = null;
export function getDashboardCache() { return dashboardCache; }
export function setDashboardCache(v: unknown) { dashboardCache = v; }

export const store = {
  users: () => users,
  participants: () => participants,
  audit: () => auditReversed,
  backups: () => backupsRef,
  metrics: () => modelMetrics,
  addParticipant(p: Participant) {
    participants = [...participants, p];
    notify();
  },
  updateParticipant(id: string, patch: Partial<Participant>) {
    const i = participants.findIndex((x) => x.id === id);
    if (i >= 0) {
      const next = participants.slice();
      next[i] = { ...next[i], ...patch, updatedAt: patch.updatedAt ?? new Date().toISOString() };
      participants = next;
      notify();
    }
  },
  getParticipant(id: string) { return participants.find((p) => p.id === id); },
  nextParticipantId() {
    const nums = participants.map((p) => parseInt(p.id.replace("PD-", ""), 10)).filter((n) => !isNaN(n));
    const next = (nums.length ? Math.max(...nums) : 0) + 1;
    return `PD-${String(next).padStart(3, "0")}`;
  },
  log(entry: Omit<AuditLog, "id" | "timestamp">) {
    const rec: AuditLog = { ...entry, id: `A-${String(auditRef.length + 1).padStart(5, "0")}`, timestamp: new Date().toISOString() };
    auditRef = [...auditRef, rec];
    auditReversed = auditRef.slice().reverse();
    notify();
  },
  addBackup(b: BackupEntry) {
    backupsRef = [...backupsRef, b];
    notify();
  },
};

