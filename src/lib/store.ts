/**
 * Reactive client-side cache hydrated from the authenticated local FastAPI backend.
 * No demo data or hardcoded credentials are seeded here.
 */
import type { AuditLog, BackupEntry, ModelMetrics, Participant } from "./types";

export const IS_DEMO = false;

export interface DashboardSnapshot {
  total: number;
  target: number;
  groups: {
    id: "I" | "II" | "III";
    name?: string;
    target: number;
    assigned?: number;
    percentage?: number;
    completed: number;
    remaining: number;
    progress: number;
  }[];
  overallProgress: number;
  consentCompleted?: number;
  eligibleCount?: number;
  fingerprintCompleted?: number;
  periodontal: { Healthy: number; Gingivitis: number; Periodontitis: number };
  patterns: { Whorl: number; Loop: number; Arch: number; Unclear?: number; Unknown?: number };
  susceptibility: { Low: number; Medium: number; High: number };
  pendingFingerprint: number;
  pendingPeriodontal: number;
}

const EMPTY_DASHBOARD: DashboardSnapshot = {
  total: 0,
  target: 150,
  groups: [
    { id: "I", target: 50, completed: 0, remaining: 50, progress: 0 },
    { id: "II", target: 50, completed: 0, remaining: 50, progress: 0 },
    { id: "III", target: 50, completed: 0, remaining: 50, progress: 0 },
  ],
  overallProgress: 0,
  periodontal: { Healthy: 0, Gingivitis: 0, Periodontitis: 0 },
  patterns: { Whorl: 0, Loop: 0, Arch: 0 },
  susceptibility: { Low: 0, Medium: 0, High: 0 },
  pendingFingerprint: 0,
  pendingPeriodontal: 0,
};

let participants: Participant[] = [];
let dashboard: DashboardSnapshot = EMPTY_DASHBOARD;
let auditRef: AuditLog[] = [];
let backupsRef: BackupEntry[] = [];
let modelMetrics: ModelMetrics[] = [];
let syncError: string | null = null;

const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((l) => l());
}

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export const store = {
  participants: () => participants,
  dashboard: () => dashboard,
  audit: () => auditRef,
  backups: () => backupsRef,
  metrics: () => modelMetrics,
  syncError: () => syncError,
  getParticipant(id: string) {
    return participants.find((p) => p.id === id);
  },
  setParticipants(next: Participant[]) {
    participants = next;
    notify();
  },
  upsertParticipant(rec: Participant) {
    const idx = participants.findIndex((p) => p.id === rec.id);
    if (idx >= 0) {
      const next = participants.slice();
      next[idx] = rec;
      participants = next;
    } else {
      participants = [...participants, rec];
    }
    notify();
  },
  setDashboard(next: DashboardSnapshot) {
    dashboard = next;
    notify();
  },
  setAudit(next: AuditLog[]) {
    auditRef = next;
    notify();
  },
  setBackups(next: BackupEntry[]) {
    backupsRef = next;
    notify();
  },
  setMetrics(next: ModelMetrics[]) {
    modelMetrics = next;
    notify();
  },
  setSyncError(msg: string | null) {
    syncError = msg;
    notify();
  },
  clearAll() {
    participants = [];
    dashboard = EMPTY_DASHBOARD;
    auditRef = [];
    backupsRef = [];
    modelMetrics = [];
    syncError = null;
    notify();
  },
};
