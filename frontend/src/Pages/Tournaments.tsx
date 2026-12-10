import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BarChart2,
  Bookmark,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Eye,
  Loader2,
  Menu,
  Shield,
  Trophy,
  Users,
  X,
  Zap,
} from "lucide-react";
import Sidebar from "../components/Sidebar/Sidebar";
import { useCurrentPlayer } from "../hooks/useAuth";
import {
  cancelTournamentCheckout,
  createTournamentCheckout,
  fetchPublicTournaments,
  formatInr,
  formatTimeClassLabel,
  registerForTournament,
  verifyTournamentCheckoutSession,
  withdrawFromTournament,
  type TournamentItem,
  type TournamentTimeClass,
} from "../lib/tournamentsApi";
import {
  applyTournamentChangeToCaches,
  broadcastTournamentChange,
  invalidateTournamentCaches,
  TOURNAMENT_QUERY_OPTIONS,
} from "../lib/tournamentCache";
import { queryKeys } from "../lib/queryClient";

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.valueOf())) return "Scheduled";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getCountdownParts(targetIso: string, nowMs: number) {
  const diffMs = Math.max(0, new Date(targetIso).valueOf() - nowMs);
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { days, hours, minutes, seconds, started: diffMs === 0 };
}

function getTimeClassBadgeClasses(timeClass: TournamentTimeClass): string {
  switch (timeClass) {
    case "bullet":
      return "bg-amber-500/15 border-amber-500/35 text-amber-300";
    case "blitz":
      return "bg-cyan-500/15 border-cyan-500/35 text-cyan-300";
    case "rapid":
      return "bg-emerald-500/15 border-emerald-500/35 text-emerald-300";
    case "classical":
      return "bg-indigo-500/15 border-indigo-500/35 text-indigo-300";
  }
}

function sortTournaments(
  list: TournamentItem[],
  sortBy: "start-time" | "prize" | "entry"
): TournamentItem[] {
  return [...list].sort((a, b) => {
    if (sortBy === "prize") return b.prizePool - a.prizePool;
    if (sortBy === "entry") return a.entryFee - b.entryFee;
    return new Date(a.startsAt).valueOf() - new Date(b.startsAt).valueOf();
  });
}

export const Tournaments: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const handledStripeSessionRef = useRef<string | null>(null);
  const handledStripeCancelRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<
    "all" | "live" | "upcoming" | "high-stakes"
  >("all");
  const [sortBy, setSortBy] = useState<"start-time" | "prize" | "entry">("start-time");
  const [sortDropdownOpen, setSortDropdownOpen] = useState(false);

  const [notification, setNotification] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    const paymentStatus = params.get("payment");
    if (paymentStatus === "cancelled") {
      return "Payment cancelled. No charge was made.";
    }
    if (paymentStatus === "success" && !params.get("session_id")) {
      return "Payment completed. Refreshing tournament registration status...";
    }
    return null;
  });
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [activeModal, setActiveModal] = useState<{
    type: "register" | "lobby" | null;
    tournament?: TournamentItem;
  }>({ type: null });

  const { player, isAuthenticated } = useCurrentPlayer(location.state);
  const { userId, displayName, user } = player;

  const tournamentsQueryKey = queryKeys.tournaments(
    isAuthenticated ? userId || "auth" : "guest"
  );

  // Fetch tournaments from PostgreSQL `tournaments` table (cached & shared with Dashboard)
  const tournamentsQuery = useQuery({
    queryKey: tournamentsQueryKey,
    queryFn: fetchPublicTournaments,
    ...TOURNAMENT_QUERY_OPTIONS,
  });

  const tournaments = useMemo(
    () => tournamentsQuery.data ?? [],
    [tournamentsQuery.data]
  );
  const loading = tournamentsQuery.isPending;
  const loadError = tournamentsQuery.isError
    ? tournamentsQuery.error instanceof Error
      ? tournamentsQuery.error.message
      : "Failed to load tournaments."
    : null;

  const updateCachedTournament = (
    action: "registered" | "withdrawn",
    updated: TournamentItem
  ) => {
    applyTournamentChangeToCaches(
      queryClient,
      { action, tournamentId: updated.id, tournament: updated },
      { preserveIsRegistered: false }
    );
    broadcastTournamentChange({
      action,
      tournamentId: updated.id,
      registeredPlayers: updated.registeredPlayers,
    });
    invalidateTournamentCaches(queryClient, { admin: true, public: false });
  };

  const registerMutation = useMutation({
    mutationFn: (tournamentId: string) => registerForTournament(tournamentId),
    onSuccess: (res) => {
      updateCachedTournament("registered", res.tournament);
      setNotification(res.message);
      setActiveModal({ type: null });
    },
    onError: (err) => {
      setNotification(
        err instanceof Error ? err.message : "Unable to register for tournament."
      );
      setActiveModal({ type: null });
    },
  });

  const checkoutMutation = useMutation({
    mutationFn: (tournamentId: string) => createTournamentCheckout(tournamentId),
    onSuccess: (res) => {
      window.location.assign(res.checkoutUrl);
    },
    onError: (err) => {
      setNotification(
        err instanceof Error ? err.message : "Unable to start Stripe checkout."
      );
      setActiveModal({ type: null });
    },
  });

  const withdrawMutation = useMutation({
    mutationFn: (tournamentId: string) => withdrawFromTournament(tournamentId),
    onSuccess: (res) => {
      updateCachedTournament("withdrawn", res.tournament);
      setNotification(res.message);
      setActiveModal({ type: null });
    },
    onError: (err) => {
      setNotification(
        err instanceof Error ? err.message : "Unable to withdraw registration."
      );
    },
  });

  const submittingAction =
    registerMutation.isPending ||
    checkoutMutation.isPending ||
    withdrawMutation.isPending;

  // Real-time 1s clock tick for featured countdown
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Auto-dismiss notification toast
  useEffect(() => {
    if (!notification) return;
    const t = setTimeout(() => setNotification(null), 4500);
    return () => clearTimeout(t);
  }, [notification]);

  // Verify Stripe Checkout return status and synchronize enrollment
  useEffect(() => {
    const paymentStatus = searchParams.get("payment");
    if (!paymentStatus) return;

    const sessionId = searchParams.get("session_id");
    const cancelledTournamentId = searchParams.get("tournament_id");
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("payment");
    nextParams.delete("session_id");
    nextParams.delete("tournament_id");
    setSearchParams(nextParams, { replace: true });

    if (paymentStatus === "cancelled") {
      if (
        cancelledTournamentId &&
        handledStripeCancelRef.current !== cancelledTournamentId
      ) {
        handledStripeCancelRef.current = cancelledTournamentId;
        void cancelTournamentCheckout(cancelledTournamentId);
      }
      return;
    }

    if (paymentStatus !== "success") {
      return;
    }

    if (!sessionId) {
      invalidateTournamentCaches(queryClient, { admin: true, public: true });
      return;
    }

    if (handledStripeSessionRef.current === sessionId) {
      return;
    }
    handledStripeSessionRef.current = sessionId;

    void verifyTournamentCheckoutSession(sessionId)
      .then((res) => {
        if (!isMountedRef.current) return;
        if (res.tournament) {
          applyTournamentChangeToCaches(
            queryClient,
            { action: "registered", tournamentId: res.tournament.id, tournament: res.tournament },
            { preserveIsRegistered: false }
          );
          broadcastTournamentChange({
            action: "registered",
            tournamentId: res.tournament.id,
            registeredPlayers: res.tournament.registeredPlayers,
          });
        }
        invalidateTournamentCaches(queryClient, { admin: true, public: true });

        if (res.outcome === "enrolled" || res.outcome === "already_paid") {
          setNotification(
            res.tournament
              ? `Payment confirmed! You are registered for ${res.tournament.name}.`
              : "Payment confirmed! Your tournament registration is active."
          );
        } else if (res.outcome === "refunded_full") {
          setNotification(
            "This tournament filled up before your payment completed. An automatic Stripe refund has been initiated."
          );
        } else if (res.outcome === "refunded_duplicate") {
          setNotification(
            "You were already registered for this tournament. Your duplicate payment was automatically refunded."
          );
        } else {
          setNotification("Payment is processing — your spot will update shortly.");
        }
      })
      .catch((err) => {
        if (!isMountedRef.current) return;
        invalidateTournamentCaches(queryClient, { admin: true, public: true });
        setNotification(
          err instanceof Error
            ? err.message
            : "Unable to verify Stripe payment status. Please refresh."
        );
      });
  }, [queryClient, searchParams, setSearchParams]);

  const handleRetryLoad = () => {
    void tournamentsQuery.refetch();
  };

  const handleOpenRegister = (tournament: TournamentItem) => {
    if (tournament.isRegistered) {
      setNotification(`You are already registered for ${tournament.name}!`);
      return;
    }
    if (tournament.registeredPlayers >= tournament.maxPlayers) {
      setNotification(`${tournament.name} has reached maximum player capacity.`);
      return;
    }
    setActiveModal({ type: "register", tournament });
  };

  const confirmRegistration = async () => {
    const target = activeModal.tournament;
    if (!target || submittingAction) return;
    if (target.entryFee > 0) {
      await checkoutMutation.mutateAsync(target.id).catch(() => undefined);
      return;
    }
    await registerMutation.mutateAsync(target.id).catch(() => undefined);
  };

  const handleWithdraw = async (tournament: TournamentItem) => {
    if (submittingAction) return;
    await withdrawMutation.mutateAsync(tournament.id).catch(() => undefined);
  };

  const handleSidebarClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "tournaments") return;
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  const liveTournaments = useMemo(
    () => tournaments.filter((t) => t.status === "live"),
    [tournaments]
  );

  const upcomingTournaments = useMemo(
    () => tournaments.filter((t) => t.status === "upcoming"),
    [tournaments]
  );

  const completedTournaments = useMemo(
    () => tournaments.filter((t) => t.status === "completed"),
    [tournaments]
  );

  const activeTournaments = useMemo(
    () => [...liveTournaments, ...upcomingTournaments],
    [liveTournaments, upcomingTournaments]
  );

  const enrolledTournaments = useMemo(
    () => tournaments.filter((t) => Boolean(t.isRegistered)),
    [tournaments]
  );

  const highStakesTournaments = useMemo(
    () =>
      activeTournaments.filter(
        (t) => t.prizePool >= 50000 || t.entryFee >= 250
      ),
    [activeTournaments]
  );

  // Featured tournament: highest prize pool among live/upcoming events
  const featuredTournament = useMemo(() => {
    if (activeTournaments.length === 0) return null;
    return [...activeTournaments].sort((a, b) => {
      if (b.prizePool !== a.prizePool) return b.prizePool - a.prizePool;
      return new Date(a.startsAt).valueOf() - new Date(b.startsAt).valueOf();
    })[0];
  }, [activeTournaments]);

  const visibleLive = useMemo(() => {
    const base =
      activeFilter === "high-stakes"
        ? liveTournaments.filter(
            (t) => t.prizePool >= 50000 || t.entryFee >= 250
          )
        : liveTournaments;
    return sortTournaments(base, sortBy);
  }, [liveTournaments, activeFilter, sortBy]);

  const visibleUpcoming = useMemo(() => {
    const base =
      activeFilter === "high-stakes"
        ? upcomingTournaments.filter(
            (t) => t.prizePool >= 50000 || t.entryFee >= 250
          )
        : upcomingTournaments;
    return sortTournaments(base, sortBy);
  }, [upcomingTournaments, activeFilter, sortBy]);

  const totalActivePrizePool = useMemo(
    () => activeTournaments.reduce((acc, t) => acc + t.prizePool, 0),
    [activeTournaments]
  );

  const totalEnrolledPlayers = useMemo(
    () => activeTournaments.reduce((acc, t) => acc + t.registeredPlayers, 0),
    [activeTournaments]
  );

  const formatBreakdown = useMemo(() => {
    const counts: Record<TournamentTimeClass, number> = {
      bullet: 0,
      blitz: 0,
      rapid: 0,
      classical: 0,
    };
    for (const t of activeTournaments) {
      counts[t.timeClass] = (counts[t.timeClass] ?? 0) + 1;
    }
    return counts;
  }, [activeTournaments]);

  const featuredCountdown = featuredTournament
    ? getCountdownParts(featuredTournament.startsAt, nowMs)
    : null;
  const featuredCapacityPct = featuredTournament
    ? Math.min(
        100,
        Math.round(
          (featuredTournament.registeredPlayers /
            Math.max(1, featuredTournament.maxPlayers)) *
            100
        )
      )
    : 0;

  return (
    <div className="flex h-screen w-full bg-[#07090e] text-white overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-200 font-sans">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex shrink-0">
        <Sidebar
          activeItem="tournaments"
          onItemClick={handleSidebarClick}
          user={user}
        />
      </div>

      {/* Mobile Drawer Backdrop */}
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm md:hidden animate-in fade-in duration-200"
        />
      )}

      {/* Mobile Drawer */}
      <div
        className={`fixed inset-y-0 left-0 z-50 transform md:hidden transition-transform duration-300 ease-in-out ${
          mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="relative h-full">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Close Sidebar"
            className="absolute top-4 right-3 text-zinc-400 hover:text-white z-50 p-1.5 rounded-lg bg-zinc-800/80 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          <Sidebar
            activeItem="tournaments"
            onItemClick={(id) => {
              handleSidebarClick(id);
              setMobileSidebarOpen(false);
            }}
            user={user}
          />
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Mobile Top Navbar */}
        <header className="flex md:hidden items-center justify-between px-4 py-3 border-b border-zinc-800/80 bg-[#080b11] sticky top-0 z-30">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open Sidebar"
            className="p-2 rounded-xl border border-zinc-800 bg-[#121622] text-zinc-300 hover:text-white cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-bold text-white tracking-wider text-base">
            CHESS<span className="text-cyan-400">COIN</span>
          </span>
          <div className="w-8 h-8 rounded-full bg-[#00bcd4] flex items-center justify-center text-zinc-950 font-bold text-xs">
            {displayName.charAt(0).toUpperCase()}
          </div>
        </header>

        <div className="p-4 sm:p-5 lg:px-6 lg:py-6 max-w-[1720px] w-full space-y-6">
          {/* Notification Toast */}
          {notification && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-cyan-500/40 bg-cyan-500/10 p-3.5 text-xs sm:text-sm text-cyan-300 shadow-lg shadow-cyan-500/10 animate-in fade-in duration-200">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-cyan-400" />
                <span className="font-medium">{notification}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotification(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Load Error Banner */}
          {loadError && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs sm:text-sm text-rose-400">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                onClick={handleRetryLoad}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-xs font-semibold cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* 1. HEADER SECTION */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-cyan-400 shadow-sm shadow-cyan-400" />
              <span className="text-[11px] font-bold tracking-widest text-cyan-400 uppercase">
                COMPETITIVE ESPORTS ARENA
              </span>
            </div>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight">
              TOURNAMENTS
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 max-w-3xl leading-relaxed">
              Compete in live and upcoming ChessCoin tournaments, reserve your seat, and track prize pools across every time control.
            </p>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 py-24 flex flex-col items-center justify-center gap-3 text-sm text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
              <span>Loading tournaments...</span>
            </div>
          ) : (
            <>
              {/* 2. FEATURED TOURNAMENT BANNER (FROM DB) */}
              {featuredTournament ? (
                <section className="rounded-2xl sm:rounded-3xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 sm:p-6 shadow-2xl relative overflow-hidden transition-all duration-300 hover:border-zinc-700/90">
                  <div className="pointer-events-none absolute -right-16 -top-16 h-60 w-60 rounded-full bg-amber-500/10 blur-[80px]" />
                  <div className="pointer-events-none absolute -left-16 -bottom-16 h-60 w-60 rounded-full bg-cyan-500/10 blur-[80px]" />

                  <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    {/* Left Column */}
                    <div className="space-y-3.5 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold bg-amber-500/15 border border-amber-500/35 text-amber-400 uppercase tracking-wider shadow-sm shadow-amber-500/10">
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
                          {featuredTournament.status === "live"
                            ? "FEATURED LIVE ARENA"
                            : "FEATURED UPCOMING ARENA"}
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
                          <Shield className="h-3 w-3 stroke-[2.2]" />
                          {featuredTournament.format}
                        </span>
                      </div>

                      <h2 className="text-xl sm:text-2xl lg:text-3xl font-black text-white tracking-wide">
                        {featuredTournament.name}
                      </h2>

                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-semibold ${getTimeClassBadgeClasses(
                            featuredTournament.timeClass
                          )}`}
                        >
                          <Zap className="h-3.5 w-3.5" />
                          {formatTimeClassLabel(featuredTournament.timeClass)}{" "}
                          {featuredTournament.timeControl}
                        </span>
                        <span className="text-zinc-500">•</span>
                        <span className="text-zinc-300 font-medium">
                          Entry:{" "}
                          <strong className="text-white">
                            {featuredTournament.entryFee === 0
                              ? "Free"
                              : formatInr(featuredTournament.entryFee)}
                          </strong>
                        </span>
                        <span className="text-zinc-500">•</span>
                        <span className="text-zinc-400 inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5 text-cyan-400" />
                          {formatDateTime(featuredTournament.startsAt)}
                        </span>
                      </div>

                      <div className="pt-2 max-w-lg space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-zinc-400 font-medium">
                            Capacity: {featuredTournament.registeredPlayers} /{" "}
                            {featuredTournament.maxPlayers}
                          </span>
                          <span className="font-bold text-amber-400">
                            {featuredCapacityPct}%
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-zinc-800/90 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-400 shadow-sm shadow-amber-500/40 transition-all duration-500"
                            style={{ width: `${featuredCapacityPct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Right Column: Prize Pool, Countdown & Register */}
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6 shrink-0 lg:pl-6 lg:border-l lg:border-zinc-800/80">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                          PRIZE POOL
                        </span>
                        <div className="text-2xl sm:text-3xl font-black text-amber-400 tracking-tight mt-0.5">
                          {formatInr(featuredTournament.prizePool)}
                        </div>
                      </div>

                      {featuredTournament.status === "live" ||
                      featuredCountdown?.started ? (
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block mb-1">
                            STATUS
                          </span>
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/30 text-xs font-bold text-red-300">
                            <span className="h-2 w-2 rounded-full bg-red-400 animate-pulse" />
                            LIVE NOW
                          </span>
                        </div>
                      ) : featuredCountdown ? (
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block mb-1">
                            STARTS IN
                          </span>
                          <div className="flex items-center gap-1.5 text-xs font-mono font-bold">
                            {featuredCountdown.days > 0 && (
                              <>
                                <div className="px-2 py-1 rounded-lg bg-[#141824] border border-zinc-700/80 text-white min-w-[34px] text-center shadow-inner">
                                  {featuredCountdown.days}d
                                </div>
                                <span className="text-zinc-500 font-bold">:</span>
                              </>
                            )}
                            <div className="px-2 py-1 rounded-lg bg-[#141824] border border-zinc-700/80 text-white min-w-[34px] text-center shadow-inner">
                              {String(featuredCountdown.hours).padStart(2, "0")}h
                            </div>
                            <span className="text-zinc-500 font-bold">:</span>
                            <div className="px-2 py-1 rounded-lg bg-[#141824] border border-zinc-700/80 text-white min-w-[34px] text-center shadow-inner">
                              {String(featuredCountdown.minutes).padStart(2, "0")}m
                            </div>
                            <span className="text-zinc-500 font-bold">:</span>
                            <div className="px-2 py-1 rounded-lg bg-[#141824] border border-zinc-700/80 text-cyan-400 min-w-[34px] text-center shadow-inner">
                              {String(featuredCountdown.seconds).padStart(2, "0")}s
                            </div>
                          </div>
                        </div>
                      ) : null}

                      <button
                        type="button"
                        disabled={
                          featuredTournament.isRegistered ||
                          featuredTournament.registeredPlayers >=
                            featuredTournament.maxPlayers
                        }
                        onClick={() => handleOpenRegister(featuredTournament)}
                        className="px-6 py-3 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-extrabold text-sm flex items-center gap-2 shadow-lg shadow-cyan-500/25 active:scale-[0.98] transition cursor-pointer self-stretch sm:self-auto justify-center disabled:opacity-65 disabled:cursor-not-allowed"
                      >
                        <Trophy className="h-4 w-4 stroke-[2.2]" />
                        <span>
                          {featuredTournament.isRegistered
                            ? "Registered ✓"
                            : featuredTournament.registeredPlayers >=
                              featuredTournament.maxPlayers
                            ? "Full"
                            : "Register"}
                        </span>
                      </button>
                    </div>
                  </div>
                </section>
              ) : (
                <section className="rounded-2xl sm:rounded-3xl bg-[#0c101a]/95 border border-zinc-800/80 p-6 text-center space-y-2">
                  <Trophy className="h-8 w-8 text-cyan-400 mx-auto" />
                  <h2 className="text-lg font-bold text-white">
                    No Active Featured Tournaments
                  </h2>
                  <p className="text-xs text-zinc-400 max-w-md mx-auto">
                    There are currently no live or upcoming tournaments published in the schedule. Check back soon for new events.
                  </p>
                </section>
              )}

              {/* 3. MY ENROLLED TOURNAMENTS SECTION */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Bookmark className="h-4 w-4 text-cyan-400 fill-cyan-400/20" />
                    <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                      MY ENROLLED TOURNAMENTS
                    </h2>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/15 border border-cyan-500/30 text-cyan-400">
                      {enrolledTournaments.length} ACTIVE
                    </span>
                  </div>
                </div>

                {enrolledTournaments.length === 0 ? (
                  <div className="rounded-2xl bg-[#0c101a]/80 border border-zinc-800/80 p-5 text-xs sm:text-sm text-zinc-400 flex items-center gap-3">
                    <Trophy className="h-5 w-5 text-zinc-500 shrink-0" />
                    <span>
                      You are not enrolled in any tournaments yet. Register for an open tournament below to reserve your seat.
                    </span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {enrolledTournaments.map((t) => (
                      <div
                        key={`enrolled-${t.id}`}
                        className="rounded-2xl bg-[#0c101a]/90 border border-emerald-500/25 hover:border-emerald-500/45 p-4 sm:p-5 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 shadow-lg transition-all duration-200"
                      >
                        <div className="flex items-start sm:items-center gap-4 flex-1 min-w-0">
                          <div className="w-12 h-12 rounded-2xl bg-[#111624] border border-cyan-500/30 flex items-center justify-center shrink-0 shadow-md shadow-cyan-500/10">
                            <Trophy className="h-6 w-6 text-cyan-400" />
                          </div>

                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                REGISTERED
                              </span>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-cyan-500/10 border border-cyan-500/20 text-cyan-300 uppercase">
                                {t.status}
                              </span>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-zinc-800/80 border border-zinc-700/60 text-zinc-300">
                                {t.format}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-sm sm:text-base font-bold text-white">
                              <span>{t.name}</span>
                              <span className="text-zinc-500 text-xs font-normal">•</span>
                              <span className="text-zinc-400 text-xs font-medium">
                                {t.timeControl} {formatTimeClassLabel(t.timeClass)}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                              <span>
                                Prize Pool:{" "}
                                <strong className="text-amber-400">
                                  {formatInr(t.prizePool)}
                                </strong>
                              </span>
                              <span className="text-zinc-600">•</span>
                              <span>
                                Entry Fee:{" "}
                                <strong className="text-emerald-400">
                                  {t.entryFee === 0 ? "Free" : formatInr(t.entryFee)}
                                </strong>
                              </span>
                              <span className="text-zinc-600">•</span>
                              <span>
                                Players:{" "}
                                <strong className="text-zinc-200">
                                  {t.registeredPlayers} / {t.maxPlayers}
                                </strong>
                              </span>
                              <span className="text-zinc-600">•</span>
                              <span className="text-cyan-400 font-medium inline-flex items-center gap-1">
                                <Clock className="h-3 w-3" />
                                {formatDateTime(t.startsAt)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 self-end lg:self-center shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveModal({ type: "lobby", tournament: t })
                            }
                            className="px-4 py-2 rounded-xl bg-cyan-500/15 border border-cyan-500/40 hover:bg-[#00bcd4] hover:text-zinc-950 text-cyan-300 text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-md shadow-cyan-500/10"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Lobby Details</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* 4. FILTER TABS BAR */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setActiveFilter("all")}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                    activeFilter === "all"
                      ? "bg-[#00bcd4] text-zinc-950 shadow-md shadow-cyan-500/20"
                      : "bg-zinc-900/60 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800/60"
                  }`}
                >
                  <Trophy className="h-3.5 w-3.5" />
                  <span>All Tournaments</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-md ${
                      activeFilter === "all"
                        ? "bg-zinc-950 text-cyan-300"
                        : "bg-zinc-800 text-zinc-300"
                    }`}
                  >
                    {activeTournaments.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveFilter("live")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 cursor-pointer ${
                    activeFilter === "live"
                      ? "bg-[#00bcd4] text-zinc-950 font-bold shadow-md shadow-cyan-500/20"
                      : "bg-zinc-900/60 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800/60"
                  }`}
                >
                  <span className="h-2 w-2 rounded-full bg-red-400 animate-pulse" />
                  <span>Live Now</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-md ${
                      activeFilter === "live"
                        ? "bg-zinc-950 text-cyan-300"
                        : "bg-zinc-800 text-zinc-300"
                    }`}
                  >
                    {liveTournaments.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveFilter("upcoming")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 cursor-pointer ${
                    activeFilter === "upcoming"
                      ? "bg-[#00bcd4] text-zinc-950 font-bold shadow-md shadow-cyan-500/20"
                      : "bg-zinc-900/60 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800/60"
                  }`}
                >
                  <Clock className="h-3.5 w-3.5 text-cyan-400" />
                  <span>Upcoming</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-md ${
                      activeFilter === "upcoming"
                        ? "bg-zinc-950 text-cyan-300"
                        : "bg-zinc-800 text-zinc-300"
                    }`}
                  >
                    {upcomingTournaments.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveFilter("high-stakes")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 cursor-pointer ${
                    activeFilter === "high-stakes"
                      ? "bg-[#00bcd4] text-zinc-950 font-bold shadow-md shadow-cyan-500/20"
                      : "bg-zinc-900/60 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800/60"
                  }`}
                >
                  <Zap className="h-3.5 w-3.5 text-amber-400" />
                  <span>High Stakes</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-md ${
                      activeFilter === "high-stakes"
                        ? "bg-zinc-950 text-amber-300"
                        : "bg-zinc-800 text-amber-400"
                    }`}
                  >
                    {highStakesTournaments.length}
                  </span>
                </button>
              </div>

              {/* 5. MAIN TWO-COLUMN SECTION */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                {/* LEFT COLUMN: LIVE + UPCOMING */}
                <div className="xl:col-span-8 space-y-6">
                  {/* SECTION A: LIVE TOURNAMENTS */}
                  {(activeFilter === "all" ||
                    activeFilter === "live" ||
                    (activeFilter === "high-stakes" && visibleLive.length > 0)) && (
                    <section className="space-y-3">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-red-400 animate-pulse" />
                        <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                          LIVE TOURNAMENTS
                        </h2>
                      </div>

                      {visibleLive.length === 0 ? (
                        <div className="rounded-2xl bg-[#0c101a]/80 border border-zinc-800/80 p-6 text-xs sm:text-sm text-zinc-400">
                          No tournaments are live right now.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {visibleLive.map((t) => {
                            const isFull = t.registeredPlayers >= t.maxPlayers;
                            return (
                              <div
                                key={t.id}
                                className="rounded-2xl bg-[#0c101a]/90 border border-cyan-500/25 hover:border-cyan-500/50 p-4.5 flex flex-col justify-between shadow-lg transition-all duration-200"
                              >
                                <div>
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-red-500/15 border border-red-500/30 text-red-300">
                                      <span className="h-1.5 w-1.5 rounded-full bg-red-400 animate-pulse" />
                                      LIVE • {t.format.toUpperCase()}
                                    </span>
                                    <span className="text-xs font-bold text-amber-400">
                                      {formatInr(t.prizePool)} Pool
                                    </span>
                                  </div>

                                  <h3 className="text-base font-bold text-white tracking-wide mt-2.5">
                                    {t.name}
                                  </h3>
                                  <p className="text-xs text-zinc-400 mt-0.5">
                                    {t.timeControl} {formatTimeClassLabel(t.timeClass)} •{" "}
                                    {t.registeredPlayers} / {t.maxPlayers} players
                                  </p>
                                  <p className="text-[11px] text-zinc-500 mt-1">
                                    Started {formatDateTime(t.startsAt)}
                                  </p>
                                </div>

                                <div className="pt-3 mt-3 border-t border-zinc-800/60 flex items-center justify-between text-xs gap-2">
                                  <span className="text-zinc-400">
                                    Entry:{" "}
                                    <strong className="text-zinc-200">
                                      {t.entryFee === 0 ? "Free" : formatInr(t.entryFee)}
                                    </strong>
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setActiveModal({ type: "lobby", tournament: t })
                                      }
                                      className="px-3 py-1.5 rounded-xl border border-zinc-700/80 bg-zinc-800/40 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-semibold transition cursor-pointer"
                                    >
                                      Details
                                    </button>
                                    <button
                                      type="button"
                                      disabled={t.isRegistered || isFull}
                                      onClick={() => handleOpenRegister(t)}
                                      className="px-3.5 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/40 hover:bg-[#00bcd4] hover:text-zinc-950 text-cyan-300 text-xs font-bold transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                                    >
                                      {t.isRegistered
                                        ? "Registered ✓"
                                        : isFull
                                        ? "Full"
                                        : "Join Arena"}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  )}

                  {/* SECTION B: UPCOMING TOURNAMENTS */}
                  {(activeFilter === "all" ||
                    activeFilter === "upcoming" ||
                    activeFilter === "high-stakes") && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                          UPCOMING TOURNAMENTS
                        </h2>

                        {/* Sort Dropdown */}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setSortDropdownOpen(!sortDropdownOpen)}
                            className="text-xs text-zinc-400 hover:text-zinc-200 flex items-center gap-1.5 bg-zinc-900/60 border border-zinc-800 px-2.5 py-1.5 rounded-lg cursor-pointer transition"
                          >
                            <span>
                              Sort by:{" "}
                              <strong className="text-zinc-200 font-medium capitalize">
                                {sortBy.replace("-", " ")}
                              </strong>
                            </span>
                            <ChevronDown className="h-3.5 w-3.5" />
                          </button>

                          {sortDropdownOpen && (
                            <div className="absolute right-0 mt-1 w-36 rounded-xl bg-[#111520] border border-zinc-700/80 shadow-xl py-1 z-20 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  setSortBy("start-time");
                                  setSortDropdownOpen(false);
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
                              >
                                Start Time
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSortBy("prize");
                                  setSortDropdownOpen(false);
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
                              >
                                Prize Pool
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSortBy("entry");
                                  setSortDropdownOpen(false);
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
                              >
                                Entry Fee
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {visibleUpcoming.length === 0 ? (
                        <div className="rounded-2xl bg-[#0c101a]/80 border border-zinc-800/80 p-6 text-xs sm:text-sm text-zinc-400">
                          {activeFilter === "high-stakes"
                            ? "No high-stakes upcoming tournaments match your filter."
                            : "No upcoming tournaments scheduled yet."}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {visibleUpcoming.map((t) => {
                            const isFull = t.registeredPlayers >= t.maxPlayers;
                            return (
                              <div
                                key={t.id}
                                className="rounded-2xl bg-[#0c101a]/90 border border-zinc-800/80 hover:border-cyan-500/45 p-4.5 flex flex-col justify-between shadow-lg transition-all duration-200"
                              >
                                <div>
                                  <div className="flex items-center justify-between text-xs gap-2">
                                    <span
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border uppercase ${getTimeClassBadgeClasses(
                                        t.timeClass
                                      )}`}
                                    >
                                      {t.format}
                                    </span>
                                    <span className="text-xs font-bold text-amber-400">
                                      {formatInr(t.prizePool)}
                                    </span>
                                  </div>

                                  <h3 className="text-base font-bold text-white tracking-wide mt-2">
                                    {t.name}
                                  </h3>
                                  <p className="text-xs text-zinc-400 mt-0.5">
                                    {t.timeControl} {formatTimeClassLabel(t.timeClass)}
                                  </p>

                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400 py-3 my-2 border-y border-zinc-800/60">
                                    <span>
                                      Entry:{" "}
                                      <strong className="text-zinc-200 font-medium">
                                        {t.entryFee === 0 ? "Free" : formatInr(t.entryFee)}
                                      </strong>
                                    </span>
                                    <span>
                                      {t.registeredPlayers} / {t.maxPlayers} Enrolled
                                    </span>
                                    <span className="text-cyan-400 font-semibold">
                                      {formatDateTime(t.startsAt)}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between pt-1 gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActiveModal({ type: "lobby", tournament: t })
                                    }
                                    className="px-3 py-1.5 rounded-xl border border-zinc-700/80 bg-zinc-800/40 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-semibold transition cursor-pointer"
                                  >
                                    Lobby Details
                                  </button>
                                  <button
                                    type="button"
                                    disabled={t.isRegistered || isFull}
                                    onClick={() => handleOpenRegister(t)}
                                    className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold transition shadow-md shadow-cyan-500/15 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                                  >
                                    {t.isRegistered
                                      ? "Registered ✓"
                                      : isFull
                                      ? "Full"
                                      : t.entryFee === 0
                                      ? "Register Free"
                                      : `Register (${formatInr(t.entryFee)})`}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  )}
                </div>

                {/* RIGHT COLUMN: LIVE ARENA OVERVIEW (COMPUTED FROM DB) */}
                <div className="xl:col-span-4">
                  <div className="rounded-2xl sm:rounded-3xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 shadow-xl space-y-5">
                    <div className="flex items-center gap-2">
                      <BarChart2 className="h-4 w-4 text-cyan-400" />
                      <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                        ARENA OVERVIEW
                      </h2>
                    </div>

                    <div className="grid grid-cols-2 gap-3.5">
                      <div className="p-3.5 rounded-2xl bg-[#080b11] border border-zinc-800/80">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                          OPEN EVENTS
                        </span>
                        <div className="text-2xl font-black text-white mt-1">
                          {activeTournaments.length}
                        </div>
                        <span className="text-[11px] text-zinc-400 mt-0.5 block">
                          {liveTournaments.length} Live • {upcomingTournaments.length} Upcoming
                        </span>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-[#080b11] border border-zinc-800/80">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                          YOUR ENROLLED
                        </span>
                        <div className="text-2xl font-black text-cyan-400 mt-1">
                          {enrolledTournaments.length}
                        </div>
                        <span className="text-[11px] text-zinc-400 mt-0.5 block">
                          Active registrations
                        </span>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-[#080b11] border border-zinc-800/80">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                          TOTAL PLAYERS
                        </span>
                        <div className="text-2xl font-black text-emerald-400 mt-1 flex items-center gap-1.5">
                          {totalEnrolledPlayers}
                          <Users className="h-4 w-4 text-emerald-400" />
                        </div>
                        <span className="text-[11px] text-zinc-400 mt-0.5 block">
                          Seats filled
                        </span>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-[#080b11] border border-zinc-800/80">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                          COMPLETED
                        </span>
                        <div className="text-2xl font-black text-white mt-1">
                          {completedTournaments.length}
                        </div>
                        <span className="text-[11px] text-zinc-400 mt-0.5 block">
                          Past events
                        </span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-zinc-800/80 space-y-3">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                          TOTAL ACTIVE PRIZE POOLS
                        </span>
                        <div className="text-3xl font-black text-amber-400 tracking-tight mt-1">
                          {formatInr(totalActivePrizePool)}
                        </div>
                      </div>

                      <div className="space-y-2 pt-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                          SCHEDULE BY TIME CLASS
                        </span>
                        {(["bullet", "blitz", "rapid", "classical"] as const).map(
                          (tc) => {
                            const count = formatBreakdown[tc];
                            const pct =
                              activeTournaments.length > 0
                                ? Math.round((count / activeTournaments.length) * 100)
                                : 0;
                            return (
                              <div key={tc} className="space-y-1">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="text-zinc-300 capitalize">
                                    {tc}
                                  </span>
                                  <span className="text-zinc-400 tabular-nums">
                                    {count} ({pct}%)
                                  </span>
                                </div>
                                <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-cyan-400 transition-all duration-300"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          }
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 6. COMPLETED TOURNAMENTS SECTION */}
              <section className="space-y-3.5 pt-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Trophy className="h-4 w-4 text-cyan-400" />
                    <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                      COMPLETED TOURNAMENTS
                    </h2>
                  </div>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Recently concluded ChessCoin tournaments from the official schedule
                  </p>
                </div>

                {completedTournaments.length === 0 ? (
                  <div className="rounded-2xl bg-[#0c101a]/80 border border-zinc-800/80 p-5 text-xs sm:text-sm text-zinc-400">
                    No completed tournaments recorded yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {completedTournaments.map((t) => (
                      <div
                        key={t.id}
                        className="rounded-2xl bg-[#0c101a]/90 border border-zinc-800/80 hover:border-zinc-700/80 p-4 transition-all duration-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-lg"
                      >
                        <div className="flex items-center gap-3.5">
                          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center shrink-0">
                            <Trophy className="h-5 w-5 text-amber-400" />
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-bold text-white">
                                {t.name}
                              </h4>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-800 text-zinc-300">
                                {t.format}
                              </span>
                              {t.isRegistered && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                                  Participated
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-zinc-400 mt-0.5">
                              {formatDateTime(t.startsAt)} • {t.timeControl}{" "}
                              {formatTimeClassLabel(t.timeClass)} • {t.registeredPlayers} /{" "}
                              {t.maxPlayers} Players
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-6 self-end sm:self-auto text-right">
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                              ENTRY FEE
                            </span>
                            <span className="text-xs font-bold text-zinc-200">
                              {t.entryFee === 0 ? "Free" : formatInr(t.entryFee)}
                            </span>
                          </div>
                          <div className="min-w-[80px]">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                              PRIZE POOL
                            </span>
                            <span className="text-base font-black text-amber-400">
                              {formatInr(t.prizePool)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      {/* Register Confirmation Modal */}
      {activeModal.type === "register" && activeModal.tournament && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl bg-[#0e1320] border border-zinc-700 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-cyan-400">
                <Trophy className="h-5 w-5" />
                <h3 className="font-bold text-base text-white">
                  Confirm Tournament Entry
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal({ type: null })}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#080b11] border border-zinc-800 p-4 space-y-2">
              <div className="text-sm font-bold text-white">
                {activeModal.tournament.name}
              </div>
              <div className="text-xs text-zinc-400">
                {activeModal.tournament.format} •{" "}
                {activeModal.tournament.timeControl}{" "}
                {formatTimeClassLabel(activeModal.tournament.timeClass)} •{" "}
                {formatDateTime(activeModal.tournament.startsAt)}
              </div>
              <div className="pt-2 border-t border-zinc-800 flex items-center justify-between text-xs">
                <span className="text-zinc-400">Prize Pool:</span>
                <span className="font-bold text-amber-400">
                  {formatInr(activeModal.tournament.prizePool)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Entry Fee:</span>
                <span className="font-bold text-emerald-400 text-sm">
                  {activeModal.tournament.entryFee === 0
                    ? "Free Entry"
                    : formatInr(activeModal.tournament.entryFee)}
                </span>
              </div>
              {activeModal.tournament.entryFee > 0 && (
                <p className="pt-2 border-t border-zinc-800/80 text-[11px] leading-relaxed text-zinc-400">
                  You&apos;ll be redirected to Stripe&apos;s secure checkout page. Withdrawing
                  before the tournament starts issues an automatic Stripe refund.
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={submittingAction}
                onClick={() => setActiveModal({ type: null })}
                className="px-4 py-2 rounded-xl border border-zinc-700 bg-zinc-800/40 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingAction}
                onClick={() => void confirmRegistration()}
                className="px-5 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold shadow-lg shadow-cyan-500/20 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {submittingAction ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : activeModal.tournament.entryFee > 0 ? (
                  <CreditCard className="h-3.5 w-3.5" />
                ) : null}
                <span>
                  {activeModal.tournament.entryFee > 0
                    ? `Pay ${formatInr(activeModal.tournament.entryFee)} & Register`
                    : "Confirm & Register"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lobby Details Modal */}
      {activeModal.type === "lobby" && activeModal.tournament && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-lg rounded-2xl bg-[#0e1320] border border-zinc-700 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-cyan-400">
                <Eye className="h-5 w-5" />
                <h3 className="font-bold text-base text-white">
                  {activeModal.tournament.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal({ type: null })}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded-xl bg-[#080b11] border border-zinc-800">
                <span className="text-[10px] text-zinc-400 uppercase font-bold block">
                  Prize Pool
                </span>
                <span className="text-base font-bold text-amber-400 mt-1 block">
                  {formatInr(activeModal.tournament.prizePool)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#080b11] border border-zinc-800">
                <span className="text-[10px] text-zinc-400 uppercase font-bold block">
                  Players
                </span>
                <span className="text-base font-bold text-cyan-400 mt-1 block">
                  {activeModal.tournament.registeredPlayers} /{" "}
                  {activeModal.tournament.maxPlayers}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#080b11] border border-zinc-800">
                <span className="text-[10px] text-zinc-400 uppercase font-bold block">
                  Status
                </span>
                <span className="text-base font-bold text-emerald-400 mt-1 block uppercase">
                  {activeModal.tournament.status}
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-[#080b11] border border-zinc-800 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Format:</span>
                <span className="text-zinc-200 font-semibold">
                  {activeModal.tournament.format}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Time Control:</span>
                <span className="text-zinc-200 font-semibold">
                  {activeModal.tournament.timeControl}{" "}
                  {formatTimeClassLabel(activeModal.tournament.timeClass)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Entry Fee:</span>
                <span className="text-zinc-200 font-semibold">
                  {activeModal.tournament.entryFee === 0
                    ? "Free Entry"
                    : formatInr(activeModal.tournament.entryFee)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Start Schedule:</span>
                <span className="text-cyan-400 font-semibold">
                  {formatDateTime(activeModal.tournament.startsAt)}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3">
              {activeModal.tournament.isRegistered &&
                activeModal.tournament.status === "upcoming" && (
                  <button
                    type="button"
                    disabled={submittingAction}
                    onClick={() => void handleWithdraw(activeModal.tournament!)}
                    className="px-4 py-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 font-semibold text-xs cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                  >
                    {withdrawMutation.isPending && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>
                      {activeModal.tournament.entryFee > 0
                        ? "Withdraw & Refund"
                        : "Withdraw Registration"}
                    </span>
                  </button>
                )}

              {!activeModal.tournament.isRegistered &&
              activeModal.tournament.registeredPlayers <
                activeModal.tournament.maxPlayers ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = activeModal.tournament!;
                    setActiveModal({ type: "register", tournament: target });
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-bold text-xs shadow-lg shadow-cyan-500/20 cursor-pointer"
                >
                  Register for Tournament
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveModal({ type: null })}
                  className="flex-1 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-semibold text-xs transition cursor-pointer"
                >
                  Close
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Tournaments;
