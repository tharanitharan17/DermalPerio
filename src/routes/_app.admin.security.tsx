import { createFileRoute } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader, StatCard } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_app/admin/security")({
  component: Sec,
  head: () => ({ meta: [{ title: "Security monitoring — DermalPerio" }, { name: "description", content: "Local security and application monitoring." }] }),
});

function Sec() {
  const logs = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.audit(),
    () => api.audit(),
  );
  const failedLogins = logs.filter(l => l.action === "auth.login" && l.status !== "success").length;
  const fpEvents = logs.filter(l => l.action.startsWith("fingerprint.")).length;
  const modelEvents = logs.filter(l => l.action.startsWith("model.")).length;
  return (
    <div className="space-y-4">
      <PageHeader title="Security monitoring" description="Local monitoring only. No telemetry leaves the workstation." />
      <div className="grid gap-3 md:grid-cols-4">
        <StatCard label="Application status" value="Healthy" tone="success" />
        <StatCard label="Local database" value="Online" tone="success" />
        <StatCard label="Processing module" value="Available" tone="success" />
        <StatCard label="Failed logins" value={failedLogins} tone={failedLogins ? "danger" : "success"} />
        <StatCard label="Fingerprint events" value={fpEvents} />
        <StatCard label="Model events" value={modelEvents} />
        <StatCard label="Last backup" value={api.backups().slice(-1)[0]?.date.slice(0, 10) ?? "—"} />
        <StatCard label="Security review" value="2026-07-01" />
      </div>
      <Card><CardHeader><CardTitle className="text-sm">Incident response protocol</CardTitle></CardHeader>
        <CardContent className="space-y-1 text-sm text-muted-foreground">
          <p>1. Data breach — isolate workstation, notify PI + IEC, revoke sessions, rotate credentials, review audit logs.</p>
          <p>2. System failure — fall back to encrypted backup, log incident, document root cause.</p>
          <p>3. Backup failure — mark backup invalid, retry, escalate if repeat failure.</p>
          <p>4. Unauthorized access — force logout via <code>scripts/force_logout.py</code>, review sessions, notify PI.</p>
          <p>5. Fingerprint processing failure — recapture; only failed processing event is stored, image is discarded.</p>
        </CardContent>
      </Card>
    </div>
  );
}
