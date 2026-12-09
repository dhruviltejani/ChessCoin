import React, { useCallback, useEffect, useMemo, useState } from "react";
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

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<AuthSession | null>(() => getAuthSession());
  const [verifiedToken, setVerifiedToken] = useState<string | null>(null);

  const activeToken = session?.token ?? null;
  const isLoading = Boolean(activeToken && verifiedToken !== activeToken);

  // Sync session with same-tab auth updates, cross-tab storage changes, and tab focus expiry checks
  useEffect(() => {
    const syncFromStorage = () => {
      const next = getAuthSession();
      setSession((prev) => {
        if (
          prev?.token === next?.token &&
          prev?.user?.id === next?.user?.id &&
          prev?.user?.displayName === next?.user?.displayName &&
          prev?.user?.handle === next?.user?.handle &&
          prev?.user?.email === next?.user?.email &&
          prev?.user?.avatarPiece === next?.user?.avatarPiece &&
          prev?.user?.avatarUrl === next?.user?.avatarUrl &&
          prev?.user?.role === next?.user?.role
        ) {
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

  // Verify stored JWT against backend PostgreSQL profile on initial load or token swap
  useEffect(() => {
    if (!activeToken || verifiedToken === activeToken) {
      return;
    }

    let cancelled = false;

    apiFetch("/api/auth/me")
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (cancelled) return;

        if (res.ok && data?.success && data.user) {
          const freshUser = data.user as StoredUser;
          saveAuthSession(activeToken, freshUser);
          setSession({ token: activeToken, user: freshUser });
          setVerifiedToken(activeToken);
          return;
        }

        if (res.status === 401 || res.status === 403 || res.status === 404) {
          clearAuthSession();
          queryClient.clear();
          setSession(null);
          setVerifiedToken(null);
          return;
        }

        setVerifiedToken(activeToken);
      })
      .catch(() => {
        if (!cancelled) {
          setVerifiedToken(activeToken);
        }
      });

    return () => {
      cancelled = true;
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

    try {
      const res = await apiFetch("/api/auth/me");
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.user) {
        const freshUser = data.user as StoredUser;
        saveAuthSession(current.token, freshUser);
        setSession({ token: current.token, user: freshUser });
        setVerifiedToken(current.token);
        return freshUser;
      }

      if (res.status === 401 || res.status === 403 || res.status === 404) {
        clearAuthSession();
        queryClient.clear();
        setSession(null);
        setVerifiedToken(null);
        return null;
      }

      return current.user;
    } catch {
      return current.user;
    }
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
