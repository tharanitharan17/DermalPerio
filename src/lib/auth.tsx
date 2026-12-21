import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";
import { apiFetch, markSessionActive, onSessionExpired, setCsrfToken } from "./session";
import type { Role, User } from "./types";

interface Ctx {
  user: User | null;
  loading: boolean;
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  login: (username: string, password: string, totpCode?: string) => Promise<User>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<User | null>;
  hasRole: (...roles: Role[]) => boolean;
}

const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);

  async function refreshSession(): Promise<User | null> {
    try {
      const res = await apiFetch("/api/auth/me", { method: "GET" }, 5000);
      if (!res.ok) {
        setUser(null);
        setCsrfToken("");
        markSessionActive(false);
        return null;
      }
      const data = (await res.json()) as { user: User; csrfToken: string };
      setUser(data.user);
      setCsrfToken(data.csrfToken || "");
      markSessionActive(true);
      setSessionExpired(false);
      await api.hydrate(data.user.role);
      return data.user;
    } catch {
      setUser(null);
      setCsrfToken("");
      markSessionActive(false);
      api.clear();
      return null;
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshSession();
    return onSessionExpired(() => {
      setUser(null);
      setSessionExpired(true);
      api.clear();
    });
  }, []);

  async function login(username: string, password: string, totpCode?: string): Promise<User> {
    setSessionExpired(false);
    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password, totpCode: totpCode || undefined }),
    });
    if (!res.ok) {
      let msg = "Invalid credentials.";
      try {
        const body = (await res.json()) as { detail?: string };
        if (body.detail) msg = body.detail;
      } catch {
        /* ignore */
      }
      throw new Error(msg);
    }
    const data = (await res.json()) as { user: User; csrfToken: string };
    setCsrfToken(data.csrfToken || "");

    // Verify cookie & session roundtrip via GET /api/auth/me before confirming login
    const verified = await refreshSession();
    if (!verified) {
      throw new Error("Session cookie verification failed (/api/auth/me returned unauthorized).");
    }
    return verified;
  }

  async function logout() {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* ignore network errors on logout */
    } finally {
      markSessionActive(false);
      setUser(null);
      setCsrfToken("");
      setSessionExpired(false);
      api.clear();
    }
  }

  const value = useMemo<Ctx>(
    () => ({
      user,
      loading,
      sessionExpired,
      clearSessionExpired: () => setSessionExpired(false),
      login,
      logout,
      refreshSession,
      hasRole: (...roles) => !!user && roles.includes(user.role),
    }),
    [user, loading, sessionExpired],
  );

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
