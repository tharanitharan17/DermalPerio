import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PROTOCOL } from "@/lib/protocol";
import type { Role } from "@/lib/types";
import { toast } from "sonner";
import { Fingerprint, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/login")({
  component: LoginPage,
  head: () => ({ meta: [{ title: "Sign in — DermalPerio" }, { name: "description", content: "Institutional research sign-in." }] }),
});

function LoginPage() {
  const { login, loginAs } = useAuth();
  const nav = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("Researcher");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      if (password.length < 8) throw new Error("Password must be at least 8 characters.");
      await login(username || "res", password);
      toast.success("Signed in");
      nav({ to: "/dashboard" });
    } catch (err: any) {
      toast.error(err.message || "Sign-in failed");
    } finally { setLoading(false); }
  }

  function demo() {
    loginAs(role);
    toast.success(`Signed in as ${role} (demo)`);
    nav({ to: "/dashboard" });
  }

  return (
    <div className="grid min-h-screen w-full lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-primary p-10 text-primary-foreground lg:flex">
        <div className="flex items-center gap-2">
          <Fingerprint className="h-6 w-6" />
          <span className="font-semibold">DermalPerio Study Console</span>
        </div>
        <div className="space-y-4">
          <h1 className="text-3xl font-semibold leading-tight">{PROTOCOL.title}</h1>
          <p className="text-primary-foreground/80">{PROTOCOL.subtitle}</p>
          <div className="mt-6 rounded-md bg-primary-foreground/10 p-4 text-sm">
            <p className="flex items-center gap-2 font-medium"><ShieldCheck className="h-4 w-4" /> Local-only research application</p>
            <p className="mt-2 text-primary-foreground/80">
              No cloud AI. No external biometric services. Original fingerprint images are never stored — only
              derived, non-invertible features are retained.
            </p>
          </div>
        </div>
        <p className="text-xs text-primary-foreground/70">Cross-sectional study · 150 participants · 3 groups × 50</p>
      </div>

      <div className="flex items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Sign in</CardTitle>
            <CardDescription>Institutional research personnel only.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={submit} className="space-y-3">
              <div>
                <Label htmlFor="u">Username</Label>
                <Input id="u" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. res" autoComplete="username" />
              </div>
              <div>
                <Label htmlFor="p">Password</Label>
                <Input id="p" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" />
                <p className="mt-1 text-xs text-muted-foreground">Minimum 8 characters. Local auth only.</p>
              </div>
              <Button type="submit" disabled={loading} className="w-full">Sign in</Button>
            </form>
            <div className="relative py-2 text-center text-xs uppercase text-muted-foreground">
              <span className="bg-card px-2">Demo access</span>
              <div className="absolute inset-x-0 top-1/2 -z-10 h-px bg-border" />
            </div>
            <div className="space-y-2">
              <Label>Sign in as</Label>
              <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(["PrincipalInvestigator", "Researcher", "Dentist", "Statistician", "Administrator"] as Role[]).map((r) => (
                    <SelectItem key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="secondary" onClick={demo} className="w-full">Continue as {role}</Button>
              <p className="text-xs text-muted-foreground">Demo shortcut only. Production build uses local authentication (bcrypt/argon2 in the FastAPI backend).</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
