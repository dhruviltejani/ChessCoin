import React, { useMemo } from "react";
import {
  CheckCircle2,
  ChevronRight,
  Compass,
  Shield,
  Swords,
  Trophy,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import type {
  GoldLeagueSummary,
  LeagueDivisionTier,
  LeaguePlayerRow,
} from "@/data/goldLeagueData";
import type {
  LeagueCalibrationDefaults,
  LeagueCalibrationStatus,
  LeagueCareerStatsDto,
} from "@/lib/leaguesApi";
import {
  formatWeeklyLeaderboardName,
  getLeagueTierTheme,
} from "./leagueTierTheme";

interface LeagueStatusSidebarProps {
  summary: GoldLeagueSummary | null;
  standings: LeaguePlayerRow[];
  divisions?: LeagueDivisionTier[];
  currentTier?: LeagueDivisionTier | null;
  calibration?: LeagueCalibrationStatus | null;
  careerStats?: LeagueCareerStatsDto | null;
  calibrationDefaults?: LeagueCalibrationDefaults | null;
  seasonLabel?: string;
  isAuthenticated: boolean;
  needsWeeklyMatchForLeaderboard?: boolean;
  currentUserAvatarUrl?: string;
  onViewFullStandings?: () => void;
  onPlayMatch?: () => void;
  onSignIn?: () => void;
}

type PreviewEntry =
  | { kind: "row"; player: LeaguePlayerRow }
  | { kind: "ellipsis"; key: string }
  | { kind: "cutoff"; rank: number; lp: number; isGm: boolean };

function computeThresholdProgressPercent(
  summary: GoldLeagueSummary,
  targetRank: number,
  hasDemotion: boolean
): number {
  const inPromoZone = summary.rank <= targetRank;
  const inDemotionZone =
    hasDemotion && summary.rank > summary.relegationCutoffRank;

  if (inPromoZone) {
    if (summary.totalPlayers <= 1) {
      return summary.weeklyMatches > 0 ? 88 : 80;
    }
    const promoRange = Math.max(1, targetRank - 1);
    const promoProgress =
      targetRank <= 1 ? 1 : (targetRank - summary.rank) / promoRange;
    return Math.round(80 + promoProgress * 15);
  }

  if (inDemotionZone) {
    const demoRange = Math.max(
      1,
      summary.totalPlayers - summary.relegationCutoffRank
    );
    const stepsBelow = summary.rank - summary.relegationCutoffRank;
    const demoRatio = Math.min(1, stepsBelow / demoRange);
    return Math.round(22 - demoRatio * 16);
  }

  const floorLp = hasDemotion ? summary.relegationCutoffLp : 0;
  const ceilLp = summary.promotionCutoffLp;
  if (ceilLp > floorLp) {
    const lpRatio = Math.max(
      0,
      Math.min(1, (summary.lp - floorLp) / (ceilLp - floorLp))
    );
    return Math.round(28 + lpRatio * 48);
  }

  const safeStartRank = targetRank + 1;
  const safeEndRank = hasDemotion
    ? summary.relegationCutoffRank
    : summary.totalPlayers;
  const safeSpan = Math.max(1, safeEndRank - safeStartRank);
  const safeRatio = 1 - Math.min(1, (summary.rank - safeStartRank) / safeSpan);
  return Math.round(28 + safeRatio * 48);
}

function buildStandingsPreview(
  standings: LeaguePlayerRow[],
  promotionCutoffRank: number,
  promotionCutoffLp: number,
  isGrandmaster: boolean
): PreviewEntry[] {
  if (standings.length === 0) return [];

  const targetRanks = new Set<number>();
  for (const row of standings) {
    if (row.rank <= 3 || row.isYou) {
      targetRanks.add(row.rank);
    }
  }

  const showPromoCutoff =
    promotionCutoffRank > 0 && promotionCutoffRank < standings.length;
  if (showPromoCutoff) {
    targetRanks.add(promotionCutoffRank + 1);
  }

  const selected = standings.filter((row) => targetRanks.has(row.rank));
  const entries: PreviewEntry[] = [];
  let prevRank: number | null = null;

  for (const row of selected) {
    const crossesCutoff =
      showPromoCutoff &&
      prevRank !== null &&
      prevRank <= promotionCutoffRank &&
      row.rank > promotionCutoffRank;

    if (crossesCutoff && prevRank !== null) {
      if (promotionCutoffRank - prevRank > 0) {
        entries.push({ kind: "ellipsis", key: `gap-before-cut-${row.rank}` });
      }
      entries.push({
        kind: "cutoff",
        rank: promotionCutoffRank,
        lp: promotionCutoffLp,
        isGm: isGrandmaster,
      });
    } else if (prevRank !== null && row.rank - prevRank > 1) {
      entries.push({ kind: "ellipsis", key: `gap-${prevRank}-${row.rank}` });
    }

    entries.push({ kind: "row", player: row });
    prevRank = row.rank;
  }

  return entries;
}

function SidebarKpiTile({
  label,
  value,
  valueClassName,
  subtext,
  subtextClassName,
}: {
  label: string;
  value: string;
  valueClassName?: string;
  subtext: string;
  subtextClassName?: string;
}) {
  return (
    <Card variant="stat" size="sm" className="gap-1 py-3">
      <CardHeader className="px-3">
        <CardTitle className="text-[10px] font-medium text-zinc-400">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-3">
        <div
          className={cn(
            "text-lg leading-tight font-extrabold text-white tabular-nums",
            valueClassName
          )}
        >
          {value}
        </div>
        <div
          className={cn(
            "mt-0.5 text-[10px] font-medium text-zinc-400 tabular-nums",
            subtextClassName
          )}
        >
          {subtext}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Right-hand "Your League Status" summary panel built with shadcn Card, Item, Badge, Avatar, Progress, Separator, and Button.
 */
export const LeagueStatusSidebar: React.FC<LeagueStatusSidebarProps> = ({
  summary,
  standings,
  divisions = [],
  currentTier,
  calibration,
  careerStats,
  calibrationDefaults,
  seasonLabel,
  isAuthenticated,
  needsWeeklyMatchForLeaderboard = false,
  currentUserAvatarUrl,
  onViewFullStandings,
  onPlayMatch,
  onSignIn,
}) => {
  const isGrandmaster = summary?.tierId === "grandmaster";
  const promoCutoffRank = summary
    ? summary.promotionCutoffRank > 0
      ? summary.promotionCutoffRank
      : isGrandmaster
        ? Math.min(3, summary.totalPlayers)
        : 0
    : 0;

  const previewEntries = useMemo(() => {
    if (!summary) return [];
    return buildStandingsPreview(
      standings,
      promoCutoffRank,
      summary.promotionCutoffLp,
      isGrandmaster
    );
  }, [isGrandmaster, promoCutoffRank, standings, summary]);

  const placementSeedBands = useMemo(() => {
    const seedTiers = divisions
      .filter((tier) => tier.allowInitialSeed)
      .sort((a, b) => a.order - b.order);
    const highestOrder = seedTiers[seedTiers.length - 1]?.order;

    return seedTiers.map((tier) => {
      const theme = getLeagueTierTheme(tier.id);
      const isHighestSeed = tier.order === highestOrder;
      const lrLabel =
        isHighestSeed && typeof tier.minSeedLr === "number"
          ? `${tier.minSeedLr.toLocaleString("en-US")}+ LR`
          : tier.lrBracket;
      return {
        id: tier.id,
        name: tier.shortName,
        lr: lrLabel,
        badgeClass: theme.badgeClass,
      };
    });
  }, [divisions]);

  const fallbackTierId = divisions[divisions.length - 1]?.id ?? "bronze";
  const activeTierId = summary?.tierId ?? currentTier?.id ?? fallbackTierId;
  const theme = getLeagueTierTheme(activeTierId);
  const TierIcon = theme.Icon;

  return (
    <aside className="space-y-3">
      {/* Top Status Pill */}
      <Card variant="status" size="sm" className="rounded-xl py-2.5 shadow-md">
        <CardContent className="flex items-center justify-between gap-2 px-4">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
            <span className="text-xs font-bold text-white">Your League Status</span>
          </div>
          {seasonLabel ? (
            <span className="text-[11px] font-medium text-zinc-400">
              {seasonLabel}
            </span>
          ) : null}
        </CardContent>
      </Card>

      {summary ? (
        <Card variant="status" className="py-0">
          <CardContent className="space-y-4 p-4">
            {/* Active League Banner */}
            <Item
              variant="outline"
              className={cn(
                "flex-nowrap justify-between gap-3 rounded-xl p-3.5",
                theme.statusHeaderClass
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <ItemMedia
                  variant="tile"
                  className={cn("size-10 rounded-xl", theme.iconBoxClass)}
                >
                  <TierIcon className="h-5 w-5" />
                </ItemMedia>
                <ItemContent className="min-w-0 gap-0.5">
                  <ItemTitle className="w-full truncate text-sm font-bold text-white">
                    {summary.leagueName}
                  </ItemTitle>
                  <ItemDescription className="truncate text-[11px] text-zinc-300/85">
                    {formatWeeklyLeaderboardName(summary.cohortName)}
                  </ItemDescription>
                </ItemContent>
              </div>

              <ItemActions className="shrink-0 flex-col items-end gap-0.5 text-right tabular-nums">
                <span className="text-lg leading-none font-extrabold text-cyan-400">
                  #{summary.rank}
                </span>
                <span className="text-[10px] font-medium text-zinc-400">
                  of {summary.totalPlayers}{" "}
                  {summary.totalPlayers === 1 ? "Player" : "Players"}
                </span>
              </ItemActions>
            </Item>

            {/* 2x2 KPI Mini Cards */}
            {(() => {
              const totalGames = summary.wins + summary.losses + summary.draws;
              const winPct = totalGames > 0 ? (summary.wins / totalGames) * 100 : 0;
              const targetRank = Math.max(1, promoCutoffRank);
              const inTargetZone = summary.rank <= targetRank;
              const lpGap = summary.promotionCutoffLp - summary.lp;
              const lpDiff = summary.lp - summary.promotionCutoffLp;

              return (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <SidebarKpiTile
                      label="League Points (LP)"
                      value={`${summary.lp.toLocaleString("en-US")} LP`}
                      subtext={
                        summary.lpToday >= 0
                          ? `+${summary.lpToday} LP today`
                          : `${summary.lpToday} LP today`
                      }
                      subtextClassName={cn(
                        "font-semibold",
                        summary.lpToday >= 0
                          ? "text-emerald-400"
                          : "text-rose-400"
                      )}
                    />
                    <SidebarKpiTile
                      label="Match Record"
                      value={`${summary.wins}W • ${summary.losses}L • ${summary.draws}D`}
                      valueClassName="text-base"
                      subtext={`${summary.weeklyMatches} ${
                        summary.weeklyMatches === 1 ? "Game" : "Games"
                      } Total`}
                    />
                    <SidebarKpiTile
                      label="Win Rate"
                      value={`${winPct.toFixed(1)}%`}
                      valueClassName="text-emerald-400"
                      subtext={`Streak: ${summary.winStreak} ${
                        summary.winStreak === 1 ? "Win" : "Wins"
                      }`}
                    />
                    <SidebarKpiTile
                      label={
                        inTargetZone
                          ? "Cutoff Cushion"
                          : `Points to Top ${targetRank}`
                      }
                      value={
                        inTargetZone
                          ? `+${Math.max(0, summary.lp - summary.promotionCutoffLp)} LP`
                          : `${Math.max(0, lpGap)} LP`
                      }
                      valueClassName="text-cyan-400"
                      subtext={`Target: #${targetRank} (${summary.promotionCutoffLp} LP)`}
                    />
                  </div>

                  <Separator className="bg-zinc-800/80" />

                  {/* Threshold Progress Bar */}
                  {(() => {
                    const hasDemotion =
                      summary.tierId !== "bronze" && summary.totalPlayers >= 4;
                    const youPercent = computeThresholdProgressPercent(
                      summary,
                      targetRank,
                      hasDemotion
                    );

                    return (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-medium text-zinc-400">
                            Threshold Progress
                          </span>
                          <span
                            className={cn(
                              "font-bold tabular-nums",
                              lpDiff >= 0 ? "text-emerald-400" : "text-amber-400"
                            )}
                          >
                            {summary.lp} LP /{" "}
                            {lpDiff >= 0
                              ? `+${lpDiff} above cut`
                              : `${Math.abs(lpDiff)} LP needed`}
                          </span>
                        </div>

                        <Progress
                          value={youPercent}
                          markerPercent={youPercent}
                          aria-label="Threshold progress within weekly leaderboard"
                          className="h-2 bg-transparent"
                          trackStyle={{
                            background: hasDemotion
                              ? "linear-gradient(90deg, #9a4f54 0%, #c81e2b 18%, #263142 28%, #1c3a44 65%, #10b981 80%, #34d399 100%)"
                              : "linear-gradient(90deg, #1e2433 0%, #1c3a44 55%, #10b981 80%, #34d399 100%)",
                          }}
                        />

                        <div className="flex items-center justify-between gap-1 text-[10px] font-medium tabular-nums">
                          <span
                            className={
                              hasDemotion ? "text-rose-400" : "text-zinc-400"
                            }
                          >
                            {hasDemotion
                              ? `Demotion (<${summary.relegationCutoffLp})`
                              : "No Demotion"}
                          </span>
                          <span className="text-zinc-400">
                            {hasDemotion
                              ? `Safe (${summary.relegationCutoffLp}–${Math.max(
                                  summary.relegationCutoffLp,
                                  summary.promotionCutoffLp
                                )})`
                              : "Safe Hold"}
                          </span>
                          <span className="text-emerald-400">
                            {isGrandmaster
                              ? `Crown (${summary.promotionCutoffLp}+)`
                              : `Promote (${summary.promotionCutoffLp}+)`}
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </>
              );
            })()}

            <Separator className="bg-zinc-800/80" />

            {/* Compact Weekly Leaderboard Standings Preview */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  {summary.leagueName} Standings
                </span>
                {onViewFullStandings ? (
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={onViewFullStandings}
                    className="h-auto p-0 text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 cursor-pointer"
                  >
                    View All {summary.totalPlayers}
                  </Button>
                ) : null}
              </div>

              {previewEntries.length === 0 ? (
                <Card variant="stat" size="sm" className="py-4 text-center">
                  <CardContent className="px-3 text-[11px] text-zinc-400">
                    Play a league match to enter this week&apos;s standings.
                  </CardContent>
                </Card>
              ) : (
                <ItemGroup className="gap-1.5">
                  {previewEntries.map((entry) => {
                    if (entry.kind === "ellipsis") {
                      return (
                        <div
                          key={entry.key}
                          className="py-0.5 text-center text-[10px] tracking-[0.35em] text-zinc-500"
                        >
                          •••
                        </div>
                      );
                    }

                    if (entry.kind === "cutoff") {
                      return (
                        <div
                          key="promo-cutoff"
                          className="flex items-center gap-2 py-1 text-[9px] font-bold uppercase tracking-wider text-emerald-400"
                        >
                          <Separator className="flex-1 bg-emerald-500/40" />
                          <span className="shrink-0 tabular-nums">
                            {entry.isGm ? "CROWN" : "PROMOTION"} CUTOFF (#{entry.rank} •{" "}
                            {entry.lp} LP)
                          </span>
                          <Separator className="flex-1 bg-emerald-500/40" />
                        </div>
                      );
                    }

                    const { player } = entry;
                    const isYou = Boolean(player.isYou);
                    return (
                      <Item
                        key={player.userId ?? player.rank}
                        role="listitem"
                        variant={isYou ? "standingYou" : "standing"}
                        size="xs"
                        className="flex-nowrap justify-between text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={cn(
                              "w-6 shrink-0 font-bold tabular-nums",
                              isYou
                                ? "text-cyan-400"
                                : player.rank === 1
                                  ? "text-amber-400"
                                  : "text-zinc-400"
                            )}
                          >
                            #{player.rank}
                          </span>
                          <Avatar size="sm" className="shrink-0">
                            {isYou && currentUserAvatarUrl ? (
                              <AvatarImage
                                src={currentUserAvatarUrl}
                                alt={player.name}
                              />
                            ) : null}
                            <AvatarFallback
                              className={cn(
                                "text-[10px] font-bold",
                                isYou
                                  ? "bg-[#1ea5be] text-[#051820]"
                                  : "bg-[#171d2c] text-zinc-300"
                              )}
                            >
                              {player.initials}
                            </AvatarFallback>
                          </Avatar>
                          <ItemContent className="min-w-0">
                            <ItemTitle
                              className={cn(
                                "w-full truncate text-xs",
                                isYou
                                  ? "font-bold text-white"
                                  : "font-medium text-zinc-200"
                              )}
                            >
                              <span className="truncate">{player.name}</span>
                              {isYou ? (
                                <Badge
                                  variant="cyan"
                                  className="h-4 rounded px-1.5 py-0 text-[9px]"
                                >
                                  YOU
                                </Badge>
                              ) : null}
                            </ItemTitle>
                          </ItemContent>
                        </div>

                        <ItemActions className="shrink-0">
                          <span
                            className={cn(
                              "font-bold tabular-nums",
                              isYou
                                ? "text-cyan-400"
                                : promoCutoffRank > 0 &&
                                    player.rank <= promoCutoffRank
                                  ? "text-emerald-400"
                                  : "text-zinc-300"
                            )}
                          >
                            {player.lp.toLocaleString("en-US")} LP
                          </span>
                        </ItemActions>
                      </Item>
                    );
                  })}
                </ItemGroup>
              )}
            </div>

            {careerStats &&
            (careerStats.matchesPlayed >
              summary.wins + summary.losses + summary.draws ||
              careerStats.totalLp !== summary.lp) ? (
              <Card variant="stat" size="sm" className="py-2.5">
                <CardContent className="flex flex-wrap items-center justify-between gap-2 px-3 text-[11px]">
                  <span className="font-medium text-zinc-400">
                    All-Time League
                  </span>
                  <span className="font-semibold text-zinc-200 tabular-nums">
                    {careerStats.wins}W • {careerStats.losses}L •{" "}
                    {careerStats.draws}D •{" "}
                    {careerStats.totalLp.toLocaleString("en-US")} LP •{" "}
                    {careerStats.leagueRating.toLocaleString("en-US")} LR
                  </span>
                </CardContent>
              </Card>
            ) : null}

            {/* Bottom Primary CTA */}
            {onPlayMatch ? (
              <Button
                type="button"
                variant="cyan"
                size="lg"
                onClick={onPlayMatch}
                className="h-11 w-full rounded-xl text-xs sm:text-sm cursor-pointer"
              >
                <Swords className="h-4 w-4 stroke-[2.2]" />
                <span>Play League Match (+LP)</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : needsWeeklyMatchForLeaderboard && currentTier ? (
        <Card variant="status" className="border-cyan-500/35 py-0">
          <CardContent className="space-y-4 p-5">
            <Item
              variant="outline"
              className={cn(
                "flex-nowrap gap-3 rounded-xl p-3.5",
                theme.statusHeaderClass
              )}
            >
              <ItemMedia
                variant="tile"
                className={cn("size-10 rounded-xl", theme.iconBoxClass)}
              >
                <TierIcon className="h-5 w-5" />
              </ItemMedia>
              <ItemContent className="min-w-0 gap-0.5">
                <ItemTitle className="w-full truncate text-sm font-bold text-white">
                  {currentTier.name}
                </ItemTitle>
                <ItemDescription className="text-[11px] font-medium text-cyan-300">
                  Weekly Leaderboard Entry Ready
                </ItemDescription>
              </ItemContent>
            </Item>

            {(() => {
              const cWins = careerStats?.wins ?? calibration?.wins ?? 0;
              const cLosses = careerStats?.losses ?? calibration?.losses ?? 0;
              const cDraws = careerStats?.draws ?? calibration?.draws ?? 0;
              const cTotal = cWins + cLosses + cDraws;
              const cWinPct = cTotal > 0 ? (cWins / cTotal) * 100 : 0;
              const cTotalLp = careerStats?.totalLp ?? 0;
              const cBestStreak =
                careerStats?.bestWinStreak ?? calibration?.winStreak ?? 0;
              const cLr =
                careerStats?.leagueRating ??
                calibration?.leagueRating ??
                calibration?.startingLeagueRating ??
                calibrationDefaults?.startingLeagueRating ??
                0;

              return (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <SidebarKpiTile
                      label="League Rating (LR)"
                      value={`${cLr.toLocaleString("en-US")} LR`}
                      subtext="Tier preserved"
                      subtextClassName="text-cyan-300"
                    />
                    <SidebarKpiTile
                      label="Career LP Earned"
                      value={`${cTotalLp.toLocaleString("en-US")} LP`}
                      subtext="0 LP this week"
                    />
                    <SidebarKpiTile
                      label="Career Record"
                      value={`${cWins}W • ${cLosses}L • ${cDraws}D`}
                      valueClassName="text-base"
                      subtext={`${cTotal} ${cTotal === 1 ? "Game" : "Games"} Total`}
                    />
                    <SidebarKpiTile
                      label="Win Rate"
                      value={`${cWinPct.toFixed(1)}%`}
                      valueClassName="text-emerald-400"
                      subtext={`Best Streak: ${cBestStreak}`}
                    />
                  </div>

                  <Card variant="stat" size="sm" className="py-3">
                    <CardContent className="px-3.5 text-[11px] leading-relaxed text-zinc-400">
                      Your tier is preserved across weeks. Play 1 rated League
                      match this week to join an active weekly leaderboard and
                      start earning LP.
                    </CardContent>
                  </Card>
                </>
              );
            })()}

            {onPlayMatch ? (
              <Button
                type="button"
                variant="cyan"
                size="lg"
                onClick={onPlayMatch}
                className="h-11 w-full rounded-xl text-xs cursor-pointer"
              >
                <Swords className="h-4 w-4" />
                <span>Enter Weekly Leaderboard</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <Card variant="status" className="border-cyan-500/30 py-0">
          <CardContent className="space-y-4 p-5">
            {(() => {
              const startingLr =
                calibration?.startingLeagueRating ??
                calibrationDefaults?.startingLeagueRating;
              const required =
                calibration?.placementGamesRequired ??
                calibrationDefaults?.placementGamesRequired ??
                5;
              const played = Math.min(
                required,
                Math.max(0, calibration?.placementGamesPlayed ?? 0)
              );
              const currentLr = calibration?.leagueRating ?? startingLr;
              const calWins = calibration?.wins ?? careerStats?.wins ?? 0;
              const calLosses = calibration?.losses ?? careerStats?.losses ?? 0;
              const calDraws = calibration?.draws ?? careerStats?.draws ?? 0;
              const calTotal = calWins + calLosses + calDraws;
              const calWinPct = calTotal > 0 ? (calWins / calTotal) * 100 : 0;
              const calStreak =
                calibration?.winStreak ?? careerStats?.winStreak ?? 0;
              const pct = Math.round((played / Math.max(1, required)) * 100);
              const remaining = Math.max(0, required - played);

              return (
                <>
                  <Item
                    variant="outline"
                    className="flex-nowrap items-start gap-3 rounded-xl border-cyan-500/30 bg-cyan-500/10 p-3.5"
                  >
                    <ItemMedia
                      variant="tile"
                      className="size-10 rounded-xl border-cyan-400/35 bg-cyan-500/15 text-cyan-300"
                    >
                      <Compass className="h-5 w-5" />
                    </ItemMedia>
                    <ItemContent className="min-w-0 gap-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                        League Calibration
                      </span>
                      <ItemTitle className="line-clamp-none text-sm sm:text-base font-extrabold leading-snug text-white">
                        Play {required} rated games to calibrate your league
                      </ItemTitle>
                      <ItemDescription className="text-[11px] font-medium text-zinc-300 tabular-nums">
                        {played} / {required} Games Played
                        {currentLr !== undefined
                          ? ` • ${currentLr.toLocaleString("en-US")} LR`
                          : ""}
                      </ItemDescription>
                    </ItemContent>
                  </Item>

                  <div className="grid grid-cols-2 gap-2.5">
                    <SidebarKpiTile
                      label="Match Record"
                      value={`${calWins}W • ${calLosses}L • ${calDraws}D`}
                      valueClassName="text-base"
                      subtext={`${calTotal} ${calTotal === 1 ? "Match" : "Matches"} Recorded`}
                    />
                    <SidebarKpiTile
                      label="Win Rate"
                      value={`${calWinPct.toFixed(1)}%`}
                      valueClassName="text-emerald-400"
                      subtext={`Streak: ${calStreak} ${calStreak === 1 ? "Win" : "Wins"}`}
                    />
                  </div>

                  <Card variant="stat" size="sm" className="py-3.5">
                    <CardContent className="space-y-3 px-3.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-zinc-300">
                          Placement Progress
                        </span>
                        <span className="font-bold text-cyan-400 tabular-nums">
                          {played} / {required} ({pct}%)
                        </span>
                      </div>
                      <Progress
                        value={pct}
                        aria-label="League calibration progress"
                        className="h-2 bg-zinc-800/90"
                        indicatorClassName="rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400"
                      />

                      <div
                        className="grid gap-1.5 pt-1"
                        style={{
                          gridTemplateColumns: `repeat(${required}, minmax(0, 1fr))`,
                        }}
                      >
                        {Array.from({ length: required }, (_, idx) => {
                          const stepNum = idx + 1;
                          const isDone = stepNum <= played;
                          const isNext = stepNum === played + 1;
                          return (
                            <Card
                              key={stepNum}
                              variant="stat"
                              size="sm"
                              aria-label={`Game ${stepNum}: ${
                                isDone
                                  ? "Completed"
                                  : isNext
                                    ? "Up Next"
                                    : "Pending"
                              }`}
                              className={cn(
                                "items-center justify-center gap-1 rounded-lg py-2 text-center",
                                isDone
                                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                  : isNext
                                    ? "border-cyan-500/45 bg-cyan-500/10 text-cyan-300"
                                    : "border-zinc-800/80 bg-[#0d121d] text-zinc-500"
                              )}
                            >
                              {isDone ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Shield className="h-3.5 w-3.5 opacity-70" />
                              )}
                              <span className="text-[10px] font-bold tabular-nums">
                                G{stepNum}
                              </span>
                            </Card>
                          );
                        })}
                      </div>
                    </CardContent>
                  </Card>

                  {placementSeedBands.length > 0 ? (
                    <Card variant="stat" size="sm" className="py-3.5">
                      <CardContent className="space-y-2 px-3.5">
                        <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                          <span>Initial Seed Brackets</span>
                          {startingLr !== undefined ? (
                            <span className="inline-flex items-center gap-1 font-medium normal-case text-amber-400 tabular-nums">
                              <Trophy className="h-3 w-3" />
                              <span>
                                Starts at {startingLr.toLocaleString("en-US")} LR
                              </span>
                            </span>
                          ) : null}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {placementSeedBands.map((band) => (
                            <Card
                              key={band.id}
                              variant="stat"
                              size="sm"
                              className="gap-1 rounded-lg bg-[#0c101a] px-2.5 py-2"
                            >
                              <Badge
                                variant="outline"
                                className={cn(
                                  "h-auto rounded px-1.5 py-0 text-[9px] font-bold",
                                  band.badgeClass
                                )}
                              >
                                {band.name}
                              </Badge>
                              <div className="text-[11px] font-semibold text-zinc-200 tabular-nums">
                                {band.lr}
                              </div>
                            </Card>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  ) : null}

                  <Item
                    variant="outline"
                    size="xs"
                    className="flex-nowrap items-start gap-2 rounded-xl border-zinc-800/80 bg-[#080b12] p-3 text-[11px] leading-relaxed text-zinc-400"
                  >
                    <Shield className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                    <span>
                      League matches track dedicated{" "}
                      <strong className="text-zinc-200">
                        LR &amp; Weekly Leaderboard LP
                      </strong>{" "}
                      — separate from your standard Bullet, Blitz, Rapid, and
                      Classical ratings.
                    </span>
                  </Item>

                  {isAuthenticated && onPlayMatch ? (
                    <Button
                      type="button"
                      variant="cyan"
                      size="lg"
                      onClick={onPlayMatch}
                      className="h-11 w-full rounded-xl text-xs cursor-pointer"
                    >
                      <Swords className="h-4 w-4" />
                      <span>
                        {remaining === 1
                          ? "Play Final Calibration Match"
                          : `Play Calibration Match (${remaining} left)`}
                      </span>
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  ) : !isAuthenticated && onSignIn ? (
                    <Button
                      type="button"
                      variant="cyan"
                      size="lg"
                      onClick={onSignIn}
                      className="h-11 w-full rounded-xl text-xs cursor-pointer"
                    >
                      <span>Sign In to Calibrate</span>
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  ) : null}
                </>
              );
            })()}
          </CardContent>
        </Card>
      )}
    </aside>
  );
};

export default LeagueStatusSidebar;
