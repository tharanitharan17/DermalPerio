import { createFileRoute } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_app/admin/audit")({
  component: Audit,
  head: () => ({ meta: [{ title: "Audit logs — DermalPerio" }, { name: "description", content: "Read-only research audit log." }] }),
});

function Audit() {
  const logs = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.audit(),
    () => api.audit(),
  );
  return (
    <div className="space-y-4">
      <PageHeader title="Audit logs" description="Read-only. Fingerprint images are never included in logs." />
      <Card><CardContent className="p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Event</TableHead><TableHead>Time</TableHead><TableHead>User</TableHead><TableHead>Role</TableHead><TableHead>Action</TableHead><TableHead>Participant</TableHead><TableHead>Reason</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>{logs.map(l => (
            <TableRow key={l.id}>
              <TableCell className="font-mono text-xs">{l.id}</TableCell>
              <TableCell className="text-xs">{new Date(l.timestamp).toLocaleString()}</TableCell>
              <TableCell>{l.userId}</TableCell><TableCell>{l.role}</TableCell><TableCell>{l.action}</TableCell>
              <TableCell>{l.participantId ?? "—"}</TableCell><TableCell className="max-w-xs truncate">{l.reason ?? "—"}</TableCell>
              <TableCell><Badge variant={l.status === "success" ? "default" : "destructive"}>{l.status}</Badge></TableCell>
            </TableRow>
          ))}
          {!logs.length && <TableRow><TableCell colSpan={8} className="py-10 text-center text-sm text-muted-foreground">No audit entries yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </CardContent></Card>
    </div>
  );
}
