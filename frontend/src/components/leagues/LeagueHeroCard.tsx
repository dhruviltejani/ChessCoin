import React from "react";
import { Shield, Swords } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { LeagueTierId } from "@/lib/leaguesApi";

interface LeagueHeroCardProps {
  leagueName: string;
  tierId?: LeagueTierId;
  badgeLabel?: string;
  seasonLabel?: string;
  promotionCutoffRank?: number;
  nextTierName?: string | null;
  onPlayMatch: () => void;
}

const GLOW_BY_TIER: Record<LeagueTierId, string> = {
  bronze: "from-amber-700/18 via-cyan-500/8 to-transparent",
  silver: "from-slate-400/15 via-cyan-500/8 to-transparent",
  gold: "from-amber-500/15 via-cyan-500/10 to-transparent",
  diamond: "from-cyan-400/18 via-sky-500/10 to-transparent",
  master: "from-violet-500/18 via-cyan-500/10 to-transparent",
  grandmaster: "from-emerald-400/20 via-amber-400/10 to-transparent",
};

/**
 * League hero header supporting all 6 competitive ChessCoin leagues.
 */
export const LeagueHeroCard: React.FC<LeagueHeroCardProps> = ({
  leagueName,
  tierId = "gold",
  badgeLabel,
  seasonLabel,
  promotionCutoffRank = 25,
  nextTierName,
  onPlayMatch,
}) => {
  const glowClass = GLOW_BY_TIER[tierId] ?? GLOW_BY_TIER.gold;

  const description =
    tierId === "grandmaster"
      ? "Compete at the ChessCoin GM Apex tier using your dedicated League Rating (LR) & LP. Finish in the top 3 at the Sunday cutoff to claim the Season ChessCoin Crown."
      : nextTierName
        ? `Compete in dedicated League Matches (separate from standard Chess ELO) using League Rating (LR) & LP. Finish in the top ${promotionCutoffRank} at the Sunday cutoff to promote to ${nextTierName}.`
        : "Compete in dedicated League Matches using your League Rating (LR) & LP to climb the weekly leaderboard.";

  return (
    <Card className="relative w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#0d121d] py-0 ring-0 shadow-xl">
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -right-12 -top-20 h-64 w-96 rounded-full bg-gradient-to-br ${glowClass} blur-3xl`}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/3 -bottom-24 h-48 w-80 rounded-full bg-cyan-500/6 blur-3xl"
      />

      <CardContent className="relative z-10 flex flex-col gap-5 p-6 sm:p-7 lg:px-8 lg:py-7 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {badgeLabel ? (
              <Badge
                variant="outline"
                className="rounded-full border-cyan-500/35 bg-cyan-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-300"
              >
                <Shield className="h-3 w-3" />
                <span>{badgeLabel}</span>
              </Badge>
            ) : null}
            {seasonLabel ? (
              <span className="text-[11px] font-semibold text-zinc-400">
                {seasonLabel} • Weekly Leaderboard
              </span>
            ) : null}
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {leagueName}
          </h1>
          <p className="max-w-2xl text-xs sm:text-sm leading-relaxed text-zinc-400">
            {description}
          </p>
        </div>

        <Button
          type="button"
          size="lg"
          onClick={onPlayMatch}
          className="h-11 shrink-0 rounded-xl bg-[#22d3ee] px-6 text-sm font-bold text-[#041820] shadow-[0_0_24px_-4px_rgba(34,211,238,0.5)] hover:bg-[#38e0fa] cursor-pointer"
        >
          <Swords className="h-4 w-4 stroke-[2.2]" />
          <span>Play League Match (+LP)</span>
        </Button>
      </CardContent>
    </Card>
  );
};

export default LeagueHeroCard;
