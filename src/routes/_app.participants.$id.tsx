import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_app/participants/$id")({
  component: Detail,
  head: () => ({ meta: [{ title: "Participant record — DermalPerio" }, { name: "description", content: "Anonymized participant record detail." }] }),
});

function Detail() {
  const { id } = Route.useParams();
  const p = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participant(id),
    () => api.participant(id),
  );
  const { user } = useAuth();
  const nav = useNavigate();
  if (!p) return <div className="py-10 text-center text-sm text-muted-foreground">Record not found. <Link to="/participants" className="text-primary">Back</Link></div>;

  function lock() {
    if (!user) return;
    api.updateParticipant(p!.id, { status: "Locked" }, { userId: user.id, role: user.role, reason: "Record finalized" });
  }
  function generate() {
    if (!user) return;
    const s = api.generatePrediction(p!.id);
    if (s) nav({ to: "/result", search: { id: p!.id } as any });
  }

  return (
    <div className="space-y-6">
      <PageHeader title={`Participant ${p.id}`} description={`Group ${p.group} · ${p.category ?? "—"} · Status ${p.status}`}
        actions={<>
          {p.susceptibility && <Badge className="text-xs">Susceptibility: {p.susceptibility}</Badge>}
          <Button variant="outline" asChild><Link to="/review" search={{ id: p.id } as any}>Review</Link></Button>
          <Button onClick={generate}>Generate susceptibility</Button>
          <Button variant="secondary" onClick={lock} disabled={p.status === "Locked"}>Lock record</Button>
        </>}
      />
      <ResearchDisclaimer />
      <div className="grid gap-3 md:grid-cols-2">
        <Card><CardHeader><CardTitle className="text-sm">Demographic</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
          <Row k="ID" v={p.id} /><Row k="Group" v={p.group} /><Row k="Age" v={p.age} /><Row k="Gender" v={p.gender} /><Row k="Institution" v={p.institution} /><Row k="Category" v={p.category ?? "—"} />
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm">Eligibility & consent</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
          <Row k="Age in range" v={p.eligibility.ageInRange ? "Yes" : "No"} /><Row k="Written consent" v={p.eligibility.writtenConsent ? "Yes" : "No"} />
          <Row k="Eligible" v={p.eligibility.eligible ? "Yes" : "No"} /><Row k="Consent obtained" v={p.consent.obtained ? "Yes" : "No"} />
          <div className="pt-2"><Button variant="link" size="sm" asChild className="p-0"><Link to="/eligibility" search={{ id: p.id } as any}>Update eligibility</Link></Button> · <Button variant="link" size="sm" asChild className="p-0"><Link to="/consent" search={{ id: p.id } as any}>Update consent</Link></Button></div>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm">Periodontal</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
          <Row k="Status" v={p.periodontal.status ?? "—"} /><Row k="Case/Control" v={p.periodontal.caseControl ?? "—"} />
          <Row k="Bleeding" v={p.periodontal.bleeding || "—"} /><Row k="Notes" v={p.periodontal.clinicalNotes || "—"} />
          <div className="pt-2"><Button variant="link" size="sm" asChild className="p-0"><Link to="/periodontal" search={{ id: p.id } as any}>Record findings</Link></Button></div>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm">Fingerprint (derived features only)</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
          <Row k="Pattern" v={p.fingerprint.pattern ?? "—"} /><Row k="Ridge density" v={p.fingerprint.ridgeDensity ?? "—"} />
          <Row k="Minutiae" v={p.fingerprint.minutiaeCount ?? "—"} /><Row k="Ridge flow" v={p.fingerprint.ridgeFlow ?? "—"} />
          <Row k="Ridge freq." v={p.fingerprint.ridgeFrequency ?? "—"} /><Row k="Quality" v={p.fingerprint.quality ?? "—"} />
          <p className="pt-2 text-xs text-muted-foreground">Original image not stored. Only derived, non-invertible features are retained.</p>
          <div><Button variant="link" size="sm" asChild className="p-0"><Link to="/fingerprint" search={{ id: p.id } as any}>Process fingerprint</Link></Button></div>
        </CardContent></Card>
      </div>
    </div>
  );
}
function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-4 border-b py-1 last:border-0"><span className="text-muted-foreground">{k}</span><span className="text-right font-medium">{String(v)}</span></div>;
}
