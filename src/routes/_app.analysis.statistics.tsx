import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PROTOCOL } from "@/lib/protocol";
import { PageHeader, StatCard } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/csv";

export const Route = createFileRoute("/_app/analysis/statistics")({
  component: Stats,
  head: () => ({ meta: [{ title: "Statistical analysis — DermalPerio" }, { name: "description", content: "Descriptive statistics for the study." }] }),
});

function meanSd(xs: number[]) {
  if (!xs.length) return { mean: 0, sd: 0 };
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  const v = xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length;
  return { mean: Math.round(m * 100) / 100, sd: Math.round(Math.sqrt(v) * 100) / 100 };
}

function Stats() {
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const active = rows.filter(r => r.status !== "Withdrawn");

  const byPerio = useMemo(() => {
    return PROTOCOL.periodontalStatus.map(status => {
      const grp = active.filter(r => r.periodontal.status === status);
      return {
        status, n: grp.length,
        ridgeDensity: meanSd(grp.map(g => g.fingerprint.ridgeDensity ?? 0).filter(Boolean)),
        minutiae: meanSd(grp.map(g => g.fingerprint.minutiaeCount ?? 0).filter(Boolean)),
      };
    });
  }, [active]);

  const patternFreq = PROTOCOL.patterns.filter(p => p !== "Unclear").map(p => ({
    pattern: p, count: active.filter(r => r.fingerprint.pattern === p).length,
    percent: active.length ? Math.round((active.filter(r => r.fingerprint.pattern === p).length / active.length) * 100) : 0,
  }));

  return (
    <div className="space-y-6">
      <PageHeader title="Statistical analysis" description="Categorical variables shown as frequency and proportion; continuous as mean ± SD."
        actions={<Button variant="outline" onClick={() => downloadCsv("statistics.csv", byPerio.map(r => ({
          periodontal_status: r.status, n: r.n, ridge_density_mean: r.ridgeDensity.mean, ridge_density_sd: r.ridgeDensity.sd,
          minutiae_mean: r.minutiae.mean, minutiae_sd: r.minutiae.sd,
        })))}>Export CSV</Button>}
      />
      <div className="grid gap-3 md:grid-cols-3">
        <StatCard label="Active records" value={active.length} />
        <StatCard label="Complete records" value={active.filter(r => r.status === "Completed" || r.status === "Locked").length} tone="success" />
        <StatCard label="Pending records" value={active.filter(r => r.status !== "Completed" && r.status !== "Locked").length} tone="warning" />
      </div>

      <Card><CardHeader><CardTitle className="text-sm">Pattern frequency</CardTitle></CardHeader><CardContent>
        <Table><TableHeader><TableRow><TableHead>Pattern</TableHead><TableHead>Count</TableHead><TableHead>Percent</TableHead></TableRow></TableHeader>
          <TableBody>{patternFreq.map(r => <TableRow key={r.pattern}><TableCell>{r.pattern}</TableCell><TableCell>{r.count}</TableCell><TableCell>{r.percent}%</TableCell></TableRow>)}</TableBody></Table>
      </CardContent></Card>

      <Card><CardHeader><CardTitle className="text-sm">Continuous features by periodontal status (mean ± SD)</CardTitle></CardHeader><CardContent>
        <Table><TableHeader><TableRow><TableHead>Status</TableHead><TableHead>n</TableHead><TableHead>Ridge density</TableHead><TableHead>Minutiae</TableHead></TableRow></TableHeader>
          <TableBody>{byPerio.map(r => <TableRow key={r.status}><TableCell>{r.status}</TableCell><TableCell>{r.n}</TableCell><TableCell>{r.ridgeDensity.mean} ± {r.ridgeDensity.sd}</TableCell><TableCell>{r.minutiae.mean} ± {r.minutiae.sd}</TableCell></TableRow>)}</TableBody></Table>
      </CardContent></Card>
    </div>
  );
}
