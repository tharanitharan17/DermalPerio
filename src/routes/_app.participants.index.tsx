import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { subscribe } from "@/lib/store";
import { PageHeader } from "@/components/ui-primitives";
import { getStudyGroupLabel, PROTOCOL } from "@/lib/protocol";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { downloadCsv } from "@/lib/csv";

export const Route = createFileRoute("/_app/participants/")({
  component: List,
  head: () => ({ meta: [{ title: "Participants — DermalPerio" }, { name: "description", content: "Anonymized participant list." }] }),
});

function List() {
  const rows = useSyncExternalStore(
    (cb) => { const u = subscribe(cb); return () => { u(); }; },
    () => api.participants(),
    () => api.participants(),
  );
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");

  const filtered = useMemo(() => rows.filter((r) => {
    if (q) {
      const needle = q.toLowerCase();
      if (!r.id.toLowerCase().includes(needle)) return false;
    }
    if (group !== "all" && r.group !== group) return false;
    if (status !== "all" && r.status !== status) return false;
    return true;
  }), [rows, q, group, status]);

  return (
    <div>
      <PageHeader title="Participants" description="Anonymized identifiers only. No personal names are stored in the research dataset."
        actions={<>
          <Button variant="outline" onClick={() => downloadCsv("participants.csv", filtered.map((r) => ({
            participant_id: r.id,
            study_group: getStudyGroupLabel(r.group),
            age: r.age,
            gender: r.gender,
            institution: r.institution,
            fingerprint_pattern: r.fingerprint.pattern ?? "",
            periodontal_status: r.periodontal.status ?? "",
            susceptibility: r.susceptibility ?? "",
            status: r.status,
          })))}>Export CSV</Button>
          <Button asChild><Link to="/participants/new">Register</Link></Button>
        </>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input placeholder="Search Participant ID..." value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <Select value={group} onValueChange={setGroup}>
          <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All groups</SelectItem>
            {PROTOCOL.groups.map((g) => (
              <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {["Draft","EligibilityPending","Ineligible","ConsentPending","PeriodontalPending","FingerprintPending","ReadyForReview","Completed","Locked","Withdrawn"].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead><TableHead>Group</TableHead><TableHead>Age</TableHead>
              <TableHead>Case/Control</TableHead><TableHead>Perio.</TableHead><TableHead>Pattern</TableHead>
              <TableHead>Susceptibility</TableHead><TableHead>Status</TableHead><TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-mono">{r.id}</TableCell>
                <TableCell className="text-xs">{getStudyGroupLabel(r.group)}</TableCell>
                <TableCell>{r.age}</TableCell>
                <TableCell>{r.category ?? "—"}</TableCell>
                <TableCell>{r.periodontal.status ?? "—"}</TableCell>
                <TableCell>{r.fingerprint.pattern ?? "—"}</TableCell>
                <TableCell>{r.susceptibility ? (
                  <Badge variant="outline" className={
                    r.susceptibility === "Low" ? "border-success text-success" :
                    r.susceptibility === "Medium" ? "border-warning text-warning" :
                    "border-destructive text-destructive"
                  }>{r.susceptibility}</Badge>
                ) : "—"}</TableCell>
                <TableCell><Badge variant="secondary" className="text-xs">{r.status}</Badge></TableCell>
                <TableCell className="text-right"><Button asChild variant="ghost" size="sm"><Link to="/participants/$id" params={{ id: r.id }}>View</Link></Button></TableCell>
              </TableRow>
            ))}
            {!filtered.length && (
              <TableRow><TableCell colSpan={9} className="py-10 text-center text-sm text-muted-foreground">No participants match your filters.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
