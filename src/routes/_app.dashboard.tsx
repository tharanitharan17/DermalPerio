import { createFileRoute, Link } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { subscribe } from "@/lib/store";
import { api } from "@/lib/api";
import { PROTOCOL } from "@/lib/protocol";
import { PageHeader, StatCard, ResearchDisclaimer } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const Route = createFileRoute("/_app/dashboard")({
  component: Dashboard,
  head: () => ({ meta: [{ title: "Research dashboard — DermalPerio" }, { name: "description", content: "Overview of participants, patterns, and study progress." }] }),
});

function useSnap() {
  return useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.dashboard(),
    () => api.dashboard(),
  );
}

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

function Dashboard() {
  const d = useSnap();
  const patternData = Object.entries(d.patterns).map(([name, value]) => ({ name, value }));
  const perioData = Object.entries(d.periodontal).map(([name, value]) => ({ name, value }));
  const suscData = Object.entries(d.susceptibility).map(([name, value]) => ({ name, value }));
  const groupProgress = d.groups.map((g) => ({ name: `Group ${g.id}`, completed: g.completed, remaining: g.remaining }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Research dashboard"
        description={`${PROTOCOL.title}. Cross-sectional study: 150 participants across 3 groups.`}
        actions={<Button asChild><Link to="/participants/new">Register participant</Link></Button>}
      />
      <ResearchDisclaimer />

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total participants" value={`${d.total} / ${d.target}`} hint={`${d.overallProgress}% of protocol`} />
        <StatCard label="Pending fingerprint" value={d.pendingFingerprint} tone="warning" />
        <StatCard label="Pending periodontal" value={d.pendingPeriodontal} tone="warning" />
        <StatCard label="Completed" value={d.groups.reduce((a, g) => a + g.completed, 0)} tone="success" />
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {d.groups.map((g) => (
          <Card key={g.id}>
            <CardHeader><CardTitle className="text-sm">Group {g.id}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <div className="flex items-end justify-between">
                <div className="text-2xl font-semibold">{g.completed} <span className="text-sm text-muted-foreground">/ {g.target}</span></div>
                <div className="text-xs text-muted-foreground">{g.remaining} remaining</div>
              </div>
              <Progress value={g.progress} />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        <StatCard label="Healthy" value={d.periodontal.Healthy} tone="success" />
        <StatCard label="Gingivitis" value={d.periodontal.Gingivitis} tone="warning" />
        <StatCard label="Periodontitis" value={d.periodontal.Periodontitis} tone="danger" />
        <StatCard label="Whorl" value={d.patterns.Whorl} tone="info" />
        <StatCard label="Loop" value={d.patterns.Loop} tone="info" />
        <StatCard label="Arch" value={d.patterns.Arch} tone="info" />
        <StatCard label="Low susceptibility" value={d.susceptibility.Low} tone="success" />
        <StatCard label="Medium susceptibility" value={d.susceptibility.Medium} tone="warning" />
        <StatCard label="High susceptibility" value={d.susceptibility.High} tone="danger" />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card><CardHeader><CardTitle className="text-sm">Fingerprint pattern distribution</CardTitle></CardHeader><CardContent className="h-64">
          <ResponsiveContainer><PieChart><Tooltip /><Legend /><Pie data={patternData} dataKey="value" nameKey="name" outerRadius={80} label>
            {patternData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
          </Pie></PieChart></ResponsiveContainer>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm">Periodontal status distribution</CardTitle></CardHeader><CardContent className="h-64">
          <ResponsiveContainer><BarChart data={perioData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis /><Tooltip /><Bar dataKey="value" fill="var(--chart-1)" /></BarChart></ResponsiveContainer>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm">Susceptibility distribution</CardTitle></CardHeader><CardContent className="h-64">
          <ResponsiveContainer><BarChart data={suscData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis /><Tooltip />
            <Bar dataKey="value">
              {suscData.map((row, i) => <Cell key={i} fill={row.name === "Low" ? "var(--success)" : row.name === "Medium" ? "var(--warning)" : "var(--destructive)"} />)}
            </Bar>
          </BarChart></ResponsiveContainer>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm">Study group progress</CardTitle></CardHeader><CardContent className="h-64">
          <ResponsiveContainer><BarChart data={groupProgress}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis /><Tooltip /><Legend />
            <Bar dataKey="completed" stackId="a" fill="var(--chart-3)" />
            <Bar dataKey="remaining" stackId="a" fill="var(--chart-4)" />
          </BarChart></ResponsiveContainer>
        </CardContent></Card>
      </div>
    </div>
  );
}
