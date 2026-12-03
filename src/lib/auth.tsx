import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { store } from "./store";
import type { Role, User } from "./types";

const KEY = "dd-perio.session.v1";
const IDLE_MS = 15 * 60 * 1000;

interface Session { user: User; loginAt: string; }
interface Ctx {
  user: User | null;
  login: (username: string, _password: string) => Promise<User>;
  loginAs: (role: Role) => User; // demo helper
  logout: () => void;
  hasRole: (...roles: Role[]) => boolean;
}
const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const raw = typeof window !== "undefined" ? sessionStorage.getItem(KEY) : null;
      if (raw) { const s: Session = JSON.parse(raw); setUser(s.user); }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!user) return;
    const reset = () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => logout(), IDLE_MS);
    };
    const events = ["mousemove", "keydown", "click", "scroll"];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => { events.forEach((e) => window.removeEventListener(e, reset)); if (idleTimer.current) clearTimeout(idleTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  function persist(u: User | null) {
    if (typeof window === "undefined") return;
    if (u) sessionStorage.setItem(KEY, JSON.stringify({ user: u, loginAt: new Date().toISOString() }));
    else sessionStorage.removeItem(KEY);
  }

  async function login(username: string) {
    const u = store.users().find((x) => x.username === username);
    if (!u) throw new Error("Invalid credentials");
    setUser(u); persist(u);
    store.log({ userId: u.id, role: u.role, action: "auth.login", status: "success" });
    return u;
  }
  function loginAs(role: Role) {
    const u = store.users().find((x) => x.role === role)!;
    setUser(u); persist(u);
    store.log({ userId: u.id, role: u.role, action: "auth.login", status: "success", reason: "demo role select" });
    return u;
  }
  function logout() {
    if (user) store.log({ userId: user.id, role: user.role, action: "auth.logout", status: "success" });
    setUser(null); persist(null);
  }

  const value = useMemo<Ctx>(() => ({
    user, login, loginAs, logout,
    hasRole: (...roles) => !!user && roles.includes(user.role),
  }), [user]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
