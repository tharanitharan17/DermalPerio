import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PROTOCOL } from "@/lib/protocol";
import { PageHeader } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/eligibility")({
  component: Eligibility,
  validateSearch: (s: Record<string, unknown>) => ({ id: (s.id as string) || "" }),
  head: () => ({ meta: [{ title: "Eligibility screening — DermalPerio" }, { name: "description", content: "Inclusion and exclusion screening." }] }),
});

function Eligibility() {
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
  const [excl, setExcl] = useState({ systemicDisease: false, diabetes: false, hypertension: false, recentPerioTreatment: false, noConsent: false });
  const [writtenConsent, setWrittenConsent] = useState(false);

  const anyExcluded = Object.values(excl).some(Boolean);
  const ageOk = p ? (p.age >= PROTOCOL.ageMin && p.age <= PROTOCOL.ageMax) : false;
  const eligible = ageOk && writtenConsent && !anyExcluded;

  async function save() {
    if (!p || !user) return;
    try {
      await api.updateParticipant(p.id, {
        eligibility: { ageInRange: ageOk, caseOrControl: p.category, writtenConsent, exclusion: excl, eligible },
        status: !eligible ? "Ineligible" : "ConsentPending",
      }, { userId: user.id, role: user.role, reason: "Eligibility screening" });
      toast[eligible ? "success" : "warning"](eligible ? "Participant is eligible" : "Participant is not eligible");
      if (eligible) nav({ to: "/consent", search: { id: p.id } as any });
    } catch (err: any) { toast.error(err.message); }
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Eligibility screening" description="Verify inclusion & exclusion criteria per protocol." />
      <Card><CardHeader><CardTitle className="text-base">Select participant</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2">
            <Select value={id} onValueChange={setId}>
              <SelectTrigger><SelectValue placeholder="Choose PD-###" /></SelectTrigger>
              <SelectContent>{rows.map(r => <SelectItem key={r.id} value={r.id}>{r.id} · Group {r.group} · {r.status}</SelectItem>)}</SelectContent>
            </Select>
            <Button variant="outline" asChild><Link to="/participants/new">New</Link></Button>
          </div>
          {p && (<>
            <Alert>
              <AlertTitle>Inclusion criteria</AlertTitle>
              <AlertDescription className="space-y-1 pt-2 text-sm">
                <div className="flex justify-between"><span>Age {p.age} between {PROTOCOL.ageMin}-{PROTOCOL.ageMax}</span><span className={ageOk ? "text-success" : "text-destructive"}>{ageOk ? "Met" : "Not met"}</span></div>
                <div className="flex justify-between"><span>Category: {p.category}</span><span className="text-success">Recorded</span></div>
                <label className="mt-2 flex items-start gap-2"><Checkbox checked={writtenConsent} onCheckedChange={(v) => setWrittenConsent(!!v)} />
                  <span>Written informed consent has been obtained. *</span></label>
              </AlertDescription>
            </Alert>

            <div className="rounded-md border p-4">
              <div className="mb-2 font-medium">Exclusion screening</div>
              {[
                ["systemicDisease", "Systemic diseases affecting periodontal health"],
                ["diabetes", "Diabetes"],
                ["hypertension", "Hypertension"],
                ["recentPerioTreatment", "Periodontal treatment in previous 6 months"],
                ["noConsent", "Participant has NOT provided informed consent"],
              ].map(([k, l]) => (
                <label key={k} className="flex items-center justify-between gap-4 border-b py-2 last:border-0">
                  <span className="text-sm">{l}</span>
                  <div className="flex items-center gap-2">
                    <Label className="text-xs">Yes</Label>
                    <Checkbox checked={(excl as any)[k]} onCheckedChange={(v) => setExcl(prev => ({ ...prev, [k]: !!v }))} />
                  </div>
                </label>
              ))}
            </div>

            {anyExcluded && <Alert variant="destructive"><AlertTitle>Not eligible</AlertTitle><AlertDescription>This participant does not meet the study eligibility criteria. They cannot proceed to fingerprint processing or periodontal assessment.</AlertDescription></Alert>}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => nav({ to: "/participants" })}>Cancel</Button>
              <Button onClick={save} disabled={!p}>Save eligibility</Button>
            </div>
          </>)}
        </CardContent>
      </Card>
    </div>
  );
}
