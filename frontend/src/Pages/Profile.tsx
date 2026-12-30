import React, { useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUp,
  Award,
  Calendar,
  Check,
  Clock,
  Flag,
  Flame,
  Globe,
  History,
  Hourglass,
  Loader2,
  Lock,
  Menu,
  Pencil,
  Share2,
  Shield,
  Timer,
  TrendingUp,
  Trophy,
  UserCheck,
  X,
  Zap,
} from "lucide-react";
import Sidebar from "@/components/Sidebar/Sidebar";
import { getChessPiece } from "@/components/chessPieces";
import { getLeagueTierTheme } from "@/components/leagues/leagueTierTheme";
import AchievementsModal from "@/components/profile/AchievementsModal";
import {
  getAccentClasses,
  getAchievementIcon,
} from "@/components/profile/achievementHelpers";
import EditProfileModal from "@/components/profile/EditProfileModal";
import ProfileRatingSparkline from "@/components/profile/ProfileRatingSparkline";
import { useAuth, useCurrentPlayer } from "@/hooks/useAuth";
import type { TimeClass } from "@/lib/gamesApi";
import { copyTextToClipboard, formatTerminationReason } from "@/lib/pgn";
import {
  fetchMyFullProfile,
  fetchPublicFullProfile,
  type FullPlayerProfileResponse,
} from "@/lib/profileApi";
import { queryKeys } from "@/lib/queryClient";
import { formatInr, formatTimeClassLabel } from "@/lib/tournamentsApi";

const PROFILE_TIME_CLASSES: ReadonlyArray<{
  id: TimeClass;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  iconBoxClass: string;
  sparkColor: string;
}> = [
  {
    id: "bullet",
    label: "Bullet",
    Icon: Zap,
    iconBoxClass: "bg-cyan-500/15 border-cyan-500/30 text-cyan-400",
    sparkColor: "#22d3ee",
  },
  {
    id: "blitz",
    label: "Blitz",
    Icon: Flame,
    iconBoxClass: "bg-amber-500/15 border-amber-500/30 text-amber-400",
    sparkColor: "#f59e0b",
  },
  {
    id: "rapid",
    label: "Rapid",
    Icon: Timer,
    iconBoxClass: "bg-sky-500/15 border-sky-500/30 text-sky-400",
    sparkColor: "#22d3ee",
  },
  {
    id: "classical",
    label: "Classical",
    Icon: Hourglass,
    iconBoxClass: "bg-amber-500/15 border-amber-500/30 text-amber-400",
    sparkColor: "#f59e0b",
  },
];

function formatMemberSince(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Member";
  return d.toLocaleDateString(undefined, {
    month: "short",
    year: "numeric",
  });
}

function formatTimeControlShort(tc: string): string {
  const [baseRaw, incRaw] = tc.split("+");
  const baseSec = Number(baseRaw);
  if (!Number.isFinite(baseSec) || baseSec <= 0) return tc;
  const mins = Math.round(baseSec / 60);
  return `${mins}+${incRaw ?? "0"}`;
}

function formatRelativeActivityTime(iso: string, nowMs: number): string {
  const diffMs = Math.max(0, nowMs - new Date(iso).getTime());
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function formatShortCountdown(endsAtIso: string, nowMs: number): string {
  const diffMs = new Date(endsAtIso).getTime() - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) return "Settling";
  const totalMins = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  return `${days}d ${hours}h`;
}

function formatUpcomingStart(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Scheduled";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    hour12: false,
  }) + " UTC";
}

function formatCohortTag(raw?: string | null): string {
  if (!raw) return "DIV 1";
  const trimmed = raw.trim();
  const match = trimmed.match(/Leaderboard\s+([A-Z0-9]+)$/i);
  if (match) {
    return `DIV ${match[1]}`;
  }
  return trimmed.toUpperCase();
}

export const ProfilePage: React.FC = () => {
  const { handle: routeHandle } = useParams<{ handle?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { loginWithSession } = useAuth();
  const { player } = useCurrentPlayer(location.state);
  const { userId, displayName, avatarUrl, user } = player;

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [achievementsModalOpen, setAchievementsModalOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [initialNowMs] = useState<number>(() => Date.now());

  const isViewingPublicRoute = Boolean(routeHandle);

  const profileQuery = useQuery<FullPlayerProfileResponse>({
    queryKey: isViewingPublicRoute
      ? queryKeys.publicProfile(routeHandle || "")
      : queryKeys.myProfile(userId || "anon"),
    queryFn: () =>
      isViewingPublicRoute
        ? fetchPublicFullProfile(routeHandle!)
        : fetchMyFullProfile(),
    enabled: isViewingPublicRoute ? Boolean(routeHandle) : Boolean(userId),
    staleTime: 30_000,
  });

  const profile = profileQuery.data ?? null;
  const nowMs = profileQuery.dataUpdatedAt || initialNowMs;
  const isOwnProfile = Boolean(profile?.isSelf && !isViewingPublicRoute);

  const handleSidebarItemClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  const handleShareProfile = async () => {
    if (!profile) return;
    const shareUrl = `${window.location.origin}/players/${encodeURIComponent(
      profile.identity.handle
    )}`;
    try {
      await copyTextToClipboard(shareUrl);
      setShareCopied(true);
      setToastMessage("Profile link copied to clipboard!");
      setTimeout(() => setShareCopied(false), 2500);
      setTimeout(() => setToastMessage(null), 3500);
    } catch {
      setToastMessage("Unable to copy profile link.");
      setTimeout(() => setToastMessage(null), 3500);
    }
  };

  const featuredAchievements = useMemo(() => {
    if (!profile) return [];
    const featured = profile.achievements.items.filter((a) => a.featured);
    return featured.slice(0, 6);
  }, [profile]);

  const pieceMeta = getChessPiece(profile?.identity.avatarPiece);
  const PieceIcon = pieceMeta.icon;

  const leagueTheme = getLeagueTierTheme(profile?.league.tierId ?? "gold");
  const LeagueShieldIcon = leagueTheme.Icon;

  return (
    <div className="flex h-screen w-full bg-[#07090e] text-white overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-200 font-sans">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex shrink-0">
        <Sidebar
          activeItem={isViewingPublicRoute ? undefined : "profile"}
          onItemClick={handleSidebarItemClick}
          onProfileClick={() => setMobileSidebarOpen(false)}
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
            activeItem={isViewingPublicRoute ? undefined : "profile"}
            onItemClick={(id) => {
              handleSidebarItemClick(id);
              setMobileSidebarOpen(false);
            }}
            onProfileClick={() => setMobileSidebarOpen(false)}
            user={user}
          />
        </div>
      </div>

      {/* Main Content */}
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
          <div className="w-8 h-8 rounded-full bg-[#00bcd4] flex items-center justify-center text-zinc-950 font-bold text-xs overflow-hidden">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                className="w-full h-full object-cover"
              />
            ) : (
              displayName.charAt(0).toUpperCase()
            )}
          </div>
        </header>

        <main className="p-4 sm:p-5 lg:px-8 lg:py-6 max-w-[1620px] w-full space-y-5">
          {/* Page Header */}
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                {isViewingPublicRoute ? "Player Profile" : "My Profile"}
              </h1>
              {!isViewingPublicRoute && (
                <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                  Manage your public identity.
                </p>
              )}
            </div>

            {toastMessage && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-300 shadow-lg">
                <Check className="h-3.5 w-3.5 text-cyan-400" />
                <span>{toastMessage}</span>
              </div>
            )}
          </header>

          {profileQuery.isPending ? (
            <div className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 py-28 flex flex-col items-center justify-center gap-3 text-xs text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
              <span>Loading player profile...</span>
            </div>
          ) : profileQuery.isError || !profile ? (
            <div className="rounded-2xl bg-[#0c101a]/95 border border-rose-500/35 p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-rose-300">
                {profileQuery.error instanceof Error
                  ? profileQuery.error.message
                  : "Unable to load player profile."}
              </p>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void profileQuery.refetch()}
                  className="px-4 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/dashboard")}
                  className="px-4 py-2 rounded-xl border border-zinc-700/80 bg-zinc-800/40 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                >
                  Back to Home
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* 1. PROFILE IDENTITY HERO CARD */}
              <section className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 overflow-hidden shadow-xl">
                {/* Cover Gradient Banner */}
                <div className="relative h-24 sm:h-28 w-full bg-gradient-to-r from-[#0f222f] via-[#132635] to-[#1a2232] border-b border-zinc-800/60 overflow-hidden">
                  <div className="pointer-events-none absolute -left-12 -top-12 h-48 w-48 rounded-full bg-cyan-500/12 blur-3xl" />
                  <div className="pointer-events-none absolute right-8 -bottom-10 h-40 w-40 rounded-full bg-sky-400/8 blur-3xl" />
                </div>

                {/* Avatar + Info + Actions */}
                <div className="px-5 sm:px-6 pb-5 sm:pb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
                  <div className="flex flex-col sm:flex-row sm:items-end gap-4 sm:gap-5 min-w-0">
                    {/* Overlapping Square Avatar */}
                    <div className="-mt-11 sm:-mt-12 relative w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-[#182331] border-4 border-[#0c101a] ring-1 ring-zinc-700/60 flex items-center justify-center shrink-0 shadow-2xl">
                      {isOwnProfile && avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt={profile.identity.displayName}
                          className="w-full h-full rounded-xl object-cover"
                        />
                      ) : (
                        <span className="text-3xl sm:text-4xl font-extrabold text-[#2ec4d6] select-none">
                          {profile.identity.displayName.charAt(0).toUpperCase()}
                        </span>
                      )}
                      <span
                        title="Verified Player"
                        className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-emerald-400 border-2 border-[#0c101a] flex items-center justify-center text-zinc-950 shadow-md"
                      >
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </span>
                    </div>

                    {/* Name, Handle & Meta */}
                    <div className="min-w-0 pb-0.5">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                        <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight truncate">
                          {profile.identity.displayName}
                        </h2>
                        <span className="text-sm font-medium text-zinc-400">
                          @{profile.identity.handle}
                        </span>
                        <span
                          title={`${pieceMeta.name} — ${pieceMeta.role}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 self-center"
                        >
                          <PieceIcon className="h-3 w-3" />
                          <span>{pieceMeta.name}</span>
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-400">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-zinc-500" />
                          <span>
                            Member since {formatMemberSince(profile.identity.joinedAt)}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Globe className="h-3.5 w-3.5 text-zinc-500" />
                          <span>
                            Global Tier #{profile.identity.globalRank}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right Action Buttons */}
                  {isOwnProfile && (
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditModalOpen(true)}
                        className="px-4 py-2 rounded-xl border border-zinc-700/80 bg-[#151b28] hover:bg-[#1c2333] text-xs sm:text-sm font-semibold text-zinc-100 inline-flex items-center gap-2 transition cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5 text-zinc-300" />
                        <span>Edit Profile</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleShareProfile()}
                        className="px-4 py-2 rounded-xl bg-[#22d3ee] hover:bg-[#46dbf0] text-zinc-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-md shadow-cyan-500/20 active:scale-[0.98] transition cursor-pointer"
                      >
                        {shareCopied ? (
                          <Check className="h-4 w-4 stroke-[2.5]" />
                        ) : (
                          <Share2 className="h-4 w-4" />
                        )}
                        <span>{shareCopied ? "Copied Link" : "Share Profile"}</span>
                      </button>
                    </div>
                  )}
                </div>
              </section>

              {/* 2. TOP SUMMARY KPI STRIP */}
              <section className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-3.5 sm:p-4 shadow-lg">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                  {/* Total Games */}
                  <div className="rounded-xl bg-[#101521] border border-zinc-800/75 px-4 py-3.5 flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#162230] border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                      <Flag className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                        TOTAL GAMES
                      </span>
                      <span className="text-xl sm:text-2xl font-extrabold text-white tabular-nums">
                        {profile.summary.totalGames.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Win Rate */}
                  <div className="rounded-xl bg-[#101521] border border-zinc-800/75 px-4 py-3.5 flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#112722] border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
                      <TrendingUp className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                        WIN RATE
                      </span>
                      <span className="text-xl sm:text-2xl font-extrabold text-emerald-400 tabular-nums">
                        {profile.summary.winRate.toFixed(1)}%
                      </span>
                    </div>
                  </div>

                  {/* All-Time Peak */}
                  <div className="rounded-xl bg-[#101521] border border-zinc-800/75 px-4 py-3.5 flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#272013] border border-amber-500/25 flex items-center justify-center text-amber-400 shrink-0">
                      <Trophy className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                        ALL-TIME PEAK
                      </span>
                      <span className="text-xl sm:text-2xl font-extrabold text-amber-400 tabular-nums">
                        {profile.summary.allTimePeak.toLocaleString()} ELO
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* 3. FOUR TIME-CONTROL RATING CARDS */}
              <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {PROFILE_TIME_CLASSES.map(({ id, label, Icon, iconBoxClass, sparkColor }) => {
                  const stats = profile.timeControls[id];
                  const delta = stats.todayDelta;
                  const total = stats.matchesCount;
                  const winPctBar = total > 0 ? (stats.wins / total) * 100 : 0;
                  const drawPctBar = total > 0 ? (stats.draws / total) * 100 : 0;
                  const lossPctBar = total > 0 ? (stats.losses / total) * 100 : 0;

                  const deltaBadgeClass =
                    delta === null
                      ? "bg-zinc-800/80 border-zinc-700/70 text-zinc-400"
                      : delta > 0
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                        : delta < 0
                          ? "bg-rose-500/15 border-rose-500/30 text-rose-400"
                          : "bg-zinc-800/80 border-zinc-700/70 text-zinc-300";

                  const deltaLabel =
                    delta === null
                      ? stats.provisional
                        ? "Provisional"
                        : "0 today"
                      : delta > 0
                        ? `+${delta} today`
                        : `${delta} today`;

                  return (
                    <div
                      key={id}
                      className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-4 sm:p-5 flex flex-col justify-between shadow-lg hover:border-zinc-700/80 transition-colors"
                    >
                      <div>
                        {/* Card Header */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`w-7 h-7 rounded-lg border flex items-center justify-center ${iconBoxClass}`}
                            >
                              <Icon className="h-3.5 w-3.5" />
                            </div>
                            <span className="text-sm font-bold text-zinc-200">
                              {label}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-bold tabular-nums ${deltaBadgeClass}`}
                          >
                            {deltaLabel}
                          </span>
                        </div>

                        {/* Rating & Peak */}
                        <div className="mt-3.5 flex items-baseline gap-2.5 flex-wrap">
                          <span className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white tabular-nums">
                            {stats.rating.toLocaleString()}
                          </span>
                          <span className="text-xs font-medium text-zinc-400 tabular-nums">
                            Peak: {stats.peakRating.toLocaleString()}
                          </span>
                        </div>

                        {/* Sparkline */}
                        <div className="mt-2">
                          <ProfileRatingSparkline
                            points={stats.sparkline}
                            currentRating={stats.rating}
                            strokeColor={sparkColor}
                          />
                        </div>
                      </div>

                      {/* Footer W/D/L Breakdown */}
                      <div className="mt-2 pt-2">
                        <div className="flex items-center justify-between text-xs mb-2">
                          <span className="text-zinc-300 font-medium tabular-nums">
                            {total.toLocaleString()}{" "}
                            {total === 1 ? "match" : "matches"}
                          </span>
                          <span className="font-bold text-emerald-400 tabular-nums">
                            {stats.winRate.toFixed(1)}% Win
                          </span>
                        </div>

                        <div className="h-2 w-full rounded-full bg-zinc-800/90 overflow-hidden flex gap-[2px]">
                          {total > 0 ? (
                            <>
                              {winPctBar > 0 && (
                                <div
                                  className="h-full bg-emerald-400 rounded-l-full"
                                  style={{ width: `${winPctBar}%` }}
                                />
                              )}
                              {drawPctBar > 0 && (
                                <div
                                  className="h-full bg-amber-200/75"
                                  style={{ width: `${drawPctBar}%` }}
                                />
                              )}
                              {lossPctBar > 0 && (
                                <div
                                  className="h-full bg-rose-400 rounded-r-full"
                                  style={{ width: `${lossPctBar}%` }}
                                />
                              )}
                            </>
                          ) : (
                            <div className="h-full w-full bg-zinc-800/70" />
                          )}
                        </div>

                        <div className="mt-2 flex items-center justify-between text-[11px] font-semibold tabular-nums">
                          <span className="text-emerald-400">
                            {stats.wins} W
                          </span>
                          <span className="text-zinc-400">{stats.draws} D</span>
                          <span className="text-rose-400">
                            {stats.losses} L
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </section>

              {/* 4. LOWER ASYMMETRIC GRID: RECENT ACTIVITY (LEFT) + LEAGUE/TOURNAMENT/ACHIEVEMENTS (RIGHT) */}
              <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                {/* LEFT COLUMN: RECENT MATCH ACTIVITY */}
                <div className="xl:col-span-7 rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 sm:p-6 shadow-xl space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <History className="h-4 w-4 text-cyan-400" />
                      <h2 className="text-base sm:text-lg font-bold text-white">
                        Recent Match Activity
                      </h2>
                    </div>

                    {isOwnProfile && (
                      <button
                        type="button"
                        onClick={() =>
                          navigate("/dashboard", {
                            state: {
                              ...(location.state && typeof location.state === "object"
                                ? location.state
                                : {}),
                              scrollToHistory: true,
                            },
                          })
                        }
                        className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1 transition cursor-pointer"
                      >
                        <span>View Full History</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {profile.recentMatches.length === 0 ? (
                    <div className="rounded-xl border border-zinc-800/80 bg-[#101521]/80 p-8 text-center space-y-3">
                      <p className="text-xs sm:text-sm text-zinc-400">
                        No completed matches recorded yet. Play a PvP match or challenge a ChessCoin bot to start building your match log!
                      </p>
                      {isOwnProfile && (
                        <div className="flex flex-wrap items-center justify-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => navigate("/play")}
                            className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold cursor-pointer"
                          >
                            Play PvP
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate("/bots")}
                            className="px-4 py-2 rounded-xl border border-zinc-700/80 bg-zinc-800/40 hover:bg-zinc-800 text-xs font-semibold text-zinc-200 cursor-pointer"
                          >
                            Play Chess Bots
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {profile.recentMatches.map((match) => {
                        const isWin = match.outcome === "win";
                        const isLoss = match.outcome === "loss";
                        const barColor = isWin
                          ? "bg-emerald-400"
                          : isLoss
                            ? "bg-rose-400"
                            : "bg-zinc-500";
                        const resultPillClass = isWin
                          ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                          : isLoss
                            ? "bg-rose-500/15 border-rose-500/30 text-rose-400"
                            : "bg-zinc-800 border-zinc-700 text-zinc-300";

                        const resultWord = isWin
                          ? "WON"
                          : isLoss
                            ? "LOST"
                            : "DRAW";
                        const deltaText = match.rated
                          ? ` (${
                              match.ratingDelta > 0
                                ? `+${match.ratingDelta}`
                                : match.ratingDelta === 0
                                  ? "±0"
                                  : match.ratingDelta
                            })`
                          : "";
                        const movesCount = Math.max(1, Math.ceil(match.plyCount / 2));
                        const reasonText =
                          formatTerminationReason(match.termination) ||
                          match.mode.toUpperCase();

                        return (
                          <button
                            key={match.gameId}
                            type="button"
                            onClick={() =>
                              navigate(`/games/${match.gameId}`, {
                                state: location.state,
                              })
                            }
                            className="w-full text-left rounded-xl bg-[#101521]/90 hover:bg-[#141b2a] border border-zinc-800/75 hover:border-zinc-700/80 px-3.5 py-3 sm:px-4 sm:py-3.5 flex items-center justify-between gap-3 transition cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={`w-1.5 h-10 rounded-full shrink-0 ${barColor}`}
                              />
                              <div className="w-10 h-10 rounded-xl bg-[#1a2232] border border-zinc-700/60 flex items-center justify-center text-sm font-bold text-zinc-200 shrink-0">
                                {match.opponentName.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-baseline gap-2 min-w-0">
                                  <span className="text-sm font-bold text-white truncate">
                                    {match.opponentName}
                                  </span>
                                  {match.opponentRating !== null && (
                                    <span className="text-xs font-medium text-zinc-400 tabular-nums shrink-0">
                                      {match.opponentRating.toLocaleString()}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                                  {formatTimeClassLabel(match.timeClass)}{" "}
                                  {formatTimeControlShort(match.timeControl)} •{" "}
                                  {movesCount} {movesCount === 1 ? "move" : "moves"} •{" "}
                                  {reasonText}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-3.5 sm:gap-5 shrink-0">
                              {/* Accuracy / Brilliant Column */}
                              <div className="hidden sm:block text-right">
                                <div className="text-xs sm:text-sm font-bold text-white tabular-nums">
                                  {match.accuracy !== null
                                    ? `${match.accuracy.toFixed(1)}%`
                                    : "—"}
                                </div>
                                <div
                                  className={`text-[10px] font-semibold ${
                                    match.brilliantMoves > 0
                                      ? "text-cyan-400"
                                      : "text-zinc-400"
                                  }`}
                                >
                                  {match.brilliantMoves > 0
                                    ? `${match.brilliantMoves} Brilliant`
                                    : match.accuracy !== null
                                      ? "Accuracy"
                                      : "Review"}
                                </div>
                              </div>

                              {/* Outcome Badge & Time */}
                              <div className="text-right">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wide tabular-nums ${resultPillClass}`}
                                >
                                  {resultWord}
                                  {deltaText}
                                </span>
                                <div className="text-[10px] text-zinc-400 mt-1 tabular-nums">
                                  {formatRelativeActivityTime(match.endedAt, nowMs)}
                                </div>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* RIGHT COLUMN: LEAGUE STANDING, TOURNAMENT GLORY, ACHIEVEMENTS */}
                <div className="xl:col-span-5 space-y-5">
                  {/* A. LEAGUE STANDING CARD */}
                  <div className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 shadow-xl space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                          <LeagueShieldIcon className="h-4 w-4" />
                        </div>
                        <h2 className="text-base font-bold text-white">
                          League Standing
                        </h2>
                      </div>
                      <span className="text-xs font-medium text-zinc-400">
                        {profile.league.seasonLabel}
                      </span>
                    </div>

                    {profile.league.calibrated &&
                    profile.league.rank !== null &&
                    profile.league.leagueName ? (
                      <>
                        <div className="flex items-end justify-between gap-3">
                          <div>
                            <span
                              className={`text-[10px] font-bold uppercase tracking-wider block ${leagueTheme.accentTextClass}`}
                            >
                              {profile.league.leagueName.toUpperCase()} •{" "}
                              {formatCohortTag(profile.league.cohortName)}
                            </span>
                            <div className="mt-1 flex items-baseline gap-1.5">
                              <span className="text-2xl sm:text-3xl font-extrabold text-white tabular-nums">
                                #{profile.league.rank}
                              </span>
                              <span className="text-xs text-zinc-400 tabular-nums">
                                / {profile.league.totalPlayers ?? 100} players
                              </span>
                            </div>
                          </div>

                          <div className="text-right">
                            <span className="text-[10px] text-zinc-400 block">
                              League Points
                            </span>
                            <span className="text-xl sm:text-2xl font-extrabold text-amber-400 tabular-nums">
                              {(profile.league.lp ?? 0).toLocaleString()} LP
                            </span>
                          </div>
                        </div>

                        {(() => {
                          const lp = profile.league.lp ?? 0;
                          const cutoffRank =
                            profile.league.promotionCutoffRank ?? 20;
                          const cutoffLp =
                            profile.league.promotionCutoffLp ?? 0;
                          const diffLp = lp - cutoffLp;
                          const inZone = profile.league.rank! <= cutoffRank;
                          const pct =
                            cutoffLp > 0
                              ? Math.min(100, Math.max(8, Math.round((lp / cutoffLp) * 100)))
                              : lp > 0
                                ? 100
                                : 15;

                          return (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span
                                  className={`inline-flex items-center gap-1 font-semibold ${
                                    inZone ? "text-emerald-400" : "text-cyan-300"
                                  }`}
                                >
                                  <ArrowUp className="h-3 w-3" />
                                  <span>
                                    {profile.league.tierId === "grandmaster"
                                      ? "Crown Zone (Top 3)"
                                      : `Promotion Zone (Top ${cutoffRank})`}
                                  </span>
                                </span>
                                <span className="text-zinc-400 tabular-nums">
                                  {diffLp >= 0
                                    ? `+${diffLp} LP cutoff safe`
                                    : `${Math.abs(diffLp)} LP needed`}
                                </span>
                              </div>
                              <div className="h-2 w-full rounded-full bg-zinc-800/90 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-amber-500 via-amber-400 to-emerald-400 transition-all duration-300"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })()}

                        <div className="pt-1 flex items-center justify-between text-xs">
                          <span className="inline-flex items-center gap-1.5 text-zinc-400 tabular-nums">
                            <Clock className="h-3.5 w-3.5 text-zinc-500" />
                            <span>
                              Closes in{" "}
                              {formatShortCountdown(
                                profile.league.seasonEndsAt,
                                nowMs
                              )}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => navigate("/leagues")}
                            className="font-semibold text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1 transition cursor-pointer"
                          >
                            <span>View Cohort</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    ) : profile.league.calibrated ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <div>
                            <span
                              className={`text-[10px] font-bold uppercase tracking-wider block ${leagueTheme.accentTextClass}`}
                            >
                              {profile.league.leagueName ?? "CALIBRATED"}
                            </span>
                            <p className="text-xs text-zinc-300 mt-1">
                              Play 1 rated League match this week to enter active standings.
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-[10px] text-zinc-400 block">
                              League Rating
                            </span>
                            <span className="text-lg font-extrabold text-cyan-400 tabular-nums">
                              {profile.league.leagueRating.toLocaleString()} LR
                            </span>
                          </div>
                        </div>
                        <div className="pt-1 flex items-center justify-between text-xs">
                          <span className="inline-flex items-center gap-1.5 text-zinc-400">
                            <Clock className="h-3.5 w-3.5 text-zinc-500" />
                            <span>
                              Closes in{" "}
                              {formatShortCountdown(
                                profile.league.seasonEndsAt,
                                nowMs
                              )}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => navigate("/leagues")}
                            className="font-semibold text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>View Leagues</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 block">
                              CALIBRATION IN PROGRESS
                            </span>
                            <p className="text-sm font-bold text-white mt-0.5 tabular-nums">
                              {profile.league.placementGamesPlayed} /{" "}
                              {profile.league.placementGamesRequired} rated games
                            </p>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] text-zinc-400 block">
                              League Rating
                            </span>
                            <span className="text-lg font-extrabold text-amber-400 tabular-nums">
                              {profile.league.leagueRating.toLocaleString()} LR
                            </span>
                          </div>
                        </div>
                        <div className="h-2 w-full rounded-full bg-zinc-800/90 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-300"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.round(
                                  (profile.league.placementGamesPlayed /
                                    Math.max(
                                      1,
                                      profile.league.placementGamesRequired
                                    )) *
                                    100
                                )
                              )}%`,
                            }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-zinc-400">
                            Separate from Chess ELO
                          </span>
                          <button
                            type="button"
                            onClick={() => navigate("/leagues")}
                            className="font-semibold text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>View Leagues</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* B. TOURNAMENT GLORY CARD */}
                  <div className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 shadow-xl space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                          <Trophy className="h-4 w-4" />
                        </div>
                        <h2 className="text-base font-bold text-white">
                          Tournament Glory
                        </h2>
                      </div>
                      <span className="text-xs font-semibold text-amber-400 tabular-nums">
                        {profile.tournaments.trophies}{" "}
                        {profile.tournaments.trophies === 1 ? "Trophy" : "Trophies"}
                      </span>
                    </div>

                    {/* Played / Wins / Podiums */}
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="rounded-xl bg-[#101521] border border-zinc-800/75 py-3 px-2 text-center">
                        <span className="text-[11px] text-zinc-400 block">
                          Played
                        </span>
                        <span className="text-xl font-extrabold text-white mt-0.5 block tabular-nums">
                          {profile.tournaments.played}
                        </span>
                      </div>
                      <div className="rounded-xl bg-[#101521] border border-zinc-800/75 py-3 px-2 text-center">
                        <span className="text-[11px] text-zinc-400 block">
                          Wins
                        </span>
                        <span className="text-xl font-extrabold text-amber-400 mt-0.5 block tabular-nums">
                          {profile.tournaments.wins}
                        </span>
                      </div>
                      <div className="rounded-xl bg-[#101521] border border-zinc-800/75 py-3 px-2 text-center">
                        <span className="text-[11px] text-zinc-400 block">
                          Podiums
                        </span>
                        <span className="text-xl font-extrabold text-emerald-400 mt-0.5 block tabular-nums">
                          {profile.tournaments.podiums}
                        </span>
                      </div>
                    </div>

                    {/* Completed Event Highlight or Prompt */}
                    {profile.tournaments.latestCompleted ? (
                      <div className="rounded-xl bg-[#101521] border border-zinc-800/75 p-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                            <Shield className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 block">
                              COMPLETED EVENT
                            </span>
                            <p className="text-xs font-bold text-white truncate">
                              {profile.tournaments.latestCompleted.name}
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] text-zinc-400 shrink-0">
                          {new Date(
                            profile.tournaments.latestCompleted.startsAt
                          ).toLocaleDateString(undefined, {
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-[#101521]/70 border border-zinc-800/60 px-3.5 py-2.5 text-[11px] text-zinc-400">
                        Compete in ChessCoin arenas to record tournament finishes and earn trophies.
                      </div>
                    )}

                    {/* Enrolled Upcoming/Live Pill (Owner Only) */}
                    {isOwnProfile && (
                      profile.tournaments.nextEnrolled ? (
                        <button
                          type="button"
                          onClick={() => navigate("/tournaments")}
                          className="w-full text-left rounded-xl bg-cyan-500/10 hover:bg-cyan-500/15 border border-cyan-500/30 px-3.5 py-2.5 flex items-center justify-between gap-3 transition cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserCheck className="h-4 w-4 text-cyan-400 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-cyan-300 truncate">
                                Enrolled: {profile.tournaments.nextEnrolled.name}
                              </p>
                              <p className="text-[10px] text-zinc-400 truncate">
                                {profile.tournaments.nextEnrolled.status === "live"
                                  ? "Live Now"
                                  : formatUpcomingStart(
                                      profile.tournaments.nextEnrolled.startsAt
                                    )}{" "}
                                • {profile.tournaments.nextEnrolled.timeControl}
                              </p>
                            </div>
                          </div>
                          <span className="h-2 w-2 rounded-full bg-cyan-400 shrink-0 shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => navigate("/tournaments")}
                          className="w-full text-left rounded-xl bg-[#101521] hover:bg-[#141b2a] border border-zinc-800/75 px-3.5 py-2.5 flex items-center justify-between gap-3 transition cursor-pointer"
                        >
                          <span className="text-xs font-medium text-zinc-300">
                            Browse upcoming ChessCoin tournaments
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                        </button>
                      )
                    )}

                    {/* Total Prize Earnings */}
                    <div className="pt-2 border-t border-zinc-800/75 flex items-center justify-between text-xs">
                      <span className="text-zinc-400 font-medium">
                        Total Prize Earnings
                      </span>
                      <span className="text-sm font-extrabold text-emerald-400 tabular-nums">
                        {formatInr(profile.tournaments.totalPrizeEarnings)}
                      </span>
                    </div>
                  </div>

                  {/* C. ACHIEVEMENTS CARD */}
                  <div className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 shadow-xl space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                          <Award className="h-4 w-4" />
                        </div>
                        <h2 className="text-base font-bold text-white">
                          Achievements
                        </h2>
                      </div>

                      <button
                        type="button"
                        onClick={() => setAchievementsModalOpen(true)}
                        className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 transition cursor-pointer"
                      >
                        View All ({profile.achievements.totalCount})
                      </button>
                    </div>

                    {/* Unlock Progress */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="text-zinc-400">
                          {profile.achievements.unlockedCount} of{" "}
                          {profile.achievements.totalCount} Unlocked
                        </span>
                        <span className="font-bold text-zinc-200">
                          {profile.achievements.percentage}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-zinc-800/90 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-300"
                          style={{ width: `${profile.achievements.percentage}%` }}
                        />
                      </div>
                    </div>

                    {/* 3x2 Featured Achievements Grid */}
                    <div className="grid grid-cols-3 gap-2.5">
                      {featuredAchievements.map((ach) => {
                        const Icon = getAchievementIcon(ach.id);
                        const accent = getAccentClasses(ach.accent, ach.unlocked);
                        return (
                          <button
                            key={ach.id}
                            type="button"
                            onClick={() => setAchievementsModalOpen(true)}
                            title={ach.description}
                            className={`relative rounded-xl border p-3 flex flex-col items-center text-center transition hover:border-zinc-600/80 cursor-pointer ${
                              ach.unlocked
                                ? accent.card
                                : "border-zinc-800/80 bg-[#101521]/80 opacity-65 hover:opacity-90"
                            }`}
                          >
                            {!ach.unlocked && (
                              <Lock className="absolute right-2 top-2 h-2.5 w-2.5 text-zinc-500" />
                            )}
                            <div
                              className={`w-9 h-9 rounded-full border flex items-center justify-center mb-2 ${accent.iconWrap}`}
                            >
                              <Icon className="h-4 w-4" />
                            </div>
                            <span className="text-xs font-bold text-white leading-tight line-clamp-1">
                              {ach.title}
                            </span>
                            <span className="text-[10px] text-zinc-400 leading-tight mt-0.5 line-clamp-2">
                              {ach.subtitle}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}
        </main>
      </div>

      {/* Edit Profile Modal */}
      {isOwnProfile && profile && (
        <EditProfileModal
          key={`${editModalOpen}-${profile.identity.handle}-${profile.identity.displayName}-${profile.identity.avatarPiece}`}
          isOpen={editModalOpen}
          initialDisplayName={profile.identity.displayName}
          initialHandle={profile.identity.handle}
          initialAvatarPiece={getChessPiece(profile.identity.avatarPiece).id}
          onClose={() => setEditModalOpen(false)}
          onUpdated={({ token, user: updatedUser, message }) => {
            loginWithSession(token, updatedUser);
            setEditModalOpen(false);
            setToastMessage(message);
            setTimeout(() => setToastMessage(null), 3500);
            void queryClient.invalidateQueries({
              queryKey: queryKeys.myProfile(userId || "anon"),
            });
            void queryClient.invalidateQueries({
              queryKey: queryKeys.myLeague(userId || "anon"),
            });
          }}
        />
      )}

      {/* Achievements Modal */}
      {profile && (
        <AchievementsModal
          isOpen={achievementsModalOpen}
          unlockedCount={profile.achievements.unlockedCount}
          totalCount={profile.achievements.totalCount}
          percentage={profile.achievements.percentage}
          achievements={profile.achievements.items}
          onClose={() => setAchievementsModalOpen(false)}
        />
      )}
    </div>
  );
};

export default ProfilePage;
