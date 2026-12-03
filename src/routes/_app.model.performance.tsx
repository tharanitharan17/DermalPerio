import { createFileRoute } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader, StatCard } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const Route = createFileRoute("/_app/model/performance")({
  component: Perf,
  head: () => ({ meta: [{ title: "Model performance — DermalPerio" }, { name: "description", content: "Model evaluation dashboard." }] }),
});

function Perf() {
  const metrics = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.metrics(),
    () => api.metrics(),
  );
  const best = metrics.slice().sort((a, b) => b.f1 - a.f1)[0];
  return (
    <div className="space-y-4">
      <PageHeader title="Model performance" description="Research model metrics. Not shown to participants." />
      {best && (
        <div className="grid gap-3 md:grid-cols-4">
          <StatCard label="Best F1" value={best.f1.toFixed(2)} tone="success" hint={best.algorithm} />
          <StatCard label="Accuracy" value={best.accuracy.toFixed(2)} />
          <StatCard label="Sensitivity" value={best.sensitivity.toFixed(2)} />
          <StatCard label="Specificity" value={best.specificity.toFixed(2)} />
        </div>
      )}
      <Card><CardHeader><CardTitle className="text-sm">Model comparison</CardTitle></CardHeader><CardContent>
        <Table><TableHeader><TableRow><TableHead>Algorithm</TableHead><TableHead>Version</TableHead><TableHead>Accuracy</TableHead><TableHead>Sens.</TableHead><TableHead>Spec.</TableHead><TableHead>Precision</TableHead><TableHead>Recall</TableHead><TableHead>F1</TableHead><TableHead>ROC-AUC</TableHead><TableHead>CV</TableHead></TableRow></TableHeader>
          <TableBody>{metrics.map(m => (
            <TableRow key={m.version}><TableCell className="font-medium">{m.algorithm}</TableCell><TableCell>{m.version}</TableCell>
              <TableCell>{m.accuracy.toFixed(2)}</TableCell><TableCell>{m.sensitivity.toFixed(2)}</TableCell><TableCell>{m.specificity.toFixed(2)}</TableCell>
              <TableCell>{m.precision.toFixed(2)}</TableCell><TableCell>{m.recall.toFixed(2)}</TableCell><TableCell>{m.f1.toFixed(2)}</TableCell>
              <TableCell>{m.rocAuc.toFixed(2)}</TableCell><TableCell>{m.cvScore.toFixed(2)}</TableCell></TableRow>
          ))}</TableBody></Table>
      </CardContent></Card>
      {best && (
        <Card><CardHeader><CardTitle className="text-sm">Confusion matrix ({best.algorithm})</CardTitle></CardHeader><CardContent>
          <div className="inline-block rounded-md border">
            <table className="text-sm"><thead><tr><th className="border-b border-r p-3"></th><th className="border-b p-3">Pred 0</th><th className="border-b border-l p-3">Pred 1</th></tr></thead>
              <tbody>{best.confusionMatrix.map((row, i) => (
                <tr key={i}><th className="border-r p-3">Actual {i}</th>{row.map((v, j) => <td key={j} className={`p-6 text-center ${i === j ? "bg-success/10" : "bg-destructive/10"}`}>{v}</td>)}</tr>
              ))}</tbody></table>
          </div>
        </CardContent></Card>
      )}
    </div>
  );
}
