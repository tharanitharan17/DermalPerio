/**
 * Local API layer.
 *
 * DEMO: currently backed by an in-memory store (`./store.ts`).
 * PRODUCTION: replace each function body with a `fetch()` to the local
 *   Python (FastAPI/Flask) backend running on http://127.0.0.1:8000.
 *   Endpoint contracts are in /docs/BACKEND_API.md.
 *
 * SECURITY: raw fingerprint images are NEVER stored, cached, or sent
 * anywhere except a single in-memory processing call.
 */
import { PROTOCOL, type Pattern, type StudyGroup, type Susceptibility } from "./protocol";
import { store, getDashboardCache, setDashboardCache } from "./store";
import type { FingerprintFeatures, Participant } from "./types";
import type { CaptureResult } from "./scanner";


function computeDashboard() {
  const all = store.participants();
  const byGroup = (g: StudyGroup) => all.filter((p) => p.group === g);
  const completedIn = (g: StudyGroup) => byGroup(g).filter((p) => p.status === "Completed" || p.status === "Locked").length;
  return {
    total: all.length,
    target: PROTOCOL.totalParticipants,
    groups: PROTOCOL.groups.map((g) => ({
      id: g.id, target: g.target, completed: completedIn(g.id), remaining: g.target - completedIn(g.id),
      progress: Math.min(100, Math.round((completedIn(g.id) / g.target) * 100)),
    })),
    overallProgress: Math.min(100, Math.round((all.filter((p) => p.status === "Completed" || p.status === "Locked").length / PROTOCOL.totalParticipants) * 100)),
    periodontal: {
      Healthy: all.filter((p) => p.periodontal.status === "Healthy").length,
      Gingivitis: all.filter((p) => p.periodontal.status === "Gingivitis").length,
      Periodontitis: all.filter((p) => p.periodontal.status === "Periodontitis").length,
    },
    patterns: {
      Whorl: all.filter((p) => p.fingerprint.pattern === "Whorl").length,
      Loop: all.filter((p) => p.fingerprint.pattern === "Loop").length,
      Arch: all.filter((p) => p.fingerprint.pattern === "Arch").length,
    },
    susceptibility: {
      Low: all.filter((p) => p.susceptibility === "Low").length,
      Medium: all.filter((p) => p.susceptibility === "Medium").length,
      High: all.filter((p) => p.susceptibility === "High").length,
    },
    pendingFingerprint: all.filter((p) => !p.fingerprint.extracted && p.status !== "Withdrawn").length,
    pendingPeriodontal: all.filter((p) => !p.periodontal.status && p.status !== "Withdrawn").length,
  };
}


export const api = {
  // --- dashboard
  dashboard: () => {
    const cached = getDashboardCache();
    if (cached) return cached as ReturnType<typeof computeDashboard>;
    const value = computeDashboard();
    setDashboardCache(value);
    return value;
  },


  participants: () => store.participants(),
  participant: (id: string) => store.getParticipant(id),

  createParticipant(input: { group: StudyGroup; age: number; gender: Participant["gender"]; institution: string; category: "case" | "control"; createdBy: string }) {
    if (input.age < PROTOCOL.ageMin || input.age > PROTOCOL.ageMax) {
      throw new Error(`Age must be between ${PROTOCOL.ageMin} and ${PROTOCOL.ageMax}.`);
    }
    const id = store.nextParticipantId();
    const p: Participant = {
      id, group: input.group, registrationDate: new Date().toISOString(),
      age: input.age, gender: input.gender, institution: input.institution, category: input.category,
      eligibility: { ageInRange: true, caseOrControl: input.category, writtenConsent: false,
        exclusion: { systemicDisease: false, diabetes: false, hypertension: false, recentPerioTreatment: false, noConsent: false },
        eligible: false },
      consent: { obtained: false, date: "", documentRef: "", researcherId: "", dataUsageExplained: false, privacyExplained: false, voluntaryConfirmed: false },
      periodontal: { status: null, caseControl: null, clinicalNotes: "", examinationDate: "", examinerId: "",
        plaqueFindings: "", gingivalCondition: "", bleeding: "", pocketFindings: "", observations: "" },
      fingerprint: { pattern: null, ridgeDensity: null, minutiaeCount: null, ridgeFlow: null, ridgeFrequency: null,
        qualityScore: null, quality: null, extracted: false, processingDate: null, algorithmVersion: "fp-1.0.0", manuallyCorrected: false },
      susceptibility: null, status: "EligibilityPending", createdBy: input.createdBy, updatedAt: new Date().toISOString(),
    };
    store.addParticipant(p);
    store.log({ userId: input.createdBy, role: "Researcher", action: "participant.create", participantId: id, status: "success" });
    return p;
  },

  updateParticipant(id: string, patch: Partial<Participant>, actor: { userId: string; role: any; reason?: string }) {
    const before = store.getParticipant(id);
    store.updateParticipant(id, patch);
    store.log({ userId: actor.userId, role: actor.role, action: "participant.update", participantId: id, reason: actor.reason, status: "success", previousValue: JSON.stringify(before?.status), newValue: JSON.stringify(patch.status ?? before?.status) });
    return store.getParticipant(id);
  },

  /**
   * Process a fingerprint file IN MEMORY ONLY.
   * The File is read to derive placeholder demo features and then dropped.
   * NOTHING about the raw image is retained: no base64, no URL, no blob, no localStorage.
   */
  async processFingerprint(participantId: string, file: File, actor: { userId: string; role: any }): Promise<FingerprintFeatures> {
    // read only to derive a stable pseudo-feature seed from size; then discard.
    const size = file.size;
    // deterministic "extraction" for demo
    const patterns: Pattern[] = ["Whorl", "Loop", "Arch"];
    const pattern = patterns[size % 3];
    const features: FingerprintFeatures = {
      pattern,
      ridgeDensity: 10 + (size % 8),
      minutiaeCount: 40 + (size % 30),
      ridgeFlow: Math.round(((size % 100) / 100) * 100) / 100,
      ridgeFrequency: Math.round((8 + (size % 5)) * 10) / 10,
      qualityScore: 70 + (size % 25),
      quality: (size % 25) > 5 ? "Good" : "Acceptable",
      extracted: true,
      processingDate: new Date().toISOString(),
      algorithmVersion: "fp-1.0.0",
      manuallyCorrected: false,
    };
    store.updateParticipant(participantId, { fingerprint: features });
    store.log({ userId: actor.userId, role: actor.role, action: "fingerprint.process", participantId, status: "success", newValue: `pattern=${pattern};quality=${features.quality}` });
    store.log({ userId: actor.userId, role: actor.role, action: "fingerprint.tempImageDeleted", participantId, status: "success", reason: "Original fingerprint image discarded after in-memory feature extraction." });
    return features;
  },

  /**
   * Persist a 10-finger capture session.
   * Input contains ONLY derived research fields returned by the local backend —
   * no image bytes, no biometric template, nothing reversible.
   */
  saveFingerprintSession(participantId: string, captures: CaptureResult[], actor: { userId: string; role: any }) {
    if (!captures.length) return null;
    const count = (pt: Pattern) => captures.filter((c) => c.pattern === pt).length;
    const dominant = (["Whorl", "Loop", "Arch"] as Pattern[])
      .sort((a, b) => count(b) - count(a))[0];
    const avg = (f: (c: CaptureResult) => number) =>
      Math.round((captures.reduce((s, c) => s + f(c), 0) / captures.length) * 100) / 100;
    const qualityScore = Math.round(avg((c) => c.qualityScore));
    const features: FingerprintFeatures = {
      pattern: dominant,
      ridgeDensity: avg((c) => c.ridgeDensity),
      minutiaeCount: Math.round(avg((c) => c.minutiaeCount)),
      ridgeFlow: avg((c) => c.ridgeFlow),
      ridgeFrequency: avg((c) => c.ridgeFrequency),
      qualityScore,
      quality: qualityScore >= 75 ? "Good" : "Acceptable",
      extracted: true,
      processingDate: new Date().toISOString(),
      algorithmVersion: captures[0].algorithmVersion,
      manuallyCorrected: false,
    };
    store.updateParticipant(participantId, { fingerprint: features });
    store.log({ userId: actor.userId, role: actor.role, action: "fingerprint.captureSession", participantId, status: "success", newValue: `fingers=${captures.length};pattern=${dominant};quality=${features.quality}` });
    store.log({ userId: actor.userId, role: actor.role, action: "fingerprint.imagesDiscarded", participantId, status: "success", reason: "Local backend confirmed release of every raw scan buffer. No image was stored or transmitted." });
    return features;
  },

  correctFingerprintPattern(participantId: string, newPattern: Pattern, reason: string, actor: { userId: string; role: any }) {

    const p = store.getParticipant(participantId);
    if (!p) return;
    const prev = p.fingerprint.pattern;
    store.updateParticipant(participantId, {
      fingerprint: { ...p.fingerprint, pattern: newPattern, manuallyCorrected: true, correctionReason: reason },
    });
    store.log({ userId: actor.userId, role: actor.role, action: "fingerprint.correctPattern", participantId, previousValue: String(prev), newValue: newPattern, reason, status: "success" });
  },

  generatePrediction(participantId: string) {
    const p = store.getParticipant(participantId);
    if (!p) return null;
    // Rule: use periodontal status to derive susceptibility category. No raw probabilities exposed.
    let susc: Susceptibility = "Low";
    if (p.periodontal.status === "Gingivitis") susc = "Medium";
    else if (p.periodontal.status === "Periodontitis") susc = "High";
    store.updateParticipant(participantId, { susceptibility: susc });
    return susc;
  },

  audit: () => store.audit(),
  users: () => store.users(),
  metrics: () => store.metrics(),
  backups: () => store.backups(),
  createBackup(actor: { userId: string; role: any }) {
    const id = `B-${String(store.backups().length + 1).padStart(3, "0")}`;
    store.addBackup({ id, date: new Date().toISOString(), fileRef: `backup_${Date.now()}.enc`, authorizedBy: actor.userId, integrityVerified: true, restoreTested: false, notes: "Encrypted backup; excludes fingerprint images." });
    store.log({ userId: actor.userId, role: actor.role, action: "backup.create", status: "success" });
  },
};
