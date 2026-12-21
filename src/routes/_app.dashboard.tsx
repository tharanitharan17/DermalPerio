import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState, useSyncExternalStore } from "react";
import { subscribe } from "@/lib/store";
import { api } from "@/lib/api";
import { getStudyGroupLabel, PROTOCOL } from "@/lib/protocol";
import { EmptyState, PageHeader, StatCard, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const Route = createFileRoute("/_app/dashboard")({
  component: Dashboard,
  head: () => ({ meta: [{ title: "Research dashboard — DermalPerio" }, { name: "description", content: "Overview of participants, patterns, and study progress." }] }),
});

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

function Dashboard() {
  const allRows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const metrics = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.metrics(),
    () => api.metrics(),
  );

  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");

  const rows = useMemo(() => {
    return allRows.filter((r) => {
      if (groupFilter !== "all" && r.group !== groupFilter) return false;
      const regDay = (r.registrationDate || "").slice(0, 10);
      if (dateFrom && regDay && regDay < dateFrom) return false;
      if (dateTo && regDay && regDay > dateTo) return false;
      return true;
    });
  }, [allRows, groupFilter, dateFrom, dateTo]);

  const stats = useMemo(() => {
    const total = rows.length;
    const nonWithdrawn = rows.filter((r) => r.status !== "Withdrawn");
    const groups = PROTOCOL.groups.map((g) => {
      const assigned = rows.filter((r) => r.group === g.id).length;
      const completed = rows.filter((r) => r.group === g.id && (r.status === "Completed" || r.status === "Locked")).length;
      const pct = total > 0 ? Math.round((assigned / total) * 1000) / 10 : 0;
      return {
        id: g.id,
        name: g.name,
        target: g.target,
        assigned,
        percentage: pct,
        completed,
        remaining: Math.max(0, g.target - completed),
        progress: Math.min(100, Math.round((completed / g.target) * 100)),
      };
    });
    const consentCompleted = nonWithdrawn.filter((r) => r.consent?.obtained).length;
    const eligibleCount = nonWithdrawn.filter((r) => r.eligibility?.eligible).length;
    const fpCompleted = nonWithdrawn.filter((r) => r.fingerprint?.extracted).length;
    const perioCompleted = nonWithdrawn.filter((r) => !!r.periodontal?.status).length;
    const completedAll = nonWithdrawn.filter((r) => r.status === "Completed" || r.status === "Locked").length;

    const periodontal = {
      Healthy: rows.filter((r) => r.periodontal?.status === "Healthy").length,
      Gingivitis: rows.filter((r) => r.periodontal?.status === "Gingivitis").length,
      Periodontitis: rows.filter((r) => r.periodontal?.status === "Periodontitis").length,
    };
    const patterns = {
      Loop: rows.filter((r) => r.fingerprint?.pattern === "Loop").length,
      Whorl: rows.filter((r) => r.fingerprint?.pattern === "Whorl").length,
      Arch: rows.filter((r) => r.fingerprint?.pattern === "Arch").length,
      "Unknown / Unclear": rows.filter((r) => r.fingerprint?.pattern === "Unclear" || r.fingerprint?.pattern === "Unknown").length,
    };
    const patternVsGroup = (["Loop", "Whorl", "Arch"] as const).map((pat) => ({
      pattern: pat,
      "Group I — Healthy": rows.filter((r) => r.fingerprint?.pattern === pat && r.group === "I").length,
      "Group II — Gingivitis": rows.filter((r) => r.fingerprint?.pattern === pat && r.group === "II").length,
      "Group III — Periodontitis": rows.filter((r) => r.fingerprint?.pattern === pat && r.group === "III").length,
    }));
    const demographics = (["Female", "Male", "Other", "Undisclosed"] as const).map((g) => ({
      name: g,
      value: rows.filter((r) => r.gender === g).length,
    })).filter((d) => d.value > 0);
    const completenessData = [
      { stage: "Consent", complete: consentCompleted, missing: Math.max(0, nonWithdrawn.length - consentCompleted) },
      { stage: "Eligible", complete: eligibleCount, missing: Math.max(0, nonWithdrawn.length - eligibleCount) },
      { stage: "Periodontal", complete: perioCompleted, missing: Math.max(0, nonWithdrawn.length - perioCompleted) },
      { stage: "Fingerprint", complete: fpCompleted, missing: Math.max(0, nonWithdrawn.length - fpCompleted) },
    ];

    return {
      total,
      groups,
      consentCompleted,
      eligibleCount,
      fpCompleted,
      perioCompleted,
      completedAll,
      pendingFingerprint: Math.max(0, nonWithdrawn.length - fpCompleted),
      pendingPeriodontal: Math.max(0, nonWithdrawn.length - perioCompleted),
      periodontal,
      patterns,
      patternVsGroup,
      demographics,
      completenessData,
    };
  }, [rows]);

  const patternData = Object.entries(stats.patterns).map(([name, value]) => ({ name, value })).filter((d) => d.value > 0);
  const groupDistData = stats.groups.map((g) => ({ name: g.name, count: g.assigned, completed: g.completed }));
  const activeModel = (metrics as any[]).find((m) => m.isActive) ?? metrics[0] ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Research dashboard"
        description={`${PROTOCOL.title} · ${PROTOCOL.canonicalInstitution}. Real-time metrics computed from persisted local database records.`}
        actions={<Button asChild><Link to="/participants/new">Register participant</Link></Button>}
      />
      <ResearchDisclaimer />

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-5">
          <div className="w-56">
            <Label className="text-xs">Filter by study group</Label>
            <Select value={groupFilter} onValueChange={setGroupFilter}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All groups</SelectItem>
                {PROTOCOL.groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Registered from</Label>
            <Input type="date" className="h-9 w-40" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Registered to</Label>
            <Input type="date" className="h-9 w-40" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
          {(groupFilter !== "all" || dateFrom || dateTo) && (
            <Button variant="ghost" size="sm" onClick={() => { setGroupFilter("all"); setDateFrom(""); setDateTo(""); }}>
              Reset filters
            </Button>
          )}
        </CardContent>
      </Card>

      {rows.length === 0 ? (
        <EmptyState
          title="No matching participant records"
          description="No persisted participant records match the selected filters, or the study database is currently empty."
        />
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total participants" value={stats.total} hint={`Target ${PROTOCOL.totalParticipants} (${Math.min(100, Math.round((stats.total / PROTOCOL.totalParticipants) * 100))}%)`} />
            <StatCard label="Consent recorded" value={stats.consentCompleted} tone="success" hint={`${stats.eligibleCount} eligible`} />
            <StatCard label="Fingerprint analyzed" value={stats.fpCompleted} tone="info" hint={`${stats.pendingFingerprint} pending`} />
            <StatCard label="Completed records" value={stats.completedAll} tone="success" hint={`${stats.pendingPeriodontal} pending perio.`} />
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {stats.groups.map((g) => (
              <Card key={g.id}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{getStudyGroupLabel(g.id)}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="flex items-end justify-between">
                    <div className="text-2xl font-semibold">{g.assigned} <span className="text-sm text-muted-foreground">({g.percentage}%)</span></div>
                    <div className="text-xs text-muted-foreground">{g.completed} / {g.target} completed</div>
                  </div>
                  <Progress value={g.progress} />
                </CardContent>
              </Card>
            ))}
          </div>

          {activeModel && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Local ML model performance ({activeModel.algorithm} · {activeModel.version})</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-4">
                <div>Accuracy: <strong>{(activeModel.accuracy * 100).toFixed(1)}%</strong></div>
                <div>Precision: <strong>{(activeModel.precision * 100).toFixed(1)}%</strong></div>
                <div>Recall: <strong>{(activeModel.recall * 100).toFixed(1)}%</strong></div>
                <div>F1-score: <strong>{(activeModel.f1 * 100).toFixed(1)}%</strong></div>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-3 lg:grid-cols-2">
            <Card><CardHeader><CardTitle className="text-sm">Periodontal group distribution</CardTitle></CardHeader><CardContent className="h-64">
              <ResponsiveContainer><BarChart data={groupDistData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} /><Tooltip /><Legend />
                <Bar dataKey="count" name="Assigned" fill="var(--chart-1)" />
                <Bar dataKey="completed" name="Completed" fill="var(--chart-3)" />
              </BarChart></ResponsiveContainer>
            </CardContent></Card>

            <Card><CardHeader><CardTitle className="text-sm">Fingerprint pattern distribution</CardTitle></CardHeader><CardContent className="h-64">
              {patternData.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">No extracted patterns yet.</div>
              ) : (
                <ResponsiveContainer><PieChart><Tooltip /><Legend /><Pie data={patternData} dataKey="value" nameKey="name" outerRadius={80} label>
                  {patternData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie></PieChart></ResponsiveContainer>
              )}
            </CardContent></Card>

            <Card><CardHeader><CardTitle className="text-sm">Pattern vs. periodontal group</CardTitle></CardHeader><CardContent className="h-64">
              <ResponsiveContainer><BarChart data={stats.patternVsGroup}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="pattern" /><YAxis allowDecimals={false} /><Tooltip /><Legend />
                <Bar dataKey="Group I — Healthy" fill="var(--chart-3)" />
                <Bar dataKey="Group II — Gingivitis" fill="var(--chart-2)" />
                <Bar dataKey="Group III — Periodontitis" fill="var(--chart-1)" />
              </BarChart></ResponsiveContainer>
            </CardContent></Card>

            <Card><CardHeader><CardTitle className="text-sm">Completeness &amp; missing records</CardTitle></CardHeader><CardContent className="h-64">
              <ResponsiveContainer><BarChart data={stats.completenessData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="stage" /><YAxis allowDecimals={false} /><Tooltip /><Legend />
                <Bar dataKey="complete" name="Complete" stackId="a" fill="var(--chart-3)" />
                <Bar dataKey="missing" name="Missing / Pending" stackId="a" fill="var(--chart-4)" />
              </BarChart></ResponsiveContainer>
            </CardContent></Card>

            {stats.demographics.length > 0 && (
              <Card><CardHeader><CardTitle className="text-sm">Participant gender distribution</CardTitle></CardHeader><CardContent className="h-64">
                <ResponsiveContainer><PieChart><Tooltip /><Legend /><Pie data={stats.demographics} dataKey="value" nameKey="name" outerRadius={80} label>
                  {stats.demographics.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie></PieChart></ResponsiveContainer>
              </CardContent></Card>
            )}
          </div>
        </>
      )}
    </div>
  );
}
