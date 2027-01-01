import React from "react";
import { Award, BadgeCheck, Crown, Medal } from "lucide-react";
import { getChessPiece } from "@/components/chessPieces";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type {
  LeaderboardCategory,
  LeaderboardEntryDto,
} from "@/lib/leaderboardApi";
import { cn } from "@/lib/utils";
import {
  getLeaderboardCategoryConfig,
  getTierPillClass,
} from "./leaderboardMeta";

interface LeaderboardPodiumProps {
  entries: LeaderboardEntryDto[];
  category: LeaderboardCategory;
  onSelectPlayer: (handle: string) => void;
}

interface PodiumVisualTheme {
  tierLabel: string;
  cardClass: string;
  rankPillClass: string;
  badgeClass: string;
  iconBoxClass: string;
  avatarWrapClass: string;
  scoreClass: string;
  desktopOrderClass: string;
  mobileOrderClass: string;
  elevated: boolean;
  Icon: React.ComponentType<{ className?: string }>;
}

function getPodiumTheme(rank: number): PodiumVisualTheme {
  if (rank === 1) {
    return {
      tierLabel: "APEX LEADER",
      cardClass:
        "border-amber-400/55 bg-gradient-to-b from-[#1e1a12] via-[#13141c] to-[#0c101a] shadow-[0_0_40px_-14px_rgba(251,191,36,0.45)]",
      rankPillClass: "bg-[#f5b041] text-[#1c1304]",
      badgeClass: "border-amber-400/40 bg-amber-500/15 text-amber-300",
      iconBoxClass:
        "border-amber-400/35 bg-amber-500/15 text-amber-300 shadow-[0_0_18px_-4px_rgba(251,191,36,0.45)]",
      avatarWrapClass:
        "border-amber-400/60 bg-gradient-to-b from-amber-500/20 to-zinc-900/90 shadow-[0_0_24px_-6px_rgba(251,191,36,0.5)]",
      scoreClass: "text-amber-300",
      desktopOrderClass: "md:order-2",
      mobileOrderClass: "order-1",
      elevated: true,
      Icon: Crown,
    };
  }
  if (rank === 2) {
    return {
      tierLabel: "SILVER TIER",
      cardClass:
        "border-zinc-700/80 bg-gradient-to-b from-[#141925] to-[#0c101a] shadow-lg",
      rankPillClass: "bg-slate-200/90 text-slate-950",
      badgeClass: "border-slate-400/30 bg-slate-500/15 text-slate-200",
      iconBoxClass: "border-slate-400/25 bg-slate-500/10 text-slate-300",
      avatarWrapClass: "border-cyan-400/35 bg-[#121926]",
      scoreClass: "text-cyan-400",
      desktopOrderClass: "md:order-1",
      mobileOrderClass: "order-2",
      elevated: false,
      Icon: Award,
    };
  }
  return {
    tierLabel: "BRONZE TIER",
    cardClass:
      "border-zinc-800/80 bg-gradient-to-b from-[#141822] to-[#0c101a] shadow-lg",
    rankPillClass: "bg-zinc-600 text-zinc-100",
    badgeClass: "border-orange-400/25 bg-orange-500/10 text-orange-300",
    iconBoxClass: "border-zinc-700/70 bg-zinc-800/70 text-zinc-300",
    avatarWrapClass: "border-zinc-700/70 bg-[#121824]",
    scoreClass: "text-cyan-400",
    desktopOrderClass: "md:order-3",
    mobileOrderClass: "order-3",
    elevated: false,
    Icon: Medal,
  };
}

export const LeaderboardPodium: React.FC<LeaderboardPodiumProps> = ({
  entries,
  category,
  onSelectPlayer,
}) => {
  if (entries.length === 0) return null;

  const categoryCfg = getLeaderboardCategoryConfig(category);
  const topThree = entries.slice(0, 3);

  return (
    <section
      aria-label="Top ranked players podium"
      className="grid grid-cols-1 gap-4 md:grid-cols-3 md:items-end"
    >
      {topThree.map((player) => {
        const theme = getPodiumTheme(player.rank);
        const TierIcon = theme.Icon;
        const piece = getChessPiece(player.avatarPiece);
        const PieceIcon = piece.icon;
        const isLeagueMode = category === "league_points";

        const thirdMetricLabel = isLeagueMode ? "LEAGUE ELO" : "MATCHES";
        const thirdMetricValue = isLeagueMode
          ? `${player.rating.toLocaleString("en-US")} LR`
          : player.gamesCount.toLocaleString("en-US");

        return (
          <Card
            key={player.userId}
            variant="league"
            className={cn(
              "relative transition-all duration-200 hover:-translate-y-0.5",
              theme.cardClass,
              theme.mobileOrderClass,
              theme.desktopOrderClass,
              theme.elevated ? "md:min-h-[296px]" : "md:min-h-[268px]"
            )}
          >
            <CardContent className="flex h-full flex-col justify-between gap-4 p-4 sm:p-5">
              {/* Top Podium Meta Row */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      "inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-xs font-extrabold tabular-nums",
                      theme.rankPillClass
                    )}
                  >
                    {player.rank}
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "h-6 rounded-full px-2.5 text-[10px] font-bold uppercase tracking-wider",
                      theme.badgeClass
                    )}
                  >
                    {player.tierBadge
                      ? player.rank === 1
                        ? `${player.tierBadge} APEX`
                        : player.tierBadge
                      : theme.tierLabel}
                  </Badge>
                </div>

                <div
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border",
                    theme.iconBoxClass
                  )}
                >
                  <TierIcon className="h-4 w-4" />
                </div>
              </div>

              {/* Player Avatar & Identity */}
              <button
                type="button"
                onClick={() => onSelectPlayer(player.handle)}
                className="group flex flex-col items-center text-center focus:outline-none cursor-pointer"
              >
                <div
                  className={cn(
                    "mb-3 flex items-center justify-center rounded-2xl border p-1 transition-transform duration-200 group-hover:scale-105",
                    theme.elevated ? "h-20 w-20" : "h-16 w-16",
                    theme.avatarWrapClass
                  )}
                >
                  <Avatar className="h-full w-full rounded-xl after:hidden">
                    <AvatarFallback
                      className={cn(
                        "rounded-xl bg-transparent",
                        player.rank === 1 ? "text-amber-300" : "text-cyan-300"
                      )}
                    >
                      <PieceIcon
                        className={cn(
                          theme.elevated ? "h-10 w-10" : "h-8 w-8"
                        )}
                      />
                    </AvatarFallback>
                  </Avatar>
                </div>

                <div className="flex max-w-full items-center justify-center gap-1.5">
                  {player.tierBadge ? (
                    <Badge
                      variant="outline"
                      className={cn(
                        "h-4.5 rounded px-1.5 text-[9px] font-extrabold uppercase tracking-wider",
                        getTierPillClass(player.tierId)
                      )}
                    >
                      {player.tierBadge}
                    </Badge>
                  ) : null}
                  <span
                    className={cn(
                      "truncate font-extrabold tracking-tight text-white transition-colors group-hover:text-cyan-300",
                      theme.elevated ? "text-lg sm:text-xl" : "text-base sm:text-lg"
                    )}
                  >
                    {player.displayName}
                  </span>
                  <BadgeCheck
                    className={cn(
                      "h-4 w-4 shrink-0",
                      player.rank === 1 ? "text-amber-400" : "text-cyan-400"
                    )}
                  />
                </div>

                <span className="mt-0.5 truncate text-xs text-zinc-400">
                  @{player.handle}
                  {player.isYou ? " • You" : ""}
                </span>
              </button>

              {/* 3-Metric Stat Strip (No Earnings / Payout) */}
              <Card
                variant="stat"
                size="sm"
                className="border-zinc-800/80 bg-[#080b12]/90 py-2.5"
              >
                <CardContent className="grid grid-cols-3 divide-x divide-zinc-800/80 px-2 text-center">
                  <div className="px-1">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                      {categoryCfg.shortLabel}
                    </div>
                    <div
                      className={cn(
                        "mt-0.5 text-base sm:text-lg font-extrabold tabular-nums",
                        theme.scoreClass
                      )}
                    >
                      {player.score.toLocaleString("en-US")}
                    </div>
                  </div>

                  <div className="px-1">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                      WIN RATE
                    </div>
                    <div className="mt-0.5 text-base sm:text-lg font-extrabold text-emerald-400 tabular-nums">
                      {player.winRate.toFixed(1)}%
                    </div>
                  </div>

                  <div className="px-1">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                      {thirdMetricLabel}
                    </div>
                    <div className="mt-0.5 text-base sm:text-lg font-extrabold text-zinc-200 tabular-nums">
                      {thirdMetricValue}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
};

export default LeaderboardPodium;
