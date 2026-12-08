import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Trophy,
} from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { isTournamentAdminUser } from "../../lib/auth";
import { loginTournamentAdmin } from "../../lib/tournamentsApi";

const TournamentAdminSignin: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isAuthenticated, loginWithSession } = useAuth();

  const locationState = location.state as {
    from?: string;
    message?: string;
    unauthorizedPlayer?: boolean;
  } | null;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    locationState?.unauthorizedPlayer
      ? "Access restricted. Please sign in with Tournament Admin credentials."
      : null
  );

  const flashMessage = locationState?.message;
  const isLoggedInPlayer = isAuthenticated && !isTournamentAdminUser(user);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg("Please enter both your Tournament Admin email and password.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await loginTournamentAdmin(trimmedEmail, password);
      loginWithSession(result.token, result.user);

      const requested = locationState?.from;
      const target =
        typeof requested === "string" && requested.startsWith("/admin") && !requested.startsWith("/admin/signin")
          ? requested
          : "/admin/tournaments/manage";

      navigate(target, {
        replace: true,
        state: {
          message: "Signed in as Tournament Admin.",
        },
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Invalid tournament admin credentials. Access denied."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen w-full bg-[#07090e] text-white flex flex-col justify-between items-center relative overflow-x-hidden overflow-y-auto selection:bg-cyan-500/30 selection:text-cyan-200 px-4 py-6">
      {/* Ambient glows */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="absolute top-[15%] left-1/2 -translate-x-1/2 h-80 w-80 rounded-full bg-cyan-500/10 blur-[120px]" />
        <div className="absolute bottom-[10%] left-1/2 -translate-x-1/2 h-72 w-72 rounded-full bg-amber-500/8 blur-[120px]" />
      </div>

      {/* Top Logo */}
      <header className="relative z-10 flex w-full items-center justify-center pt-1 pb-2 shrink-0">
        <div className="flex items-center gap-3 select-none">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/25 bg-[#10232e] shadow-lg shadow-cyan-500/10">
            <Trophy className="h-5 w-5 text-cyan-400" />
          </div>
          <div className="flex flex-col">
            <span className="text-xl font-bold tracking-tight leading-tight">
              Chess<span className="text-cyan-400">Coin</span>
            </span>
            <span className="text-[11px] font-medium text-zinc-400 leading-tight">
              Tournament Admin
            </span>
          </div>
        </div>
      </header>

      {/* Main Card */}
      <div className="relative z-10 flex w-full flex-1 items-center justify-center my-auto py-4">
        <section className="w-full max-w-[430px] rounded-2xl sm:rounded-3xl border border-zinc-800/80 bg-[#0d121c]/95 shadow-[0_25px_70px_-15px_rgba(0,0,0,0.95)] backdrop-blur-2xl p-6 sm:p-8">
          <div className="flex justify-center mb-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-[11px] font-semibold text-cyan-400">
              <span className="h-2 w-2 rounded-full bg-cyan-400" />
              Restricted Admin Access
            </div>
          </div>

          <div className="text-center mb-6">
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Tournament Admin Sign In
            </h1>
            <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed max-w-xs mx-auto">
              Enter your authorized Tournament Admin credentials to create and manage ChessCoin tournaments.
            </p>
          </div>

          {flashMessage && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{flashMessage}</span>
            </div>
          )}

          {errorMsg && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="admin-email"
                className="block text-xs font-medium text-zinc-300 mb-1.5"
              >
                Admin Email
              </label>
              <div className="relative flex items-center w-full rounded-xl bg-[#07090e] border border-zinc-800 focus-within:border-cyan-500/60 focus-within:ring-1 focus-within:ring-cyan-500/20 transition h-11 px-3.5">
                <Mail className="h-4 w-4 text-zinc-500 shrink-0 mr-2.5" />
                <input
                  id="admin-email"
                  name="email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="admin@chesscoin.org"
                  autoComplete="username"
                  autoCapitalize="none"
                  className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-600 outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-xs font-medium text-zinc-300 mb-1.5"
              >
                Password
              </label>
              <div className="relative flex items-center w-full rounded-xl bg-[#07090e] border border-zinc-800 focus-within:border-cyan-500/60 focus-within:ring-1 focus-within:ring-cyan-500/20 transition h-11 px-3.5">
                <Lock className="h-4 w-4 text-zinc-500 shrink-0 mr-2.5" />
                <input
                  id="admin-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="••••••••••••"
                  autoComplete="current-password"
                  className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-600 outline-none pr-8"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3.5 text-zinc-500 hover:text-zinc-300 transition cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-11 mt-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.99] shadow-lg shadow-cyan-500/20 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-zinc-950" />
                  <span>Verifying Admin...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4 stroke-[2.2]" />
                  <span>Access Tournament Admin</span>
                </>
              )}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-zinc-800/80 flex items-center justify-between text-xs">
            {isLoggedInPlayer ? (
              <Link
                to="/dashboard"
                className="text-zinc-400 hover:text-cyan-400 inline-flex items-center gap-1.5 transition"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Return to Player Dashboard</span>
              </Link>
            ) : (
              <Link
                to="/signin"
                className="text-zinc-400 hover:text-cyan-400 inline-flex items-center gap-1.5 transition"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Player Sign In</span>
              </Link>
            )}
            <span className="text-zinc-500 font-medium">Admin Gate</span>
          </div>
        </section>
      </div>

      <footer className="relative z-10 w-full text-center text-[11px] text-zinc-500">
        © 2025 ChessCoin Protocol. Tournament Administration.
      </footer>
    </main>
  );
};

export default TournamentAdminSignin;
