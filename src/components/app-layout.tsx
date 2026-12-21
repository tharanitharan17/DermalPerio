import { Link, useRouterState, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "./app-sidebar";
import { useAuth } from "@/lib/auth";
import { getRoleDisplayName } from "@/lib/types";
import { ShieldAlert, Wifi, WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export function AppLayout() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    if (!loading && !user) {
      const nextSearch = pathname && pathname !== "/login" && pathname !== "/" ? { redirect: pathname } : {};
      navigate({ to: "/login", search: nextSearch as any });
    }
  }, [user, loading, navigate, pathname]);

  if (loading || !user) return null;

  const crumbs = pathname.split("/").filter(Boolean);

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background">
        <AppSidebar />
        <div className="flex flex-1 flex-col">
          <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-card/80 px-4 backdrop-blur">
            <SidebarTrigger />
            <div className="flex items-center gap-2 text-sm">
              <Link to="/dashboard" className="font-semibold text-foreground">DermalPerio</Link>
              {crumbs.map((c, i) => (
                <span key={i} className="flex items-center gap-2 text-muted-foreground">
                  <span>/</span><span className="capitalize">{c.replace(/-/g, " ")}</span>
                </span>
              ))}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <Badge variant="outline" className="gap-1 text-xs">
                <WifiOff className="h-3 w-3" /> Local-only
              </Badge>
              <Badge variant="outline" className="gap-1 text-xs">
                <Wifi className="h-3 w-3" /> localhost
              </Badge>
              <span className="hidden text-xs text-muted-foreground md:inline">
                {user.fullName} · {getRoleDisplayName(user.role)}
              </span>
            </div>
          </header>
          <div className="no-print border-b bg-info/10 px-4 py-2 text-xs text-foreground">
            <div className="mx-auto flex max-w-7xl items-center gap-2">
              <ShieldAlert className="h-4 w-4" />
              <span>
                <strong>Local SQLite backend active (localhost:8000).</strong> Authenticated sessions, server-side RBAC, and strict
                fingerprint non-retention enforced. Original fingerprint images are never stored.
              </span>
            </div>
          </div>
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
            <Outlet />
          </main>
          <footer className="no-print border-t bg-card px-4 py-3 text-xs text-muted-foreground">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
              <span>© Institutional research use only. Runs locally; no cloud AI, no external biometric services.</span>
              <Link to="/ethics" className="text-primary hover:underline">Ethics & privacy</Link>
            </div>
          </footer>
        </div>
      </div>
    </SidebarProvider>
  );
}
