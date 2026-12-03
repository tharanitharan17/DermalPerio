import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PROTOCOL } from "@/lib/protocol";
import { PageHeader } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/csv";

export const Route = createFileRoute("/_app/analysis/correlation")({
  component: Correlation,
  head: () => ({ meta: [{ title: "Correlation analysis — DermalPerio" }, { name: "description", content: "Correlation between dermal patterns and periodontal status." }] }),
});

function Correlation() {
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const active = rows.filter(r => r.status !== "Withdrawn" && r.fingerprint.pattern && r.periodontal.status);

  const patterns = PROTOCOL.patterns.filter(p => p !== "Unclear");
  const statuses = PROTOCOL.periodontalStatus;
  const table = useMemo(() => {
    const t: number[][] = patterns.map(() => statuses.map(() => 0));
    active.forEach(r => {
      const pi = patterns.indexOf(r.fingerprint.pattern as any);
      const si = statuses.indexOf(r.periodontal.status as any);
      if (pi >= 0 && si >= 0) t[pi][si]++;
    });
    return t;
  }, [active]);

  const rowTotals = table.map(r => r.reduce((a, b) => a + b, 0));
  const colTotals = statuses.map((_, j) => table.reduce((a, r) => a + r[j], 0));
  const grand = rowTotals.reduce((a, b) => a + b, 0);

  // Simple chi-square (indicative only)
  let chi2 = 0;
  for (let i = 0; i < patterns.length; i++) for (let j = 0; j < statuses.length; j++) {
    const e = grand ? (rowTotals[i] * colTotals[j]) / grand : 0;
    if (e > 0) chi2 += ((table[i][j] - e) ** 2) / e;
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Correlation analysis" description="Cross-tabulation of digital dermal pattern by periodontal status."
        actions={<Button variant="outline" onClick={() => downloadCsv("correlation.csv",
          patterns.map((p, i) => ({ pattern: p, ...Object.fromEntries(statuses.map((s, j) => [s, table[i][j]])), total: rowTotals[i] }))
        )}>Export CSV</Button>}
      />
      <Card><CardHeader><CardTitle className="text-sm">Pattern × Periodontal status</CardTitle></CardHeader><CardContent>
        <Table><TableHeader><TableRow><TableHead>Pattern</TableHead>{statuses.map(s => <TableHead key={s}>{s}</TableHead>)}<TableHead>Total</TableHead></TableRow></TableHeader>
          <TableBody>{patterns.map((p, i) => (
            <TableRow key={p}><TableCell className="font-medium">{p}</TableCell>
              {statuses.map((_, j) => <TableCell key={j}>{table[i][j]}</TableCell>)}
              <TableCell className="font-medium">{rowTotals[i]}</TableCell>
            </TableRow>
          ))}
          <TableRow><TableCell className="font-medium">Total</TableCell>{colTotals.map((c, i) => <TableCell key={i} className="font-medium">{c}</TableCell>)}<TableCell className="font-medium">{grand}</TableCell></TableRow>
          </TableBody></Table>
        <p className="mt-3 text-xs text-muted-foreground">Indicative χ² (unadjusted) = {chi2.toFixed(2)}. Confirm significance via SPSS or R using the exported CSV.</p>
      </CardContent></Card>
    </div>
  );
}
