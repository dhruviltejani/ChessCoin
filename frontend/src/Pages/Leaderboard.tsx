import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertCircle, Menu, Search, X } from "lucide-react";
import Sidebar from "@/components/Sidebar/Sidebar";
import { LadderStandingCard } from "@/components/leaderboard/LadderStandingCard";
import {
  getLeaderboardCategoryConfig,
  LEADERBOARD_CATEGORIES,
} from "@/components/leaderboard/leaderboardMeta";
import { LeaderboardPodium } from "@/components/leaderboard/LeaderboardPodium";
import { LeaderboardTable } from "@/components/leaderboard/LeaderboardTable";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentPlayer } from "@/hooks/useAuth";
import {
  fetchLeaderboard,
  type LeaderboardCategory,
  type LeaderboardEntryDto,
} from "@/lib/leaderboardApi";
import { createChallengeGame } from "@/lib/pvpApi";
import { queryKeys } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

const PAGE_LIMIT = 15;

export const LeaderboardPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { player } = useCurrentPlayer(location.state);
  const { userId, user } = player;

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [category, setCategory] = useState<LeaderboardCategory>("blitz");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!actionError) return;
    const timer = setTimeout(() => setActionError(null), 4000);
    return () => clearTimeout(timer);
  }, [actionError]);

  const leaderboardQuery = useQuery({
    queryKey: queryKeys.leaderboard(
      userId || "anon",
      category,
      debouncedSearch,
      page
    ),
    queryFn: () =>
      fetchLeaderboard({
        category,
        search: debouncedSearch,
        page,
        limit: PAGE_LIMIT,
      }),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

  const data = leaderboardQuery.data;
  const activeCategoryCfg = getLeaderboardCategoryConfig(category);

  const handleCategoryChange = (nextValue: string) => {
    setCategory(nextValue as LeaderboardCategory);
    setPage(1);
  };

  const handleSidebarItemClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "leaderboard") return;
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  const handleSelectPlayer = (handle: string) => {
    if (
      player.handle &&
      handle.toLowerCase() === player.handle.replace(/^@/, "").toLowerCase()
    ) {
      navigate("/profile", { state: location.state });
      return;
    }
    navigate(`/players/${encodeURIComponent(handle)}`, {
      state: location.state,
    });
  };

  const handleChallengePlayer = async (entry: LeaderboardEntryDto) => {
    setBusyUserId(entry.userId);
    setActionError(null);
    try {
      const challenge = await createChallengeGame({
        timeControl: activeCategoryCfg.challengeTimeControl,
        rated: false,
        mode: category === "league_points" ? "league" : "pvp",
        preferredColor: "random",
      });
      navigate(`/pvp/${challenge.gameId}`, {
        state: {
          ...(location.state && typeof location.state === "object"
            ? location.state
            : {}),
          challengedPlayerName: entry.displayName,
        },
      });
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Could not start challenge. Redirecting to Play arena."
      );
      navigate("/play", { state: location.state });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleSpectatePlayer = (entry: LeaderboardEntryDto) => {
    if (!entry.activeGameId) return;
    navigate(`/pvp/${entry.activeGameId}`, { state: location.state });
  };

  const handlePlayRanked = () => {
    if (category === "league_points") {
      navigate("/play", { state: { ...((location.state as object) || {}), mode: "league" } });
      return;
    }
    navigate("/play", {
      state: {
        ...((location.state as object) || {}),
        timeControl: activeCategoryCfg.challengeTimeControl,
      },
    });
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#07090e] font-sans text-white selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Desktop Sidebar */}
      <div className="hidden shrink-0 md:flex">
        <Sidebar
          activeItem="leaderboard"
          onItemClick={handleSidebarItemClick}
          user={user}
        />
      </div>

      {/* Mobile Drawer Backdrop */}
      {mobileSidebarOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      ) : null}

      {/* Mobile Sidebar */}
      <div
        className={cn(
          "fixed inset-y-0 left-0 z-50 transition-transform duration-300 md:hidden",
          mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <Sidebar
          activeItem="leaderboard"
          onItemClick={(id) => {
            setMobileSidebarOpen(false);
            handleSidebarItemClick(id);
          }}
          user={user}
        />
      </div>

      {/* Main Scrollable Content */}
      <main className="relative flex-1 overflow-y-auto">
        {/* Subtle ambient cyan radial glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,_rgba(6,182,212,0.09),_transparent_70%)]"
        />

        <div className="relative mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
          {/* Top Mobile Bar */}
          <div className="flex items-center justify-between gap-3 md:hidden">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setMobileSidebarOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="border-zinc-800 bg-[#0d121d] text-zinc-200 hover:bg-zinc-800"
            >
              {mobileSidebarOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </Button>
            <span className="text-xs font-bold tracking-widest text-cyan-400 uppercase">
              Leaderboard
            </span>
            <div className="w-8" />
          </div>

          {/* Page Header */}
          <header className="space-y-1.5">
            <h1 className="font-headline text-2xl font-black tracking-tight text-white uppercase sm:text-4xl">
              LEADERBOARD
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-zinc-400 sm:text-sm">
              Real-time ratings, competitive win rates, and verified ladder
              standings across{" "}
              <span className="font-semibold text-zinc-200 tabular-nums">
                {(data?.totalPlayers ?? 0).toLocaleString("en-US")}
              </span>{" "}
              active players.
            </p>
          </header>

          {/* Category Filter Tabs (No Earnings tab) */}
          <Tabs
            value={category}
            onValueChange={handleCategoryChange}
            className="w-full"
          >
            <TabsList className="grid w-full grid-cols-2 gap-1 rounded-2xl border border-zinc-800/80 bg-[#0d111a] p-1.5 group-data-horizontal/tabs:h-auto sm:grid-cols-5">
              {LEADERBOARD_CATEGORIES.map((item) => {
                const Icon = item.Icon;
                return (
                  <TabsTrigger
                    key={item.id}
                    value={item.id}
                    className="h-9 rounded-xl border border-transparent px-3 text-xs font-semibold text-zinc-400 transition-all hover:text-white data-active:border-cyan-400/50 data-active:bg-[#4cd7f6] data-active:font-bold data-active:text-zinc-950 data-active:shadow-[0_0_24px_-4px_rgba(76,215,246,0.55)] dark:data-active:border-cyan-400/50 dark:data-active:bg-[#4cd7f6] dark:data-active:text-zinc-950 cursor-pointer"
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>

          {/* Error Banner */}
          {(leaderboardQuery.isError || actionError) && (
            <Card className="border-rose-500/35 bg-rose-950/30 py-3">
              <CardContent className="flex items-center gap-2.5 px-4 text-xs font-medium text-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>
                  {actionError ||
                    (leaderboardQuery.error instanceof Error
                      ? leaderboardQuery.error.message
                      : "Unable to load leaderboard data right now.")}
                </span>
              </CardContent>
            </Card>
          )}

          {/* Top 3 Podium Cards (No Earnings / Payout metrics) */}
          {!leaderboardQuery.isPending && (data?.podium.length ?? 0) > 0 ? (
            <LeaderboardPodium
              entries={data!.podium}
              category={category}
              onSelectPlayer={handleSelectPlayer}
            />
          ) : null}

          {/* Search Input + Main Standings Grid */}
          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-4 min-w-0">
              {/* Search Bar */}
              <div className="relative max-w-md">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <Input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search by player name or @handle..."
                  aria-label="Search leaderboard players"
                  className="h-10 rounded-xl border-zinc-800/90 bg-[#101521] pr-9 pl-10 text-xs text-white placeholder:text-zinc-500 focus-visible:border-cyan-400/60 focus-visible:ring-cyan-400/20"
                />
                {searchInput.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setSearchInput("")}
                    aria-label="Clear search"
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>

              {/* Global Standings Table */}
              <LeaderboardTable
                entries={data?.entries ?? []}
                neighborEntries={data?.neighborEntries ?? []}
                category={category}
                page={data?.page ?? page}
                limit={data?.limit ?? PAGE_LIMIT}
                totalPages={data?.totalPages ?? 1}
                totalPlayers={data?.totalPlayers ?? 0}
                filteredTotal={data?.filteredTotal ?? 0}
                isLoading={leaderboardQuery.isPending}
                busyUserId={busyUserId}
                onPageChange={(nextPage) => setPage(nextPage)}
                onSelectPlayer={handleSelectPlayer}
                onChallengePlayer={handleChallengePlayer}
                onSpectatePlayer={handleSpectatePlayer}
                onViewMyProfile={() =>
                  navigate("/profile", { state: location.state })
                }
              />
            </div>

            {/* Right Sidebar: Your Ladder Standing */}
            <div className="xl:sticky xl:top-6">
              <LadderStandingCard
                standing={data?.myStanding ?? null}
                category={category}
                isLoading={leaderboardQuery.isPending}
                onPlayRanked={handlePlayRanked}
                onViewProfile={() =>
                  navigate("/profile", { state: location.state })
                }
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default LeaderboardPage;
