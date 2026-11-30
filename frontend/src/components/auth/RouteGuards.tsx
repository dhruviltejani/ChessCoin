import React from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Loader2, Trophy } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { getRedirectPath } from "../../lib/auth";

const AuthLoadingScreen: React.FC = () => (
  <main className="min-h-screen w-full bg-[#07090e] text-white flex flex-col items-center justify-center p-4">
    <div className="flex flex-col items-center gap-4">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-400/20 bg-zinc-900 shadow-lg shadow-cyan-500/10">
        <Trophy className="h-6 w-6 text-cyan-400" />
      </div>
      <div className="flex items-center gap-2.5 text-sm font-medium text-zinc-300">
        <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
        <span>Verifying player session...</span>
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
          authNotice: "Please sign in to access ChessCoin.",
        }}
      />
    );
  }

  return children ? <>{children}</> : <Outlet />;
};

/**
 * Wraps guest-only auth routes (such as `/signin` and `/signup`).
 * Signed-in players are automatically forwarded to their requested route or `/dashboard`.
 */
export const PublicOnlyRoute: React.FC<GuardProps> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  if (isAuthenticated) {
    const target = getRedirectPath((location.state as { from?: unknown } | null)?.from, "/dashboard");
    return <Navigate to={target} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
};

/**
 * Redirects unmatched routes to `/dashboard` when signed in, or `/signin` when signed out.
 */
export const FallbackRedirect: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <AuthLoadingScreen />;
  }

  return <Navigate to={isAuthenticated ? "/dashboard" : "/signin"} replace />;
};
