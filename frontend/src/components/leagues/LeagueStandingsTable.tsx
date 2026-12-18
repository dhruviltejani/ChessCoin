import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, BarChart2, ChevronDown, ChevronUp } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { LeaguePlayerRow, RankTrend, StandingStatus } from "@/data/goldLeagueData";

interface LeagueStandingsTableProps {
  players: LeaguePlayerRow[];
  cohortName?: string;
  currentUserAvatarUrl?: string;
}

type StandingsEntry =
  | { kind: "player"; player: LeaguePlayerRow }
  | {
      kind: "collapsed";
      id: "top-gap" | "mid-gap";
      label: string;
      expanded: boolean;
    }
  | {
      kind: "threshold";
      variant: "promotion" | "relegation";
    };

const PAGE_SIZE = 20;
const TOTAL_PAGES = 5;

function renderTrendIndicator(trend: RankTrend) {
  if (trend === "up") {
    return (
      <span
        aria-label="Rank up"
        className="inline-block text-[8px] leading-none text-emerald-400"
      >
        ▲
      </span>
    );
  }
  if (trend === "down") {
    return (
      <span
        aria-label="Rank down"
        className="inline-block text-[8px] leading-none text-rose-400"
      >
        ▼
      </span>
    );
  }
  return (
    <span aria-label="Rank unchanged" className="inline-block text-[10px] text-zinc-500">
      –
    </span>
  );
}

function getStatusBadgeClass(status: StandingStatus): string {
  switch (status) {
    case "Promoting":
      return "border-emerald-300/60 bg-emerald-400 text-[#052016] font-bold shadow-sm shadow-emerald-500/25";
    case "Promote":
      return "border-emerald-500/25 bg-emerald-500/10 text-emerald-400 font-semibold";
    case "Safe (Gold)":
      return "border-cyan-500/25 bg-cyan-500/10 text-cyan-300 font-semibold";
    case "Relegation":
      return "border-rose-500/25 bg-rose-500/10 text-rose-300 font-semibold";
  }
}

function getAvatarFallbackClass(player: LeaguePlayerRow): string {
  if (player.isYou || player.avatarTone === "cyan") {
    return "bg-[#1ea5be] text-[#051820] font-bold";
  }
  if (player.avatarTone === "relegation") {
    return "bg-rose-950/80 text-rose-300 font-semibold";
  }
  if (player.rank === 1) {
    return "bg-transparent text-amber-400 font-bold";
  }
  return "bg-[#171d2c] text-zinc-300 font-semibold";
}

/**
 * Cohort A League Standings table built with shadcn Table, Avatar, Badge, Card, and Pagination.
 */
export const LeagueStandingsTable: React.FC<LeagueStandingsTableProps> = ({
  players,
  cohortName = "Cohort A",
  currentUserAvatarUrl,
}) => {
  const [page, setPage] = useState(1);
  const [expandTopGap, setExpandTopGap] = useState(false);
  const [expandMidGap, setExpandMidGap] = useState(false);

  const playerByRank = useMemo(() => {
    const map = new Map<number, LeaguePlayerRow>();
    players.forEach((p) => map.set(p.rank, p));
    return map;
  }, [players]);

  const entries = useMemo<StandingsEntry[]>(() => {
    if (page === 1) {
      const list: StandingsEntry[] = [];
      for (let r = 1; r <= 4; r += 1) {
        const p = playerByRank.get(r);
        if (p) list.push({ kind: "player", player: p });
      }

      if (expandTopGap) {
        for (let r = 5; r <= 16; r += 1) {
          const p = playerByRank.get(r);
          if (p) list.push({ kind: "player", player: p });
        }
        list.push({
          kind: "collapsed",
          id: "top-gap",
          label: "collapse ranks 5 through 16",
          expanded: true,
        });
      } else {
        list.push({
          kind: "collapsed",
          id: "top-gap",
          label: "ranks 5 through 16 collapsed",
          expanded: false,
        });
      }

      for (let r = 17; r <= 19; r += 1) {
        const p = playerByRank.get(r);
        if (p) list.push({ kind: "player", player: p });
      }

      list.push({ kind: "threshold", variant: "promotion" });

      for (let r = 26; r <= 27; r += 1) {
        const p = playerByRank.get(r);
        if (p) list.push({ kind: "player", player: p });
      }

      if (expandMidGap) {
        for (let r = 28; r <= 74; r += 1) {
          const p = playerByRank.get(r);
          if (p) list.push({ kind: "player", player: p });
        }
        list.push({
          kind: "collapsed",
          id: "mid-gap",
          label: "collapse ranks 28 through 74",
          expanded: true,
        });
      } else {
        list.push({
          kind: "collapsed",
          id: "mid-gap",
          label: "ranks 28 through 74 collapsed",
          expanded: false,
        });
      }

      list.push({ kind: "threshold", variant: "relegation" });

      for (let r = 76; r <= 77; r += 1) {
        const p = playerByRank.get(r);
        if (p) list.push({ kind: "player", player: p });
      }

      return list;
    }

    const startRank = (page - 1) * PAGE_SIZE + 1;
    const endRank = Math.min(players.length, page * PAGE_SIZE);
    const list: StandingsEntry[] = [];
    for (let r = startRank; r <= endRank; r += 1) {
      const p = playerByRank.get(r);
      if (p) list.push({ kind: "player", player: p });
      if (r === 25) {
        list.push({ kind: "threshold", variant: "promotion" });
      }
      if (r === 75) {
        list.push({ kind: "threshold", variant: "relegation" });
      }
    }
    return list;
  }, [expandMidGap, expandTopGap, page, playerByRank, players.length]);

  const rangeStart = (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(players.length, page * PAGE_SIZE);

  const handleToggleCollapse = (id: "top-gap" | "mid-gap") => {
    if (id === "top-gap") {
      setExpandTopGap((prev) => !prev);
    } else {
      setExpandMidGap((prev) => !prev);
    }
  };

  return (
    <section className="w-full lg:w-[calc((200%-1rem)/3)] xl:w-[calc((200%-1.25rem)/3)] space-y-3.5">
      <div className="flex items-center gap-2">
        <BarChart2 className="h-4 w-4 text-cyan-400" />
        <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
          League Standings
        </h2>
      </div>

      <Card className="overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#0c101a]/95 py-0 gap-0 ring-0 shadow-xl">
        <Table>
          <TableHeader>
            <TableRow className="border-zinc-800/80 bg-[#0e131f] hover:bg-[#0e131f]">
              <TableHead className="h-10 pl-5 pr-2 xl:pl-6 xl:pr-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                RANK
              </TableHead>
              <TableHead className="h-10 px-2.5 xl:px-4 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                PLAYER
              </TableHead>
              <TableHead className="h-10 px-3 xl:px-4 text-right text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                RATING
              </TableHead>
              <TableHead className="h-10 px-3 xl:px-4 text-center text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                W-L-D
              </TableHead>
              <TableHead className="h-10 px-3 xl:px-4 text-right text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                LEAGUE POINTS
              </TableHead>
              <TableHead className="h-10 pl-3 pr-5 xl:pl-4 xl:pr-6 text-right text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                STATUS
              </TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {entries.map((entry) => {
              if (entry.kind === "collapsed") {
                return (
                  <TableRow
                    key={entry.id}
                    className="border-zinc-800/60 bg-[#0a0e17]/80 hover:bg-zinc-900/60"
                  >
                    <TableCell colSpan={6} className="p-0 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleCollapse(entry.id)}
                        className="flex w-full items-center justify-center gap-2 py-2.5 text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-300 cursor-pointer"
                      >
                        <span>••• {entry.label} •••</span>
                        {entry.expanded ? (
                          <ChevronUp className="h-3.5 w-3.5 text-zinc-400" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
                        )}
                      </button>
                    </TableCell>
                  </TableRow>
                );
              }

              if (entry.kind === "threshold") {
                const isPromotion = entry.variant === "promotion";
                return (
                  <TableRow
                    key={`threshold-${entry.variant}`}
                    className={cn(
                      "border-y hover:bg-transparent",
                      isPromotion
                        ? "border-emerald-500/30 bg-emerald-950/35 hover:bg-emerald-950/35"
                        : "border-rose-500/30 bg-rose-950/35 hover:bg-rose-950/35"
                    )}
                  >
                    <TableCell colSpan={6} className="px-4 py-2.5 sm:px-5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wide">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5",
                            isPromotion ? "text-emerald-400" : "text-rose-400"
                          )}
                        >
                          {isPromotion ? (
                            <ArrowUp className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {isPromotion
                              ? "PROMOTION CUTOFF THRESHOLD — ADVANCE TO DIAMOND LEAGUE"
                              : "RELEGATION DANGER THRESHOLD — RELEGATE TO SILVER LEAGUE"}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "tabular-nums",
                            isPromotion ? "text-emerald-400" : "text-rose-400"
                          )}
                        >
                          {isPromotion
                            ? "RANK #25 CUTOFF • 790 LP REQUIRED"
                            : "RANK #75 CUTOFF • BELOW 500 LP"}
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              }

              const { player } = entry;
              const isYou = Boolean(player.isYou);
              const isRelegation = player.status === "Relegation";
              const formattedDelta =
                player.dailyDelta >= 0
                  ? `+${player.dailyDelta} LP${
                      player.dailyDeltaSuffix ? ` ${player.dailyDeltaSuffix}` : ""
                    }`
                  : `${player.dailyDelta} LP`;

              return (
                <TableRow
                  key={player.rank}
                  className={cn(
                    "border-zinc-800/60 transition-colors",
                    isYou
                      ? "border-y border-y-cyan-500/35 bg-[#0c2633]/85 shadow-[inset_3px_0_0_0_#22d3ee] hover:bg-[#0e2d3c]/90"
                      : "hover:bg-zinc-800/30"
                  )}
                >
                  {/* RANK */}
                  <TableCell className="py-3 pl-5 pr-2 xl:pl-6 xl:pr-3">
                    <div className="flex items-center gap-1.5 tabular-nums">
                      <span
                        className={cn(
                          "font-bold",
                          isYou
                            ? "text-base text-cyan-400"
                            : player.rank === 1
                              ? "text-xs sm:text-sm text-amber-400"
                              : isRelegation
                                ? "text-xs sm:text-sm text-rose-400/90"
                                : "text-xs sm:text-sm text-zinc-200"
                        )}
                      >
                        #{player.rank}
                      </span>
                      {renderTrendIndicator(player.trend)}
                    </div>
                  </TableCell>

                  {/* PLAYER */}
                  <TableCell className="py-3 px-2.5 xl:px-4">
                    <div className="flex items-center gap-3">
                      <Avatar
                        size={isYou ? "lg" : "default"}
                        className={cn(
                          "after:border-zinc-700/60",
                          player.rank === 1 && "after:border-transparent",
                          isYou && "after:border-cyan-300/60"
                        )}
                      >
                        {isYou && currentUserAvatarUrl ? (
                          <AvatarImage src={currentUserAvatarUrl} alt={player.name} />
                        ) : null}
                        <AvatarFallback className={getAvatarFallbackClass(player)}>
                          {player.initials}
                        </AvatarFallback>
                      </Avatar>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "truncate text-xs sm:text-sm",
                              isYou ? "font-bold text-white" : "font-semibold text-zinc-100"
                            )}
                          >
                            {player.name}
                          </span>
                          {player.titleBadge ? (
                            <Badge
                              variant="outline"
                              className={cn(
                                "h-4 rounded px-1.5 py-0 text-[9px] font-bold uppercase tracking-wider",
                                player.titleBadge === "NM"
                                  ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                                  : "border-cyan-500/35 bg-cyan-500/15 text-cyan-300"
                              )}
                            >
                              {player.titleBadge}
                            </Badge>
                          ) : null}
                          {isYou ? (
                            <Badge className="h-4 rounded bg-[#22d3ee] px-1.5 py-0 text-[9px] font-extrabold uppercase tracking-wider text-[#041820]">
                              YOU
                            </Badge>
                          ) : null}
                        </div>

                        {player.subtitle ? (
                          <div
                            className={cn(
                              "mt-0.5 text-[11px]",
                              isYou ? "font-medium text-cyan-400" : "text-zinc-400"
                            )}
                          >
                            {player.subtitle}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>

                  {/* RATING */}
                  <TableCell className="py-3 px-3 xl:px-4 text-right text-xs sm:text-sm font-medium text-zinc-200 tabular-nums">
                    {player.rating.toLocaleString("en-US")}
                  </TableCell>

                  {/* W-L-D */}
                  <TableCell className="py-3 px-3 xl:px-4 text-center text-xs sm:text-sm text-zinc-300 tabular-nums">
                    {player.wins}-{player.losses}-{player.draws}
                  </TableCell>

                  {/* LEAGUE POINTS */}
                  <TableCell className="py-3 px-3 xl:px-4 text-right tabular-nums">
                    <div
                      className={cn(
                        "leading-tight",
                        isYou
                          ? "text-base font-extrabold text-cyan-400"
                          : isRelegation
                            ? "text-xs sm:text-sm font-bold text-rose-400"
                            : "text-xs sm:text-sm font-bold text-white"
                      )}
                    >
                      {player.lp.toLocaleString("en-US")} LP
                    </div>
                    <div
                      className={cn(
                        "mt-0.5 text-[11px] font-medium",
                        player.dailyDelta >= 0 ? "text-emerald-400" : "text-rose-400"
                      )}
                    >
                      {formattedDelta}
                    </div>
                  </TableCell>

                  {/* STATUS */}
                  <TableCell className="py-3 pl-3 pr-5 xl:pl-4 xl:pr-6 text-right">
                    <Badge
                      variant="outline"
                      className={cn(
                        "h-auto rounded-full px-2.5 py-0.5 text-[11px]",
                        getStatusBadgeClass(player.status)
                      )}
                    >
                      {player.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>

        {/* Table Footer & Pagination */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-zinc-800/80 bg-[#0a0e17] px-5 py-3 sm:flex-row">
          <p className="text-xs text-zinc-400 tabular-nums">
            Showing {rangeStart} – {rangeEnd} of {players.length} players in {cohortName}
          </p>

          <Pagination className="mx-0 w-auto justify-end">
            <PaginationContent className="gap-1.5">
              <PaginationItem>
                <PaginationPrevious
                  disabled={page === 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 rounded-lg border-zinc-800 bg-[#141926] text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-40 cursor-pointer"
                />
              </PaginationItem>

              {Array.from({ length: TOTAL_PAGES }, (_, idx) => idx + 1).map((num) => {
                const active = page === num;
                return (
                  <PaginationItem key={num}>
                    <PaginationLink
                      isActive={active}
                      onClick={() => setPage(num)}
                      className={cn(
                        "h-8 w-8 rounded-lg text-xs cursor-pointer",
                        active
                          ? "border-cyan-400 bg-[#22d3ee] font-bold text-[#041820] hover:bg-[#38e0fa] hover:text-[#041820]"
                          : "border-zinc-800 bg-[#141926] text-zinc-300 hover:bg-zinc-800 hover:text-white"
                      )}
                    >
                      {num}
                    </PaginationLink>
                  </PaginationItem>
                );
              })}

              <PaginationItem>
                <PaginationNext
                  disabled={page === TOTAL_PAGES}
                  onClick={() => setPage((p) => Math.min(TOTAL_PAGES, p + 1))}
                  className="h-8 rounded-lg border-zinc-800 bg-[#141926] text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-40 cursor-pointer"
                />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        </div>
      </Card>
    </section>
  );
};

export default LeagueStandingsTable;
