import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/withdrawal")({
  component: Withdrawal,
  head: () => ({ meta: [{ title: "Withdrawal management — DermalPerio" }, { name: "description", content: "Participant withdrawal workflow." }] }),
});

function Withdrawal() {
  const { user } = useAuth();
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const [id, setId] = useState("");
  const p = useMemo(() => rows.find(r => r.id === id) ?? null, [rows, id]);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState("");
  const [retain, setRetain] = useState(true);
  const [notes, setNotes] = useState("");

  async function submit() {
    if (!p || !user) { toast.error("Select participant"); return; }
    if (!reason.trim()) { toast.error("Enter reason"); return; }
    try {
      await api.updateParticipant(p.id, {
        status: "Withdrawn",
        withdrawn: { date, reason, retainData: retain, authorizedBy: user.id, notes },
      }, { userId: user.id, role: user.role, reason: "Withdrawal" });
      toast.success(`${p.id} withdrawn`);
      setReason(""); setNotes("");
    } catch (err: any) { toast.error(err.message); }
  }

  const withdrawn = rows.filter(r => r.status === "Withdrawn");
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Withdrawal management" description="Follow the approved institutional ethics protocol." />
      <Card><CardHeader><CardTitle className="text-base">Withdraw participant</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div><Label>Participant</Label>
            <Select value={id} onValueChange={setId}>
              <SelectTrigger><SelectValue placeholder="Choose PD-###" /></SelectTrigger>
              <SelectContent>{rows.filter(r => r.status !== "Withdrawn").map(r => <SelectItem key={r.id} value={r.id}>{r.id}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div><Label>Withdrawal date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="flex items-end"><label className="flex items-center gap-2"><Checkbox checked={retain} onCheckedChange={(v) => setRetain(!!v)} /><span className="text-sm">Retain anonymized data per approved protocol</span></label></div>
            <div className="md:col-span-2"><Label>Reason *</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} /></div>
            <div className="md:col-span-2"><Label>Notes</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          </div>
          <div className="flex justify-end"><Button onClick={submit}>Confirm withdrawal</Button></div>
        </CardContent>
      </Card>
      <Card><CardHeader><CardTitle className="text-base">Withdrawn ({withdrawn.length})</CardTitle></CardHeader>
        <CardContent>
          {!withdrawn.length && <p className="text-sm text-muted-foreground">No withdrawn participants.</p>}
          <ul className="divide-y">
            {withdrawn.map(w => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="font-mono">{w.id}</span>
                <span className="text-muted-foreground">{w.withdrawn?.date}</span>
                <span className="max-w-md truncate">{w.withdrawn?.reason}</span>
                <span className="text-xs">retain: {w.withdrawn?.retainData ? "yes" : "no"}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
