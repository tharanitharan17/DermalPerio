import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PROTOCOL, type Pattern } from "@/lib/protocol";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/features")({
  component: Features,
  validateSearch: (s: Record<string, unknown>) => ({ id: (s.id as string) || "" }),
  head: () => ({ meta: [{ title: "Extracted fingerprint features — DermalPerio" }, { name: "description", content: "Derived, non-invertible fingerprint features." }] }),
});

function Features() {
  const { id: initial } = Route.useSearch();
  const nav = useNavigate();
  const { user } = useAuth();
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const [id, setId] = useState(initial);
  const p = useMemo(() => rows.find(r => r.id === id) ?? null, [rows, id]);

  const [newPattern, setNewPattern] = useState<Pattern | "">("");
  const [reason, setReason] = useState("");

  async function correct() {
    if (!p || !user || !newPattern || !reason.trim()) { toast.error("Provide new pattern and reason."); return; }
    try {
      await api.correctFingerprintPattern(p.id, newPattern as Pattern, reason, { userId: user.id, role: user.role });
      toast.success("Pattern corrected and audit entry recorded.");
      setReason(""); setNewPattern("");
    } catch (err: any) { toast.error(err.message); }
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Extracted fingerprint features" description="Only derived, non-invertible research features are shown."
        actions={p && <Button onClick={() => nav({ to: "/result", search: { id: p.id } as any })}>Continue to susceptibility</Button>} />
      <ResearchDisclaimer />
      <Card className="mt-4"><CardHeader><CardTitle className="text-base">Participant</CardTitle></CardHeader>
        <CardContent>
          <Select value={id} onValueChange={setId}>
            <SelectTrigger><SelectValue placeholder="Choose PD-###" /></SelectTrigger>
            <SelectContent>{rows.map(r => <SelectItem key={r.id} value={r.id}>{r.id}</SelectItem>)}</SelectContent>
          </Select>
        </CardContent>
      </Card>
      {p && (
        <Card className="mt-4"><CardHeader><CardTitle className="text-base">Derived features · {p.id}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-2 text-sm md:grid-cols-2">
              <Row k="Pattern" v={<Badge>{p.fingerprint.pattern ?? "—"}</Badge>} />
              <Row k="Quality" v={p.fingerprint.quality ?? "—"} />
              <Row k="Ridge density" v={p.fingerprint.ridgeDensity ?? "—"} />
              <Row k="Minutiae count" v={p.fingerprint.minutiaeCount ?? "—"} />
              <Row k="Ridge flow" v={p.fingerprint.ridgeFlow ?? "—"} />
              <Row k="Ridge frequency" v={p.fingerprint.ridgeFrequency ?? "—"} />
              <Row k="Quality score" v={p.fingerprint.qualityScore ?? "—"} />
              <Row k="Algorithm version" v={p.fingerprint.algorithmVersion} />
              <Row k="Processing date" v={p.fingerprint.processingDate ?? "—"} />
              <Row k="Manually corrected" v={p.fingerprint.manuallyCorrected ? "Yes" : "No"} />
            </div>
            <div className="rounded-md border p-4">
              <div className="mb-2 font-medium">Manual correction (authorized researcher)</div>
              <div className="grid gap-3 md:grid-cols-2">
                <div><Label>Corrected pattern</Label>
                  <Select value={newPattern} onValueChange={(v) => setNewPattern(v as Pattern)}>
                    <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>{PROTOCOL.patterns.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div><Label>Reason *</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for manual correction" /></div>
              </div>
              <div className="mt-3"><Button size="sm" onClick={correct}>Record correction</Button></div>
              <p className="mt-2 text-xs text-muted-foreground">Every correction generates an audit entry with previous value, new value, reason, and user.</p>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-4 border-b py-1 last:border-0"><span className="text-muted-foreground">{k}</span><span className="text-right font-medium">{v}</span></div>;
}
