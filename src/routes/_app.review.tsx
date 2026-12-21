import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/review")({
  component: Review,
  validateSearch: (s: Record<string, unknown>) => ({ id: (s.id as string) || "" }),
  head: () => ({ meta: [{ title: "Record review — DermalPerio" }, { name: "description", content: "Finalize participant record." }] }),
});

function Review() {
  const { id: initial } = Route.useSearch();
  const { user } = useAuth();
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const [id, setId] = useState(initial);
  const p = useMemo(() => rows.find(r => r.id === id) ?? null, [rows, id]);
  const checklist = p ? [
    ["Registered", true],
    ["Eligibility screened", p.eligibility.ageInRange || p.eligibility.eligible || p.status === "Ineligible"],
    ["Consent obtained", p.consent.obtained],
    ["Periodontal recorded", !!p.periodontal.status],
    ["Fingerprint features", p.fingerprint.extracted],
    ["Susceptibility generated", !!p.susceptibility],
  ] as const : [];
  const ready = p && checklist.every(([, ok]) => ok);

  async function finalize() {
    if (!p || !user) return;
    try {
      await api.updateParticipant(p.id, { status: "Completed" }, { userId: user.id, role: user.role, reason: "Finalized after review" });
      toast.success(`${p.id} marked completed`);
    } catch (err: any) { toast.error(err.message); }
  }
  async function lock() {
    if (!p || !user) return;
    try {
      await api.updateParticipant(p.id, { status: "Locked" }, { userId: user.id, role: user.role, reason: "Locked" });
      toast.success(`${p.id} locked`);
    } catch (err: any) { toast.error(err.message); }
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Record review" description="Complete before including the participant in analysis." />
      <ResearchDisclaimer />
      <Card className="mt-4"><CardHeader><CardTitle className="text-base">Participant</CardTitle></CardHeader>
        <CardContent><Select value={id} onValueChange={setId}>
          <SelectTrigger><SelectValue placeholder="Choose PD-###" /></SelectTrigger>
          <SelectContent>{rows.map(r => <SelectItem key={r.id} value={r.id}>{r.id} · {r.status}</SelectItem>)}</SelectContent>
        </Select></CardContent>
      </Card>
      {p && (
        <Card className="mt-4"><CardHeader><CardTitle className="text-base">Completion checklist</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {checklist.map(([k, ok]) => (
              <div key={k} className="flex items-center justify-between border-b py-2 last:border-0 text-sm">
                <span>{k}</span>
                <Badge className={ok ? "bg-success text-success-foreground" : "bg-muted text-muted-foreground"}>{ok ? "Done" : "Pending"}</Badge>
              </div>
            ))}
            <div className="flex justify-end gap-2 pt-4">
              <Button onClick={finalize} disabled={!ready || p.status === "Locked"}>Mark completed</Button>
              <Button variant="secondary" onClick={lock} disabled={p.status !== "Completed"}>Lock record</Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
