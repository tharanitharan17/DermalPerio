import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PROTOCOL, type Pattern, type PeriodontalStatus, type Susceptibility } from "@/lib/protocol";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_app/result")({
  component: Result,
  validateSearch: (s: Record<string, unknown>) => ({ id: (s.id as string) || "" }),
  head: () => ({ meta: [{ title: "Participant result — DermalPerio" }, { name: "description", content: "Susceptibility category (research disclaimer)." }] }),
});

type Draft = {
  pattern: string;
  ridgeDensity: string;
  minutiaeCount: string;
  periodontal: string;
  date: string;
  susceptibility: string;
  modelVersion: string;
};

function Result() {
  const { id: initial } = Route.useSearch();
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const [id, setId] = useState(initial);
  const p = useMemo(() => rows.find(r => r.id === id) ?? null, [rows, id]);
  useEffect(() => { if (p && !p.susceptibility) api.generatePrediction(p.id); }, [p]);

  const defaultModelVersion = api.metrics()[0]?.version ?? "";
  const [modelVersions, setModelVersions] = useState<Record<string, string>>({});
  const modelVersion = (id && modelVersions[id]) || defaultModelVersion;

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => { setEditing(false); setDraft(null); setErrors({}); }, [id]);

  const startEdit = () => {
    if (!p) return;
    setDraft({
      pattern: p.fingerprint.pattern ?? "",
      ridgeDensity: p.fingerprint.ridgeDensity != null ? String(p.fingerprint.ridgeDensity) : "",
      minutiaeCount: p.fingerprint.minutiaeCount != null ? String(p.fingerprint.minutiaeCount) : "",
      periodontal: p.periodontal.status ?? "",
      date: p.updatedAt ? new Date(p.updatedAt).toISOString().slice(0, 10) : "",
      susceptibility: p.susceptibility ?? "",
      modelVersion,
    });
    setErrors({});
    setEditing(true);
  };

  const cancelEdit = () => { setEditing(false); setDraft(null); setErrors({}); };

  const set = (k: keyof Draft, v: string) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  const save = () => {
    if (!p || !draft) return;
    const e: Record<string, string> = {};
    if (!draft.pattern) e.pattern = "Required";
    if (!draft.periodontal) e.periodontal = "Required";
    if (!draft.susceptibility) e.susceptibility = "Required";
    if (!draft.date) e.date = "Required";
    if (!draft.modelVersion.trim()) e.modelVersion = "Required";
    const rd = Number(draft.ridgeDensity);
    const mc = Number(draft.minutiaeCount);
    if (draft.ridgeDensity === "" || Number.isNaN(rd)) e.ridgeDensity = "Required";
    else if (rd < 0) e.ridgeDensity = "Cannot be negative";
    if (draft.minutiaeCount === "" || Number.isNaN(mc)) e.minutiaeCount = "Required";
    else if (mc < 0) e.minutiaeCount = "Cannot be negative";
    setErrors(e);
    if (Object.keys(e).length) return;

    api.updateParticipant(p.id, {
      fingerprint: { ...p.fingerprint, pattern: draft.pattern as Pattern, ridgeDensity: rd, minutiaeCount: mc },
      periodontal: { ...p.periodontal, status: draft.periodontal as PeriodontalStatus },
      susceptibility: draft.susceptibility as Susceptibility,
      updatedAt: new Date(`${draft.date}T00:00:00`).toISOString(),
    }, { userId: "U-002", role: "Researcher", reason: "Manual result edit" });
    setModelVersions((m) => ({ ...m, [p.id]: draft.modelVersion.trim() }));
    setEditing(false);
    setDraft(null);
  };

  const tone = p?.susceptibility === "Low" ? "border-success bg-success/10 text-success-foreground"
    : p?.susceptibility === "Medium" ? "border-warning bg-warning/10"
    : p?.susceptibility === "High" ? "border-destructive bg-destructive/10"
    : "border-muted";

  return (
    <div className="max-w-3xl">
      <PageHeader title="Participant susceptibility result" description="Categorical output only. Raw probabilities are not shown."
        actions={<Button variant="outline" onClick={() => window.print()}>Print report</Button>} />
      <ResearchDisclaimer variant="result" />
      <Card className="mt-4"><CardHeader><CardTitle className="text-base">Participant</CardTitle></CardHeader>
        <CardContent>
          <Select value={id} onValueChange={setId}>
            <SelectTrigger><SelectValue placeholder="Choose PD-###" /></SelectTrigger>
            <SelectContent>{rows.map(r => <SelectItem key={r.id} value={r.id}>{r.id}</SelectItem>)}</SelectContent>
          </Select>
        </CardContent>
      </Card>
      {p && (
        <>
          <Card className={`mt-4 border-2 ${tone}`}>
            <CardHeader><CardTitle className="text-sm text-muted-foreground">Susceptibility</CardTitle></CardHeader>
            <CardContent>
              <div className="flex items-center justify-between">
                <div className="text-4xl font-bold">{p.susceptibility ?? "—"}</div>
                <Badge variant="outline" className="text-xs">Model {modelVersion}</Badge>
              </div>
              <p className="mt-2 text-sm">{p.susceptibility ? "This categorical result summarises periodontal disease susceptibility for research review." : "No result yet."}</p>
            </CardContent>
          </Card>
          <Card className="mt-4">
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-sm">Assessment summary</CardTitle>
              {editing ? (
                <div className="flex gap-2">
                  <Button size="sm" onClick={save}>Save</Button>
                  <Button size="sm" variant="outline" onClick={cancelEdit}>Cancel</Button>
                </div>
              ) : (
                <Button size="sm" variant="outline" onClick={startEdit}>Edit</Button>
              )}
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <Row k="Anonymous ID" v={p.id} />
              {editing && draft ? (
                <>
                  <EditRow k="Fingerprint pattern" error={errors.pattern}>
                    <SelectField value={draft.pattern} onChange={(v) => set("pattern", v)} options={PROTOCOL.patterns as readonly string[]} />
                  </EditRow>
                  <EditRow k="Ridge density" error={errors.ridgeDensity}>
                    <Input type="number" min={0} className="h-8 w-40 text-right" value={draft.ridgeDensity} onChange={(e) => set("ridgeDensity", e.target.value)} />
                  </EditRow>
                  <EditRow k="Minutiae" error={errors.minutiaeCount}>
                    <Input type="number" min={0} className="h-8 w-40 text-right" value={draft.minutiaeCount} onChange={(e) => set("minutiaeCount", e.target.value)} />
                  </EditRow>
                  <EditRow k="Periodontal status" error={errors.periodontal}>
                    <SelectField value={draft.periodontal} onChange={(v) => set("periodontal", v)} options={PROTOCOL.periodontalStatus as readonly string[]} />
                  </EditRow>
                  <EditRow k="Date" error={errors.date}>
                    <Input type="date" className="h-8 w-40" value={draft.date} onChange={(e) => set("date", e.target.value)} />
                  </EditRow>
                  <EditRow k="Susceptibility" error={errors.susceptibility}>
                    <SelectField value={draft.susceptibility} onChange={(v) => set("susceptibility", v)} options={["Low", "Medium", "High"]} />
                  </EditRow>
                  <EditRow k="Model version" error={errors.modelVersion}>
                    <Input className="h-8 w-40 text-right" value={draft.modelVersion} onChange={(e) => set("modelVersion", e.target.value)} />
                  </EditRow>
                </>
              ) : (
                <>
                  <Row k="Fingerprint pattern" v={p.fingerprint.pattern ?? "—"} />
                  <Row k="Ridge density" v={p.fingerprint.ridgeDensity ?? "—"} />
                  <Row k="Minutiae" v={p.fingerprint.minutiaeCount ?? "—"} />
                  <Row k="Periodontal status" v={p.periodontal.status ?? "—"} />
                  <Row k="Date" v={new Date(p.updatedAt).toLocaleDateString()} />
                  <Row k="Susceptibility" v={p.susceptibility ?? "—"} />
                  <Row k="Model version" v={modelVersion || "—"} />
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-4 border-b py-1 last:border-0"><span className="text-muted-foreground">{k}</span><span className="text-right font-medium">{String(v)}</span></div>;
}

function EditRow({ k, error, children }: { k: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b py-1 last:border-0">
      <span className="text-muted-foreground">{k}</span>
      <div className="flex flex-col items-end">
        {children}
        {error && <span className="mt-0.5 text-xs text-destructive">{error}</span>}
      </div>
    </div>
  );
}

function SelectField({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: readonly string[] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-8 w-40"><SelectValue placeholder="Select" /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
    </Select>
  );
}
