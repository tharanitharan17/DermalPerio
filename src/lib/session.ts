/**
 * In-memory-only CSRF token and session-expiration signal.
 * Never persisted to localStorage, sessionStorage, or cookies.
 */
const LOCAL_BACKEND = import.meta.env.VITE_API_BASE || "http://localhost:8000";

let csrfToken = "";
let hasAuthenticatedSession = false;
const expiredListeners = new Set<() => void>();

export function getBackendBase(): string {
  return LOCAL_BACKEND;
}

export function getCsrfToken(): string {
  return csrfToken;
}

export function setCsrfToken(token: string): void {
  csrfToken = token;
}

export function markSessionActive(active: boolean): void {
  hasAuthenticatedSession = active;
}

export function onSessionExpired(fn: () => void): () => void {
  expiredListeners.add(fn);
  return () => {
    expiredListeners.delete(fn);
  };
}

export function notifySessionExpired(): void {
  csrfToken = "";
  hasAuthenticatedSession = false;
  expiredListeners.forEach((fn) => fn());
}

export async function apiFetch(path: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const method = (init.method || "GET").toUpperCase();
  const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(init.headers as Record<string, string> | undefined),
  };
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && csrfToken) {
    headers["X-CSRF-Token"] = csrfToken;
  }
  try {
    const res = await fetch(`${LOCAL_BACKEND}${path}`, {
      ...init,
      credentials: "include",
      signal: ctl.signal,
      headers,
    });
    if (
      res.status === 401 &&
      hasAuthenticatedSession &&
      !path.startsWith("/api/auth/login") &&
      !path.startsWith("/api/auth/bootstrap-admin")
    ) {
      notifySessionExpired();
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}
