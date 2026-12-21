/**
 * Authenticated Local API Client (FastAPI on 127.0.0.1:8000).
 *
 * SECURITY: raw fingerprint images are NEVER stored, cached, or sent
 * to the browser. All persistence is server-side SQLite with RBAC + CSRF.
 */
import type { Pattern, StudyGroup, Susceptibility } from "./protocol";
import { apiFetch } from "./session";
import { store, type DashboardSnapshot } from "./store";
import type { AuditLog, BackupEntry, ConsentDocumentMeta, FieldAuditEntry, GroupHistoryEntry, ModelMetrics, Participant } from "./types";
import type { CaptureResult } from "./scanner";

async function parseError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { detail?: unknown; error?: unknown };
    if (typeof body.detail === "string" && body.detail.trim()) return body.detail;
    if (typeof body.error === "string" && body.error.trim()) return body.error;
  } catch {
    /* ignore */
  }
  return fallback;
}

export const api = {
  async hydrate(role?: string): Promise<void> {
    try {
      const [pRes, dRes, mRes] = await Promise.all([
        apiFetch("/api/participants", { method: "GET" }),
        apiFetch("/api/dashboard", { method: "GET" }),
        apiFetch("/api/model/metrics", { method: "GET" }),
      ]);
      if (pRes.ok) store.setParticipants((await pRes.json()) as Participant[]);
      if (dRes.ok) store.setDashboard((await dRes.json()) as DashboardSnapshot);
      if (mRes.ok) store.setMetrics((await mRes.json()) as ModelMetrics[]);

      if (role === "Administrator" || role === "PrincipalInvestigator") {
        const [aRes, bRes] = await Promise.all([
          apiFetch("/api/admin/audit-logs", { method: "GET" }),
          apiFetch("/api/admin/backups", { method: "GET" }),
        ]);
        if (aRes.ok) store.setAudit((await aRes.json()) as AuditLog[]);
        if (bRes.ok) store.setBackups((await bRes.json()) as BackupEntry[]);
      }
      store.setSyncError(null);
    } catch {
      store.setSyncError("Unable to reach local backend (http://localhost:8000).");
    }
  },

  clear() {
    store.clearAll();
  },

  dashboard: () => store.dashboard(),
  participants: () => store.participants(),
  participant: (id: string) => store.getParticipant(id),

  async fetchParticipant(id: string): Promise<Participant> {
    const res = await apiFetch(`/api/participants/${encodeURIComponent(id)}`, { method: "GET" });
    if (!res.ok) throw new Error(await parseError(res, "Failed to load participant."));
    const rec = (await res.json()) as Participant;
    store.upsertParticipant(rec);
    return rec;
  },

  async createParticipant(input: {
    group: StudyGroup;
    age: number;
    gender: Participant["gender"];
    institution: string;
    category: "case" | "control";
    createdBy: string;
  }): Promise<Participant> {
    const res = await apiFetch("/api/participants", {
      method: "POST",
      body: JSON.stringify({
        group: input.group,
        age: input.age,
        gender: input.gender,
        institution: input.institution,
        category: input.category,
      }),
    });
    if (!res.ok) throw new Error(await parseError(res, "Failed to register participant."));
    const created = (await res.json()) as Participant;
    store.upsertParticipant(created);
    const dRes = await apiFetch("/api/dashboard", { method: "GET" });
    if (dRes.ok) store.setDashboard((await dRes.json()) as DashboardSnapshot);
    return created;
  },

  async updateParticipant(
    id: string,
    patch: Partial<Participant>,
    actor?: { userId: string; role: any; reason?: string },
  ): Promise<Participant> {
    const payload = actor?.reason ? { ...patch, _reason: actor.reason } : patch;
    const res = await apiFetch(`/api/participants/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(await parseError(res, "Failed to update participant."));
    const updated = (await res.json()) as Participant;
    store.upsertParticipant(updated);
    const dRes = await apiFetch("/api/dashboard", { method: "GET" });
    if (dRes.ok) store.setDashboard((await dRes.json()) as DashboardSnapshot);
    return updated;
  },

  async getParticipantHistory(id: string): Promise<{ groupHistory: GroupHistoryEntry[]; fieldHistory: FieldAuditEntry[] }> {
    const res = await apiFetch(`/api/participants/${id}/history`, { method: "GET" });
    if (!res.ok) throw new Error(await parseError(res, "Failed to load participant history."));
    return (await res.json()) as { groupHistory: GroupHistoryEntry[]; fieldHistory: FieldAuditEntry[] };
  },

  async uploadConsentDocument(
    participantId: string,
    formData: FormData,
  ): Promise<{ document: ConsentDocumentMeta; participant: Participant }> {
    const res = await apiFetch(`/api/participants/${participantId}/consent/document`, {
      method: "POST",
      body: formData,
    }, 30000);
    if (!res.ok) throw new Error(await parseError(res, "Failed to upload consent document."));
    const data = (await res.json()) as { document: ConsentDocumentMeta; participant: Participant };
    store.upsertParticipant(data.participant);
    const dRes = await apiFetch("/api/dashboard", { method: "GET" });
    if (dRes.ok) store.setDashboard((await dRes.json()) as DashboardSnapshot);
    return data;
  },

  async getConsentDocumentMeta(
    participantId: string,
  ): Promise<{ current: ConsentDocumentMeta | null; history: ConsentDocumentMeta[] }> {
    const res = await apiFetch(`/api/participants/${participantId}/consent/document`, { method: "GET" });
    if (!res.ok) throw new Error(await parseError(res, "Failed to load consent document metadata."));
    return (await res.json()) as { current: ConsentDocumentMeta | null; history: ConsentDocumentMeta[] };
  },

  async fetchConsentDocumentBlob(participantId: string, docId?: string): Promise<{ blob: Blob; mimeType: string }> {
    const qs = docId ? `?doc_id=${encodeURIComponent(docId)}` : "";
    const res = await apiFetch(`/api/participants/${participantId}/consent/document/download${qs}`, { method: "GET" }, 20000);
    if (!res.ok) throw new Error(await parseError(res, "Unable to load consent document."));
    const blob = await res.blob();
    return { blob, mimeType: blob.type || "application/octet-stream" };
  },

  async withdrawConsent(
    participantId: string,
    body: { reason: string; retainData: boolean; notes?: string },
  ): Promise<Participant> {
    const res = await apiFetch(`/api/participants/${participantId}/consent/withdraw`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(await parseError(res, "Failed to withdraw consent."));
    const updated = (await res.json()) as Participant;
    store.upsertParticipant(updated);
    const dRes = await apiFetch("/api/dashboard", { method: "GET" });
    if (dRes.ok) store.setDashboard((await dRes.json()) as DashboardSnapshot);
    return updated;
  },

  async saveFingerprintSession(
    participantId: string,
    captures: CaptureResult[],
    _actor?: { userId: string; role: any },
  ): Promise<Participant | null> {
    if (!captures.length) return null;
    const res = await apiFetch(`/api/participants/${participantId}/fingerprint/session/save`, {
      method: "POST",
      body: JSON.stringify({ captures }),
    });
    if (!res.ok) throw new Error(await parseError(res, "Failed to save fingerprint summary."));
    const updated = (await res.json()) as Participant;
    store.upsertParticipant(updated);
    const dRes = await apiFetch("/api/dashboard", { method: "GET" });
    if (dRes.ok) store.setDashboard((await dRes.json()) as DashboardSnapshot);
    return updated;
  },

  async correctFingerprintPattern(
    participantId: string,
    newPattern: Pattern,
    reason: string,
    _actor?: { userId: string; role: any },
  ): Promise<Participant> {
    const res = await apiFetch(`/api/participants/${participantId}/fingerprint/pattern-correction`, {
      method: "POST",
      body: JSON.stringify({ pattern: newPattern, reason }),
    });
    if (!res.ok) throw new Error(await parseError(res, "Failed to record pattern correction."));
    const updated = (await res.json()) as Participant;
    store.upsertParticipant(updated);
    return updated;
  },

  async generatePrediction(participantId: string): Promise<Susceptibility> {
    const res = await apiFetch(`/api/participants/${participantId}/prediction`, { method: "POST" });
    if (!res.ok) throw new Error(await parseError(res, "Failed to generate susceptibility."));
    const data = (await res.json()) as { susceptibility: Susceptibility };
    const pRes = await apiFetch(`/api/participants/${participantId}`, { method: "GET" });
    if (pRes.ok) store.upsertParticipant((await pRes.json()) as Participant);
    const dRes = await apiFetch("/api/dashboard", { method: "GET" });
    if (dRes.ok) store.setDashboard((await dRes.json()) as DashboardSnapshot);
    return data.susceptibility;
  },

  async inspectDataset(): Promise<any> {
    const res = await apiFetch("/api/model/inspect", { method: "GET" });
    if (!res.ok) throw new Error(await parseError(res, "Failed to inspect dataset."));
    return res.json();
  },

  async trainModels(body: {
    algorithms: ("rf" | "svm" | "lr")[];
    trainSplitPct: number;
    randomSeed: number;
    rfTrees?: number;
    rfMaxDepth?: number | null;
    svmC?: number;
    lrC?: number;
  }): Promise<{ inspection: any; models: ModelMetrics[] }> {
    const res = await apiFetch("/api/model/train", {
      method: "POST",
      body: JSON.stringify(body),
    }, 60000);
    if (!res.ok) throw new Error(await parseError(res, "Model training failed."));
    const data = (await res.json()) as { inspection: any; models: ModelMetrics[] };
    const mRes = await apiFetch("/api/model/metrics", { method: "GET" });
    if (mRes.ok) store.setMetrics((await mRes.json()) as ModelMetrics[]);
    return data;
  },

  async activateModel(version: string): Promise<ModelMetrics> {
    const res = await apiFetch(`/api/model/${encodeURIComponent(version)}/activate`, { method: "POST" });
    if (!res.ok) throw new Error(await parseError(res, "Failed to activate model."));
    const activated = (await res.json()) as ModelMetrics;
    const mRes = await apiFetch("/api/model/metrics", { method: "GET" });
    if (mRes.ok) store.setMetrics((await mRes.json()) as ModelMetrics[]);
    return activated;
  },

  async rollbackModel(): Promise<ModelMetrics> {
    const res = await apiFetch("/api/model/rollback", { method: "POST" });
    if (!res.ok) throw new Error(await parseError(res, "Failed to rollback model."));
    const rolled = (await res.json()) as ModelMetrics;
    const mRes = await apiFetch("/api/model/metrics", { method: "GET" });
    if (mRes.ok) store.setMetrics((await mRes.json()) as ModelMetrics[]);
    return rolled;
  },

  audit: () => store.audit(),
  users: () => [],
  metrics: () => store.metrics(),
  backups: () => store.backups(),

  async createBackup(_actor?: { userId: string; role: any }): Promise<BackupEntry> {
    const res = await apiFetch("/api/admin/backups", { method: "POST" });
    if (!res.ok) throw new Error(await parseError(res, "Failed to create backup."));
    const entry = (await res.json()) as BackupEntry;
    store.setBackups([...store.backups(), entry]);
    return entry;
  },
};
