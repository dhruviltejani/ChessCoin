import React from "react";
import { Award, ChevronRight, Swords, Trophy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import type {
  LeaderboardCategory,
  LeaderboardStandingSummary,
} from "@/lib/leaderboardApi";
import {
  getLeaderboardCategoryConfig,
  getTierPillClass,
} from "./leaderboardMeta";
import { cn } from "@/lib/utils";

interface LadderStandingCardProps {
  standing: LeaderboardStandingSummary | null;
  category: LeaderboardCategory;
  isLoading: boolean;
  onPlayRanked: () => void;
  onViewProfile: () => void;
}

export const LadderStandingCard: React.FC<LadderStandingCardProps> = ({
  standing,
  category,
  isLoading,
  onPlayRanked,
  onViewProfile,
}) => {
  const categoryCfg = getLeaderboardCategoryConfig(category);
  const isLeagueMode = category === "league_points";

  // Compute progress percentage toward overtaking the player directly ahead
  const progressValue = React.useMemo(() => {
    if (!standing) return 0;
    if (!standing.nextRankPlayer) return 100;
    const gap = standing.nextRankPlayer.gap;
    if (gap <= 0) return 96;
    const scale = isLeagueMode ? 100 : 120;
    return Math.max(10, Math.min(95, Math.round(100 - (gap / scale) * 100)));
  }, [standing, isLeagueMode]);

  return (
    <aside className="space-y-4">
      <Card
        variant="status"
        className="relative overflow-hidden border-zinc-800/90 bg-gradient-to-br from-[#0e1522] via-[#0c111b] to-[#0b1f28] py-0 shadow-2xl"
      >
        <CardHeader className="px-5 pt-5 pb-2">
          <CardTitle className="flex items-center justify-between gap-2 text-sm font-bold text-white">
            <span className="flex items-center gap-2">
              <Award className="h-4 w-4 text-cyan-400" />
              <span>Your Ladder Standing</span>
            </span>
            {standing?.tierBadge ? (
              <Badge
                variant="outline"
                className={cn(
                  "h-5 rounded-full px-2 text-[9px] font-extrabold uppercase tracking-wider",
                  getTierPillClass(standing.tierId)
                )}
              >
                {standing.tierBadge}
              </Badge>
            ) : null}
          </CardTitle>
        </CardHeader>

        <CardContent className="space-y-4 px-5 pb-5">
          {isLoading ? (
            <div className="space-y-3 py-4">
              <div className="h-10 w-32 animate-pulse rounded-lg bg-zinc-800/70" />
              <div className="h-4 w-full animate-pulse rounded bg-zinc-800/50" />
              <div className="h-2 w-full animate-pulse rounded-full bg-zinc-800/50" />
            </div>
          ) : standing ? (
            <>
              {/* Big Global Rank */}
              <div className="flex items-baseline gap-2.5">
                <span className="text-4xl font-black tracking-tight text-white tabular-nums">
                  #{standing.rank}
                </span>
                <span className="text-xs font-medium text-zinc-400">
                  Global {categoryCfg.label}
                </span>
              </div>

              {/* Gap to Next Rank */}
              {standing.nextRankPlayer ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 text-zinc-300">
                      <div className="truncate font-medium">
                        Gap to Rank #{standing.nextRankPlayer.rank}
                      </div>
                      <div className="truncate text-[11px] text-zinc-400">
                        (@{standing.nextRankPlayer.handle})
                      </div>
                    </div>
                    <span className="shrink-0 text-right font-bold text-cyan-400 tabular-nums">
                      +{standing.nextRankPlayer.gap.toLocaleString("en-US")}{" "}
                      {categoryCfg.unitLabel}
                    </span>
                  </div>

                  <Progress
                    value={progressValue}
                    className="h-2 bg-zinc-800/90"
                    indicatorClassName="bg-gradient-to-r from-cyan-400 to-emerald-400"
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-200 flex items-center gap-2">
                  <Trophy className="h-4 w-4 text-amber-400 shrink-0" />
                  <span>You hold Rank #1 on the Global {categoryCfg.label} ladder!</span>
                </div>
              )}

              <Separator className="bg-zinc-800/80" />

              {/* Compact Personal Stats */}
              <div className="grid grid-cols-3 gap-2 text-center">
                <Card variant="stat" size="sm" className="py-2.5">
                  <CardContent className="px-1.5">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                      {isLeagueMode ? "LEAGUE PTS" : "CURRENT"}
                    </div>
                    <div className="mt-0.5 text-sm font-extrabold text-cyan-400 tabular-nums">
                      {standing.score.toLocaleString("en-US")}
                    </div>
                  </CardContent>
                </Card>

                <Card variant="stat" size="sm" className="py-2.5">
                  <CardContent className="px-1.5">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                      WIN RATE
                    </div>
                    <div className="mt-0.5 text-sm font-extrabold text-emerald-400 tabular-nums">
                      {standing.winRate.toFixed(1)}%
                    </div>
                  </CardContent>
                </Card>

                <Card variant="stat" size="sm" className="py-2.5">
                  <CardContent className="px-1.5">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                      W-L-D
                    </div>
                    <div className="mt-0.5 text-sm font-extrabold text-zinc-100 tabular-nums">
                      {standing.wins}-{standing.losses}-{standing.draws}
                    </div>
                  </CardContent>
                </Card>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <Button
                  type="button"
                  variant="cyan"
                  size="lg"
                  onClick={onPlayRanked}
                  className="h-10 w-full rounded-xl text-xs cursor-pointer"
                >
                  <Swords className="h-4 w-4" />
                  <span>Play Ranked {categoryCfg.label}</span>
                  <ChevronRight className="h-4 w-4" />
                </Button>

                <Button
                  type="button"
                  variant="leagueOutline"
                  size="sm"
                  onClick={onViewProfile}
                  className="h-9 w-full rounded-xl text-xs cursor-pointer"
                >
                  View Full Profile
                </Button>
              </div>
            </>
          ) : (
            <div className="space-y-3 py-2 text-xs text-zinc-400">
              <p>Sign in and play rated matches to track your global ladder rank.</p>
              <Button
                type="button"
                variant="cyan"
                size="sm"
                onClick={onPlayRanked}
                className="w-full rounded-xl cursor-pointer"
              >
                Go to Play Arena
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </aside>
  );
};

export default LadderStandingCard;
