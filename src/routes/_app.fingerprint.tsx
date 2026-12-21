/**
 * 10-Finger Participant Collection & Automatic Analysis Workflow.
 *
 * NO-PERSISTENCE DESIGN:
 * This screen never receives, holds, or stores a raw fingerprint image, ISO
 * record, WSQ payload, or biometric template. All capture and ISO/WSQ decoding
 * run locally in RAM on the Python backend; only derived research metrics and
 * status metadata persist in local SQLite.
 */
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader, ResearchDisclaimer, StatCard } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";
import {
  CAPTURE_ORDER, ERROR_TEXT, FINGERS, HANDS, ScanFailure, captureFinger,
  getParticipantFingerSession, getScannerStatus, slotKey, slotLabel,
  type CaptureError, type CaptureResult, type FingerSessionRecord, type FingerSlot,
  type ParticipantFingerSession, type ScannerStatus,
} from "@/lib/scanner";
import {
  AlertTriangle, CheckCircle2, Fingerprint as FingerprintIcon, Loader2, Pause, Play, RotateCcw, ShieldCheck,
} from "lucide-react";

export const Route = createFileRoute("/_app/fingerprint")({
  component: Fingerprint,
  validateSearch: (s: Record<string, unknown>) => ({ id: (s.id as string) || "" }),
  head: () => ({ meta: [
    { title: "10-Finger collection — DermalPerio" },
    { name: "description", content: "Guided 10-finger dermatoglyphic capture and automatic ISO/WSQ analysis; raw images are never stored." },
    { property: "og:title", content: "10-Finger collection — DermalPerio" },
    { property: "og:description", content: "Guided 10-finger dermatoglyphic capture and automatic ISO/WSQ analysis; raw images are never stored." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
});

function buildEmptySession(participantId: string): ParticipantFingerSession {
  return {
    participantId,
    totalRequired: 10,
    completedCount: 0,
    pendingCount: 10,
    failedCount: 0,
    progressPercent: 0,
    collectionCompleted: false,
    fingers: CAPTURE_ORDER.map((s) => ({
      participantId,
      fingerKey: slotKey(s),
      hand: s.hand,
      finger: s.finger,
      status: "Pending",
      captureTimestamp: null,
      scannerStatus: null,
      imageWidth: null,
      imageHeight: null,
      imageDpi: null,
      compressionFormat: null,
      qualityScore: null,
      quality: null,
      qualitySource: null,
      pattern: null,
      patternSubtype: null,
      patternExperimental: true,
      confidence: null,
      ridgeDensity: null,
      minutiaeCount: null,
      ridgeFlow: null,
      ridgeFrequency: null,
      featureExtractionStatus: "Pending",
      analysisStatus: "Pending",
      errorMessage: null,
      algorithmVersion: null,
      imageDiscarded: true,
    })),
  };
}

function toCaptureResult(r: FingerSessionRecord): CaptureResult | null {
  if (r.status !== "Analyzed" || !r.pattern || r.qualityScore == null || !r.quality) return null;
  return {
    hand: r.hand,
    finger: r.finger,
    imageWidth: r.imageWidth ?? undefined,
    imageHeight: r.imageHeight ?? undefined,
    imageDpi: r.imageDpi ?? undefined,
    compressionFormat: r.compressionFormat ?? undefined,
    qualityScore: r.qualityScore,
    quality: r.quality,
    qualitySource: r.qualitySource ?? undefined,
    pattern: r.pattern,
    patternSubtype: r.patternSubtype ?? null,
    patternExperimental: r.patternExperimental,
    confidence: r.confidence,
    ridgeDensity: r.ridgeDensity ?? 0,
    minutiaeCount: r.minutiaeCount ?? 0,
    ridgeFlow: r.ridgeFlow ?? 0,
    ridgeFrequency: r.ridgeFrequency ?? 0,
    featureExtractionStatus: r.featureExtractionStatus ?? undefined,
    analysisStatus: r.analysisStatus ?? undefined,
    processingDate: r.captureTimestamp ?? new Date().toISOString(),
    algorithmVersion: r.algorithmVersion ?? "fm220-iso-1.2.0",
    imageDiscarded: r.imageDiscarded,
  };
}

function firstIncompleteKey(session: ParticipantFingerSession): string {
  const next = session.fingers.find((f) => f.status !== "Analyzed");
  return next ? next.fingerKey : session.fingers[0].fingerKey;
}

function Fingerprint() {
  const { id: initial } = Route.useSearch();
  const nav = useNavigate();
  const { user, hasRole } = useAuth();
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const [id, setId] = useState(initial);
  const p = useMemo(() => rows.find((r) => r.id === id) ?? null, [rows, id]);

  const authorized = hasRole("Researcher", "PrincipalInvestigator");
  const consentOk = !!p && p.consent.obtained && p.status !== "Ineligible" && p.status !== "Withdrawn";

  const [scanner, setScanner] = useState<ScannerStatus>({ state: "backend-unavailable" });
  const [session, setSession] = useState<ParticipantFingerSession | null>(null);
  const [activeKey, setActiveKey] = useState<string>(slotKey(CAPTURE_ORDER[0]));
  const [scanningKey, setScanningKey] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<CaptureError["code"] | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  const refreshScanner = useCallback(async () => {
    setScanner(await getScannerStatus());
  }, []);

  const loadSession = useCallback(async (participantId: string, jumpToIncomplete = true) => {
    const remote = await getParticipantFingerSession(participantId);
    const nextSession = remote ?? buildEmptySession(participantId);
    setSession(nextSession);
    if (jumpToIncomplete) {
      setActiveKey(firstIncompleteKey(nextSession));
    }
    return nextSession;
  }, []);

  useEffect(() => { void refreshScanner(); }, [refreshScanner]);

  useEffect(() => {
    setError(null);
    setErrorDetail(null);
    setPaused(false);
    setAttempt(0);
    if (!p) {
      setSession(null);
      setActiveKey(slotKey(CAPTURE_ORDER[0]));
      return;
    }
    void loadSession(p.id, true);
  }, [p, loadSession]);

  const activeRecord: FingerSessionRecord | null = useMemo(() => {
    if (!session) return null;
    return session.fingers.find((f) => f.fingerKey === activeKey) ?? session.fingers[0] ?? null;
  }, [session, activeKey]);

  const activeSlot: FingerSlot = useMemo(() => {
    if (activeRecord) return { hand: activeRecord.hand, finger: activeRecord.finger };
    return CAPTURE_ORDER[0];
  }, [activeRecord]);

  async function startScan(isRetry = false) {
    if (!p || !user) { toast.error("Select a participant first."); return; }
    if (!authorized) { toast.error("Only Researcher or Principal Investigator may capture fingerprints."); return; }
    if (!consentOk) { toast.error("Please complete the consent process before proceeding."); return; }
    if (scanner.state !== "connected") {
      setError(scanner.state === "disconnected" ? "scanner-disconnected" : "backend-unavailable");
      setErrorDetail(null);
      return;
    }
    setPaused(false);
    setError(null);
    setErrorDetail(null);
    setScanningKey(activeKey);
    const n = isRetry ? attempt + 1 : attempt;
    setAttempt(n);

    try {
      await captureFinger(p.id, activeSlot, n);
      const updated = await loadSession(p.id, false);
      toast.success(`${slotLabel(activeSlot)} captured & analyzed.`);

      if (updated.collectionCompleted) {
        const captures = updated.fingers
          .map(toCaptureResult)
          .filter((x): x is CaptureResult => x !== null);
        if (captures.length === 10) {
          await api.saveFingerprintSession(p.id, captures, { userId: user.id, role: user.role });
          await api.updateParticipant(p.id, { status: "ReadyForReview" }, {
            userId: user.id, role: user.role, reason: "10-finger collection completed",
          });
        }
        toast.success(`All 10 fingers completed for ${p.id}.`);
      } else {
        // Advance automatically to the next incomplete finger after successful analysis
        const afterIdx = updated.fingers.findIndex((f) => f.fingerKey === activeKey);
        const nextAfter = updated.fingers.slice(afterIdx + 1).find((f) => f.status !== "Analyzed");
        const nextAny = updated.fingers.find((f) => f.status !== "Analyzed");
        const target = nextAfter ?? nextAny;
        if (target) setActiveKey(target.fingerKey);
      }
      setAttempt(0);
    } catch (e) {
      const code = e instanceof ScanFailure ? e.code : "processing-failed";
      const detail = e instanceof ScanFailure ? (e.detail ?? null) : null;
      setError(code);
      setErrorDetail(detail);
      // Refresh persisted failure status, but do NOT auto-advance on failure
      await loadSession(p.id, false);
    } finally {
      setScanningKey(null);
    }
  }

  function pauseCollection() {
    setPaused(true);
    toast.info("Collection paused. Previously analyzed fingers are preserved.");
  }

  function resumeCollection() {
    setPaused(false);
    setError(null);
    setErrorDetail(null);
    if (session) {
      setActiveKey(firstIncompleteKey(session));
    }
  }

  const statusBadge =
    scanner.state === "connected"
      ? <Badge className="bg-success/15 text-success hover:bg-success/15">Connected{scanner.deviceName ? ` — ${scanner.deviceName}` : ""}</Badge>
      : scanner.state === "disconnected"
        ? <Badge variant="destructive">Scanner not connected</Badge>
        : <Badge variant="destructive">Local service unavailable</Badge>;

  return (
    <div className="max-w-6xl space-y-4">
      <PageHeader
        title="10-Finger fingerprint capture & analysis"
        description="Guided 10-finger collection using local FM220U L1 capture and automatic ISO/WSQ analysis. Raw images are never stored."
      />
      <ResearchDisclaimer />

      {!authorized && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Restricted</AlertTitle>
          <AlertDescription>Only Researcher or Principal Investigator may collect or view participant fingerprints.</AlertDescription>
        </Alert>
      )}

      <Alert className="border-info/40 bg-info/10">
        <ShieldCheck className="h-4 w-4" />
        <AlertTitle>Biometric privacy guarantee</AlertTitle>
        <AlertDescription>
          Fingerprints are processed locally in RAM. Raw ISO/WSQ payloads and templates are never stored in browser storage,
          logs, or the database — only derived non-invertible research metrics persist per finger.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader><CardTitle className="text-base">Participant &amp; scanner</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Participant ID (anonymous)</p>
            <Select value={id} onValueChange={setId}>
              <SelectTrigger><SelectValue placeholder="Choose PD-###" /></SelectTrigger>
              <SelectContent>{rows.map((r) => <SelectItem key={r.id} value={r.id}>{r.id} — {r.status}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Scanner connection status</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {statusBadge}
              <Button size="sm" variant="ghost" onClick={() => void refreshScanner()}>Re-check</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {p && !consentOk && (
        <Alert>
          <AlertTitle>Consent verification</AlertTitle>
          <AlertDescription>
            Please complete the consent process before proceeding with fingerprint collection for {p.id}.
          </AlertDescription>
        </Alert>
      )}

      {p && session && (
        <>
          <div className="grid gap-3 md:grid-cols-4">
            <StatCard label="Fingers completed" value={`${session.completedCount} / 10`} tone={session.collectionCompleted ? "success" : "default"} />
            <StatCard label="Pending fingers" value={session.pendingCount} tone={session.pendingCount > 0 ? "warning" : "default"} />
            <StatCard label="Failed fingers" value={session.failedCount} tone={session.failedCount > 0 ? "danger" : "default"} />
            <StatCard label="Collection status" value={session.collectionCompleted ? "Completed" : paused ? "Paused" : "In Progress"} tone={session.collectionCompleted ? "success" : "info"} />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">10-Finger collection checklist</CardTitle>
                <span className="text-xs text-muted-foreground">{session.progressPercent}%</span>
              </CardHeader>
              <CardContent className="space-y-4">
                <Progress value={session.progressPercent} />
                {HANDS.map((hand) => (
                  <div key={hand}>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{hand} hand</p>
                    <ul className="space-y-1">
                      {FINGERS.map((finger) => {
                        const key = `${hand}-${finger}`;
                        const rec = session.fingers.find((f) => f.fingerKey === key);
                        const isScanning = scanningKey === key;
                        const status = isScanning ? "Scanning" : (rec?.status ?? "Pending");
                        const isCurrent = activeKey === key;
                        return (
                          <li key={key}>
                            <button
                              type="button"
                              onClick={() => { setActiveKey(key); setError(null); setErrorDetail(null); }}
                              className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm transition ${
                                isCurrent ? "border-primary bg-primary/5" : "border-transparent hover:bg-muted/60"
                              }`}
                            >
                              <span className="flex items-center gap-2 font-medium">
                                <span className="w-4 text-center text-xs">{isCurrent ? "→" : "•"}</span>
                                {hand} {finger}
                              </span>
                              <div className="flex items-center gap-2">
                                {rec?.status === "Analyzed" && rec.pattern && (
                                  <span className="text-xs text-muted-foreground">
                                    {rec.patternSubtype || rec.pattern} · Q {rec.qualityScore}
                                  </span>
                                )}
                                <Badge
                                  variant={status === "Failed" ? "destructive" : status === "Analyzed" ? "default" : "secondary"}
                                  className={status === "Analyzed" ? "bg-success/15 text-success hover:bg-success/15" : ""}
                                >
                                  {status}
                                </Badge>
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <FingerprintIcon className="h-4 w-4 text-primary" />
                  <span>{slotLabel(activeSlot)} — {scanningKey === activeKey ? "Scanning" : activeRecord?.status ?? "Pending"}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <Alert>
                  <AlertTitle>Researcher guidance</AlertTitle>
                  <AlertDescription>
                    {paused
                      ? "Collection is paused. Click Resume Collection to continue from the first incomplete finger."
                      : `Place ${slotLabel(activeSlot)} on the FM220U L1 scanner and click Start Scan. Anatomical position is researcher-selected metadata.`}
                  </AlertDescription>
                </Alert>

                <div className="rounded-md border bg-muted/40 p-4">
                  <dl className="grid grid-cols-2 gap-y-2 text-sm">
                    <dt className="text-muted-foreground">Participant ID</dt>
                    <dd className="text-right font-medium">{p.id}</dd>
                    <dt className="text-muted-foreground">Anatomical finger</dt>
                    <dd className="text-right font-medium">{slotLabel(activeSlot)}</dd>
                    <dt className="text-muted-foreground">Capture timestamp</dt>
                    <dd className="text-right font-medium text-xs">{activeRecord?.captureTimestamp ? new Date(activeRecord.captureTimestamp).toLocaleString() : "—"}</dd>
                    <dt className="text-muted-foreground">Scanner capture status</dt>
                    <dd className="text-right font-medium">{scanningKey === activeKey ? "Scanning…" : (activeRecord?.scannerStatus ?? "Pending")}</dd>
                    <dt className="text-muted-foreground">Validated image quality</dt>
                    <dd className="text-right font-medium">
                      {activeRecord?.quality ? `${activeRecord.quality} (${activeRecord.qualityScore}/100)` : "—"}
                      {activeRecord?.qualitySource && (
                        <span className="block text-xs font-normal text-muted-foreground">{activeRecord.qualitySource}</span>
                      )}
                    </dd>
                    <dt className="text-muted-foreground">Pattern classification</dt>
                    <dd className="text-right font-medium">
                      {activeRecord?.pattern ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span>{activeRecord.pattern}</span>
                          {activeRecord.patternExperimental && (
                            <Badge variant="outline" className="text-[10px] font-normal">Experimental</Badge>
                          )}
                        </span>
                      ) : "—"}
                    </dd>
                    <dt className="text-muted-foreground">Pattern subtype</dt>
                    <dd className="text-right font-medium">{activeRecord?.patternSubtype ?? "—"}</dd>
                    <dt className="text-muted-foreground">Classification confidence</dt>
                    <dd className="text-right font-medium">
                      {activeRecord?.confidence != null ? `${Math.round(activeRecord.confidence * 100)}%` : "—"}
                    </dd>
                    <dt className="text-muted-foreground">Algorithm version</dt>
                    <dd className="text-right font-medium">{activeRecord?.algorithmVersion ?? "—"}</dd>
                    <dt className="text-muted-foreground">Analysis status</dt>
                    <dd className="text-right font-medium">{activeRecord?.analysisStatus ?? "Pending"}</dd>
                    <dt className="text-muted-foreground">Raw biometric buffer</dt>
                    <dd className="text-right font-medium">{activeRecord?.status === "Analyzed" ? "Discarded (not retained)" : "—"}</dd>
                  </dl>
                </div>

                {scanningKey && (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" /> Capturing {slotLabel(activeSlot)} from FM220U L1 and decoding ISO/WSQ…
                  </p>
                )}

                {(error || activeRecord?.status === "Failed") && (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>Capture or analysis failed for {slotLabel(activeSlot)}</AlertTitle>
                    <AlertDescription>
                      {errorDetail || activeRecord?.errorMessage || (error ? ERROR_TEXT[error] : "Capture failed.")}
                    </AlertDescription>
                  </Alert>
                )}

                {session.collectionCompleted && (
                  <Alert className="border-success/40 bg-success/10">
                    <CheckCircle2 className="h-4 w-4 text-success" />
                    <AlertTitle>10-Finger collection completed</AlertTitle>
                    <AlertDescription>
                      All 10 fingers for {p.id} are analyzed and persisted locally. Raw biometric data was discarded after each scan.
                    </AlertDescription>
                  </Alert>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    onClick={() => void startScan(activeRecord?.status === "Failed" || activeRecord?.status === "Analyzed")}
                    disabled={!!scanningKey || !authorized || !consentOk || paused}
                  >
                    {activeRecord?.status === "Failed"
                      ? "Retry Failed Finger"
                      : activeRecord?.status === "Analyzed"
                        ? "Re-scan Finger"
                        : "Start Scan"}
                  </Button>
                  {!paused ? (
                    <Button variant="outline" onClick={pauseCollection} disabled={!!scanningKey}>
                      <Pause className="mr-1 h-4 w-4" /> Pause
                    </Button>
                  ) : (
                    <Button variant="secondary" onClick={resumeCollection}>
                      <Play className="mr-1 h-4 w-4" /> Resume
                    </Button>
                  )}
                  <Button variant="ghost" onClick={() => setActiveKey(firstIncompleteKey(session))} disabled={!!scanningKey || session.collectionCompleted}>
                    <RotateCcw className="mr-1 h-4 w-4" /> First Incomplete
                  </Button>
                  {session.collectionCompleted && (
                    <Button variant="outline" onClick={() => nav({ to: "/features", search: { id: p.id } as any })}>
                      Proceed to feature extraction
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
