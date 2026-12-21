import { createFileRoute } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { getStudyGroupLabel, PROTOCOL } from "@/lib/protocol";
import { PageHeader, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/csv";
import { useAuth } from "@/lib/auth";
import { FileDown, Printer } from "lucide-react";

export const Route = createFileRoute("/_app/reports")({
  component: Reports,
  head: () => ({ meta: [{ title: "Reports & exports — DermalPerio" }, { name: "description", content: "Printable and exportable research reports." }] }),
});

function Reports() {
  const { user, hasRole } = useAuth();
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const metrics = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.metrics(),
    () => api.metrics(),
  );

  const canExportIdentifiableRef = hasRole("Administrator", "PrincipalInvestigator", "Researcher", "Dentist");
  const generatedAt = new Date().toISOString();

  const groupDist = PROTOCOL.groups.map((g) => {
    const count = rows.filter((r) => r.group === g.id).length;
    const pct = rows.length ? Math.round((count / rows.length) * 1000) / 10 : 0;
    return { study_title: PROTOCOL.title, generated_at: generatedAt, group_id: g.id, group_name: g.name, count, percentage: pct };
  });

  const perio = PROTOCOL.periodontalStatus.map((s) => ({
    study_title: PROTOCOL.title,
    generated_at: generatedAt,
    periodontal_status: s,
    count: rows.filter((r) => r.periodontal.status === s).length,
  }));

  const pattern = (["Loop", "Whorl", "Arch", "Unclear", "Unknown"] as const).map((p) => ({
    study_title: PROTOCOL.title,
    generated_at: generatedAt,
    fingerprint_pattern: p,
    count: rows.filter((r) => r.fingerprint.pattern === p).length,
  }));

  const crossTab = (["Loop", "Whorl", "Arch"] as const).map((pat) => ({
    study_title: PROTOCOL.title,
    generated_at: generatedAt,
    pattern: pat,
    group_I_healthy: rows.filter((r) => r.fingerprint.pattern === pat && r.group === "I").length,
    group_II_gingivitis: rows.filter((r) => r.fingerprint.pattern === pat && r.group === "II").length,
    group_III_periodontitis: rows.filter((r) => r.fingerprint.pattern === pat && r.group === "III").length,
  }));

  const completeness = rows.map((r) => ({
    participant_id: r.id,
    group: getStudyGroupLabel(r.group),
    eligible: r.eligibility.eligible ? "Yes" : "No",
    consent_obtained: r.consent.obtained ? "Yes" : "No",
    periodontal_recorded: r.periodontal.status ? "Yes" : "No",
    fingerprint_analyzed: r.fingerprint.extracted ? "Yes" : "No",
    status: r.status,
  }));

  const reports: { title: string; desc: string; disabled?: boolean; export: () => void }[] = [
    {
      title: "Participant research summary (anonymized)",
      desc: "Demographics, research group, periodontal status, derived pattern, and susceptibility.",
      export: () =>
        downloadCsv(
          "participants_anonymized_summary.csv",
          rows.map((r) => ({
            study_title: PROTOCOL.title,
            institution: PROTOCOL.canonicalInstitution,
            generated_at: generatedAt,
            participant_id: r.id,
            study_group: getStudyGroupLabel(r.group),
            age: r.age,
            gender: r.gender,
            periodontal_status: r.periodontal.status ?? "",
            fingerprint_pattern: r.fingerprint.pattern ?? "",
            ridge_density: r.fingerprint.ridgeDensity ?? "",
            ridge_density_source: r.fingerprint.ridgeDensitySource ?? "",
            susceptibility: r.susceptibility ?? "",
            model_version: r.modelVersion ?? "",
            status: r.status,
          })),
        ),
    },
    {
      title: "Group distribution summary",
      desc: "Counts and percentages across Group I — Healthy, Group II — Gingivitis, and Group III — Periodontitis.",
      export: () => downloadCsv("group_distribution.csv", groupDist),
    },
    {
      title: "Fingerprint pattern summary",
      desc: "Derived categorical pattern counts (no images or biometric templates).",
      export: () => downloadCsv("pattern_distribution.csv", pattern),
    },
    {
      title: "Periodontal classification summary",
      desc: "Clinical periodontal status counts across saved participant records.",
      export: () => downloadCsv("periodontal_distribution.csv", perio),
    },
    {
      title: "Statistical cross-tabulation (Pattern vs. Group)",
      desc: "Cross-tabulation of derived fingerprint patterns against periodontal research groups.",
      export: () => downloadCsv("pattern_vs_group_statistics.csv", crossTab),
    },
    {
      title: "Model evaluation report",
      desc: metrics.length ? `${metrics.length} locally trained model(s) available.` : "No locally trained models available yet.",
      disabled: metrics.length === 0,
      export: () =>
        downloadCsv(
          "model_evaluation_report.csv",
          metrics.map((m: any) => ({
            study_title: PROTOCOL.title,
            generated_at: generatedAt,
            algorithm: m.algorithm,
            version: m.version,
            active: m.isActive ? "Yes" : "No",
            dataset_size: m.datasetSize,
            train_size: m.trainSize,
            test_size: m.testSize,
            accuracy: m.accuracy,
            precision: m.precision,
            recall: m.recall,
            f1: m.f1,
            cv_score: m.cvScore ?? "",
          })),
        ),
    },
    {
      title: "Data completeness report",
      desc: "Eligibility, consent, periodontal, and 10-finger completion status per participant.",
      export: () => downloadCsv("data_completeness_report.csv", completeness),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Reports & exports"
        description="Every export is generated from persisted database records. Raw fingerprint images and biometric payloads are never included."
        actions={<Button onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print current page</Button>}
      />
      <ResearchDisclaimer />
      <div className="grid gap-3 md:grid-cols-2">
        {reports.map((r) => (
          <Card key={r.title}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{r.title}</CardTitle>
              <CardDescription className="text-xs">{r.desc}</CardDescription>
            </CardHeader>
            <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Authorized user: {user?.fullName ?? "—"} ({user?.role ?? "—"})</span>
              <Button size="sm" variant="outline" disabled={r.disabled} onClick={r.export}>
                <FileDown className="mr-2 h-4 w-4" />CSV
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Study: {PROTOCOL.title} · Institution: {PROTOCOL.canonicalInstitution}. Statistician exports automatically omit staff identifiers.
      </p>
    </div>
  );
}
