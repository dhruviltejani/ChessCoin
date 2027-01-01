import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../lib/api";
import { queryClient } from "../lib/queryClient";
import {
  clearAuthSession,
  getAuthSession,
  saveAuthSession,
  subscribeAuthChange,
  type AuthSession,
  type StoredUser,
} from "../lib/auth";
import { AuthContext, type AuthContextValue } from "./authContext";

const SESSION_VERIFY_TIMEOUT_MS = 10_000;

function isSameStoredUser(
  a?: StoredUser | null,
  b?: StoredUser | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.displayName === b.displayName &&
    a.handle === b.handle &&
    a.email === b.email &&
    a.avatarPiece === b.avatarPiece &&
    a.avatarUrl === b.avatarUrl &&
    a.role === b.role &&
    a.createdAt === b.createdAt
  );
}

type VerifyMeResult =
  | { status: "ok"; user: StoredUser }
  | { status: "unauthorized" }
  | { status: "transient_error" };

async function fetchCurrentUserProfile(
  externalSignal?: AbortSignal
): Promise<VerifyMeResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SESSION_VERIFY_TIMEOUT_MS);
  const handleExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", handleExternalAbort, { once: true });

  try {
    const res = await apiFetch("/api/auth/me", { signal: controller.signal });
    const data = await res.json().catch(() => null);

    if (res.ok && data?.success && data.user) {
      return { status: "ok", user: data.user as StoredUser };
    }

    if (res.status === 401 || res.status === 403 || res.status === 404) {
      return { status: "unauthorized" };
    }

    return { status: "transient_error" };
  } catch {
    return { status: "transient_error" };
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", handleExternalAbort);
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<AuthSession | null>(() => getAuthSession());
  const [verifiedToken, setVerifiedToken] = useState<string | null>(null);
  const sessionRef = useRef<AuthSession | null>(session);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const activeToken = session?.token ?? null;
  // Optimistic hydration: render immediately from a valid cached session and verify in the background
  const isLoading = Boolean(activeToken && !session?.user);

  // Sync session with same-tab auth updates, cross-tab storage changes, and tab focus expiry checks
  useEffect(() => {
    const syncFromStorage = () => {
      const next = getAuthSession();
      setSession((prev) => {
        if (prev?.token === next?.token && isSameStoredUser(prev?.user, next?.user)) {
          return prev;
        }
        return next;
      });
      if (!next) {
        setVerifiedToken(null);
        queryClient.clear();
      }
    };

    const unsubscribe = subscribeAuthChange(syncFromStorage);
    window.addEventListener("focus", syncFromStorage);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", syncFromStorage);
    };
  }, []);

  // Verify stored JWT against backend PostgreSQL profile in the background on load or token swap
  useEffect(() => {
    if (!activeToken || verifiedToken === activeToken) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    fetchCurrentUserProfile(controller.signal).then((result) => {
      if (cancelled) return;

      if (result.status === "ok") {
        const current = sessionRef.current;
        if (current?.token !== activeToken || !isSameStoredUser(current.user, result.user)) {
          saveAuthSession(activeToken, result.user);
          setSession({ token: activeToken, user: result.user });
        }
        setVerifiedToken(activeToken);
        return;
      }

      if (result.status === "unauthorized") {
        clearAuthSession();
        queryClient.clear();
        setSession(null);
        setVerifiedToken(null);
        return;
      }

      setVerifiedToken(activeToken);
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeToken, verifiedToken]);

  const loginWithSession = useCallback((token: string, user: StoredUser) => {
    queryClient.clear();
    setVerifiedToken(token);
    saveAuthSession(token, user);
    setSession({ token, user });
  }, []);

  const logout = useCallback(() => {
    clearAuthSession();
    queryClient.clear();
    setSession(null);
    setVerifiedToken(null);
  }, []);

  const refreshUser = useCallback(async (): Promise<StoredUser | null> => {
    const current = getAuthSession();
    if (!current?.token) {
      setSession(null);
      setVerifiedToken(null);
      return null;
    }

    const result = await fetchCurrentUserProfile();
    if (result.status === "ok") {
      if (!isSameStoredUser(current.user, result.user)) {
        saveAuthSession(current.token, result.user);
        setSession({ token: current.token, user: result.user });
      }
      setVerifiedToken(current.token);
      return result.user;
    }

    if (result.status === "unauthorized") {
      clearAuthSession();
      queryClient.clear();
      setSession(null);
      setVerifiedToken(null);
      return null;
    }

    return current.user;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      token: session?.token ?? null,
      isAuthenticated: Boolean(session?.token && session?.user),
      isLoading,
      loginWithSession,
      logout,
      refreshUser,
    }),
    [session, isLoading, loginWithSession, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
