import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PROTOCOL, type PeriodontalStatus } from "@/lib/protocol";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/periodontal")({
  component: Perio,
  validateSearch: (s: Record<string, unknown>) => ({ id: (s.id as string) || "" }),
  head: () => ({ meta: [{ title: "Periodontal assessment — DermalPerio" }, { name: "description", content: "Clinical periodontal findings." }] }),
});

function Perio() {
  const { id: initial } = Route.useSearch();
  const nav = useNavigate();
  const { user, hasRole } = useAuth();
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const [id, setId] = useState(initial);
  const p = useMemo(() => rows.find(r => r.id === id) ?? null, [rows, id]);

  const [status, setStatus] = useState<PeriodontalStatus | "">(p?.periodontal.status ?? "");
  const [notes, setNotes] = useState(p?.periodontal.clinicalNotes ?? "");
  const [date, setDate] = useState(p?.periodontal.examinationDate ?? new Date().toISOString().slice(0,10));
  const [plaque, setPlaque] = useState(p?.periodontal.plaqueFindings ?? "");
  const [gingival, setGingival] = useState(p?.periodontal.gingivalCondition ?? "");
  const [bleeding, setBleeding] = useState(p?.periodontal.bleeding ?? "");
  const [pockets, setPockets] = useState(p?.periodontal.pocketFindings ?? "");
  const [obs, setObs] = useState(p?.periodontal.observations ?? "");

  useEffect(() => {
    setStatus(p?.periodontal.status ?? "");
    setNotes(p?.periodontal.clinicalNotes ?? "");
    setDate(p?.periodontal.examinationDate || new Date().toISOString().slice(0, 10));
    setPlaque(p?.periodontal.plaqueFindings ?? "");
    setGingival(p?.periodontal.gingivalCondition ?? "");
    setBleeding(p?.periodontal.bleeding ?? "");
    setPockets(p?.periodontal.pocketFindings ?? "");
    setObs(p?.periodontal.observations ?? "");
  }, [p?.id]);

  const authorized = hasRole("Researcher", "PrincipalInvestigator");

  async function save() {
    if (!p || !user) return;
    if (!authorized) { toast.error("Only Researcher or Principal Investigator may modify periodontal findings."); return; }
    if (!status) { toast.error("Select periodontal status."); return; }
    try {
      await api.updateParticipant(p.id, {
        periodontal: {
          status: status as PeriodontalStatus,
          caseControl: status === "Healthy" ? 0 : 1,
          clinicalNotes: notes, examinationDate: date, examinerId: user.id,
          plaqueFindings: plaque, gingivalCondition: gingival, bleeding: bleeding as any,
          pocketFindings: pockets, observations: obs,
        },
        status: "FingerprintPending",
      }, { userId: user.id, role: user.role });
      toast.success("Periodontal findings recorded");
      nav({ to: "/fingerprint", search: { id: p.id } as any });
    } catch (err: any) { toast.error(err.message); }
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Periodontal clinical assessment" description="Findings must be recorded by an authorized Researcher or Principal Investigator." />
      <ResearchDisclaimer />
      {!authorized && <Alert variant="destructive" className="mb-4"><AlertTitle>Restricted</AlertTitle><AlertDescription>Only Researcher or Principal Investigator may modify periodontal findings.</AlertDescription></Alert>}
      <Card className="mt-4"><CardHeader><CardTitle className="text-base">Clinical findings</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label>Participant</Label>
            <Select value={id} onValueChange={setId}>
              <SelectTrigger><SelectValue placeholder="Choose PD-###" /></SelectTrigger>
              <SelectContent>{rows.map(r => <SelectItem key={r.id} value={r.id}>{r.id}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div><Label>Periodontal status *</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as PeriodontalStatus)}>
                <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{PROTOCOL.periodontalStatus.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Examination date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div><Label>Plaque findings</Label><Input value={plaque} onChange={(e) => setPlaque(e.target.value)} /></div>
            <div><Label>Gingival condition</Label><Input value={gingival} onChange={(e) => setGingival(e.target.value)} /></div>
            <div><Label>Bleeding on probing</Label>
              <Select value={bleeding} onValueChange={(v) => setBleeding(v as any)}>
                <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>{["None","Localized","Generalized"].map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Periodontal pockets</Label><Input value={pockets} onChange={(e) => setPockets(e.target.value)} /></div>
            <div className="md:col-span-2"><Label>Additional observations</Label><Textarea value={obs} onChange={(e) => setObs(e.target.value)} /></div>
            <div className="md:col-span-2"><Label>Clinical notes</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          </div>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => nav({ to: "/participants" })}>Cancel</Button><Button onClick={save} disabled={!authorized}>Save findings</Button></div>
        </CardContent>
      </Card>
    </div>
  );
}
