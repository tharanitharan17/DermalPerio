import { createFileRoute } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader, StatCard } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/csv";

export const Route = createFileRoute("/_app/dataset")({
  component: Dataset,
  head: () => ({ meta: [{ title: "Dataset management — DermalPerio" }, { name: "description", content: "Structured research dataset preview." }] }),
});

function Dataset() {
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const dataset = rows.map(r => ({
    participant_id: r.id, study_group: r.group, age: r.age, gender: r.gender,
    fingerprint_pattern: r.fingerprint.pattern ?? "",
    ridge_density: r.fingerprint.ridgeDensity ?? "",
    minutiae_count: r.fingerprint.minutiaeCount ?? "",
    ridge_flow_feature: r.fingerprint.ridgeFlow ?? "",
    ridge_frequency: r.fingerprint.ridgeFrequency ?? "",
    fingerprint_quality: r.fingerprint.quality ?? "",
    periodontal_status: r.periodontal.status ?? "",
    disease_label: r.periodontal.caseControl ?? "",
    susceptibility_category: r.susceptibility ?? "",
    examination_date: r.periodontal.examinationDate,
    processing_date: r.fingerprint.processingDate ?? "",
    examiner_id: r.periodontal.examinerId,
    processing_version: r.fingerprint.algorithmVersion,
  }));
  const complete = dataset.filter(d => d.fingerprint_pattern && d.periodontal_status).length;

  return (
    <div className="space-y-4">
      <PageHeader title="Dataset management" description="Fingerprint images are never included in the dataset."
        actions={<>
          <Button variant="outline" onClick={() => downloadCsv("dataset_spss.csv", dataset)}>Export SPSS-compatible CSV</Button>
          <Button onClick={() => downloadCsv("dataset.csv", dataset)}>Export CSV</Button>
        </>}
      />
      <div className="grid gap-3 md:grid-cols-3">
        <StatCard label="Records" value={dataset.length} />
        <StatCard label="Complete" value={complete} tone="success" />
        <StatCard label="Incomplete" value={dataset.length - complete} tone="warning" />
      </div>
      <Card><CardHeader><CardTitle className="text-sm">Preview</CardTitle></CardHeader><CardContent className="overflow-x-auto">
        <Table><TableHeader><TableRow>{dataset[0] && Object.keys(dataset[0]).map(k => <TableHead key={k} className="whitespace-nowrap">{k}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{dataset.slice(0, 20).map((r, i) => (
            <TableRow key={i}>{Object.values(r).map((v, j) => <TableCell key={j} className="whitespace-nowrap text-xs">{String(v)}</TableCell>)}</TableRow>
          ))}</TableBody></Table>
      </CardContent></Card>
    </div>
  );
}
