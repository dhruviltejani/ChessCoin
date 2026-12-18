import React from "react";
import { ArrowRight, Shield } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { LeagueDivisionTier } from "@/data/goldLeagueData";

interface DivisionsOverviewPanelProps {
  divisions: LeagueDivisionTier[];
  onSelectGoldLeague: () => void;
}

const ACCENT_MAP: Record<LeagueDivisionTier["accentColor"], string> = {
  zinc: "border-zinc-700/70 bg-zinc-500/10 text-zinc-300",
  slate: "border-slate-500/30 bg-slate-500/10 text-slate-300",
  amber: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  cyan: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
  violet: "border-violet-500/30 bg-violet-500/10 text-violet-300",
};

/**
 * Divisions Ladder panel opened when the user clicks "Leagues & Divisions" in the breadcrumb.
 */
export const DivisionsOverviewPanel: React.FC<DivisionsOverviewPanelProps> = ({
  divisions,
  onSelectGoldLeague,
}) => {
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Leagues &amp; Divisions
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-zinc-400">
            Weekly Sunday LP cutoffs promote top performers and recalibrate competitive
            cohorts across five tiers.
          </p>
        </div>

        <Button
          type="button"
          onClick={onSelectGoldLeague}
          className="h-10 shrink-0 rounded-xl bg-[#22d3ee] px-4 text-xs font-bold text-[#041820] hover:bg-[#38e0fa] cursor-pointer"
        >
          <span>Return to Gold League</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {divisions.map((tier) => (
          <Card
            key={tier.id}
            className={cn(
              "rounded-2xl border bg-[#0c101a]/95 py-5 ring-0 shadow-lg transition-colors",
              tier.isCurrent
                ? "border-amber-500/40 bg-[#121622]"
                : "border-zinc-800/80 hover:border-zinc-700"
            )}
          >
            <CardHeader className="px-5">
              <CardTitle className="flex items-center gap-2 text-base font-bold text-white">
                <Shield
                  className={cn(
                    "h-4 w-4",
                    tier.isCurrent ? "text-amber-400" : "text-zinc-400"
                  )}
                />
                <span>{tier.name}</span>
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                {tier.eloBracket} • {tier.cohortSize} players / cohort
              </CardDescription>
              <CardAction>
                <Badge
                  variant="outline"
                  className={cn("text-[10px] font-bold", ACCENT_MAP[tier.accentColor])}
                >
                  {tier.isCurrent ? "Current Division" : tier.lpRange}
                </Badge>
              </CardAction>
            </CardHeader>

            <CardContent className="space-y-2.5 px-5 text-xs">
              <div className="flex items-center justify-between text-zinc-400">
                <span>LP Bracket</span>
                <span className="font-semibold text-zinc-100">{tier.lpRange}</span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span>Promotion</span>
                <span className="font-medium text-emerald-400">{tier.promotionRule}</span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span>Relegation</span>
                <span className="font-medium text-rose-400">{tier.relegationRule}</span>
              </div>

              {tier.isCurrent ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={onSelectGoldLeague}
                  className="mt-2 w-full rounded-xl bg-[#22d3ee] text-xs font-bold text-[#041820] hover:bg-[#38e0fa] cursor-pointer"
                >
                  <span>View Gold League Standings</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
};

export default DivisionsOverviewPanel;
