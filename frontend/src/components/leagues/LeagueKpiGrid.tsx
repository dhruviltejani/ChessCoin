import React from "react";
import {
  CheckCircle2,
  Flame,
  Hexagon,
  History,
  ShieldAlert,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { GoldLeagueSummary } from "@/data/goldLeagueData";
import type { LeagueCareerStatsDto } from "@/lib/leaguesApi";

interface LeagueKpiGridProps {
  summary: GoldLeagueSummary;
  careerStats?: LeagueCareerStatsDto | null;
}

/**
 * Three-column KPI summary row for the player's current league cohort.
 */
export const LeagueKpiGrid: React.FC<LeagueKpiGridProps> = ({
  summary,
  careerStats,
}) => {
  const isGrandmaster = summary.tierId === "grandmaster";
  const targetRank = isGrandmaster
    ? Math.max(1, summary.promotionCutoffRank || Math.min(3, summary.totalPlayers))
    : Math.max(1, summary.promotionCutoffRank);
  const inPromotionZone = summary.rank <= targetRank;
  const rankBuffer = Math.max(0, targetRank - summary.rank);
  const ranksNeeded = Math.max(0, summary.rank - targetRank);
  const lpDiff = summary.lp - summary.promotionCutoffLp;

  const recordWins = careerStats?.wins ?? summary.wins;
  const recordLosses = careerStats?.losses ?? summary.losses;
  const recordDraws = careerStats?.draws ?? summary.draws;
  const recordStreak = careerStats?.winStreak ?? summary.winStreak;
  const totalGames = recordWins + recordLosses + recordDraws;
  const winPct = totalGames > 0 ? (recordWins / totalGames) * 100 : 0;
  const lossPct = totalGames > 0 ? (recordLosses / totalGames) * 100 : 0;
  const drawPct = totalGames > 0 ? (recordDraws / totalGames) * 100 : 0;

  const standingProgressValue =
    summary.totalPlayers <= 1
      ? 100
      : Math.min(
          100,
          Math.max(
            8,
            Math.round(
              ((summary.totalPlayers - summary.rank + 1) / summary.totalPlayers) * 100
            )
          )
        );

  const cardShellClass =
    "h-full min-h-[228px] justify-between gap-4 rounded-2xl border border-zinc-800/80 bg-[#0c101a]/95 pt-6 pb-0 ring-0 shadow-lg";

  const footerClass =
    "mt-auto justify-between border-t border-zinc-800/80 bg-transparent px-6 pt-3.5 pb-6 text-xs sm:text-[13px]";

  const promotionTargetLabel = isGrandmaster
    ? "Crown Zone (Rank 1–3)"
    : `Promotion zone (Rank 1–${targetRank})`;

  const lpDeltaTodayLabel =
    summary.lpToday >= 0 ? `+${summary.lpToday} LP today` : `${summary.lpToday} LP today`;

  return (
    <div className="grid w-full grid-cols-1 gap-4 lg:grid-cols-3 xl:gap-5">
      {/* 1. YOUR STANDING */}
      <Card className={cardShellClass}>
        <CardHeader className="items-center gap-0 px-6">
          <CardTitle className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            YOUR STANDING
          </CardTitle>
          <CardAction className="row-span-1 self-center">
            <Badge
              variant="outline"
              className="h-auto rounded-full border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400"
            >
              <TrendingUp className="h-3 w-3" />
              <span>Top {summary.topPercentile}%</span>
            </Badge>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-1 flex-col justify-between gap-4 px-6">
          <div className="flex items-baseline gap-2">
            <span className="text-4xl xl:text-[42px] leading-none font-extrabold tracking-tight text-white tabular-nums">
              #{summary.rank}
            </span>
            <span className="text-sm font-medium text-zinc-400">
              / {summary.totalPlayers} {summary.totalPlayers === 1 ? "player" : "players"}
            </span>
          </div>

          <div className="space-y-2.5">
            <Progress
              value={standingProgressValue}
              aria-label="Standing progress within weekly leaderboard"
              className="h-2 bg-zinc-800/90"
              indicatorClassName={
                inPromotionZone
                  ? "rounded-full bg-emerald-400"
                  : "rounded-full bg-cyan-400"
              }
            />
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-zinc-400">{promotionTargetLabel}</span>
              <span
                className={`shrink-0 font-semibold ${
                  inPromotionZone ? "text-emerald-400" : "text-cyan-300"
                }`}
              >
                {inPromotionZone
                  ? rankBuffer === 0
                    ? "On cutoff line"
                    : `Safe by ${rankBuffer} ${rankBuffer === 1 ? "rank" : "ranks"}`
                  : `${ranksNeeded} ${ranksNeeded === 1 ? "rank" : "ranks"} to target`}
              </span>
            </div>
          </div>
        </CardContent>

        <CardFooter className={footerClass}>
          <span className="inline-flex items-center gap-1.5 text-zinc-400">
            {inPromotionZone ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-cyan-400" />
            )}
            <span>Status</span>
          </span>
          <span
            className={`font-semibold tabular-nums ${
              lpDiff >= 0 ? "text-emerald-400" : "text-amber-400"
            }`}
          >
            {lpDiff >= 0
              ? `+${lpDiff} LP above cutoff`
              : `${Math.abs(lpDiff)} LP needed`}
          </span>
        </CardFooter>
      </Card>

      {/* 2. LEAGUE POINTS */}
      <Card className={cardShellClass}>
        <CardHeader className="items-center gap-0 px-6">
          <CardTitle className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            LEAGUE POINTS
          </CardTitle>
          <CardAction className="row-span-1 self-center">
            <Badge
              variant="outline"
              className="h-auto rounded-full border-cyan-500/25 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300"
            >
              <Hexagon className="h-3 w-3" />
              <span>{summary.seasonLabel}</span>
            </Badge>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-1 flex-col justify-between gap-3.5 px-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-1.5">
              <span className="text-4xl xl:text-[42px] leading-none font-extrabold tracking-tight text-cyan-400 tabular-nums">
                {summary.lp}
              </span>
              <span className="text-sm font-semibold text-zinc-400">LP</span>
            </div>
            <Badge
              variant="outline"
              className={`h-auto rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                summary.lpToday >= 0
                  ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-400"
                  : "border-rose-500/25 bg-rose-500/10 text-rose-400"
              }`}
            >
              {lpDeltaTodayLabel}
            </Badge>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-400">
                Top {targetRank} Cutoff Threshold
              </span>
              <span className="shrink-0 font-bold text-white tabular-nums">
                {summary.promotionCutoffLp} LP
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-400">
                {isGrandmaster
                  ? "Crown Zone Pace"
                  : `Pace to ${summary.nextTierName ?? "next tier"}`}
              </span>
              <span className="shrink-0 font-semibold text-cyan-400 tabular-nums">
                {lpDiff >= 0
                  ? `+${lpDiff} LP cushion`
                  : `${Math.abs(lpDiff)} LP to promote`}
              </span>
            </div>
          </div>
        </CardContent>

        <CardFooter className={footerClass}>
          <span className="inline-flex items-center gap-1.5 text-zinc-400">
            <History className="h-3.5 w-3.5 text-cyan-400" />
            <span>Weekly Games</span>
          </span>
          <span className="font-semibold text-white tabular-nums">
            {summary.weeklyMatches} {summary.weeklyMatches === 1 ? "match" : "matches"} completed
          </span>
        </CardFooter>
      </Card>

      {/* 3. MATCH RECORD */}
      <Card className={cardShellClass}>
        <CardHeader className="items-center gap-0 px-6">
          <CardTitle className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            MATCH RECORD
          </CardTitle>
          <CardAction className="row-span-1 self-center">
            <Badge
              variant="outline"
              className="h-auto rounded-full border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-400"
            >
              <Flame className="h-3 w-3" />
              <span>{recordStreak}-Win Streak</span>
            </Badge>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-1 flex-col justify-between gap-3.5 px-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-3 tabular-nums">
              <span className="text-4xl xl:text-[42px] leading-none font-extrabold tracking-tight text-white">
                {recordWins}
                <span className="ml-0.5 text-xs font-bold text-emerald-400">W</span>
              </span>
              <span className="text-4xl xl:text-[42px] leading-none font-extrabold tracking-tight text-white">
                {recordLosses}
                <span className="ml-0.5 text-xs font-bold text-rose-400">L</span>
              </span>
              <span className="text-4xl xl:text-[42px] leading-none font-extrabold tracking-tight text-white">
                {recordDraws}
                <span className="ml-0.5 text-xs font-bold text-zinc-400">D</span>
              </span>
            </div>

            <div className="shrink-0 text-right leading-tight tabular-nums">
              <div className="text-sm xl:text-base font-bold text-emerald-400">
                {winPct.toFixed(1)}%
              </div>
              <div className="text-[11px] font-bold text-emerald-400">WR</div>
            </div>
          </div>

          <div className="space-y-2.5">
            <div
              aria-label={`Win/Loss/Draw ratio: ${recordWins} wins, ${recordLosses} losses, ${recordDraws} draws`}
              className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-zinc-800/80"
            >
              {totalGames > 0 ? (
                <>
                  <div
                    className="h-full rounded-l-full bg-emerald-400"
                    style={{ width: `${winPct}%` }}
                  />
                  <div
                    className="h-full bg-rose-500"
                    style={{ width: `${lossPct}%` }}
                  />
                  <div
                    className="h-full rounded-r-full bg-zinc-400"
                    style={{ width: `${drawPct}%` }}
                  />
                </>
              ) : (
                <div className="h-full w-full bg-zinc-800/80" />
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] xl:text-xs">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-zinc-400">
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  <span>{recordWins} Wins</span>
                </span>
                <span aria-hidden="true" className="text-zinc-600">
                  •
                </span>
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                  <span>{recordLosses} Losses</span>
                </span>
                <span aria-hidden="true" className="text-zinc-600">
                  •
                </span>
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
                  <span>{recordDraws} Draws</span>
                </span>
              </div>
              <span className="shrink-0 font-semibold text-emerald-400 whitespace-nowrap">
                {recordStreak >= 3 ? "Peak form" : "League record"}
              </span>
            </div>
          </div>
        </CardContent>

        <CardFooter className={footerClass}>
          <span className="inline-flex items-center gap-1.5 text-zinc-400">
            <Trophy className="h-3.5 w-3.5 text-amber-400" />
            <span>League Rating (LR)</span>
          </span>
          <span className="font-bold text-white tabular-nums">
            {summary.leagueRating.toLocaleString("en-US")} LR
          </span>
        </CardFooter>
      </Card>
    </div>
  );
};

export default LeagueKpiGrid;
