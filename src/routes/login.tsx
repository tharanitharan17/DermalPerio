import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { apiFetch } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { PROTOCOL } from "@/lib/protocol";
import { toast } from "sonner";
import { Fingerprint, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/login")({
  component: LoginPage,
  head: () => ({ meta: [{ title: "Sign in — DermalPerio" }, { name: "description", content: "Institutional research sign-in." }] }),
});

function LoginPage() {
  const { login, refreshSession, sessionExpired, clearSessionExpired } = useAuth();
  const nav = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch("/api/auth/setup-status", { method: "GET" }, 4000);
        if (res.ok) {
          const data = (await res.json()) as { needsAdminSetup: boolean };
          setNeedsAdminSetup(data.needsAdminSetup);
          if (data.needsAdminSetup) clearSessionExpired();
        }
      } catch {
        /* ignore */
      }
    })();
  }, [clearSessionExpired]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    clearSessionExpired();
    try {
      if (needsAdminSetup) {
        if (password.length < 12) throw new Error("Administrator password must be at least 12 characters.");
        const res = await apiFetch("/api/auth/bootstrap-admin", {
          method: "POST",
          body: JSON.stringify({ username, fullName, password }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { detail?: string };
          throw new Error(err.detail || "Administrator setup failed.");
        }
        const verified = await refreshSession();
        if (!verified) {
          throw new Error("Administrator created, but session verification failed.");
        }
        toast.success("Initial Administrator account created.");
        nav({ to: "/dashboard" });
        return;
      }

      await login(username, password, totpCode.trim() || undefined);
      toast.success("Signed in");
      nav({ to: "/dashboard" });
    } catch (err: any) {
      toast.error(err.message || "Sign-in failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen w-full lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-primary p-10 text-primary-foreground lg:flex">
        <div className="flex items-center gap-2">
          <Fingerprint className="h-6 w-6" />
          <span className="font-semibold">DermalPerio Study Console · {PROTOCOL.canonicalInstitution}</span>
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
            <CardTitle>{needsAdminSetup ? "Initial Administrator Setup" : "Sign in"}</CardTitle>
            <CardDescription>
              {needsAdminSetup
                ? "Create the first local Administrator account to initialize role-based access control."
                : "Institutional research personnel only."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {sessionExpired && (
              <Alert variant="destructive">
                <AlertTitle>Session expired</AlertTitle>
                <AlertDescription>Your session expired or was invalidated. Please sign in again.</AlertDescription>
              </Alert>
            )}
            <form onSubmit={submit} className="space-y-3">
              {needsAdminSetup && (
                <div>
                  <Label htmlFor="fn">Full name</Label>
                  <Input id="fn" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Administrator Name" required />
                </div>
              )}
              <div>
                <Label htmlFor="u">Username</Label>
                <Input id="u" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Assigned username" autoComplete="username" required />
              </div>
              <div>
                <Label htmlFor="p">Password</Label>
                <Input id="p" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••••" autoComplete="current-password" required />
                <p className="mt-1 text-xs text-muted-foreground">
                  {needsAdminSetup ? "Minimum 12 characters. Hashed with Argon2id." : "Verified by local server (Argon2id + HttpOnly session)."}
                </p>
              </div>
              {!needsAdminSetup && (
                <div>
                  <Label htmlFor="mfa">Authenticator code (if MFA enabled)</Label>
                  <Input id="mfa" inputMode="numeric" maxLength={6} value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="6-digit code (optional)" />
                </div>
              )}
              <Button type="submit" disabled={loading} className="w-full">
                {needsAdminSetup ? "Create Administrator & Sign in" : "Sign in"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
