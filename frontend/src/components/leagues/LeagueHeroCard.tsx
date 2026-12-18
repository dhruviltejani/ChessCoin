import React from "react";
import { Swords } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface LeagueHeroCardProps {
  leagueName: string;
  onPlayMatch: () => void;
}

/**
 * Gold League hero header built with shadcn Card and Button primitives.
 */
export const LeagueHeroCard: React.FC<LeagueHeroCardProps> = ({
  leagueName,
  onPlayMatch,
}) => {
  return (
    <Card className="relative w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#0d121d] py-0 ring-0 shadow-xl">
      {/* Subtle warm/teal atmospheric glow mirroring the reference banner */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-20 h-64 w-96 rounded-full bg-gradient-to-br from-amber-500/12 via-cyan-500/10 to-transparent blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/3 -bottom-24 h-48 w-80 rounded-full bg-cyan-500/6 blur-3xl"
      />

      <CardContent className="relative z-10 flex flex-col gap-5 p-6 sm:p-7 lg:px-8 lg:py-7 md:flex-row md:items-center md:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {leagueName}
          </h1>
          <p className="max-w-2xl text-xs sm:text-sm leading-relaxed text-zinc-400">
            Compete in high-stakes standard rating brackets. Finish in the top 25 at the
            weekly Sunday cutoff to secure automatic promotion to the elite Diamond League.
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
