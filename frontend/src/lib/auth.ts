export type UserRole = "player" | "tournament_admin";

export interface StoredUser {
  id: string;
  displayName: string;
  handle: string;
  email: string;
  avatarPiece?: string;
  avatarUrl?: string;
  role?: UserRole;
  createdAt?: string;
}

export function isTournamentAdminUser(user?: StoredUser | null): boolean {
  return user?.role === "tournament_admin";
}

export function getDefaultHomePath(user?: StoredUser | null): string {
  return isTournamentAdminUser(user) ? "/admin/tournaments/manage" : "/dashboard";
}

export interface AuthSession {
  token: string;
  user: StoredUser;
}

const AUTH_STORAGE_KEY = "chesscoin_auth_session";
const AUTH_CHANGE_EVENT = "chesscoin:auth-change";

const AUTH_ONLY_PATHS = new Set([
  "/",
  "/signin",
  "/signup",
  "/forgot-password",
  "/forget-password",
  "/complete-profile",
  "/admin/signin",
  "/admin/login",
]);

function notifyAuthChange(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
}

/**
 * Check client-side whether a JWT is malformed or past its `exp` claim.
 * Note: Signature verification still happens on the backend via `/api/auth/me`.
 */
export function isTokenExpired(token: string): boolean {
  if (!token || typeof token !== "string") return true;
  const parts = token.split(".");
  if (parts.length !== 3) return true;

  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const payloadJson = atob(padded);
    const payload = JSON.parse(payloadJson) as { exp?: unknown; sub?: unknown };
    if (typeof payload.sub !== "string" || !payload.sub) {
      return true;
    }
    if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
      return Date.now() >= payload.exp * 1000;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * Resolve a safe internal redirect path from router `location.state.from`.
 */
export function getRedirectPath(from: unknown, fallback = "/dashboard"): string {
  let candidate = "";
  if (typeof from === "string") {
    candidate = from;
  } else if (from && typeof from === "object") {
    const loc = from as { pathname?: unknown; search?: unknown; hash?: unknown };
    if (typeof loc.pathname === "string") {
      candidate = `${loc.pathname}${typeof loc.search === "string" ? loc.search : ""}${
        typeof loc.hash === "string" ? loc.hash : ""
      }`;
    }
  }

  // Prevent open redirects (e.g. //evil.com or external URLs)
  if (!candidate.startsWith("/") || candidate.startsWith("//")) {
    return fallback;
  }

  const pathOnly = candidate.split(/[?#]/)[0].toLowerCase();
  if (AUTH_ONLY_PATHS.has(pathOnly)) {
    return fallback;
  }

  return candidate;
}

/**
 * Persist the authenticated user's JWT token and profile in localStorage.
 */
export function saveAuthSession(token: string, user: StoredUser): void {
  if (typeof window === "undefined") return;
  try {
    const payload: AuthSession = { token, user };
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(payload));
    notifyAuthChange();
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

/**
 * Read the stored authentication session from localStorage, clearing expired tokens.
 */
export function getAuthSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (
      typeof parsed?.token === "string" &&
      parsed.token &&
      parsed.user?.id &&
      !isTokenExpired(parsed.token)
    ) {
      return parsed as AuthSession;
    }
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
}

export function getAuthToken(): string | null {
  return getAuthSession()?.token ?? null;
}

export function getStoredUser(): StoredUser | null {
  return getAuthSession()?.user ?? null;
}

export function clearAuthSession(): void {
  if (typeof window === "undefined") return;
  try {
    const hadSession = window.localStorage.getItem(AUTH_STORAGE_KEY) !== null;
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
    if (hadSession) {
      notifyAuthChange();
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Subscribe to same-tab and cross-tab authentication session updates.
 */
export function subscribeAuthChange(listener: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === AUTH_STORAGE_KEY) {
      listener();
    }
  };

  window.addEventListener(AUTH_CHANGE_EVENT, listener);
  window.addEventListener("storage", handleStorage);

  return () => {
    window.removeEventListener(AUTH_CHANGE_EVENT, listener);
    window.removeEventListener("storage", handleStorage);
  };
}
