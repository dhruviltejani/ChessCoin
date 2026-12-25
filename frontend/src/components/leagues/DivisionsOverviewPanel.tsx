import React from "react";
import {
  CheckCircle2,
  ChevronRight,
  SlidersHorizontal,
  Star,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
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
  summary?: GoldLeagueSummary | null;
  onSelectTier?: (tierId: LeagueTierId) => void;
}

/**
 * 6-tier stacked Leagues overview and League List table composed with shadcn Card, Item, and Table.
 */
export const DivisionsOverviewPanel: React.FC<DivisionsOverviewPanelProps> = ({
  divisions,
  summary = null,
  onSelectTier,
}) => {
  return (
    <div className="space-y-6">
      {/* All 6 Leagues Stacked Vertically (Grandmaster -> Bronze) */}
      <ItemGroup className="gap-3.5">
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
            <Item
              key={tier.id}
              role="listitem"
              variant="league"
              size="lg"
              onClick={() => onSelectTier?.(tier.id)}
              className={cn(
                "flex-col items-start transition-all sm:flex-row sm:flex-nowrap sm:items-center sm:justify-between",
                onSelectTier && "cursor-pointer",
                isCurrent
                  ? cn("p-5 sm:p-6", theme.currentCardClass)
                  : "hover:border-zinc-700/90 hover:bg-[#111726]"
              )}
            >
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <ItemMedia
                  variant="tile"
                  className={cn(
                    "transition-transform group-hover/item:scale-[1.03]",
                    isCurrent ? "size-14 rounded-2xl" : "size-12 rounded-xl",
                    theme.iconBoxClass
                  )}
                >
                  <TierIcon className={isCurrent ? "h-7 w-7" : "h-5 w-5"} />
                </ItemMedia>

                <ItemContent className="min-w-0 gap-1">
                  {isCurrent && (
                    <Badge
                      variant="outline"
                      className={cn(
                        "mb-0.5 h-auto px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider",
                        theme.currentPillClass
                      )}
                    >
                      <Star className="h-3 w-3 fill-current" />
                      <span>YOUR CURRENT LEAGUE</span>
                    </Badge>
                  )}

                  <ItemTitle
                    className={cn(
                      "w-full truncate font-extrabold tracking-tight text-white",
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
                  </ItemTitle>

                  <ItemDescription className="line-clamp-none flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <TrendingUp
                      className={cn("h-3.5 w-3.5 shrink-0", theme.accentTextClass)}
                    />
                    {activeSummary ? (
                      <>
                        <span
                          className={cn(
                            "font-bold tabular-nums",
                            theme.accentTextClass
                          )}
                        >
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
                        <span className={cn("font-semibold", theme.accentTextClass)}>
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
                  </ItemDescription>
                </ItemContent>
              </div>

              {onSelectTier ? (
                <ItemActions className="w-full shrink-0 justify-end sm:w-auto">
                  <Button
                    type="button"
                    variant={isCurrent ? "cyan" : "leagueOutline"}
                    size={isCurrent ? "lg" : "sm"}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectTier(tier.id);
                    }}
                    className={cn(
                      "cursor-pointer",
                      isCurrent
                        ? "h-11 sm:h-12 rounded-xl px-5 text-xs sm:text-sm"
                        : "h-9 rounded-lg px-3.5 text-xs"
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
                </ItemActions>
              ) : null}
            </Item>
          );
        })}
      </ItemGroup>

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

        <Card variant="league" className="gap-0 bg-[#0c101a]/95 py-0 shadow-xl">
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
                    data-state={isCurrent ? "selected" : undefined}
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

                    <TableCell
                      className={cn(
                        "py-3.5 px-3 text-xs sm:text-sm font-medium tabular-nums",
                        isCurrent ? theme.accentTextClass : "text-zinc-200"
                      )}
                    >
                      {tier.lrBracket}
                    </TableCell>

                    <TableCell className="hidden py-3.5 px-3 text-xs text-zinc-400 sm:table-cell">
                      {weeklyLpGoal}
                    </TableCell>

                    <TableCell className="py-3.5 pl-3 pr-5 text-right">
                      <Badge
                        variant="outline"
                        className={cn(
                          "h-auto px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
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
