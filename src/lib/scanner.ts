/**
 * Local fingerprint scanner client.
 *
 * NO-PERSISTENCE DESIGN
 * ---------------------
 * The browser NEVER receives, holds, or persists a raw fingerprint image.
 * The local Python backend (http://127.0.0.1:8000) drives the scanner SDK,
 * keeps the raw scan in a memory buffer for the minimum time required to run
 * quality assessment + dermatoglyphic classification, then releases the buffer
 * and reports `imageDiscarded: true`.
 *
 * Consequences enforced by this module:
 *  - no File/Blob/ObjectURL/base64 of a fingerprint ever enters the frontend;
 *  - nothing is written to localStorage, sessionStorage, IndexedDB or cookies;
 *  - no third-party/cloud endpoint is contacted — the base URL is loopback only;
 *  - no scanner credentials or API keys live in frontend code; the backend owns
 *    all device/SDK configuration.
 *
 * See /docs/SCANNER_INTEGRATION.md for the backend adapter contract.
 */
import type { Pattern } from "./protocol";
import { apiFetch, getBackendBase } from "./session";

/** Loopback only. Never point this at a remote host. */
export const LOCAL_BACKEND = getBackendBase();

export type Hand = "Right" | "Left";
export type FingerName = "Thumb" | "Index" | "Middle" | "Ring" | "Little";

export const FINGERS: FingerName[] = ["Thumb", "Index", "Middle", "Ring", "Little"];
export const HANDS: Hand[] = ["Left", "Right"];

export interface FingerSlot { hand: Hand; finger: FingerName }
export const CAPTURE_ORDER: FingerSlot[] = HANDS.flatMap((hand) =>
  FINGERS.map((finger) => ({ hand, finger })),
);
export const slotKey = (s: FingerSlot) => `${s.hand}-${s.finger}`;
export const slotLabel = (s: FingerSlot) => `${s.hand} ${s.finger}`;

export type ScannerState = "connected" | "disconnected" | "backend-unavailable";

export interface ScannerStatus {
  state: ScannerState;
  deviceName?: string;
  /** true only when the backend reports a demo/simulated adapter. */
  simulated?: boolean;
}

/** Non-image research result returned by the local backend. */
export interface CaptureResult {
  hand: Hand;
  finger: FingerName;
  imageWidth?: number;
  imageHeight?: number;
  imageDpi?: number;
  compressionFormat?: string;
  qualityScore: number;              // 0-100
  quality: "Good" | "Acceptable" | "Poor" | "Invalid";
  qualitySource?: string;
  pattern: Pattern;
  patternSubtype?: string | null;
  patternExperimental?: boolean;
  /** null when the classifier does not provide a valid confidence value. */
  confidence: number | null;         // 0-1
  ridgeDensity: number;
  minutiaeCount: number;
  ridgeFlow: number;
  ridgeFrequency: number;
  featureExtractionStatus?: string;
  analysisStatus?: string;
  processingDate: string;
  algorithmVersion: string;
  /** Backend-asserted: raw image buffer released. Never assumed by the UI. */
  imageDiscarded: boolean;
}

export type CaptureError =
  | { code: "scanner-disconnected"; message: string }
  | { code: "poor-quality"; message: string }
  | { code: "processing-failed"; message: string }
  | { code: "backend-unavailable"; message: string };

export const ERROR_TEXT: Record<CaptureError["code"], string> = {
  "scanner-disconnected": "Fingerprint scanner is not connected.",
  "poor-quality": "Fingerprint quality is insufficient. Please reposition the finger and scan again.",
  "processing-failed": "Fingerprint could not be processed. No scan should be saved.",
  "backend-unavailable": "Local fingerprint processing service is unavailable.",
};

export class ScanFailure extends Error {
  code: CaptureError["code"];
  detail?: string;
  constructor(code: CaptureError["code"], detail?: string) {
    super(detail || ERROR_TEXT[code]);
    this.code = code;
    this.detail = detail;
  }
}

/**
 * DEMO ADAPTER (isolated opt-in only via VITE_SCANNER_DEMO=true).
 * Never enabled by default and never triggered silently on hardware failure.
 */
const DEMO = import.meta.env.VITE_SCANNER_DEMO === "true";

function demoResult(slot: FingerSlot, attempt: number): CaptureResult {
  const seed = (slotKey(slot).length * 7 + attempt * 13 + Date.now() % 97) % 100;
  const patterns: Pattern[] = ["Whorl", "Loop", "Arch"];
  const qualityScore = attempt > 0 ? 74 + (seed % 22) : 52 + (seed % 45);
  if (qualityScore < 60) throw new ScanFailure("poor-quality");
  return {
    hand: slot.hand,
    finger: slot.finger,
    qualityScore,
    quality: qualityScore >= 75 ? "Good" : "Acceptable",
    pattern: patterns[seed % 3],
    confidence: Math.round((0.72 + (seed % 25) / 100) * 100) / 100,
    ridgeDensity: 10 + (seed % 8),
    minutiaeCount: 40 + (seed % 30),
    ridgeFlow: Math.round(((seed % 100) / 100) * 100) / 100,
    ridgeFrequency: Math.round((8 + (seed % 5)) * 10) / 10,
    processingDate: new Date().toISOString(),
    algorithmVersion: "fp-1.0.0",
    // The demo adapter holds no buffer at all; nothing can outlive the call.
    imageDiscarded: true,
  };
}

async function localFetch(path: string, init?: RequestInit, timeoutMs = 8000) {
  return apiFetch(path, init, timeoutMs);
}

async function readErrorDetail(res: Response): Promise<string | undefined> {
  try {
    const body = (await res.json()) as { detail?: unknown; error?: unknown };
    if (typeof body.detail === "string" && body.detail.trim()) return body.detail;
    if (typeof body.error === "string" && body.error.trim()) return body.error;
  } catch {
    /* ignore non-JSON error body */
  }
  return undefined;
}

/** GET /api/scanner/status — device presence, never credentials. */
export async function getScannerStatus(): Promise<ScannerStatus> {
  try {
    const res = await localFetch("/api/scanner/status", undefined, 5000);
    if (!res.ok) return { state: "backend-unavailable" };
    const body = (await res.json()) as { connected: boolean; deviceName?: string };
    return { state: body.connected ? "connected" : "disconnected", deviceName: body.deviceName };
  } catch {
    if (DEMO) return { state: "connected", deviceName: "Simulated scanner (demo)", simulated: true };
    return { state: "backend-unavailable" };
  }
}

/**
 * POST /api/participants/{id}/fingerprint/capture
 * The backend triggers the scan, processes it in memory and returns only the
 * research fields below. The raw image never crosses this boundary.
 */
export async function captureFinger(
  participantId: string,
  slot: FingerSlot,
  attempt = 0,
): Promise<CaptureResult> {
  try {
    const res = await localFetch(
      `/api/participants/${participantId}/fingerprint/capture`,
      {
        method: "POST",
        body: JSON.stringify({ hand: slot.hand, finger: slot.finger }),
      },
      25000,
    );
    if (res.status === 409) throw new ScanFailure("scanner-disconnected", await readErrorDetail(res));
    if (res.status === 422) throw new ScanFailure("poor-quality", await readErrorDetail(res));
    if (res.status === 503) throw new ScanFailure("backend-unavailable", await readErrorDetail(res));
    if (!res.ok) throw new ScanFailure("processing-failed", await readErrorDetail(res));
    return (await res.json()) as CaptureResult;
  } catch (e) {
    if (e instanceof ScanFailure) throw e;
    if (DEMO) {
      await new Promise((r) => setTimeout(r, 900));
      return demoResult(slot, attempt);
    }
    throw new ScanFailure("backend-unavailable");
  }
}

export interface FingerSessionRecord {
  participantId: string;
  fingerKey: string;
  hand: Hand;
  finger: FingerName;
  status: "Pending" | "Scanning" | "Analyzed" | "Failed";
  captureTimestamp: string | null;
  scannerStatus: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  imageDpi: number | null;
  compressionFormat: string | null;
  qualityScore: number | null;
  quality: "Good" | "Acceptable" | "Poor" | "Invalid" | null;
  qualitySource: string | null;
  pattern: Pattern | null;
  patternSubtype?: string | null;
  patternExperimental: boolean;
  confidence: number | null;
  ridgeDensity: number | null;
  minutiaeCount: number | null;
  ridgeFlow: number | null;
  ridgeFrequency: number | null;
  featureExtractionStatus: string | null;
  analysisStatus: string | null;
  errorMessage: string | null;
  algorithmVersion: string | null;
  imageDiscarded: boolean;
}

export interface ParticipantFingerSession {
  participantId: string;
  totalRequired: number;
  completedCount: number;
  pendingCount: number;
  failedCount: number;
  progressPercent: number;
  collectionCompleted: boolean;
  fingers: FingerSessionRecord[];
}

export async function getParticipantFingerSession(participantId: string): Promise<ParticipantFingerSession | null> {
  try {
    const res = await localFetch(`/api/participants/${participantId}/fingerprint/session`, undefined, 5000);
    if (!res.ok) return null;
    return (await res.json()) as ParticipantFingerSession;
  } catch {
    return null;
  }
}

/**
 * POST /api/participants/{id}/fingerprint/release
 * Explicit buffer release after the researcher confirms the classification.
 * Returns true only when the backend confirms the discard.
 */
export async function releaseCaptureBuffer(participantId: string, slot: FingerSlot): Promise<boolean> {
  try {
    const res = await localFetch(`/api/participants/${participantId}/fingerprint/release`, {
      method: "POST",
      body: JSON.stringify({ hand: slot.hand, finger: slot.finger }),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { discarded: boolean };
    return body.discarded === true;
  } catch {
    // Demo adapter never allocated a buffer, so the discard is trivially complete.
    return DEMO;
  }
}
