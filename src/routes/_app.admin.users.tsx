import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/session";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/ui-primitives";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { Role, User } from "@/lib/types";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/admin/users")({
  component: Users,
  head: () => ({ meta: [{ title: "Users & roles — DermalPerio" }, { name: "description", content: "Manage local users and their roles." }] }),
});

const ROLES: Role[] = ["PrincipalInvestigator", "Researcher", "Dentist", "Statistician", "Administrator"];

function Users() {
  const { hasRole } = useAuth();
  const isAdmin = hasRole("Administrator");
  const [users, setUsers] = useState<User[]>([]);
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<Role>("Researcher");
  const [password, setPassword] = useState("");

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    const res = await apiFetch("/api/admin/users", { method: "GET" });
    if (res.ok) setUsers((await res.json()) as User[]);
  }, [isAdmin]);

  useEffect(() => { void loadUsers(); }, [loadUsers]);

  async function createUser(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch("/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ username, fullName, role, password }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { detail?: string };
      toast.error(err.detail || "Failed to create user.");
      return;
    }
    toast.success("User created.");
    setUsername(""); setFullName(""); setPassword("");
    await loadUsers();
  }

  async function toggleActive(u: User) {
    const res = await apiFetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      body: JSON.stringify({ active: !u.active }),
    });
    if (!res.ok) {
      toast.error("Failed to update account status.");
      return;
    }
    toast.success(`${u.username} ${u.active ? "deactivated (sessions revoked)" : "activated"}.`);
    await loadUsers();
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Users & roles" description="Server-enforced role-based access control. Passwords hashed with Argon2id." />

      {!isAdmin ? (
        <Alert variant="destructive">
          <AlertTitle>Administrator access required</AlertTitle>
          <AlertDescription>Only Administrators may view or manage user accounts.</AlertDescription>
        </Alert>
      ) : (
        <>
          <Card>
            <CardHeader><CardTitle className="text-sm">Create authorized account</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={createUser} className="grid gap-3 md:grid-cols-4">
                <div><Label>Username</Label><Input value={username} onChange={(e) => setUsername(e.target.value)} required /></div>
                <div><Label>Full name</Label><Input value={fullName} onChange={(e) => setFullName(e.target.value)} required /></div>
                <div>
                  <Label>Role</Label>
                  <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{ROLES.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div><Label>Password (min 12 chars)</Label><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={12} required /></div>
                <div className="md:col-span-4 flex justify-end"><Button type="submit">Create user</Button></div>
              </form>
            </CardContent>
          </Card>

          <Card><CardContent className="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>ID</TableHead><TableHead>Username</TableHead><TableHead>Full name</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead><TableHead></TableHead></TableRow></TableHeader>
              <TableBody>{users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="font-mono">{u.id}</TableCell><TableCell>{u.username}</TableCell>
                  <TableCell>{u.fullName}</TableCell><TableCell>{u.role}</TableCell>
                  <TableCell><Badge variant={u.active ? "default" : "secondary"}>{u.active ? "Active" : "Disabled"}</Badge></TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => void toggleActive(u)}>
                      {u.active ? "Deactivate" : "Activate"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </CardContent></Card>
        </>
      )}
    </div>
  );
}
