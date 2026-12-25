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
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type {
  GoldLeagueSummary,
  LeagueDivisionTier,
  LeaguePlayerRow,
} from "@/data/goldLeagueData";
import type { LeagueCalibrationStatus } from "@/lib/leaguesApi";
import {
  formatWeeklyLeaderboardName,
  getLeagueTierTheme,
} from "./leagueTierTheme";

interface LeagueStatusSidebarProps {
  summary: GoldLeagueSummary | null;
  standings: LeaguePlayerRow[];
  currentTier?: LeagueDivisionTier | null;
  calibration?: LeagueCalibrationStatus | null;
  seasonLabel?: string;
  isAuthenticated: boolean;
  needsWeeklyMatchForLeaderboard?: boolean;
  currentUserAvatarUrl?: string;
  onViewFullStandings?: () => void;
  onPlayMatch?: () => void;
  onSignIn?: () => void;
}

const PLACEMENT_SEED_BANDS = [
  {
    name: "Bronze",
    lr: "< 950 LR",
    tone: "border-orange-500/30 bg-orange-500/10 text-orange-300",
  },
  {
    name: "Silver",
    lr: "950 – 1,099 LR",
    tone: "border-slate-400/30 bg-slate-500/10 text-slate-200",
  },
  {
    name: "Gold",
    lr: "1,100 – 1,249 LR",
    tone: "border-amber-500/35 bg-amber-500/10 text-amber-300",
  },
  {
    name: "Diamond",
    lr: "1,250+ LR",
    tone: "border-cyan-500/35 bg-cyan-500/10 text-cyan-300",
  },
] as const;

type PreviewEntry =
  | { kind: "row"; player: LeaguePlayerRow }
  | { kind: "ellipsis"; key: string }
  | { kind: "cutoff"; rank: number; lp: number; isGm: boolean };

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

/**
 * Right-hand "Your League Status" summary panel accompanying the 6-league overview.
 */
export const LeagueStatusSidebar: React.FC<LeagueStatusSidebarProps> = ({
  summary,
  standings,
  currentTier,
  calibration,
  seasonLabel,
  isAuthenticated,
  needsWeeklyMatchForLeaderboard = false,
  currentUserAvatarUrl,
  onViewFullStandings,
  onPlayMatch,
  onSignIn,
}) => {
  const isGrandmaster = summary?.tierId === "grandmaster";
  const previewEntries = useMemo(() => {
    if (!summary) return [];
    const promoRank = isGrandmaster ? 3 : summary.promotionCutoffRank;
    return buildStandingsPreview(
      standings,
      promoRank,
      summary.promotionCutoffLp,
      isGrandmaster
    );
  }, [isGrandmaster, standings, summary]);

  const activeTierId = summary?.tierId ?? currentTier?.id ?? "gold";
  const theme = getLeagueTierTheme(activeTierId);
  const TierIcon = theme.Icon;

  return (
    <aside className="space-y-3">
      {/* Top Status Pill */}
      <div className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-[#0c101a]/95 px-4 py-2.5 shadow-md">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
          <span className="text-xs font-bold text-white">Your League Status</span>
        </div>
        {seasonLabel ? (
          <span className="text-[11px] font-medium text-zinc-400">{seasonLabel}</span>
        ) : null}
      </div>

      {summary ? (
        <Card className="rounded-2xl border border-zinc-800/80 bg-[#0c101a]/95 py-0 ring-0 shadow-xl">
          <CardContent className="space-y-4 p-4">
            {/* Active League Banner */}
            <div
              className={cn(
                "flex items-center justify-between gap-3 rounded-xl border p-3.5",
                theme.statusHeaderClass
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                    theme.iconBoxClass
                  )}
                >
                  <TierIcon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-white">
                    {summary.leagueName}
                  </div>
                  <div className="truncate text-[11px] text-zinc-300/85">
                    {formatWeeklyLeaderboardName(summary.cohortName)}
                  </div>
                </div>
              </div>

              <div className="shrink-0 text-right tabular-nums">
                <div className="text-lg leading-none font-extrabold text-cyan-400">
                  #{summary.rank}
                </div>
                <div className="mt-1 text-[10px] font-medium text-zinc-400">
                  of {summary.totalPlayers}{" "}
                  {summary.totalPlayers === 1 ? "Player" : "Players"}
                </div>
              </div>
            </div>

            {/* 2x2 KPI Mini Cards */}
            {(() => {
              const totalGames = summary.wins + summary.losses + summary.draws;
              const winPct = totalGames > 0 ? (summary.wins / totalGames) * 100 : 0;
              const targetRank = isGrandmaster
                ? 3
                : Math.max(1, summary.promotionCutoffRank);
              const inTargetZone = summary.rank <= targetRank;
              const lpGap = summary.promotionCutoffLp - summary.lp;
              const lpDiff = summary.lp - summary.promotionCutoffLp;

              return (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-zinc-800/80 bg-[#080b12] p-3">
                      <div className="text-[10px] font-medium text-zinc-400">
                        League Points (LP)
                      </div>
                      <div className="mt-1 text-lg leading-tight font-extrabold text-white tabular-nums">
                        {summary.lp.toLocaleString("en-US")} LP
                      </div>
                      <div
                        className={cn(
                          "mt-0.5 text-[10px] font-semibold tabular-nums",
                          summary.lpToday >= 0 ? "text-emerald-400" : "text-rose-400"
                        )}
                      >
                        {summary.lpToday >= 0
                          ? `+${summary.lpToday} LP today`
                          : `${summary.lpToday} LP today`}
                      </div>
                    </div>

                    <div className="rounded-xl border border-zinc-800/80 bg-[#080b12] p-3">
                      <div className="text-[10px] font-medium text-zinc-400">
                        Match Record
                      </div>
                      <div className="mt-1 text-base leading-tight font-extrabold text-white tabular-nums">
                        {summary.wins}W • {summary.losses}L • {summary.draws}D
                      </div>
                      <div className="mt-0.5 text-[10px] font-medium text-zinc-400 tabular-nums">
                        {summary.weeklyMatches}{" "}
                        {summary.weeklyMatches === 1 ? "Game" : "Games"} Total
                      </div>
                    </div>

                    <div className="rounded-xl border border-zinc-800/80 bg-[#080b12] p-3">
                      <div className="text-[10px] font-medium text-zinc-400">
                        Win Rate
                      </div>
                      <div className="mt-1 text-lg leading-tight font-extrabold text-emerald-400 tabular-nums">
                        {winPct.toFixed(1)}%
                      </div>
                      <div className="mt-0.5 text-[10px] font-medium text-zinc-400 tabular-nums">
                        Streak: {summary.winStreak}{" "}
                        {summary.winStreak === 1 ? "Win" : "Wins"}
                      </div>
                    </div>

                    <div className="rounded-xl border border-zinc-800/80 bg-[#080b12] p-3">
                      <div className="text-[10px] font-medium text-zinc-400">
                        {inTargetZone
                          ? "Cutoff Cushion"
                          : `Points to Top ${targetRank}`}
                      </div>
                      <div className="mt-1 text-lg leading-tight font-extrabold text-cyan-400 tabular-nums">
                        {inTargetZone
                          ? `+${Math.max(0, summary.lp - summary.promotionCutoffLp)} LP`
                          : `${Math.max(0, lpGap)} LP`}
                      </div>
                      <div className="mt-0.5 text-[10px] font-medium text-zinc-400 tabular-nums">
                        Target: #{targetRank} ({summary.promotionCutoffLp} LP)
                      </div>
                    </div>
                  </div>

                  {/* Threshold Progress Bar */}
                  {(() => {
                    const hasDemotion =
                      summary.tierId !== "bronze" && summary.totalPlayers >= 4;
                    const youPercent =
                      summary.totalPlayers <= 1
                        ? 88
                        : Math.min(
                          95,
                          Math.max(
                            6,
                            Math.round(
                              95 -
                              ((summary.rank - 1) /
                                Math.max(1, summary.totalPlayers - 1)) *
                              89
                            )
                          )
                        );

                    return (
                      <div className="space-y-2 border-t border-zinc-800/80 pt-3">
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

                        <div
                          className="relative h-2 w-full rounded-full"
                          style={{
                            background: hasDemotion
                              ? "linear-gradient(90deg, #9a4f54 0%, #c81e2b 18%, #263142 28%, #1c3a44 65%, #10b981 80%, #34d399 100%)"
                              : "linear-gradient(90deg, #1e2433 0%, #1c3a44 55%, #10b981 80%, #34d399 100%)",
                          }}
                        >
                          <div
                            aria-hidden="true"
                            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#22d3ee] bg-white shadow-[0_0_10px_rgba(34,211,238,0.9)]"
                            style={{ left: `${youPercent}%` }}
                          />
                        </div>

                        <div className="flex items-center justify-between gap-1 text-[10px] font-medium tabular-nums">
                          <span className={hasDemotion ? "text-rose-400" : "text-zinc-400"}>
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

            {/* Compact Weekly Leaderboard Standings Preview */}
            <div className="space-y-2 border-t border-zinc-800/80 pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  {summary.leagueName} Standings
                </span>
                {onViewFullStandings ? (
                  <button
                    type="button"
                    onClick={onViewFullStandings}
                    className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 cursor-pointer"
                  >
                    View All {summary.totalPlayers}
                  </button>
                ) : null}
              </div>

              {previewEntries.length === 0 ? (
                <div className="rounded-xl border border-zinc-800/80 bg-[#080b12] px-3 py-4 text-center text-[11px] text-zinc-400">
                  Play a league match to enter this week&apos;s standings.
                </div>
              ) : (
                <div className="space-y-1.5">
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
                          <span className="h-px flex-1 border-t border-dashed border-emerald-500/45" />
                          <span className="shrink-0 tabular-nums">
                            {entry.isGm ? "CROWN" : "PROMOTION"} CUTOFF (#{entry.rank} •{" "}
                            {entry.lp} LP)
                          </span>
                          <span className="h-px flex-1 border-t border-dashed border-emerald-500/45" />
                        </div>
                      );
                    }

                    const { player } = entry;
                    const isYou = Boolean(player.isYou);
                    return (
                      <div
                        key={player.userId ?? player.rank}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs",
                          isYou
                            ? "border-cyan-400/45 bg-[#0c2633]/90 shadow-[0_0_16px_-6px_rgba(34,211,238,0.4)]"
                            : "border-zinc-800/70 bg-[#080b12]"
                        )}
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
                          <Avatar className="h-6 w-6 shrink-0">
                            {isYou && currentUserAvatarUrl ? (
                              <AvatarImage src={currentUserAvatarUrl} alt={player.name} />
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
                          <span
                            className={cn(
                              "truncate",
                              isYou ? "font-bold text-white" : "font-medium text-zinc-200"
                            )}
                          >
                            {player.name}
                          </span>
                          {isYou ? (
                            <Badge className="h-4 rounded bg-[#22d3ee] px-1.5 py-0 text-[9px] font-extrabold uppercase text-[#041820]">
                              YOU
                            </Badge>
                          ) : null}
                        </div>

                        <span
                          className={cn(
                            "shrink-0 font-bold tabular-nums",
                            isYou
                              ? "text-cyan-400"
                              : player.rank <= (isGrandmaster ? 3 : summary.promotionCutoffRank)
                                ? "text-emerald-400"
                                : "text-zinc-300"
                          )}
                        >
                          {player.lp.toLocaleString("en-US")} LP
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Primary CTA */}
            {onPlayMatch ? (
              <Button
                type="button"
                onClick={onPlayMatch}
                className="h-11 w-full rounded-xl bg-[#22d3ee] text-xs sm:text-sm font-bold text-[#041820] shadow-[0_0_24px_-4px_rgba(34,211,238,0.5)] hover:bg-[#38e0fa] cursor-pointer"
              >
                <Swords className="h-4 w-4 stroke-[2.2]" />
                <span>Play League Match (+LP)</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : needsWeeklyMatchForLeaderboard && currentTier ? (
        <Card className="rounded-2xl border border-cyan-500/35 bg-[#0c101a]/95 py-0 ring-0 shadow-xl">
          <CardContent className="space-y-4 p-5">
            <div
              className={cn(
                "flex items-center gap-3 rounded-xl border p-3.5",
                theme.statusHeaderClass
              )}
            >
              <div
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                  theme.iconBoxClass
                )}
              >
                <TierIcon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-white">
                  {currentTier.name}
                </div>
                <div className="text-[11px] text-cyan-300 font-medium">
                  Weekly Leaderboard Entry Ready
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800/80 bg-[#080b12] p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between text-zinc-400">
                <span>League Rating (LR)</span>
                <span className="font-bold text-white tabular-nums">
                  {(calibration?.leagueRating ?? 1000).toLocaleString("en-US")} LR
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                Your tier is preserved across weeks. Play 1 rated League match this week to join an active weekly leaderboard and start earning LP.
              </p>
            </div>

            {onPlayMatch ? (
              <Button
                type="button"
                onClick={onPlayMatch}
                className="h-11 w-full rounded-xl bg-[#22d3ee] text-xs font-bold text-[#041820] shadow-[0_0_24px_-4px_rgba(34,211,238,0.45)] hover:bg-[#38e0fa] cursor-pointer"
              >
                <Swords className="h-4 w-4" />
                <span>Enter Weekly Leaderboard</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <Card className="rounded-2xl border border-cyan-500/30 bg-[#0c101a]/95 py-0 ring-0 shadow-xl">
          <CardContent className="space-y-4 p-5">
            {(() => {
              const required = calibration?.placementGamesRequired ?? 5;
              const played = Math.min(
                required,
                Math.max(0, calibration?.placementGamesPlayed ?? 0)
              );
              const pct = Math.round((played / Math.max(1, required)) * 100);
              const remaining = Math.max(0, required - played);

              return (
                <>
                  <div className="flex items-start gap-3 rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/15 text-cyan-300">
                      <Compass className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                        League Calibration
                      </div>
                      <h2 className="mt-0.5 text-sm sm:text-base font-extrabold leading-snug text-white">
                        Play {required} rated games to calibrate your league
                      </h2>
                      <div className="mt-1 text-[11px] font-medium text-zinc-300 tabular-nums">
                        {played} / {required} Games Played •{" "}
                        {(calibration?.leagueRating ?? 1000).toLocaleString("en-US")} LR
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#080b12] p-3.5 text-xs">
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

                    <div className="grid grid-cols-5 gap-1.5 pt-1">
                      {Array.from({ length: required }, (_, idx) => {
                        const stepNum = idx + 1;
                        const isDone = stepNum <= played;
                        const isNext = stepNum === played + 1;
                        return (
                          <div
                            key={stepNum}
                            aria-label={`Game ${stepNum}: ${
                              isDone ? "Completed" : isNext ? "Up Next" : "Pending"
                            }`}
                            className={cn(
                              "flex flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-center transition",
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
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-[#080b12] p-3.5">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      <span>Initial Seed Brackets</span>
                      <span className="inline-flex items-center gap-1 font-medium normal-case text-amber-400">
                        <Trophy className="h-3 w-3" />
                        <span>Starts at 1,000 LR</span>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {PLACEMENT_SEED_BANDS.map((band) => (
                        <div
                          key={band.name}
                          className="rounded-lg border border-zinc-800/80 bg-[#0c101a] px-2.5 py-2"
                        >
                          <Badge
                            variant="outline"
                            className={cn(
                              "rounded px-1.5 py-0 text-[9px] font-bold",
                              band.tone
                            )}
                          >
                            {band.name}
                          </Badge>
                          <div className="mt-1 text-[11px] font-semibold text-zinc-200 tabular-nums">
                            {band.lr}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-start gap-2 rounded-xl border border-zinc-800/80 bg-[#080b12] p-3 text-[11px] text-zinc-400 leading-relaxed">
                    <Shield className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                    <span>
                      League matches track dedicated{" "}
                      <strong className="text-zinc-200">
                        LR &amp; Weekly Leaderboard LP
                      </strong>{" "}
                      — separate from your standard Bullet, Blitz, Rapid, and Classical
                      ratings.
                    </span>
                  </div>

                  {isAuthenticated && onPlayMatch ? (
                    <Button
                      type="button"
                      onClick={onPlayMatch}
                      className="h-11 w-full rounded-xl bg-[#22d3ee] text-xs font-bold text-[#041820] shadow-[0_0_24px_-4px_rgba(34,211,238,0.45)] hover:bg-[#38e0fa] cursor-pointer"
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
                      onClick={onSignIn}
                      className="h-11 w-full rounded-xl bg-[#22d3ee] text-xs font-bold text-[#041820] hover:bg-[#38e0fa] cursor-pointer"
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
