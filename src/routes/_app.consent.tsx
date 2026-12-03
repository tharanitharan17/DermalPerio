import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/consent")({
  component: ConsentPage,
  validateSearch: (s: Record<string, unknown>) => ({ id: (s.id as string) || "" }),
  head: () => ({ meta: [{ title: "Informed consent — DermalPerio" }, { name: "description", content: "Record informed consent." }] }),
});

function ConsentPage() {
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

  const [obtained, setObtained] = useState(true);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [ref, setRef] = useState("");
  const [dataUsage, setDataUsage] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [voluntary, setVoluntary] = useState(false);

  const canSave = p && obtained && ref && dataUsage && privacy && voluntary;
  function save() {
    if (!p || !user || !canSave) { toast.error("Complete all consent confirmations."); return; }
    api.updateParticipant(p.id, {
      consent: { obtained: true, date, documentRef: ref, researcherId: user.id, dataUsageExplained: dataUsage, privacyExplained: privacy, voluntaryConfirmed: voluntary },
      status: "PeriodontalPending",
    }, { userId: user.id, role: user.role });
    toast.success("Consent recorded");
    nav({ to: "/periodontal", search: { id: p.id } as any });
  }

  return (
    <div className="max-w-2xl">
      <PageHeader title="Informed consent" description="Consent documents are not uploaded here. Only the confirmation and reference are stored." />
      <Card><CardHeader><CardTitle className="text-base">Confirm consent</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label>Participant</Label>
            <Select value={id} onValueChange={setId}>
              <SelectTrigger><SelectValue placeholder="Choose PD-###" /></SelectTrigger>
              <SelectContent>{rows.map(r => <SelectItem key={r.id} value={r.id}>{r.id}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <Label>Consent obtained *</Label>
              <Select value={obtained ? "yes" : "no"} onValueChange={(v) => setObtained(v === "yes")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="yes">Yes</SelectItem><SelectItem value="no">No</SelectItem></SelectContent>
              </Select>
            </div>
            <div><Label>Consent date *</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="md:col-span-2"><Label>Document reference number *</Label><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. IEC/2026/047" /></div>
          </div>
          <div className="space-y-2 rounded-md border p-4">
            {[[dataUsage, setDataUsage, "Data usage was explained to the participant"], [privacy, setPrivacy, "Privacy protections were explained"], [voluntary, setVoluntary, "Participation is voluntary — confirmed"]].map(([val, set, label], i) => (
              <label key={i} className="flex items-start gap-2 text-sm"><Checkbox checked={val as boolean} onCheckedChange={(v) => (set as any)(!!v)} /><span>{label as string}</span></label>
            ))}
          </div>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => nav({ to: "/participants" })}>Cancel</Button><Button onClick={save} disabled={!canSave}>Save & continue</Button></div>
        </CardContent>
      </Card>
    </div>
  );
}
