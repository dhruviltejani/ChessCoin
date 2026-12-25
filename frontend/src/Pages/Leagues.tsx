import React, { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CalendarClock, Loader2, Menu, X } from "lucide-react";
import Sidebar from "@/components/Sidebar/Sidebar";
import { DivisionSpectrumCard } from "@/components/leagues/DivisionSpectrumCard";
import { DivisionsOverviewPanel } from "@/components/leagues/DivisionsOverviewPanel";
import { LeagueHeroCard } from "@/components/leagues/LeagueHeroCard";
import { LeagueKpiGrid } from "@/components/leagues/LeagueKpiGrid";
import { LeagueStandingsTable } from "@/components/leagues/LeagueStandingsTable";
import { LeagueStatusSidebar } from "@/components/leagues/LeagueStatusSidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  mapApiDivisionsToUi,
  type GoldLeagueSummary,
  type LeaguePlayerRow,
} from "@/data/goldLeagueData";
import {
  fetchLeagueDivisions,
  fetchMyLeague,
  fetchTierStandings,
  type LeagueStandingRowDto,
  type LeagueTierId,
} from "@/lib/leaguesApi";
import { queryKeys } from "@/lib/queryClient";
import { useCurrentPlayer } from "@/hooks/useAuth";

type LeaguesViewMode = "divisions" | "my-league" | "inspect-tier";

function formatSeasonCountdown(endsAtIso: string | undefined, nowMs: number): string {
  if (!endsAtIso) return "Weekly Reset";
  const diffMs = new Date(endsAtIso).getTime() - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) return "Settling soon";
  const totalMins = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  return `${days}d ${hours}h ${mins}m`;
}

function mapStandingsToRows(rows: LeagueStandingRowDto[]): LeaguePlayerRow[] {
  return rows.map((row) => ({
    rank: row.rank,
    trend: row.trend,
    userId: row.userId,
    initials: row.initials,
    name: row.name,
    handle: row.handle,
    leagueRating: row.leagueRating,
    wins: row.wins,
    losses: row.losses,
    draws: row.draws,
    lp: row.lp,
    dailyDelta: row.dailyDelta,
    dailyDeltaSuffix: row.isYou ? "today" : undefined,
    status: row.status,
    isYou: row.isYou,
    avatarTone: row.isYou
      ? "cyan"
      : row.status === "Relegation"
        ? "relegation"
        : "default",
  }));
}

export const LeaguesPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [viewMode, setViewMode] = useState<LeaguesViewMode>("divisions");
  const [inspectedTierId, setInspectedTierId] = useState<LeagueTierId | null>(null);
  const [initialNowMs] = useState<number>(() => Date.now());

  const { player, isAuthenticated } = useCurrentPlayer(location.state);
  const { userId, displayName, avatarUrl, user } = player;

  const myLeagueQuery = useQuery({
    queryKey: queryKeys.myLeague(userId || "anon"),
    queryFn: fetchMyLeague,
    enabled: isAuthenticated,
    staleTime: 15_000,
    refetchOnMount: "always",
  });

  const divisionsQuery = useQuery({
    queryKey: queryKeys.leagueDivisions(),
    queryFn: fetchLeagueDivisions,
    enabled: !isAuthenticated,
    refetchOnMount: "always",
  });

  const tierStandingsQuery = useQuery({
    queryKey: queryKeys.leagueTierStandings(inspectedTierId ?? "bronze"),
    queryFn: () => fetchTierStandings(inspectedTierId!),
    enabled: viewMode === "inspect-tier" && Boolean(inspectedTierId),
    staleTime: 15_000,
    refetchOnMount: "always",
  });

  const leagueData = myLeagueQuery.data ?? null;
  const divisions = useMemo(
    () =>
      mapApiDivisionsToUi(
        leagueData?.divisions ?? divisionsQuery.data?.divisions
      ),
    [leagueData?.divisions, divisionsQuery.data?.divisions]
  );

  const seasonInfo = leagueData?.season ?? divisionsQuery.data?.season ?? null;
  const nowMs = myLeagueQuery.dataUpdatedAt || initialNowMs;
  const countdownText = formatSeasonCountdown(seasonInfo?.endsAt, nowMs);

  const uiSummary: GoldLeagueSummary | null = useMemo(() => {
    if (!leagueData?.summary) return null;
    const s = leagueData.summary;
    return {
      tierId: s.tierId,
      leagueName: s.leagueName,
      badgeLabel: s.badgeLabel,
      seasonLabel: s.seasonLabel,
      cohortName: s.cohortName,
      totalPlayers: s.totalPlayers,
      rank: s.rank,
      topPercentile: s.topPercentile,
      promotionCutoffRank: s.promotionCutoffRank,
      relegationCutoffRank: s.relegationCutoffRank,
      promotionCutoffLp: s.promotionCutoffLp,
      relegationCutoffLp: s.relegationCutoffLp,
      lp: s.lp,
      lpToday: s.lpToday,
      weeklyMatches: s.weeklyMatches,
      wins: s.wins,
      losses: s.losses,
      draws: s.draws,
      winStreak: s.winStreak,
      leagueRating: s.leagueRating,
      nextTierName: s.nextTierName,
      previousTierName: s.previousTierName,
    };
  }, [leagueData]);

  const uiStandings = useMemo(
    () => mapStandingsToRows(leagueData?.standings ?? []),
    [leagueData?.standings]
  );

  const currentUiTier = useMemo(
    () => divisions.find((tier) => tier.isCurrent) ?? null,
    [divisions]
  );

  const inspectedRows = useMemo(
    () => mapStandingsToRows(tierStandingsQuery.data?.standings ?? []),
    [tierStandingsQuery.data?.standings]
  );

  const handleSidebarItemClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "leagues") return;
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  const handlePlayLeagueMatch = () => {
    navigate("/play?queue=league&mode=blitz&tc=180%2B2", {
      state: {
        ...(location.state && typeof location.state === "object" ? location.state : {}),
        leagueMatch: true,
        leagueName: leagueData?.currentTier?.name ?? "League Calibration",
      },
    });
  };

  const handleSelectTier = (tierId: LeagueTierId) => {
    if (leagueData?.calibration.calibrated && leagueData.currentTier?.id === tierId && leagueData.summary) {
      setInspectedTierId(null);
      setViewMode("my-league");
      return;
    }
    setInspectedTierId(tierId);
    setViewMode("inspect-tier");
  };

  const isLoading =
    (isAuthenticated && myLeagueQuery.isPending) ||
    (!isAuthenticated && divisionsQuery.isPending);

  const errorMessage = isAuthenticated && myLeagueQuery.isError
    ? myLeagueQuery.error instanceof Error
      ? myLeagueQuery.error.message
      : "Failed to load league status"
    : !isAuthenticated && divisionsQuery.isError
      ? divisionsQuery.error instanceof Error
        ? divisionsQuery.error.message
        : "Failed to load league divisions"
      : null;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#07090e] font-sans text-white selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Desktop Sidebar */}
      <div className="hidden shrink-0 md:flex">
        <Sidebar
          activeItem="leagues"
          onItemClick={handleSidebarItemClick}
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
        className={`fixed inset-y-0 left-0 z-50 transform transition-transform duration-300 ease-in-out md:hidden ${mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"
          }`}
      >
        <div className="relative h-full">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Close Sidebar"
            className="absolute top-4 right-3 z-50 cursor-pointer rounded-lg bg-zinc-800/80 p-1.5 text-zinc-400 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
          <Sidebar
            activeItem="leagues"
            onItemClick={(id) => {
              handleSidebarItemClick(id);
              setMobileSidebarOpen(false);
            }}
            user={user}
          />
        </div>
      </div>

      {/* Main Content */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-y-auto">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-cyan-950/20 via-amber-950/5 to-transparent"
        />

        {/* Mobile Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-800/80 bg-[#080b11] px-4 py-3 md:hidden">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open Sidebar"
            className="cursor-pointer rounded-xl border border-zinc-800 bg-[#121622] p-2 text-zinc-300 hover:text-white"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-base font-bold tracking-wider text-white">
            CHESS<span className="text-cyan-400">COIN</span>
          </span>
          <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-[#00bcd4] text-xs font-bold text-zinc-950">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                className="h-full w-full object-cover"
              />
            ) : (
              displayName.charAt(0).toUpperCase()
            )}
          </div>
        </header>

        <main className="relative z-10 w-full max-w-[1680px] space-y-5 p-4 sm:p-5 lg:px-6 lg:py-6">
          {viewMode !== "divisions" && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setInspectedTierId(null);
                  setViewMode("divisions");
                }}
                className="rounded-xl border-zinc-800 bg-[#0c101a] text-xs text-zinc-300 hover:text-white cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Leagues</span>
              </Button>

              {seasonInfo && (
                <Badge
                  variant="outline"
                  className="h-auto rounded-full border-zinc-800 bg-[#0c101a] px-3 py-1 text-xs font-semibold text-zinc-300"
                >
                  <CalendarClock className="h-3.5 w-3.5 text-cyan-400" />
                  <span>
                    {seasonInfo.label} • Cutoff in {countdownText}
                  </span>
                </Badge>
              )}
            </div>
          )}

          {isLoading ? (
            <Card variant="status" className="py-20">
              <CardContent className="flex items-center justify-center gap-2.5 text-xs text-zinc-400">
                <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
                <span>Loading competitive league ladder...</span>
              </CardContent>
            </Card>
          ) : errorMessage ? (
            <Card variant="status" className="border-rose-500/35 bg-rose-500/10 py-6">
              <CardContent className="flex flex-col items-center justify-between gap-3 text-xs text-rose-300 sm:flex-row">
                <span>{errorMessage}</span>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    void (isAuthenticated ? myLeagueQuery.refetch() : divisionsQuery.refetch())
                  }
                  className="border-rose-500/40 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25 cursor-pointer"
                >
                  Retry
                </Button>
              </CardContent>
            </Card>
          ) : viewMode === "inspect-tier" && inspectedTierId ? (
            <div className="space-y-5">
              {tierStandingsQuery.isPending ? (
                <Card variant="status" className="py-16">
                  <CardContent className="flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                    <span>Loading standings...</span>
                  </CardContent>
                </Card>
              ) : tierStandingsQuery.data ? (
                <>
                  <LeagueHeroCard
                    leagueName={tierStandingsQuery.data.tier.name}
                    tierId={tierStandingsQuery.data.tier.id}
                    badgeLabel={tierStandingsQuery.data.tier.badgeLabel}
                    seasonLabel={tierStandingsQuery.data.season.label}
                    promotionCutoffRank={tierStandingsQuery.data.tier.promotionSlots}
                    onPlayMatch={handlePlayLeagueMatch}
                  />
                  <LeagueStandingsTable
                    players={inspectedRows}
                    cohortName={tierStandingsQuery.data.cohortName}
                    tierId={tierStandingsQuery.data.tier.id}
                    promotionCutoffRank={
                      tierStandingsQuery.data.promotionCutoffRank ??
                      tierStandingsQuery.data.tier.promotionSlots
                    }
                    promotionCutoffLp={tierStandingsQuery.data.promotionCutoffLp}
                    relegationCutoffRank={
                      tierStandingsQuery.data.relegationCutoffRank ??
                      Math.max(
                        1,
                        inspectedRows.length -
                          tierStandingsQuery.data.tier.relegationSlots
                      )
                    }
                    relegationCutoffLp={tierStandingsQuery.data.relegationCutoffLp}
                    currentUserAvatarUrl={avatarUrl}
                  />
                </>
              ) : null}
            </div>
          ) : viewMode === "my-league" && uiSummary ? (
            <div className="space-y-5">
              <LeagueHeroCard
                leagueName={uiSummary.leagueName}
                tierId={uiSummary.tierId}
                badgeLabel={uiSummary.badgeLabel}
                seasonLabel={uiSummary.seasonLabel}
                promotionCutoffRank={uiSummary.promotionCutoffRank}
                nextTierName={uiSummary.nextTierName}
                onPlayMatch={handlePlayLeagueMatch}
              />

              <LeagueKpiGrid
                summary={uiSummary}
                careerStats={leagueData?.careerStats ?? null}
              />

              <DivisionSpectrumCard summary={uiSummary} />

              <LeagueStandingsTable
                players={uiStandings}
                cohortName={uiSummary.cohortName}
                tierId={uiSummary.tierId}
                nextTierName={uiSummary.nextTierName}
                previousTierName={uiSummary.previousTierName}
                promotionCutoffRank={uiSummary.promotionCutoffRank}
                promotionCutoffLp={uiSummary.promotionCutoffLp}
                relegationCutoffRank={uiSummary.relegationCutoffRank}
                relegationCutoffLp={uiSummary.relegationCutoffLp}
                currentUserAvatarUrl={avatarUrl}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <div className="min-w-0 space-y-6 lg:col-span-7 xl:col-span-8">
                <header className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
                      Leagues
                    </h1>

                    {seasonInfo && (
                      <Badge
                        variant="outline"
                        className="h-auto rounded-full border-zinc-800 bg-[#0c101a] px-3 py-1 text-xs font-semibold text-zinc-300"
                      >
                        <CalendarClock className="h-3.5 w-3.5 text-cyan-400" />
                        <span>
                          {seasonInfo.label} • Cutoff in {countdownText}
                        </span>
                      </Badge>
                    )}
                  </div>
                  <p className="max-w-2xl text-xs sm:text-sm leading-relaxed text-zinc-400">
                    Climb through competitive leagues, track your weekly leaderboard
                    standing, and compete for LP promotion across all 6 skill tiers.
                  </p>
                </header>

                <DivisionsOverviewPanel
                  divisions={divisions}
                  summary={uiSummary}
                  onSelectTier={handleSelectTier}
                />
              </div>

              <div className="min-w-0 lg:col-span-5 xl:col-span-4">
                <LeagueStatusSidebar
                  summary={uiSummary}
                  standings={uiStandings}
                  divisions={divisions}
                  currentTier={currentUiTier}
                  calibration={leagueData?.calibration ?? null}
                  careerStats={leagueData?.careerStats ?? null}
                  calibrationDefaults={divisionsQuery.data?.calibrationDefaults ?? null}
                  seasonLabel={seasonInfo?.label}
                  isAuthenticated={isAuthenticated}
                  needsWeeklyMatchForLeaderboard={Boolean(
                    leagueData?.needsWeeklyMatchForCohort
                  )}
                  currentUserAvatarUrl={avatarUrl}
                  onViewFullStandings={() => {
                    setInspectedTierId(null);
                    setViewMode("my-league");
                  }}
                  onPlayMatch={handlePlayLeagueMatch}
                  onSignIn={() => navigate("/signin")}
                />
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default LeaguesPage;
