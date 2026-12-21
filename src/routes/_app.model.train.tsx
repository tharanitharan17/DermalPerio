import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { ModelMetrics } from "@/lib/types";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/model/train")({
  component: Train,
  head: () => ({ meta: [{ title: "Model training — DermalPerio" }, { name: "description", content: "Local offline scikit-learn model training." }] }),
});

function Train() {
  const { user, hasRole } = useAuth();
  const [inspection, setInspection] = useState<any>(null);
  const [split, setSplit] = useState(80);
  const [seed, setSeed] = useState(42);
  const [rfTrees, setRfTrees] = useState(100);
  const [rfMaxDepth, setRfMaxDepth] = useState(6);
  const [svmC, setSvmC] = useState(1.0);
  const [lrC, setLrC] = useState(1.0);
  const [algos, setAlgos] = useState({ rf: true, svm: true, lr: true });
  const [running, setRunning] = useState(false);
  const [trainedModels, setTrainedModels] = useState<(ModelMetrics & { isActive?: boolean; labels?: string[] })[]>([]);

  const authorized = hasRole("Researcher", "PrincipalInvestigator", "Statistician");
  const canActivate = hasRole("Administrator", "PrincipalInvestigator");

  useEffect(() => {
    if (!hasRole("Researcher", "PrincipalInvestigator", "Statistician", "Administrator")) return;
    api.inspectDataset().then(setInspection).catch(() => setInspection(null));
    setTrainedModels(api.metrics() as any);
  }, [user?.id]);

  const selectedAlgos = (["rf", "svm", "lr"] as const).filter((k) => algos[k]);
  const canTrain = authorized && !!inspection?.sufficientForTraining && selectedAlgos.length > 0;

  async function train() {
    if (!user || !canTrain) return;
    setRunning(true);
    try {
      const res = await api.trainModels({
        algorithms: selectedAlgos,
        trainSplitPct: split,
        randomSeed: seed,
        rfTrees,
        rfMaxDepth,
        svmC,
        lrC,
      });
      setInspection(res.inspection);
      setTrainedModels(api.metrics() as any);
      toast.success(`Trained ${res.models.length} local scikit-learn model(s).`);
    } catch (err: any) {
      toast.error(err.message || "Model training failed.");
    } finally {
      setRunning(false);
    }
  }

  async function activate(version: string) {
    try {
      await api.activateModel(version);
      setTrainedModels(api.metrics() as any);
      toast.success(`Activated model ${version}`);
    } catch (err: any) {
      toast.error(err.message || "Activation failed.");
    }
  }

  async function rollback() {
    try {
      const m = await api.rollbackModel();
      setTrainedModels(api.metrics() as any);
      toast.success(`Rolled back to ${m.version}`);
    } catch (err: any) {
      toast.error(err.message || "Rollback failed.");
    }
  }

  return (
    <div className="max-w-5xl space-y-5">
      <PageHeader title="Local ML model training" description="Genuine offline scikit-learn training on anonymized derived features only. Participant-level stratified splitting." />
      <ResearchDisclaimer />
      {!authorized && (
        <Alert variant="destructive">
          <AlertTitle>Restricted</AlertTitle>
          <AlertDescription>Only Researcher, Principal Investigator, or Statistician may train models.</AlertDescription>
        </Alert>
      )}

      {inspection && (
        <>
          <div className="grid gap-3 md:grid-cols-4">
            <Card><CardHeader className="pb-2"><CardTitle className="text-xs uppercase text-muted-foreground">Valid labeled samples</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{inspection.validLabeledSamples}</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-xs uppercase text-muted-foreground">Excluded / incomplete</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{inspection.excludedSamples}</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-xs uppercase text-muted-foreground">Missing ridge density</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{inspection.missingValues?.missingRidgeDensity ?? 0}</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-xs uppercase text-muted-foreground">Train / Test split</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{split}% / {100 - split}%</CardContent></Card>
          </div>

          <Alert>
            <AlertTitle>Dataset &amp; scientific sufficiency assessment</AlertTitle>
            <AlertDescription className="space-y-1 text-xs">
              <div>
                Class balance — Healthy: <strong>{inspection.classBalance?.Healthy ?? 0}</strong>, Gingivitis: <strong>{inspection.classBalance?.Gingivitis ?? 0}</strong>, Periodontitis: <strong>{inspection.classBalance?.Periodontitis ?? 0}</strong>.
              </div>
              <div>{inspection.scientificLimitationNote}</div>
              {!inspection.sufficientForTraining && (
                <div className="font-medium text-destructive">{inspection.insufficiencyReasons?.join(" ")}</div>
              )}
            </AlertDescription>
          </Alert>
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Training &amp; hyperparameter configuration</CardTitle>
          <CardDescription>Reproducible participant-level stratified split.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div><Label>Train split (%)</Label><Input type="number" min={50} max={90} value={split} onChange={(e) => setSplit(parseInt(e.target.value || "80", 10))} /></div>
          <div><Label>Random seed</Label><Input type="number" value={seed} onChange={(e) => setSeed(parseInt(e.target.value || "42", 10))} /></div>
          <div><Label>RF trees</Label><Input type="number" min={10} max={500} value={rfTrees} onChange={(e) => setRfTrees(parseInt(e.target.value || "100", 10))} /></div>
          <div><Label>RF max depth</Label><Input type="number" min={1} max={50} value={rfMaxDepth} onChange={(e) => setRfMaxDepth(parseInt(e.target.value || "6", 10))} /></div>
          <div><Label>SVM C</Label><Input type="number" step="0.1" min={0.1} max={100} value={svmC} onChange={(e) => setSvmC(parseFloat(e.target.value || "1"))} /></div>
          <div><Label>LogReg C</Label><Input type="number" step="0.1" min={0.1} max={100} value={lrC} onChange={(e) => setLrC(parseFloat(e.target.value || "1"))} /></div>

          <div className="md:col-span-3 space-y-2">
            <Label>Algorithms</Label>
            <div className="flex flex-wrap gap-4">
              {([["rf", "Random Forest"], ["svm", "Support Vector Machine"], ["lr", "Logistic Regression"]] as const).map(([k, l]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={algos[k]} onCheckedChange={(v) => setAlgos((a) => ({ ...a, [k]: !!v }))} />
                  {l}
                </label>
              ))}
            </div>
          </div>

          <div className="md:col-span-3 flex flex-wrap items-center gap-2">
            <Button onClick={train} disabled={!canTrain || running}>
              {running ? "Training local models..." : "Train local models"}
            </Button>
            {canActivate && trainedModels.length >= 2 && (
              <Button variant="outline" onClick={rollback}>Rollback active model</Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Trained model versions &amp; evaluation</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {trainedModels.length === 0 ? (
            <p className="text-sm text-muted-foreground">No locally trained models exist yet. Complete participant records and run training above.</p>
          ) : trainedModels.map((m) => (
            <div key={m.version} className="rounded-md border p-3 text-sm space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{m.algorithm}</span>
                  <Badge variant="outline" className="font-mono text-xs">{m.version}</Badge>
                  {m.isActive && <Badge>Active</Badge>}
                  <Badge variant="secondary" className="text-xs">Experimental</Badge>
                </div>
                {canActivate && !m.isActive && (
                  <Button size="sm" variant="outline" onClick={() => activate(m.version)}>Activate</Button>
                )}
              </div>
              <div className="grid gap-2 text-xs sm:grid-cols-5 text-muted-foreground">
                <div>Dataset: <strong className="text-foreground">{m.datasetSize}</strong> ({m.trainSize}/{m.testSize})</div>
                <div>Accuracy: <strong className="text-foreground">{(m.accuracy * 100).toFixed(1)}%</strong></div>
                <div>Precision: <strong className="text-foreground">{(m.precision * 100).toFixed(1)}%</strong></div>
                <div>Recall: <strong className="text-foreground">{(m.recall * 100).toFixed(1)}%</strong></div>
                <div>F1: <strong className="text-foreground">{(m.f1 * 100).toFixed(1)}%</strong></div>
              </div>
              {m.confusionMatrix && (
                <div className="text-xs text-muted-foreground">
                  Confusion matrix ({(m.labels ?? []).join(" / ")}): <code className="text-foreground">{JSON.stringify(m.confusionMatrix)}</code>
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
