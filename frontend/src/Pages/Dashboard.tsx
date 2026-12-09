import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  BarChart2,
  Bot,
  Check,
  Clock,
  Copy,
  Eye,
  Flame,
  Hourglass,
  Loader2,
  Menu,
  RotateCcw,
  Swords,
  TrendingUp,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import Sidebar from "../components/Sidebar/Sidebar";
import BotAvatar from "../components/chess/BotAvatar";
import { CHESS_BOTS } from "../data/chessBots";
import { useCurrentPlayer } from "../hooks/useAuth";
import {
  copyHistoryPgn,
  fetchDashboardStats,
  fetchGameHistory,
  type DashboardStatsResponse,
  type TimeClass,
} from "../lib/gamesApi";
import {
  fetchPublicTournaments,
  formatInr,
  formatTimeClassLabel,
} from "../lib/tournamentsApi";
import { TOURNAMENT_QUERY_OPTIONS } from "../lib/tournamentCache";
import { queryKeys } from "../lib/queryClient";

// --- SUB-COMPONENTS FOR DASHBOARD ---

interface QuickPlayCardProps {
  category: string;
  tagColor: string;
  time: string;
  description: string;
  rating: number;
  delta: string;
  onClick?: () => void;
}

const QuickPlayCard: React.FC<QuickPlayCardProps> = ({
  category,
  tagColor,
  time,
  description,
  rating,
  delta,
  onClick,
}) => (
  <div
    onClick={onClick}
    className="rounded-2xl bg-[#0c101a]/90 border border-zinc-800/80 hover:border-zinc-700/80 hover:bg-[#111726]/90 p-4 flex flex-col justify-between transition-all duration-200 group cursor-pointer shadow-lg hover:shadow-cyan-500/5 relative"
  >
    <div>
      <div className="flex items-center justify-between">
        <span className={`text-[11px] font-bold tracking-wider uppercase ${tagColor}`}>
          {category}
        </span>
        <div className="p-1.5 rounded-lg bg-[#141926] text-zinc-400 group-hover:text-cyan-300 group-hover:bg-cyan-500/10 transition-colors">
          <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </div>
      </div>
      <div className="my-2.5">
        <div className="text-2xl sm:text-3xl font-black text-white leading-none tracking-tight">
          {time}
        </div>
        <div className="text-[11px] font-semibold text-zinc-400 mt-1">min</div>
      </div>
      <p className="text-[11px] text-zinc-400 leading-snug line-clamp-2">
        {description}
      </p>
    </div>
    <div className="mt-3.5 pt-2.5 border-t border-zinc-800/60 flex items-center justify-between text-[11px]">
      <span className="text-zinc-400 font-medium">Rating: {rating}</span>
      <span className="text-emerald-400 font-semibold">{delta}</span>
    </div>
  </div>
);

interface CircularGaugeProps {
  percentage: number;
  color: string;
  label: string;
}

const CircularGauge: React.FC<CircularGaugeProps> = ({
  percentage,
  color,
  label,
}) => {
  const clamped = Math.max(0, Math.min(100, percentage));
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="flex flex-col items-center flex-1">
      <div className="relative w-16 h-16 flex items-center justify-center">
        <svg className="w-16 h-16 -rotate-90" viewBox="0 0 60 60">
          <circle
            cx="30"
            cy="30"
            r={radius}
            fill="none"
            stroke="#161c2b"
            strokeWidth="5"
          />
          <circle
            cx="30"
            cy="30"
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth="5"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
          />
        </svg>
        <span className="absolute text-xs font-extrabold text-white">
          {clamped}%
        </span>
      </div>
      <span className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider text-center mt-2 leading-tight">
        {label}
      </span>
    </div>
  );
};

interface MomentumSparklineProps {
  points: DashboardStatsResponse["ratingMomentum"];
}

const MomentumSparkline: React.FC<MomentumSparklineProps> = ({ points }) => {
  if (points.length === 0) {
    return (
      <div className="w-full pt-2 space-y-2">
        <svg viewBox="0 0 240 44" className="w-full h-10 overflow-visible">
          <line
            x1="4"
            y1="22"
            x2="236"
            y2="22"
            stroke="#27272a"
            strokeWidth="2"
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
        </svg>
        <p className="text-[11px] text-zinc-500">
          Play rated PvP matches to track your rating momentum.
        </p>
      </div>
    );
  }

  const width = 240;
  const padX = 6;
  const topY = 8;
  const bottomY = 46;
  const spanX = width - padX * 2;
  const spanY = bottomY - topY;

  const ratings = points.map((p) => p.newRating);
  const minR = Math.min(...ratings);
  const maxR = Math.max(...ratings);
  const rangeR = maxR - minR;

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? width - padX
        : padX + (idx / (points.length - 1)) * spanX;
    const y =
      rangeR === 0
        ? topY + spanY / 2
        : bottomY - ((p.newRating - minR) / rangeR) * spanY;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const lineCoords =
    coords.length === 1 ? [{ x: padX, y: coords[0].y }, coords[0]] : coords;
  const linePath = lineCoords
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x},${pt.y}`)
    .join(" ");
  const areaPath = `${linePath} L ${lineCoords[lineCoords.length - 1].x},55 L ${lineCoords[0].x},55 Z`;

  const firstRating = points[0].oldRating;
  const lastRating = points[points.length - 1].newRating;
  const isPositive = lastRating >= firstRating;
  const strokeColor = isPositive ? "#10b981" : "#f43f5e";
  const dotColor = isPositive ? "#34d399" : "#fb7185";
  const lastPt = lineCoords[lineCoords.length - 1];

  return (
    <div className="w-full pt-2 space-y-1">
      <svg viewBox="0 0 240 55" className="w-full h-12 overflow-visible">
        <defs>
          <linearGradient id="sparkline-grad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.25" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#sparkline-grad)" />
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={lastPt.x} cy={lastPt.y} r="5" fill={strokeColor} fillOpacity="0.3" className="animate-ping" />
        <circle cx={lastPt.x} cy={lastPt.y} r="3.5" fill={dotColor} />
      </svg>
      <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
        <span>Start: {firstRating}</span>
        <span className={isPositive ? "text-emerald-400 font-semibold" : "text-rose-400 font-semibold"}>
          Latest: {lastRating}
        </span>
      </div>
    </div>
  );
};

// --- MAIN DASHBOARD COMPONENT ---

const DASHBOARD_TABS = new Set([
  "tournaments",
  "leagues",
  "leaderboard",
  "messages",
  "friends",
  "notifications",
  "settings",
]);

export const Dashboard = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);

  // Extract logged in user details if available, or fall back to default
  const state = location.state as {
    user?: { displayName?: string; handle?: string; email?: string; avatarUrl?: string };
    displayName?: string;
    registeredHandle?: string;
    message?: string;
    activeTab?: string;
    scrollToHistory?: boolean;
  } | null;

  const pathTab = location.pathname.replace(/^\/+/, "").toLowerCase();
  const activeTab = DASHBOARD_TABS.has(pathTab)
    ? pathTab
    : state?.activeTab && DASHBOARD_TABS.has(state.activeTab.toLowerCase())
      ? state.activeTab.toLowerCase()
      : "home";

  const handleNavigateTab = (id: string) => {
    const target = id.toLowerCase();
    if (target === "play") {
      navigate("/play", { state: location.state });
      return;
    }
    if (target === "bots") {
      navigate("/bots", { state: location.state });
      return;
    }
    if (target === "explorer") {
      navigate("/explorer", { state: location.state });
      return;
    }
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    if (DASHBOARD_TABS.has(target)) {
      navigate(`/${target}`, { state: location.state });
    }
  };

  const { player, isAuthenticated } = useCurrentPlayer(location.state);
  const { userId, displayName, user } = player;

  // Real Game History filters + export state (data cached via React Query)
  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [selectedTimeClass, setSelectedTimeClass] = useState<TimeClass | "">("");
  const [isExportingPgn, setIsExportingPgn] = useState<boolean>(false);
  const [pgnCopied, setPgnCopied] = useState<boolean>(false);
  const [pgnExportError, setPgnExportError] = useState<string | null>(null);
  const [initialNowMs] = useState<number>(() => Date.now());

  const dashboardStatsQuery = useQuery({
    queryKey: queryKeys.dashboardStats(userId || "anon"),
    queryFn: fetchDashboardStats,
    enabled: isAuthenticated,
  });

  const tournamentsQuery = useQuery({
    queryKey: queryKeys.tournaments(isAuthenticated ? userId || "auth" : "guest"),
    queryFn: fetchPublicTournaments,
    ...TOURNAMENT_QUERY_OPTIONS,
  });

  const historyQuery = useInfiniteQuery({
    queryKey: queryKeys.gameHistory(userId || "anon", {
      month: selectedMonth,
      timeClass: selectedTimeClass,
      limit: 10,
    }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      fetchGameHistory({
        limit: 10,
        cursor: pageParam,
        month: selectedMonth || undefined,
        timeClass: selectedTimeClass || undefined,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled: isAuthenticated,
  });

  const isLoadingStats = isAuthenticated && dashboardStatsQuery.isPending;
  const dashboardStats = dashboardStatsQuery.data ?? null;
  const ratings = dashboardStats?.ratings ?? null;
  const summary = dashboardStats?.summary ?? null;

  const isLoadingTournaments = tournamentsQuery.isPending;
  const tournamentsError = tournamentsQuery.isError
    ? tournamentsQuery.error instanceof Error
      ? tournamentsQuery.error.message
      : "Failed to load tournaments"
    : null;
  const tournaments = useMemo(
    () => tournamentsQuery.data ?? [],
    [tournamentsQuery.data]
  );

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
  const totalActivePrizePool = useMemo(
    () => activeTournaments.reduce((acc, t) => acc + t.prizePool, 0),
    [activeTournaments]
  );
  const totalTournamentPlayers = useMemo(
    () => activeTournaments.reduce((acc, t) => acc + t.registeredPlayers, 0),
    [activeTournaments]
  );
  const previewTournaments = useMemo(
    () =>
      (activeTournaments.length > 0
        ? activeTournaments
        : completedTournaments
      ).slice(0, 3),
    [activeTournaments, completedTournaments]
  );

  const isLoadingHistory =
    isAuthenticated &&
    (historyQuery.isPending ||
      (historyQuery.isFetching && historyQuery.isPlaceholderData));
  const isLoadingMore = historyQuery.isFetchingNextPage;
  const hasNextHistoryPage = Boolean(historyQuery.hasNextPage);
  const nowMs = historyQuery.dataUpdatedAt || initialNowMs;

  const availableMonths = useMemo(
    () => historyQuery.data?.pages[0]?.availableMonths ?? [],
    [historyQuery.data]
  );

  const historyItems = useMemo(
    () =>
      isLoadingHistory
        ? []
        : historyQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [historyQuery.data, isLoadingHistory]
  );

  const historyError =
    historyQuery.isError && historyItems.length === 0
      ? historyQuery.error instanceof Error
        ? historyQuery.error.message
        : "Failed to load game history"
      : null;

  useEffect(() => {
    if (activeTab !== "home") return;
    if (state?.scrollToHistory || location.hash === "#game-history") {
      const timer = setTimeout(() => {
        document.getElementById("game-history")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [activeTab, state?.scrollToHistory, location.hash]);

  const handleLoadMoreHistory = async () => {
    if (!hasNextHistoryPage || isLoadingMore) return;
    await historyQuery.fetchNextPage();
  };

  const handleCopyHistoryPgn = async () => {
    if (!isAuthenticated || isExportingPgn) return;
    setIsExportingPgn(true);
    setPgnExportError(null);
    try {
      const copied = await copyHistoryPgn({
        month: selectedMonth || undefined,
        timeClass: selectedTimeClass || undefined,
      });
      if (copied) {
        setPgnCopied(true);
        setTimeout(() => setPgnCopied(false), 2000);
      } else {
        setPgnExportError("No games available to copy for the selected filters");
      }
    } catch (err) {
      setPgnExportError(err instanceof Error ? err.message : "Failed to copy PGN");
    } finally {
      setIsExportingPgn(false);
    }
  };

  const formatTimeControlLabel = (tc: string): string => {
    const [baseRaw, incRaw] = tc.split("+");
    const baseSec = Number(baseRaw);
    if (!Number.isFinite(baseSec) || baseSec <= 0) return tc;
    const mins = Math.round(baseSec / 60);
    return `${mins}+${incRaw ?? "0"}`;
  };

  const formatTournamentStart = (iso: string): string => {
    const date = new Date(iso);
    if (Number.isNaN(date.valueOf())) return "Scheduled";
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const formatRelativeTime = (iso: string): string => {
    const diffMs = nowMs - new Date(iso).getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return "just now";
    if (diffMin < 60) return `${diffMin} min ago`;
    const diffHrs = Math.floor(diffMin / 60);
    if (diffHrs < 24) return `${diffHrs} hour${diffHrs === 1 ? "" : "s"} ago`;
    const diffDays = Math.floor(diffHrs / 24);
    if (diffDays < 7) return `${diffDays} day${diffDays === 1 ? "" : "s"} ago`;
    return new Date(iso).toLocaleDateString();
  };

  return (
    <div className="flex h-screen w-full bg-[#07090e] text-white overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-200 font-sans">
      {/* Desktop Sidebar (Fixed on the left) */}
      <div className="hidden md:flex shrink-0">
        <Sidebar
          activeItem={activeTab}
          onItemClick={handleNavigateTab}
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
            activeItem={activeTab}
            onItemClick={(id) => {
              handleNavigateTab(id);
              setMobileSidebarOpen(false);
            }}
            user={user}
          />
        </div>
      </div>

      {/* Main Content Area (Scrollable to the right of the sidebar) */}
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

        {/* Inner Container */}
        <div className="p-4 sm:p-5 lg:px-6 lg:py-6 max-w-[1720px] w-full space-y-6">
          {/* Render Home Dashboard View if activeTab is 'home' */}
          {activeTab === "home" ? (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* ========================================================= */}
              {/* LEFT COLUMN: Quick Play, Current League, Tournaments, Game History */}
              {/* ========================================================= */}
              <div className="xl:col-span-8 space-y-6">
                {/* 1. QUICK PLAY SECTION */}
                <section>
                  <div className="flex items-center gap-2 mb-3">
                    <Zap className="h-4 w-4 text-cyan-400 fill-cyan-400/20" />
                    <h2 className="text-xs sm:text-sm font-bold tracking-wider text-cyan-400 uppercase">
                      QUICK PLAY
                    </h2>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                    <QuickPlayCard
                      category="BULLET"
                      tagColor="text-cyan-400"
                      time="1"
                      description="Fast & high-intensity reflex calculation"
                      rating={ratings?.bullet.rating ?? 1200}
                      delta={`${ratings?.bullet.winsCount ?? 0}W`}
                      onClick={() => navigate("/pvp?tc=60+0", { state: location.state })}
                    />
                    <QuickPlayCard
                      category="BLITZ"
                      tagColor="text-amber-400"
                      time="3"
                      description="Fast competitive tactical games"
                      rating={ratings?.blitz.rating ?? 1200}
                      delta={`${ratings?.blitz.winsCount ?? 0}W`}
                      onClick={() => navigate("/pvp?tc=180+0", { state: location.state })}
                    />
                    <QuickPlayCard
                      category="RAPID"
                      tagColor="text-emerald-400"
                      time="10"
                      description="Balanced strategic & positional play"
                      rating={ratings?.rapid.rating ?? 1200}
                      delta={`${ratings?.rapid.winsCount ?? 0}W`}
                      onClick={() => navigate("/pvp?tc=600+0", { state: location.state })}
                    />
                    <QuickPlayCard
                      category="CLASSICAL"
                      tagColor="text-sky-400"
                      time="30"
                      description="Deep intellectual calculation & endgames"
                      rating={ratings?.classical.rating ?? 1200}
                      delta={`${ratings?.classical.winsCount ?? 0}W`}
                      onClick={() => navigate("/pvp?tc=1800+0", { state: location.state })}
                    />
                  </div>
                </section>

                {/* 1B. PLAY CHESS BOTS SECTION */}
                <section>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Bot className="h-4 w-4 text-cyan-400" />
                      <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                        PLAY VS CHESS BOTS
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleNavigateTab("bots")}
                      className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer transition"
                    >
                      <span>Bot Arena</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                    {CHESS_BOTS.map((bot) => (
                      <button
                        key={bot.id}
                        type="button"
                        onClick={() =>
                          navigate("/board", {
                            state: {
                              ...(state || {}),
                              botId: bot.id,
                              playerColor: "w",
                            },
                          })
                        }
                        className={`text-left rounded-2xl bg-[#0c101a]/90 border ${bot.borderClass} hover:bg-[#111726]/90 p-3.5 flex flex-col justify-between transition-all duration-200 group cursor-pointer shadow-lg`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[9px] font-extrabold uppercase tracking-wider border ${bot.badgeBgClass} ${bot.badgeTextClass}`}
                            >
                              {bot.tierLabel}
                            </span>
                            <span className="text-[10px] font-mono font-bold text-zinc-400">
                              {bot.rating}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <BotAvatar bot={bot} size="sm" />
                            <div className="min-w-0">
                              <div className="text-xs sm:text-sm font-bold text-white truncate">
                                {bot.name}
                              </div>
                              <div className="text-[10px] text-zinc-400 truncate">
                                {bot.title}
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="mt-3 pt-2 border-t border-zinc-800/60 flex items-center justify-between text-[11px] text-cyan-400 font-semibold group-hover:text-cyan-300">
                          <span>Challenge</span>
                          <Swords className="w-3.5 h-3.5" />
                        </div>
                      </button>
                    ))}
                  </div>
                </section>

                {/* 2. CURRENT LEAGUE BANNER */}
                <section className="rounded-2xl sm:rounded-3xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 sm:p-6 shadow-xl relative overflow-hidden">
                  <div className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-amber-500/5 blur-[60px]" />

                  {/* Top Row: Medal & League Name & Action Buttons */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center shrink-0 shadow-lg shadow-amber-500/10">
                        <Award className="h-6 w-6 text-amber-400" />
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 block">
                          CURRENT LEAGUE
                        </span>
                        <h3 className="text-xl sm:text-2xl font-black tracking-wide text-white">
                          GOLD LEAGUE
                        </h3>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleNavigateTab("leagues")}
                        className="px-3.5 py-2 rounded-xl border border-zinc-700/80 bg-zinc-800/40 hover:bg-zinc-800 text-xs font-semibold text-zinc-300 hover:text-white transition cursor-pointer"
                      >
                        VIEW LEAGUE
                      </button>
                      <button
                        type="button"
                        onClick={() => handleNavigateTab("play")}
                        className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-lg shadow-cyan-500/20 active:scale-[0.98] transition cursor-pointer"
                      >
                        <Swords className="h-4 w-4 stroke-[2.2]" />
                        <span>PLAY LEAGUE GAME</span>
                      </button>
                    </div>
                  </div>

                  {/* Middle Row: 4 Metric Columns */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-zinc-800/70">
                    <div>
                      <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 block">
                        CURRENT POSITION
                      </span>
                      <div className="mt-1 text-base sm:text-lg font-bold text-white">
                        #18 <span className="text-xs text-zinc-400 font-normal">/ 100</span>
                      </div>
                    </div>
                    <div>
                      <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 block">
                        TOTAL POINTS
                      </span>
                      <div className="mt-1 text-base sm:text-lg font-bold text-amber-400">
                        842 pts
                      </div>
                    </div>
                    <div>
                      <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 block">
                        PROMOTION ZONE
                      </span>
                      <div className="mt-1 text-base sm:text-lg font-bold text-emerald-400">
                        Top 25 <span className="text-xs text-emerald-400/80 font-normal">(Safe)</span>
                      </div>
                    </div>
                    <div>
                      <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 block">
                        SEASON CLOSES IN
                      </span>
                      <div className="mt-1 text-base sm:text-lg font-bold text-white">
                        4d 18h 32m
                      </div>
                    </div>
                  </div>

                  {/* Bottom Row: Promotion Threshold Progress Bar */}
                  <div className="pt-4">
                    <div className="flex items-center justify-between text-xs mb-2">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400">
                        PROMOTION THRESHOLD PROGRESS
                      </span>
                      <span className="text-[11px] font-bold text-amber-400">
                        68% to Diamond
                      </span>
                    </div>

                    <div className="w-full h-2 rounded-full bg-zinc-800/90 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-400 shadow-sm shadow-amber-500/40"
                        style={{ width: "68%" }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-zinc-400 mt-2">
                      <span>0 pts (Demotion Zone)</span>
                      <span className="text-zinc-300 font-medium">600 pts (Safe)</span>
                      <span className="text-amber-400 font-medium">1000 pts (Diamond Qualify)</span>
                    </div>
                  </div>
                </section>

                {/* 3. TOURNAMENTS SECTION */}
                <section>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Trophy className="h-4 w-4 text-amber-400" />
                        <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                          TOURNAMENTS
                        </h2>
                      </div>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Compete in live and upcoming ChessCoin tournaments and track prize pools.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleNavigateTab("tournaments")}
                      className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer transition self-start sm:self-auto"
                    >
                      <span>Browse All ({activeTournaments.length})</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {isLoadingTournaments ? (
                    <div className="rounded-2xl bg-[#0c101a]/90 border border-zinc-800/80 p-8 flex items-center justify-center gap-2 text-xs text-zinc-400 shadow-lg">
                      <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                      <span>Loading live tournaments...</span>
                    </div>
                  ) : tournamentsError ? (
                    <div className="rounded-2xl bg-[#0c101a]/90 border border-rose-500/30 p-5 flex items-center justify-between gap-3 text-xs text-rose-400 shadow-lg">
                      <span>{tournamentsError}</span>
                      <button
                        type="button"
                        onClick={() => handleNavigateTab("tournaments")}
                        className="px-3 py-1.5 rounded-lg border border-zinc-700/80 bg-zinc-800/50 text-zinc-200 hover:text-white font-semibold shrink-0 cursor-pointer"
                      >
                        Open Tournaments
                      </button>
                    </div>
                  ) : previewTournaments.length === 0 ? (
                    <div className="rounded-2xl bg-[#0c101a]/90 border border-zinc-800/80 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
                      <p className="text-xs text-zinc-400">
                        No tournaments are currently scheduled. Check the tournament lobby for updates.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleNavigateTab("tournaments")}
                        className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold shrink-0 self-start sm:self-auto cursor-pointer"
                      >
                        Browse Tournaments
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                      {previewTournaments.map((t) => {
                        const isLive = t.status === "live";
                        const isCompleted = t.status === "completed";
                        return (
                          <div
                            key={t.id}
                            className="rounded-2xl bg-[#0c101a]/90 border border-zinc-800/80 p-4 flex flex-col justify-between shadow-lg"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2 text-xs">
                                {isLive ? (
                                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/15 border border-red-500/30 text-red-400">
                                    <span className="h-1.5 w-1.5 rounded-full bg-red-400 animate-pulse" />
                                    LIVE NOW
                                  </span>
                                ) : isCompleted ? (
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-zinc-800/80 text-zinc-400 uppercase tracking-wider">
                                    COMPLETED
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-zinc-800 text-zinc-300 uppercase tracking-wider">
                                    UPCOMING
                                  </span>
                                )}
                                <span className="text-[11px] text-zinc-400 tabular-nums">
                                  {t.registeredPlayers} / {t.maxPlayers}{" "}
                                  {isLive ? "Players" : "Registered"}
                                </span>
                              </div>

                              <h3 className="text-base font-bold text-white tracking-wide mt-2.5 line-clamp-1">
                                {t.name}
                              </h3>
                              <p className="text-xs text-zinc-400 mt-0.5">
                                {t.format} • {t.timeControl}{" "}
                                {formatTimeClassLabel(t.timeClass)}
                              </p>

                              <div className="mt-3 flex items-center justify-between gap-2 text-xs">
                                <div>
                                  <span className="text-zinc-400">Prize Pool </span>
                                  <span className="font-bold text-amber-400 tabular-nums">
                                    {formatInr(t.prizePool)}
                                  </span>
                                </div>
                                {t.isRegistered && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                                    Registered ✓
                                  </span>
                                )}
                              </div>

                              <div className="mt-2 flex items-center justify-between gap-2 text-xs text-zinc-400 pt-2 border-t border-zinc-800/60">
                                <span>
                                  {isLive ? "Started" : isCompleted ? "Played" : "Starts"}{" "}
                                  {formatTournamentStart(t.startsAt)}
                                </span>
                                <span className="font-semibold text-zinc-200 tabular-nums">
                                  {t.entryFee === 0 ? "Free" : formatInr(t.entryFee)}
                                </span>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleNavigateTab("tournaments")}
                              className={
                                isLive
                                  ? "mt-4 w-full bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-bold text-xs py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 shadow-md shadow-cyan-500/20 active:scale-[0.98] transition cursor-pointer"
                                  : "mt-4 w-full border border-zinc-700/80 bg-zinc-800/40 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-semibold py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer"
                              }
                            >
                              {isLive ? (
                                <>
                                  <span>{t.isRegistered ? "VIEW ARENA" : "ENTER ARENA"}</span>
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </>
                              ) : (
                                <>
                                  <Eye className="h-3.5 w-3.5" />
                                  <span>VIEW DETAILS</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* 4. GAME HISTORY SECTION */}
                <section id="game-history">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3">
                    <div className="flex items-center gap-2">
                      <RotateCcw className="h-4 w-4 text-cyan-400" />
                      <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                        GAME HISTORY
                      </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Time Class Filter Pills */}
                      <div className="flex items-center gap-1 bg-[#0c101a] border border-zinc-800/80 rounded-xl p-0.5 text-[10px] font-semibold">
                        {(["", "bullet", "blitz", "rapid", "classical"] as const).map((tc) => (
                          <button
                            key={tc || "all"}
                            type="button"
                            onClick={() => {
                              setPgnExportError(null);
                              setSelectedTimeClass(tc);
                            }}
                            className={`px-2 py-1 rounded-lg capitalize transition cursor-pointer ${
                              selectedTimeClass === tc
                                ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                                : "text-zinc-400 hover:text-white"
                            }`}
                          >
                            {tc || "All"}
                          </button>
                        ))}
                      </div>

                      {/* Monthly Archive Filter */}
                      {availableMonths.length > 0 && (
                        <select
                          value={selectedMonth}
                          onChange={(e) => {
                            setPgnExportError(null);
                            setSelectedMonth(e.target.value);
                          }}
                          aria-label="Filter by month"
                          className="bg-[#0c101a] border border-zinc-800/80 rounded-xl px-2.5 py-1 text-[11px] font-semibold text-zinc-300 outline-none focus:border-cyan-500/40 cursor-pointer"
                        >
                          <option value="">All Months</option>
                          {availableMonths.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleCopyHistoryPgn()}
                        disabled={!isAuthenticated || historyItems.length === 0 || isExportingPgn}
                        className={`flex items-center gap-1.5 text-xs disabled:opacity-40 cursor-pointer transition px-2.5 py-1 rounded-xl border ${
                          pgnCopied
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                            : "text-zinc-400 hover:text-white border-zinc-800/80 bg-[#0c101a]"
                        }`}
                      >
                        {isExportingPgn ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : pgnCopied ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{pgnCopied ? "Copied PGN" : "Copy PGN"}</span>
                      </button>
                    </div>
                  </div>

                  {pgnExportError && (
                    <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-400">
                      {pgnExportError}
                    </div>
                  )}

                  <div className="rounded-2xl bg-[#0c101a]/90 border border-zinc-800/80 overflow-x-auto shadow-xl">
                    {!isAuthenticated ? (
                      <div className="p-8 text-center space-y-2.5">
                        <p className="text-xs text-zinc-400">
                          Sign in to automatically record your bot and match games into your archive.
                        </p>
                        <button
                          type="button"
                          onClick={() => navigate("/signin")}
                          className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold cursor-pointer"
                        >
                          Sign In
                        </button>
                      </div>
                    ) : isLoadingHistory ? (
                      <div className="p-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
                        <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                        <span>Loading game archive...</span>
                      </div>
                    ) : historyError ? (
                      <div className="p-6 text-center space-y-2.5">
                        <p className="text-xs text-rose-400">{historyError}</p>
                        <button
                          type="button"
                          onClick={() => void historyQuery.refetch()}
                          className="px-3.5 py-1.5 rounded-xl border border-zinc-700/80 bg-zinc-800/40 hover:bg-zinc-800 text-xs font-semibold text-zinc-200 cursor-pointer"
                        >
                          Retry
                        </button>
                      </div>
                    ) : historyItems.length === 0 ? (
                      <div className="p-8 text-center space-y-2.5">
                        <p className="text-xs text-zinc-400">
                          No completed games saved yet for this filter. Play a bot match to record your first game!
                        </p>
                        <button
                          type="button"
                          onClick={() => handleNavigateTab("bots")}
                          className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold cursor-pointer"
                        >
                          Play Chess Bots
                        </button>
                      </div>
                    ) : (
                      <>
                        <table className="w-full text-left text-xs whitespace-nowrap">
                          <thead>
                            <tr className="border-b border-zinc-800/80 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                              <th className="py-3 px-4">TYPE</th>
                              <th className="py-3 px-4">OPPONENT</th>
                              <th className="py-3 px-4">RESULT</th>
                              <th className="py-3 px-4">ACCURACY</th>
                              <th className="py-3 px-4">MODE / RATING</th>
                              <th className="py-3 px-4 text-right">TIME</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/50">
                            {historyItems.map((item) => {
                              const tcBadge =
                                item.timeClass === "bullet"
                                  ? {
                                      cls: "bg-cyan-500/10 border-cyan-500/25 text-cyan-400",
                                      Icon: Flame,
                                    }
                                  : item.timeClass === "blitz"
                                  ? {
                                      cls: "bg-amber-500/10 border-amber-500/25 text-amber-400",
                                      Icon: Zap,
                                    }
                                  : item.timeClass === "classical"
                                  ? {
                                      cls: "bg-sky-500/10 border-sky-500/25 text-sky-400",
                                      Icon: Hourglass,
                                    }
                                  : {
                                      cls: "bg-emerald-500/10 border-emerald-500/25 text-emerald-400",
                                      Icon: Clock,
                                    };
                              const TcIcon = tcBadge.Icon;
                              const outcomeBadge =
                                item.outcome === "win"
                                  ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                                  : item.outcome === "loss"
                                  ? "bg-rose-500/15 border-rose-500/30 text-rose-400"
                                  : "bg-zinc-800 border-zinc-700/70 text-zinc-300";

                              return (
                                <tr
                                  key={item.gameId}
                                  onClick={() =>
                                    navigate(`/games/${item.gameId}`, { state: location.state })
                                  }
                                  className="hover:bg-zinc-800/30 transition-colors cursor-pointer"
                                >
                                  <td className="py-3 px-4">
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-bold text-[11px] ${tcBadge.cls}`}
                                    >
                                      <TcIcon className="h-3 w-3" />
                                      {formatTimeControlLabel(item.timeControl)}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4">
                                    <div className="flex items-center gap-2.5">
                                      <div className="w-6 h-6 rounded-full bg-zinc-800 text-zinc-300 font-bold text-[11px] flex items-center justify-center shrink-0">
                                        {item.opponentName.charAt(0).toUpperCase()}
                                      </div>
                                      <span className="text-white font-semibold">
                                        {item.opponentName}
                                      </span>
                                      {item.opponentRating !== null && (
                                        <span className="text-zinc-500">
                                          ({item.opponentRating})
                                        </span>
                                      )}
                                      <span className="text-[10px] text-zinc-500">
                                        as {item.color === "w" ? "White" : "Black"}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-3 px-4">
                                    <span
                                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${outcomeBadge}`}
                                    >
                                      {item.outcome}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4">
                                    {item.accuracy !== null ? (
                                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                                        {item.accuracy.toFixed(1)}%
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                                        <Eye className="h-3 w-3" />
                                        <span>Review</span>
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3 px-4">
                                    {item.rated ? (
                                      <span
                                        className={`font-bold ${
                                          item.ratingDelta >= 0
                                            ? "text-emerald-400"
                                            : "text-rose-400"
                                        }`}
                                      >
                                        {item.ratingDelta >= 0
                                          ? `+${item.ratingDelta}`
                                          : item.ratingDelta}
                                      </span>
                                    ) : (
                                      <span className="text-zinc-400 uppercase text-[10px] font-semibold">
                                        {item.mode} • {Math.ceil(item.plyCount / 2)}m
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3 px-4 text-right text-zinc-400">
                                    {formatRelativeTime(item.endedAt)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>

                        {(hasNextHistoryPage || historyQuery.isFetchNextPageError) && (
                          <div className="p-3 border-t border-zinc-800/60 flex flex-col items-center gap-2">
                            {historyQuery.isFetchNextPageError && (
                              <span className="text-xs text-rose-400">
                                {historyQuery.error instanceof Error
                                  ? historyQuery.error.message
                                  : "Failed to load more games"}
                              </span>
                            )}
                            {hasNextHistoryPage && (
                              <button
                                type="button"
                                onClick={() => void handleLoadMoreHistory()}
                                disabled={isLoadingMore}
                                className="px-4 py-1.5 rounded-xl border border-zinc-700/80 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                {isLoadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                <span>{isLoadingMore ? "Loading..." : "Load More Games"}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </section>
              </div>

              {/* ========================================================= */}
              {/* RIGHT COLUMN: Your Stats, Tournament Stats, Win Ratio */}
              {/* ========================================================= */}
              <div className="xl:col-span-4 space-y-6">
                {/* 1. YOUR STATS CARD */}
                <div className="rounded-2xl sm:rounded-3xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 shadow-xl space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <BarChart2 className="h-4 w-4 text-cyan-400" />
                      <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                        YOUR STATS
                      </h2>
                    </div>
                    {isLoadingStats && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" />
                    )}
                  </div>

                  {/* Rating Stats Subsection */}
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block mb-3">
                      RATING STATS
                    </span>
                    <div className="space-y-2.5">
                      {(
                        [
                          { id: "bullet", label: "Bullet", Icon: Flame, iconClass: "text-cyan-400" },
                          { id: "blitz", label: "Blitz", Icon: Zap, iconClass: "text-amber-400" },
                          { id: "rapid", label: "Rapid", Icon: Clock, iconClass: "text-emerald-400" },
                          { id: "classical", label: "Classical", Icon: Hourglass, iconClass: "text-sky-400" },
                        ] as const
                      ).map(({ id, label, Icon, iconClass }) => {
                        const row = ratings?.[id];
                        const ratingVal = row?.rating ?? 1200;
                        const deltaVal = row?.latestDelta ?? null;
                        const deltaText =
                          deltaVal === null
                            ? "—"
                            : deltaVal > 0
                            ? `+${deltaVal}`
                            : String(deltaVal);
                        const deltaClass =
                          deltaVal === null
                            ? "text-zinc-500"
                            : deltaVal > 0
                            ? "text-emerald-400"
                            : deltaVal < 0
                            ? "text-rose-400"
                            : "text-zinc-400";

                        return (
                          <div key={id} className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2 text-zinc-300">
                              <Icon className={`h-3.5 w-3.5 ${iconClass}`} />
                              <span>{label}</span>
                            </div>
                            <div className="flex items-center gap-2 font-mono">
                              <span className="font-bold text-white tabular-nums">{ratingVal}</span>
                              <span className={`text-[11px] font-semibold w-8 text-right tabular-nums ${deltaClass}`}>
                                {deltaText}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Overall Match Record Subsection (PostgreSQL player_games + player_ratings) */}
                  <div className="pt-4 border-t border-zinc-800/80">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        OVERALL RECORD
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 font-mono">
                        PEAK {summary?.peakRating ?? 1200}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 mb-3">
                      <div>
                        <span className="text-[10px] text-zinc-400 block">Games Played</span>
                        <span className="text-base font-bold text-white tabular-nums">
                          {summary?.totalGames ?? 0}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-zinc-400 block">Avg Accuracy</span>
                        <span className="text-base font-bold text-amber-400 tabular-nums">
                          {summary?.avgAccuracy !== null && summary?.avgAccuracy !== undefined
                            ? `${summary.avgAccuracy.toFixed(1)}%`
                            : "—"}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs py-2 px-3 rounded-xl bg-zinc-900/60 border border-zinc-800/60">
                      <span className="text-zinc-400">W / L / D</span>
                      <span className="font-bold font-mono tabular-nums">
                        <span className="text-emerald-400">{summary?.wins ?? 0}</span>
                        <span className="text-zinc-500"> / </span>
                        <span className="text-rose-400">{summary?.losses ?? 0}</span>
                        <span className="text-zinc-500"> / </span>
                        <span className="text-zinc-400">{summary?.draws ?? 0}</span>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        document
                          .getElementById("game-history")
                          ?.scrollIntoView({ behavior: "smooth", block: "start" })
                      }
                      className="mt-3.5 w-full py-2 px-3 rounded-xl border border-zinc-700/80 bg-zinc-800/40 hover:bg-zinc-800 text-xs font-bold text-zinc-300 hover:text-white flex items-center justify-center gap-1 transition cursor-pointer"
                    >
                      <span>VIEW GAME HISTORY</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* 2. TOURNAMENT STATS CARD */}
                <div className="rounded-2xl sm:rounded-3xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 shadow-xl space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Trophy className="h-4 w-4 text-amber-400" />
                      <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                        TOURNAMENT STATS
                      </h2>
                    </div>
                    {isLoadingTournaments && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" />
                    )}
                  </div>

                  {tournamentsError ? (
                    <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-3 text-xs text-rose-400">
                      {tournamentsError}
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-y-3 gap-x-4">
                        <div>
                          <span className="text-xs text-zinc-400 block">Open Events</span>
                          <span className="text-base font-bold text-white mt-0.5 block tabular-nums">
                            {activeTournaments.length}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-zinc-400 block">Live Now</span>
                          <span className="text-base font-bold text-emerald-400 mt-0.5 block tabular-nums">
                            {liveTournaments.length}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-zinc-400 block">Your Enrolled</span>
                          <span className="text-base font-bold text-cyan-400 mt-0.5 block tabular-nums">
                            {enrolledTournaments.length}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-zinc-400 block">Completed</span>
                          <span className="text-base font-bold text-white mt-0.5 block tabular-nums">
                            {completedTournaments.length}
                          </span>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-zinc-800/80 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-zinc-400">Players Enrolled</span>
                          <span className="font-bold text-emerald-400 tabular-nums">
                            {totalTournamentPlayers.toLocaleString("en-IN")}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-zinc-400">Active Prize Pools</span>
                          <span className="font-bold text-amber-400 tabular-nums">
                            {formatInr(totalActivePrizePool)}
                          </span>
                        </div>
                      </div>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => handleNavigateTab("tournaments")}
                    className="w-full py-2 px-3 rounded-xl border border-zinc-700/80 bg-zinc-800/40 hover:bg-zinc-800 text-xs font-bold text-zinc-300 hover:text-white flex items-center justify-center gap-1 transition cursor-pointer"
                  >
                    <span>VIEW TOURNAMENTS</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* 3. WIN RATIO & MOMENTUM CARD */}
                <div className="rounded-2xl sm:rounded-3xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 shadow-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                      WIN RATIO
                    </h2>
                    <TrendingUp className="h-4 w-4 text-cyan-400" />
                  </div>

                  {/* 3 Circular Gauges */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <CircularGauge
                      percentage={summary?.winRate ?? 0}
                      color="#00bcd4"
                      label="WIN RATE"
                    />
                    <CircularGauge
                      percentage={
                        summary?.avgAccuracy !== null && summary?.avgAccuracy !== undefined
                          ? Math.round(summary.avgAccuracy)
                          : 0
                      }
                      color="#f59e0b"
                      label="AVG ACCURACY"
                    />
                    <CircularGauge
                      percentage={summary?.nonLossRate ?? 0}
                      color="#06b6d4"
                      label="UNBEATEN"
                    />
                  </div>

                  {/* Sparkline Rating Momentum */}
                  <div className="pt-4 border-t border-zinc-800/80">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block mb-1">
                      RATING MOMENTUM (LAST 10 MATCHES)
                    </span>
                    <MomentumSparkline points={dashboardStats?.ratingMomentum ?? []} />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Alternate view when other sidebar navigation tabs are clicked */
            <div className="space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
                <div>
                  <h1 className="text-2xl font-bold text-white capitalize">{activeTab}</h1>
                  <p className="text-xs text-zinc-400 mt-1">
                    Manage and view details for the {activeTab} section.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleNavigateTab("home")}
                  className="px-4 py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/20 text-xs font-semibold flex items-center gap-2 transition cursor-pointer"
                >
                  <span>← Back to Home Dashboard</span>
                </button>
              </div>

              <div className="rounded-2xl border border-zinc-800/80 bg-[#0c101a]/90 p-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 flex items-center justify-center mx-auto">
                  <Swords className="h-6 w-6" />
                </div>
                <h3 className="text-lg font-bold text-white capitalize">{activeTab} Area</h3>
                <p className="text-xs text-zinc-400 max-w-md mx-auto">
                  You are viewing the {activeTab} panel. Click "Home" in the sidebar anytime to return to your main dashboard overview.
                </p>
                <div className="mt-3 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleNavigateTab("play")}
                    className="px-5 py-2.5 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold inline-flex items-center gap-2 shadow-lg shadow-cyan-500/20 cursor-pointer transition"
                  >
                    <span>Go to Play</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigateTab("home")}
                    className="px-5 py-2.5 rounded-xl border border-zinc-700/80 bg-zinc-800/40 hover:bg-zinc-800 text-zinc-200 text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition"
                  >
                    <span>Return to Home</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
