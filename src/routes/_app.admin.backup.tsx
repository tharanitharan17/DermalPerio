import { createFileRoute } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader, StatCard } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/admin/backup")({
  component: Backup,
  head: () => ({ meta: [{ title: "Backup & recovery — DermalPerio" }, { name: "description", content: "Encrypted backups for local storage only." }] }),
});

function Backup() {
  const { user } = useAuth();
  const backups = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.backups(),
    () => api.backups(),
  );
  const last = backups[backups.length - 1];
  return (
    <div className="space-y-4">
      <PageHeader title="Backup & recovery" description="Backups are stored on approved offline encrypted drives. Fingerprint images are never included."
        actions={<Button onClick={() => { if (user) { void api.createBackup({ userId: user.id, role: user.role }).then(() => toast.success("Backup created")).catch((e: any) => toast.error(e.message)); } }}>Create encrypted backup</Button>} />
      <div className="grid gap-3 md:grid-cols-3">
        <StatCard label="Backups" value={backups.length} />
        <StatCard label="Last backup" value={last ? new Date(last.date).toLocaleDateString() : "—"} />
        <StatCard label="Integrity" value={last?.integrityVerified ? "Verified" : "—"} tone={last?.integrityVerified ? "success" : "warning"} />
      </div>
      <Card><CardHeader><CardTitle className="text-sm">Backup history</CardTitle></CardHeader><CardContent>
        <Table><TableHeader><TableRow><TableHead>ID</TableHead><TableHead>Date</TableHead><TableHead>File</TableHead><TableHead>Authorized by</TableHead><TableHead>Integrity</TableHead><TableHead>Restore tested</TableHead></TableRow></TableHeader>
          <TableBody>{backups.map(b => (
            <TableRow key={b.id}>
              <TableCell className="font-mono">{b.id}</TableCell><TableCell>{new Date(b.date).toLocaleString()}</TableCell>
              <TableCell className="font-mono text-xs">{b.fileRef}</TableCell><TableCell>{b.authorizedBy}</TableCell>
              <TableCell><Badge variant={b.integrityVerified ? "default" : "destructive"}>{b.integrityVerified ? "OK" : "Fail"}</Badge></TableCell>
              <TableCell>{b.restoreTested ? "Yes" : "No"}</TableCell>
            </TableRow>
          ))}</TableBody></Table>
      </CardContent></Card>
      <Card><CardHeader><CardTitle className="text-sm">Restore procedure</CardTitle></CardHeader>
        <CardContent className="space-y-1 text-sm text-muted-foreground">
          <p>1. Mount the offline encrypted volume on the research workstation.</p>
          <p>2. Verify integrity: <code>sha256sum backup_XXX.enc</code> against the recorded hash.</p>
          <p>3. Stop the FastAPI service: <code>systemctl --user stop dermalperio</code>.</p>
          <p>4. Decrypt and restore: <code>python scripts/restore.py --input backup_XXX.enc</code>.</p>
          <p>5. Restart and validate with <code>scripts/smoke_test.py</code>.</p>
        </CardContent>
      </Card>
    </div>
  );
}
