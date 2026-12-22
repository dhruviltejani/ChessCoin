import React from "react";
import { ArrowRight, Crown, Shield, Users } from "lucide-react";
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
import type { LeagueAccentColor, LeagueTierId } from "@/lib/leaguesApi";

interface DivisionsOverviewPanelProps {
  divisions: LeagueDivisionTier[];
  calibrated: boolean;
  placementGamesPlayed?: number;
  placementGamesRequired?: number;
  onSelectTier?: (tierId: LeagueTierId) => void;
  onReturnToMyLeague?: () => void;
}

const ACCENT_MAP: Record<LeagueAccentColor, string> = {
  amber: "border-amber-600/40 bg-amber-600/15 text-amber-300",
  slate: "border-slate-400/35 bg-slate-500/15 text-slate-200",
  gold: "border-yellow-500/45 bg-yellow-500/15 text-yellow-300",
  cyan: "border-cyan-500/35 bg-cyan-500/10 text-cyan-300",
  violet: "border-violet-500/35 bg-violet-500/15 text-violet-300",
  emerald: "border-emerald-400/45 bg-emerald-500/15 text-emerald-300",
};

const ICON_COLOR_MAP: Record<LeagueAccentColor, string> = {
  amber: "text-amber-400",
  slate: "text-slate-300",
  gold: "text-yellow-400",
  cyan: "text-cyan-400",
  violet: "text-violet-400",
  emerald: "text-emerald-400",
};

/**
 * Complete 6-tier Divisions Ladder panel (Bronze, Silver, Gold, Diamond, Master, Grandmaster).
 */
export const DivisionsOverviewPanel: React.FC<DivisionsOverviewPanelProps> = ({
  divisions,
  calibrated,
  placementGamesPlayed = 0,
  placementGamesRequired = 5,
  onSelectTier,
  onReturnToMyLeague,
}) => {
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
            Leagues &amp; Divisions (All 6 Tiers)
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-zinc-400">
            {calibrated
              ? "Weekly Sunday UTC cutoffs promote top performers and recalibrate cohorts across Bronze through Grandmaster."
              : `Complete ${placementGamesRequired} rated games (${placementGamesPlayed}/${placementGamesRequired} played) to calibrate into Bronze, Silver, Gold, or Diamond, then climb weekly to Master & Grandmaster.`}
          </p>
        </div>

        {calibrated && onReturnToMyLeague ? (
          <Button
            type="button"
            onClick={onReturnToMyLeague}
            className="h-10 shrink-0 rounded-xl bg-[#22d3ee] px-4 text-xs font-bold text-[#041820] hover:bg-[#38e0fa] cursor-pointer"
          >
            <span>Return to My League</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {divisions.map((tier) => (
          <Card
            key={tier.id}
            className={cn(
              "rounded-2xl border bg-[#0c101a]/95 py-5 ring-0 shadow-lg transition-colors",
              tier.isCurrent
                ? "border-cyan-400/50 bg-[#101827] shadow-cyan-500/10"
                : "border-zinc-800/80 hover:border-zinc-700"
            )}
          >
            <CardHeader className="px-5">
              <CardTitle className="flex items-center gap-2 text-base font-bold text-white">
                {tier.id === "grandmaster" ? (
                  <Crown className={cn("h-4 w-4", ICON_COLOR_MAP[tier.accentColor])} />
                ) : (
                  <Shield className={cn("h-4 w-4", ICON_COLOR_MAP[tier.accentColor])} />
                )}
                <span>{tier.name}</span>
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                {tier.lrBracket} • {tier.cohortSize} players / cohort
              </CardDescription>
              <CardAction>
                <Badge
                  variant="outline"
                  className={cn("text-[10px] font-bold", ACCENT_MAP[tier.accentColor])}
                >
                  {tier.isCurrent ? "Your League" : tier.badgeLabel}
                </Badge>
              </CardAction>
            </CardHeader>

            <CardContent className="space-y-2.5 px-5 text-xs">
              <div className="flex items-center justify-between text-zinc-400">
                <span>Placement Access</span>
                <span className="font-semibold text-zinc-100">
                  {tier.allowInitialSeed ? "Initial Calibration Seed" : "Weekly Promotion Only"}
                </span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span>Promotion</span>
                <span className="font-medium text-emerald-400 text-right">
                  {tier.promotionRule}
                </span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span>Relegation</span>
                <span className="font-medium text-rose-400 text-right">
                  {tier.relegationRule}
                </span>
              </div>
              {typeof tier.activePlayers === "number" && (
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    <span>Active Ranked Players</span>
                  </span>
                  <span className="font-bold text-white tabular-nums">
                    {tier.activePlayers}
                  </span>
                </div>
              )}

              {onSelectTier ? (
                <Button
                  type="button"
                  size="sm"
                  variant={tier.isCurrent ? "default" : "outline"}
                  onClick={() => onSelectTier(tier.id)}
                  className={cn(
                    "mt-2 w-full rounded-xl text-xs font-bold cursor-pointer",
                    tier.isCurrent
                      ? "bg-[#22d3ee] text-[#041820] hover:bg-[#38e0fa]"
                      : "border-zinc-700/80 bg-zinc-900/60 text-zinc-200 hover:bg-zinc-800 hover:text-white"
                  )}
                >
                  <span>
                    {tier.isCurrent ? "View Current Standings" : `Inspect ${tier.shortName} Cohort`}
                  </span>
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
