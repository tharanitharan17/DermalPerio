import { createFileRoute } from "@tanstack/react-router";
import { useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe, store } from "@/lib/store";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/model/train")({
  component: Train,
  head: () => ({ meta: [{ title: "Model training — DermalPerio" }, { name: "description", content: "Local offline model training." }] }),
});

function Train() {
  const { user, hasRole } = useAuth();
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const active = rows.filter(r => r.fingerprint.extracted && r.periodontal.status);
  const classes = new Set(active.map(r => r.periodontal.caseControl));
  const [split, setSplit] = useState(80);
  const [seed, setSeed] = useState(42);
  const [algos, setAlgos] = useState({ rf: true, svm: true, lr: true });
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);

  const authorized = hasRole("PrincipalInvestigator", "Statistician");
  const canTrain = authorized && active.length >= 20 && classes.size >= 2;

  async function train() {
    if (!user || !canTrain) return;
    setRunning(true); setProgress(0);
    for (let i = 1; i <= 10; i++) { await new Promise(r => setTimeout(r, 150)); setProgress(i * 10); }
    store.log({ userId: user.id, role: user.role, action: "model.train", status: "success", newValue: `algos=${Object.entries(algos).filter(([,v])=>v).map(([k])=>k).join(",")};split=${split};seed=${seed}` });
    setRunning(false);
    toast.success("Training complete (demo).");
  }

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Model training" description="Offline training on anonymized derived features only. No raw images used." />
      <ResearchDisclaimer />
      {!authorized && <Alert variant="destructive"><AlertTitle>Restricted</AlertTitle><AlertDescription>Only Principal Investigator or Statistician may train models.</AlertDescription></Alert>}
      <div className="grid gap-3 md:grid-cols-4">
        <Card><CardHeader className="pb-2"><CardTitle className="text-xs uppercase text-muted-foreground">Dataset size</CardTitle></CardHeader><CardContent className="text-2xl">{active.length}</CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-xs uppercase text-muted-foreground">Classes present</CardTitle></CardHeader><CardContent className="text-2xl">{classes.size}</CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-xs uppercase text-muted-foreground">Train / Test</CardTitle></CardHeader><CardContent className="text-2xl">{Math.round(active.length * split / 100)} / {active.length - Math.round(active.length * split / 100)}</CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-xs uppercase text-muted-foreground">Seed</CardTitle></CardHeader><CardContent className="text-2xl">{seed}</CardContent></Card>
      </div>
      <Card><CardHeader><CardTitle className="text-base">Configuration</CardTitle></CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div><Label>Train split (%)</Label><Input type="number" min={50} max={90} value={split} onChange={(e) => setSplit(parseInt(e.target.value || "80"))} /></div>
          <div><Label>Random seed</Label><Input type="number" value={seed} onChange={(e) => setSeed(parseInt(e.target.value || "42"))} /></div>
          <div className="md:col-span-2 space-y-2">
            <Label>Algorithms</Label>
            {[["rf","Random Forest"],["svm","Support Vector Machine"],["lr","Logistic Regression"]].map(([k, l]) => (
              <label key={k} className="flex items-center gap-2 text-sm"><Checkbox checked={(algos as any)[k]} onCheckedChange={(v) => setAlgos(a => ({ ...a, [k]: !!v }))} />{l}</label>
            ))}
          </div>
          {!canTrain && <Alert className="md:col-span-2" variant="destructive"><AlertTitle>Cannot train</AlertTitle><AlertDescription>Need ≥ 20 complete records and ≥ 2 classes.</AlertDescription></Alert>}
          <div className="md:col-span-2">
            {running && <Progress value={progress} className="mb-3" />}
            <Button onClick={train} disabled={!canTrain || running}>Start training</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
