import { createFileRoute } from "@tanstack/react-router";
import { api } from "@/lib/api";
import { PageHeader } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_app/admin/users")({
  component: Users,
  head: () => ({ meta: [{ title: "Users & roles — DermalPerio" }, { name: "description", content: "Manage local users and their roles." }] }),
});

function Users() {
  const users = api.users();
  return (
    <div className="space-y-4">
      <PageHeader title="Users & roles" description="Role-based access control. Passwords are hashed (bcrypt/argon2) in the local backend." />
      <Card><CardContent className="p-0">
        <Table>
          <TableHeader><TableRow><TableHead>ID</TableHead><TableHead>Username</TableHead><TableHead>Full name</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>{users.map(u => (
            <TableRow key={u.id}>
              <TableCell className="font-mono">{u.id}</TableCell><TableCell>{u.username}</TableCell>
              <TableCell>{u.fullName}</TableCell><TableCell>{u.role}</TableCell>
              <TableCell><Badge variant={u.active ? "default" : "secondary"}>{u.active ? "Active" : "Disabled"}</Badge></TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      </CardContent></Card>
      <Card><CardHeader><CardTitle className="text-sm">Role permissions summary</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p><strong>Principal Investigator</strong> — full study data view, audit, exports.</p>
          <p><strong>Researcher</strong> — register participants, capture fingerprint, view features.</p>
          <p><strong>Dentist / Periodontist</strong> — record periodontal findings only.</p>
          <p><strong>Statistician</strong> — anonymized dataset & reports; no personal identifiers.</p>
          <p><strong>Administrator</strong> — user & system config; cannot alter clinical findings.</p>
        </CardContent>
      </Card>
    </div>
  );
}
