export interface StoredUser {
  id: string;
  displayName: string;
  handle: string;
  email: string;
  avatarPiece?: string;
  avatarUrl?: string;
  createdAt?: string;
}

export interface AuthSession {
  token: string;
  user: StoredUser;
}

const AUTH_STORAGE_KEY = "chesscoin_auth_session";

/**
 * Persist the authenticated user's JWT token and profile in localStorage.
 */
export function saveAuthSession(token: string, user: StoredUser): void {
  if (typeof window === "undefined") return;
  try {
    const payload: AuthSession = { token, user };
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

/**
 * Read the stored authentication session from localStorage.
 */
export function getAuthSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (typeof parsed?.token === "string" && parsed.token && parsed.user?.id) {
      return parsed as AuthSession;
    }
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
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
