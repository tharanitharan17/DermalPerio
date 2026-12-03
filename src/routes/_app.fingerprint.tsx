/**
 * Fingerprint Capture — 10-finger workflow.
 *
 * NO-PERSISTENCE DESIGN:
 * This screen never handles a fingerprint image. It asks the local Python
 * backend to drive the scanner; the backend keeps the raw scan in memory only
 * for quality assessment + pattern classification and returns non-image
 * research fields. After the researcher confirms a classification the frontend
 * calls the release endpoint and only then shows the discard confirmation.
 * Nothing here touches localStorage, IndexedDB, cookies, analytics or logs.
 */
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";
import {
  CAPTURE_ORDER, ERROR_TEXT, HANDS, FINGERS, ScanFailure, captureFinger, getScannerStatus,
  releaseCaptureBuffer, slotKey,
  type CaptureError, type CaptureResult, type FingerSlot, type ScannerStatus,
} from "@/lib/scanner";
import { CheckCircle2, Loader2, ShieldCheck, Fingerprint as FingerprintIcon, AlertTriangle } from "lucide-react";

export const Route = createFileRoute("/_app/fingerprint")({
  component: Fingerprint,
  validateSearch: (s: Record<string, unknown>) => ({ id: (s.id as string) || "" }),
  head: () => ({ meta: [
    { title: "Fingerprint capture — DermalPerio" },
    { name: "description", content: "Ephemeral 10-finger dermatoglyphic capture; raw images are never stored." },
    { property: "og:title", content: "Fingerprint capture — DermalPerio" },
    { property: "og:description", content: "Ephemeral 10-finger dermatoglyphic capture; raw images are never stored." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
});

function Fingerprint() {
  const { id: initial } = Route.useSearch();
  const nav = useNavigate();
  const { user } = useAuth();
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const [id, setId] = useState(initial);
  const p = useMemo(() => rows.find((r) => r.id === id) ?? null, [rows, id]);

  const [scanner, setScanner] = useState<ScannerStatus>({ state: "backend-unavailable" });
  const [slotIndex, setSlotIndex] = useState(0);
  // Ephemeral, in-memory only for the duration of this screen.
  const [results, setResults] = useState<Record<string, CaptureResult>>({});
  const [pending, setPending] = useState<CaptureResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<CaptureError["code"] | null>(null);
  const [discarded, setDiscarded] = useState(false);
  const [finished, setFinished] = useState(false);

  const slot: FingerSlot = CAPTURE_ORDER[Math.min(slotIndex, CAPTURE_ORDER.length - 1)];
  const doneCount = Object.keys(results).length;

  const refreshScanner = useCallback(async () => {
    setScanner(await getScannerStatus());
  }, []);

  useEffect(() => { void refreshScanner(); }, [refreshScanner]);

  // Changing participant resets the ephemeral session state.
  useEffect(() => {
    setResults({}); setPending(null); setSlotIndex(0);
    setAttempt(0); setError(null); setDiscarded(false); setFinished(false);
  }, [id]);

  async function startScan(rescan = false) {
    if (!p) { toast.error("Select a participant first."); return; }
    if (scanner.state !== "connected") { setError(scanner.state === "disconnected" ? "scanner-disconnected" : "backend-unavailable"); return; }
    setError(null); setPending(null); setDiscarded(false); setScanning(true);
    const n = rescan ? attempt + 1 : attempt;
    setAttempt(n);
    try {
      const res = await captureFinger(p.id, slot, n);
      setPending(res);
    } catch (e) {
      setError(e instanceof ScanFailure ? e.code : "processing-failed");
    } finally {
      setScanning(false);
    }
  }

  async function confirmAndContinue() {
    if (!p || !pending) return;
    // Only after the backend confirms the buffer release do we claim discard.
    const released = await releaseCaptureBuffer(p.id, slot);
    if (!released) { setError("processing-failed"); return; }
    setResults((r) => ({ ...r, [slotKey(slot)]: pending }));
    setDiscarded(true);
    setPending(null);
    setAttempt(0);
    setSlotIndex((i) => Math.min(i + 1, CAPTURE_ORDER.length - 1));
  }

  function finish() {
    if (!p || !user) return;
    const captures = Object.values(results);
    if (!captures.length) { toast.error("Capture at least one finger before finishing."); return; }
    api.saveFingerprintSession(p.id, captures, { userId: user.id, role: user.role });
    setFinished(true);
    toast.success("Capture session saved. Only derived features were retained.");
  }

  const statusBadge =
    scanner.state === "connected"
      ? <Badge className="bg-success/15 text-success hover:bg-success/15">Connected{scanner.deviceName ? ` — ${scanner.deviceName}` : ""}</Badge>
      : scanner.state === "disconnected"
        ? <Badge variant="destructive">Scanner not connected</Badge>
        : <Badge variant="destructive">Local service unavailable</Badge>;

  return (
    <div className="max-w-5xl">
      <PageHeader title="Fingerprint capture" description="Ephemeral, local-only scanning. Raw fingerprint images are never stored, uploaded, or cached." />
      <ResearchDisclaimer />

      <Alert className="mt-4 border-info/40 bg-info/10">
        <ShieldCheck className="h-4 w-4" />
        <AlertTitle>Privacy guarantee</AlertTitle>
        <AlertDescription>
          The scan is handled entirely by the local processing service. The browser never receives the raw image. After each
          confirmation the backend releases the memory buffer — no disk file, database row, template, localStorage entry, log
          line, or external transmission is ever created.
        </AlertDescription>
      </Alert>

      <Card className="mt-4">
        <CardHeader><CardTitle className="text-base">Participant &amp; scanner</CardTitle></CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Participant ID (read-only anonymous ID)</p>
            <Select value={id} onValueChange={setId}>
              <SelectTrigger><SelectValue placeholder="Choose PD-###" /></SelectTrigger>
              <SelectContent>{rows.map((r) => <SelectItem key={r.id} value={r.id}>{r.id} — {r.status}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Scanner connection status</p>
            <div className="flex items-center gap-2">
              {statusBadge}
              <Button size="sm" variant="ghost" onClick={() => void refreshScanner()}>Re-check</Button>
            </div>
            {scanner.simulated && <p className="text-xs text-muted-foreground">Simulated adapter — hardware SDK integration pending.</p>}
          </div>
        </CardContent>
      </Card>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Capture progress</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Progress value={Math.round((doneCount / CAPTURE_ORDER.length) * 100)} />
            <p className="text-xs text-muted-foreground">{doneCount} of {CAPTURE_ORDER.length} fingers captured</p>
            {HANDS.map((hand) => (
              <div key={hand}>
                <p className="text-sm font-medium">{hand} hand</p>
                <ul className="mt-1 space-y-1 text-sm">
                  {FINGERS.map((finger) => {
                    const key = slotKey({ hand, finger });
                    const captured = !!results[key];
                    const current = slot.hand === hand && slot.finger === finger;
                    return (
                      <li key={key} className={`flex items-center gap-2 ${captured ? "text-success" : current ? "text-foreground" : "text-muted-foreground"}`}>
                        <span className="w-4">{captured ? "✓" : current ? "→" : "○"}</span>
                        <span>{finger}</span>
                        {captured && <span className="text-xs text-muted-foreground">{results[key].pattern} · Q {results[key].qualityScore}</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Current capture</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-md border bg-muted/40 p-4">
              <div className="flex items-center gap-2 text-sm">
                <FingerprintIcon className="h-4 w-4 text-primary" />
                <span className="font-medium">{slot.hand} hand — {slot.finger}</span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Scan quality</dt>
                <dd>{pending ? `${pending.quality} (${pending.qualityScore}/100)` : "—"}</dd>
                <dt className="text-muted-foreground">Pattern classification</dt>
                <dd>{pending?.pattern ?? "—"}</dd>
                <dt className="text-muted-foreground">Confidence</dt>
                <dd>{pending?.confidence != null ? `${Math.round(pending.confidence * 100)}%` : "Not provided"}</dd>
                <dt className="text-muted-foreground">Ridge density</dt>
                <dd>{pending?.ridgeDensity ?? "—"}</dd>
                <dt className="text-muted-foreground">Minutiae</dt>
                <dd>{pending?.minutiaeCount ?? "—"}</dd>
              </dl>
            </div>

            {scanning && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Scanning and processing locally…
              </p>
            )}

            {error && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Scan failed</AlertTitle>
                <AlertDescription>{ERROR_TEXT[error]}</AlertDescription>
              </Alert>
            )}

            {discarded && !pending && (
              <Alert className="border-success/40 bg-success/10">
                <CheckCircle2 className="h-4 w-4 text-success" />
                <AlertTitle>✓ Scan processed</AlertTitle>
                <AlertDescription>Original fingerprint image discarded.</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <Button onClick={() => void startScan(false)} disabled={scanning || !p || !!pending}>Start Scan</Button>
              <Button variant="outline" onClick={() => void startScan(true)} disabled={scanning || !p}>Re-scan</Button>
              <Button variant="secondary" onClick={() => void confirmAndContinue()} disabled={!pending || scanning}>Confirm &amp; Continue</Button>
              <Button variant="outline" onClick={finish} disabled={!doneCount || finished}>Finish</Button>
            </div>

            {finished && (
              <Alert className="border-success/40 bg-success/10">
                <CheckCircle2 className="h-4 w-4 text-success" />
                <AlertTitle>Session complete</AlertTitle>
                <AlertDescription>
                  Derived dermatoglyphic features saved for {p?.id}. No fingerprint image was stored at any point.
                  <div className="pt-2">
                    <Button size="sm" variant="outline" onClick={() => p && nav({ to: "/features", search: { id: p.id } as any })}>
                      Proceed to feature extraction
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
