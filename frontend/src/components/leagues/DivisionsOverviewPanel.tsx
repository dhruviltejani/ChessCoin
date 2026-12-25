import React from "react";
import {
  CheckCircle2,
  ChevronRight,
  Compass,
  Shield,
  SlidersHorizontal,
  Star,
  Swords,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { GoldLeagueSummary, LeagueDivisionTier } from "@/data/goldLeagueData";
import type { LeagueTierId } from "@/lib/leaguesApi";
import { formatWeeklyLeaderboardName, getLeagueTierTheme } from "./leagueTierTheme";

interface DivisionsOverviewPanelProps {
  divisions: LeagueDivisionTier[];
  calibrated: boolean;
  summary?: GoldLeagueSummary | null;
  currentTier?: LeagueDivisionTier | null;
  needsWeeklyMatchForLeaderboard?: boolean;
  placementGamesPlayed?: number;
  placementGamesRequired?: number;
  leagueRating?: number;
  isAuthenticated?: boolean;
  onSelectTier?: (tierId: LeagueTierId) => void;
  onPlayMatch?: () => void;
  onSignIn?: () => void;
}

/**
 * 6-tier stacked Leagues & Divisions overview paired with the League List table.
 */
export const DivisionsOverviewPanel: React.FC<DivisionsOverviewPanelProps> = ({
  divisions,
  calibrated,
  summary = null,
  currentTier = null,
  needsWeeklyMatchForLeaderboard = false,
  placementGamesPlayed = 0,
  placementGamesRequired = 5,
  leagueRating = 1000,
  isAuthenticated = true,
  onSelectTier,
  onPlayMatch,
  onSignIn,
}) => {
  const safeRequired = Math.max(1, placementGamesRequired);
  const safePlayed = Math.min(safeRequired, Math.max(0, placementGamesPlayed));
  const calibrationPct = Math.round((safePlayed / safeRequired) * 100);
  const remainingGames = Math.max(0, safeRequired - safePlayed);

  return (
    <div className="space-y-6">
      {/* Page Title & Subtitle */}
      <header className="space-y-1.5">
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
          Leagues &amp; Divisions
        </h1>
        <p className="max-w-2xl text-xs sm:text-sm leading-relaxed text-zinc-400">
          Climb through competitive leagues, track your weekly leaderboard standing, and
          compete for LP promotion across all 6 skill tiers.
        </p>
      </header>

      {/* Compact Calibration Banner when player has not completed 5 League matches */}
      {!calibrated && (
        <Card className="rounded-2xl border border-cyan-500/30 bg-[#0c101a]/95 py-0 ring-0 shadow-xl">
          <CardContent className="flex flex-col gap-4 p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className="rounded-full border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-300"
                >
                  <Compass className="h-3 w-3" />
                  <span>League Calibration</span>
                </Badge>
                <span className="text-xs font-semibold text-zinc-300 tabular-nums">
                  {safePlayed} / {safeRequired} Games • {leagueRating.toLocaleString("en-US")} LR
                </span>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Complete {safeRequired} rated League matches to calibrate into Bronze, Silver,
                Gold, or Diamond using dedicated League Rating (LR) &amp; Weekly Leaderboard LP.
              </p>
              <Progress
                value={calibrationPct}
                aria-label="League calibration progress"
                className="h-1.5 bg-zinc-800/90"
                indicatorClassName="rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400"
              />
            </div>

            {isAuthenticated && onPlayMatch ? (
              <Button
                type="button"
                onClick={onPlayMatch}
                className="h-10 shrink-0 rounded-xl bg-[#22d3ee] px-4 text-xs font-bold text-[#041820] shadow-[0_0_20px_-4px_rgba(34,211,238,0.45)] hover:bg-[#38e0fa] cursor-pointer"
              >
                <Swords className="h-4 w-4" />
                <span>
                  {remainingGames === 1
                    ? "Play Final Match"
                    : `Play Calibration Match (${remainingGames} left)`}
                </span>
              </Button>
            ) : !isAuthenticated && onSignIn ? (
              <Button
                type="button"
                onClick={onSignIn}
                className="h-10 shrink-0 rounded-xl bg-[#22d3ee] px-4 text-xs font-bold text-[#041820] hover:bg-[#38e0fa] cursor-pointer"
              >
                <span>Sign In to Calibrate</span>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      )}

      {/* Compact Weekly Leaderboard Entry Banner when calibrated but not yet entered this week */}
      {calibrated && needsWeeklyMatchForLeaderboard && currentTier && (
        <Card className="rounded-2xl border border-cyan-500/30 bg-[#0c101a]/95 py-0 ring-0 shadow-xl">
          <CardContent className="flex flex-col gap-3 p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-400">
                <Shield className="h-4 w-4" />
                <span>Weekly Leaderboard Entry Ready</span>
              </div>
              <p className="text-xs text-zinc-300">
                Play 1 rated League match this week to enter your{" "}
                <span className="font-bold text-white">{currentTier.name}</span> weekly
                leaderboard and start earning LP.
              </p>
            </div>
            {onPlayMatch ? (
              <Button
                type="button"
                onClick={onPlayMatch}
                className="h-10 shrink-0 rounded-xl bg-[#22d3ee] px-4 text-xs font-bold text-[#041820] hover:bg-[#38e0fa] cursor-pointer"
              >
                <Swords className="h-4 w-4" />
                <span>Enter Weekly Leaderboard</span>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      )}

      {/* All 6 Leagues Stacked Vertically (Grandmaster -> Bronze) */}
      <div className="space-y-3.5">
        {divisions.map((tier) => {
          const theme = getLeagueTierTheme(tier.id);
          const TierIcon = theme.Icon;
          const isCurrent = Boolean(tier.isCurrent);
          const activeSummary = isCurrent ? summary : null;

          const promoLabel =
            tier.id === "grandmaster"
              ? "Top 3 Crown (LP)"
              : `Top ${tier.promotionSlots} Promote (LP)`;

          return (
            <div
              key={tier.id}
              onClick={() => onSelectTier?.(tier.id)}
              className={cn(
                "group relative flex flex-col gap-4 rounded-2xl border transition-all sm:flex-row sm:items-center sm:justify-between",
                onSelectTier && "cursor-pointer",
                isCurrent
                  ? cn("p-5 sm:p-6", theme.currentCardClass)
                  : "border-zinc-800/85 bg-[#0d121d]/95 px-5 py-4 sm:px-6 sm:py-5 hover:border-zinc-700/90 hover:bg-[#111726]"
              )}
            >
              {/* Left Tier Icon + Title + LR/LP Info */}
              <div className="flex min-w-0 items-center gap-4">
                <div
                  className={cn(
                    "flex shrink-0 items-center justify-center border transition-transform group-hover:scale-[1.03]",
                    isCurrent ? "h-14 w-14 rounded-2xl" : "h-12 w-12 rounded-xl",
                    theme.iconBoxClass
                  )}
                >
                  <TierIcon className={isCurrent ? "h-7 w-7" : "h-5 w-5"} />
                </div>

                <div className="min-w-0">
                  {isCurrent && (
                    <Badge
                      variant="outline"
                      className={cn(
                        "mb-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider",
                        theme.currentPillClass
                      )}
                    >
                      <Star className="h-3 w-3 fill-current" />
                      <span>YOUR CURRENT LEAGUE</span>
                    </Badge>
                  )}

                  <h2
                    className={cn(
                      "truncate font-extrabold tracking-tight text-white",
                      isCurrent ? "text-xl sm:text-2xl" : "text-base sm:text-lg"
                    )}
                  >
                    {isCurrent
                      ? `${tier.name} — ${
                          activeSummary
                            ? formatWeeklyLeaderboardName(activeSummary.cohortName)
                            : "Weekly Leaderboard"
                        }`
                      : tier.name}
                  </h2>

                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <TrendingUp
                      className={cn("h-3.5 w-3.5 shrink-0", theme.accentTextClass)}
                    />
                    {activeSummary ? (
                      <>
                        <span className="font-bold text-white tabular-nums">
                          {activeSummary.lp.toLocaleString("en-US")} LP
                        </span>
                        <span className="text-zinc-500">•</span>
                        <span className="text-zinc-300 tabular-nums">
                          Rank #{activeSummary.rank} of {activeSummary.totalPlayers}
                        </span>
                        <span className="text-zinc-500">•</span>
                        <span className="text-zinc-300">{tier.lrBracket}</span>
                      </>
                    ) : (
                      <>
                        <span className="font-semibold text-zinc-200">
                          {tier.lrBracket}
                        </span>
                        <span className="text-zinc-600">•</span>
                        <span className="text-zinc-400">{promoLabel}</span>
                        <span className="text-zinc-600">•</span>
                        <span className="text-zinc-400">
                          {tier.cohortSize} / Weekly Leaderboard
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Right CTA Button */}
              {onSelectTier ? (
                <Button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTier(tier.id);
                  }}
                  className={cn(
                    "shrink-0 cursor-pointer transition",
                    isCurrent
                      ? "h-11 rounded-xl bg-[#22d3ee] px-5 text-xs sm:text-sm font-bold text-[#041820] shadow-[0_0_24px_-4px_rgba(34,211,238,0.5)] hover:bg-[#38e0fa]"
                      : "h-9 rounded-xl border border-zinc-700/80 bg-[#151b29] px-3.5 text-xs font-semibold text-zinc-200 hover:border-zinc-600 hover:bg-[#1c2436] hover:text-white"
                  )}
                >
                  <span>
                    {isCurrent
                      ? activeSummary
                        ? "View Weekly Standings"
                        : "View League Details"
                      : "View Weekly Leaderboard"}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* League List Summary Table */}
      <section className="space-y-3 pt-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-cyan-400" />
            <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
              League List
            </h2>
          </div>
          <span className="text-xs text-zinc-400">6 Competitive Tiers</span>
        </div>

        <Card className="overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#0c101a]/95 py-0 gap-0 ring-0 shadow-xl">
          <Table>
            <TableHeader>
              <TableRow className="border-zinc-800/80 bg-[#0e131f] hover:bg-[#0e131f]">
                <TableHead className="h-10 pl-5 pr-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  TIER NAME
                </TableHead>
                <TableHead className="h-10 px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  LEAGUE RATING (LR)
                </TableHead>
                <TableHead className="hidden h-10 px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 sm:table-cell">
                  WEEKLY LP LEADERBOARD
                </TableHead>
                <TableHead className="h-10 pl-3 pr-5 text-right text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  TIER BADGE
                </TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {divisions.map((tier) => {
                const theme = getLeagueTierTheme(tier.id);
                const TierIcon = theme.Icon;
                const isCurrent = Boolean(tier.isCurrent);
                const weeklyLpGoal =
                  tier.id === "grandmaster"
                    ? `Top 3 Crown (LP) • ${tier.cohortSize} Players`
                    : tier.relegationRule.toLowerCase().includes("no demotion")
                      ? `Top ${tier.promotionSlots} LP Promote • No Demotion`
                      : `Top ${tier.promotionSlots} LP Promote • ${tier.cohortSize} Players`;

                return (
                  <TableRow
                    key={tier.id}
                    onClick={() => onSelectTier?.(tier.id)}
                    className={cn(
                      "border-zinc-800/60 transition-colors",
                      onSelectTier && "cursor-pointer",
                      isCurrent ? theme.rowHighlightClass : "hover:bg-zinc-800/30"
                    )}
                  >
                    <TableCell className="py-3.5 pl-5 pr-3">
                      <div className="flex items-center gap-2.5">
                        <TierIcon
                          className={cn("h-4 w-4 shrink-0", theme.accentTextClass)}
                        />
                        <span
                          className={cn(
                            "text-xs sm:text-sm font-semibold",
                            isCurrent ? theme.accentTextClass : "text-zinc-100"
                          )}
                        >
                          {tier.shortName}
                          {isCurrent ? " (Your Tier)" : ""}
                        </span>
                        {isCurrent && (
                          <CheckCircle2
                            className={cn(
                              "hidden h-3.5 w-3.5 shrink-0 sm:inline",
                              theme.accentTextClass
                            )}
                          />
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="py-3.5 px-3 text-xs sm:text-sm font-medium text-zinc-200 tabular-nums">
                      {tier.lrBracket}
                    </TableCell>

                    <TableCell className="hidden py-3.5 px-3 text-xs text-zinc-400 sm:table-cell">
                      {weeklyLpGoal}
                    </TableCell>

                    <TableCell className="py-3.5 pl-3 pr-5 text-right">
                      <Badge
                        variant="outline"
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                          theme.badgeClass
                        )}
                      >
                        {tier.badgeLabel}
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      </section>
    </div>
  );
};

export default DivisionsOverviewPanel;
