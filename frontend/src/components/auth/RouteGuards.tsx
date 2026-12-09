import React from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Loader2, Trophy } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import {
  getDefaultHomePath,
  getRedirectPath,
  isTournamentAdminUser,
} from "../../lib/auth";

const AuthLoadingScreen: React.FC = () => (
  <main className="min-h-screen w-full bg-[#07090e] text-white flex flex-col items-center justify-center p-4">
    <div className="flex flex-col items-center gap-4">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-400/20 bg-zinc-900 shadow-lg shadow-cyan-500/10">
        <Trophy className="h-6 w-6 text-cyan-400" />
      </div>
      <div className="flex items-center gap-2.5 text-sm font-medium text-zinc-300">
        <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
        <span>Verifying session...</span>
      </div>
    </div>
  </main>
);

interface GuardProps {
  children?: React.ReactNode;
}

/**
 * Restricts access to authenticated players only.
 * Unauthenticated visitors are redirected to `/signin` while preserving their destination URL.
 */
export const ProtectedRoute: React.FC<GuardProps> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (!isAuthenticated) {
    const requestedPath = `${location.pathname}${location.search}${location.hash}`;
    return (
      <Navigate
        to="/signin"
        replace
        state={{
          from: requestedPath,
        }}
      />
    );
  }

  return children ? <>{children}</> : <Outlet />;
};

/**
 * Restricts access exclusively to the authenticated Tournament Admin (`role === "tournament_admin"`).
 * Unauthenticated visitors are redirected to `/signin`, and non-admin players are redirected to `/dashboard`.
 */
export const TournamentAdminRoute: React.FC<GuardProps> = ({ children }) => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (!isAuthenticated) {
    const requestedPath = `${location.pathname}${location.search}${location.hash}`;
    return (
      <Navigate
        to="/signin"
        replace
        state={{
          from: requestedPath,
        }}
      />
    );
  }

  if (!isTournamentAdminUser(user)) {
    return <Navigate to="/dashboard" replace />;
  }

  return children ? <>{children}</> : <Outlet />;
};

/**
 * Wraps guest-only auth routes (such as `/signin` and `/signup`).
 * Signed-in users are forwarded to their appropriate workspace (`/admin/tournaments/manage` or `/dashboard`).
 */
export const PublicOnlyRoute: React.FC<GuardProps> = ({ children }) => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (isAuthenticated) {
    const defaultHome = getDefaultHomePath(user);
    const candidate = getRedirectPath(
      (location.state as { from?: unknown } | null)?.from,
      defaultHome
    );
    const target = isTournamentAdminUser(user)
      ? candidate.startsWith("/admin")
        ? candidate
        : "/admin/tournaments/manage"
      : candidate.startsWith("/admin")
      ? "/dashboard"
      : candidate;
    return <Navigate to={target} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
};

/**
 * Redirects unmatched routes to the user's home panel when signed in, or `/signin` when signed out.
 */
export const FallbackRedirect: React.FC = () => {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  return <Navigate to={isAuthenticated ? getDefaultHomePath(user) : "/signin"} replace />;
};
