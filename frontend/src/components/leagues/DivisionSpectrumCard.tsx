import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { GoldLeagueSummary } from "@/data/goldLeagueData";

interface DivisionSpectrumCardProps {
  summary: GoldLeagueSummary;
}

/**
 * Horizontal Division Cutoff Dynamic Spectrum card built with shadcn Card and Tooltip.
 */
export const DivisionSpectrumCard: React.FC<DivisionSpectrumCardProps> = ({
  summary,
}) => {
  // Position inside the 75%–100% Diamond promotion zone corresponding to Rank #18 / 842 LP
  const youPercent = 82;
  const relegationTickPercent = 25;
  const promotionTickPercent = 75;

  return (
    <Card className="rounded-2xl border border-zinc-800/80 bg-[#0c101a]/95 py-0 ring-0 shadow-lg">
      <CardHeader className="px-5 pt-5 pb-0 sm:px-6 sm:pt-6">
        <CardTitle className="text-sm sm:text-base font-bold text-white">
          Division Cutoff Dynamic Spectrum
        </CardTitle>
      </CardHeader>

      <CardContent className="px-5 pt-8 pb-5 sm:px-6 sm:pt-9 sm:pb-6">
        <TooltipProvider>
          {/* Spectrum Bar + Floating Marker */}
          <div className="relative">
            {/* Floating YOU Callout Pill */}
            <div
              className="absolute -top-9 z-20 -translate-x-1/2"
              style={{ left: `${youPercent}%` }}
            >
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="relative cursor-default whitespace-nowrap rounded-md bg-[#22d3ee] px-3 py-1 text-[11px] font-bold text-[#041820] shadow-[0_0_20px_rgba(34,211,238,0.5)]">
                    YOU (#{summary.rank} • {summary.lp} LP)
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-[#22d3ee]"
                    />
                  </div>
                </TooltipTrigger>
                <TooltipContent>
                  <span>
                    +{summary.lp - summary.promotionCutoffLp} LP above Diamond promotion
                    cutoff
                  </span>
                </TooltipContent>
              </Tooltip>
            </div>

            {/* Spectrum Gradient Track */}
            <div
              className="relative h-3 w-full rounded-full"
              style={{
                background:
                  "linear-gradient(90deg, #9a6565 0%, #c81e2b 12%, #4a1c24 23%, #1e2433 27%, #1c3a44 55%, #165e53 74%, #10b981 80%, #34d399 92%, #6ee7b7 100%)",
              }}
            >
              {/* Relegation #75 Tick */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <div
                    className="absolute -top-1.5 h-5.5 w-[1.5px] -translate-x-1/2 cursor-default bg-rose-400/90"
                    style={{ left: `${relegationTickPercent}%` }}
                  />
                </TooltipTrigger>
                <TooltipContent>
                  <span>
                    Rank #{summary.relegationCutoffRank} Cutoff: {summary.relegationCutoffLp}{" "}
                    LP minimum to stay in Gold
                  </span>
                </TooltipContent>
              </Tooltip>

              {/* Promotion #25 Tick */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <div
                    className="absolute -top-1.5 h-5.5 w-[1.5px] -translate-x-1/2 cursor-default bg-emerald-400/90"
                    style={{ left: `${promotionTickPercent}%` }}
                  />
                </TooltipTrigger>
                <TooltipContent>
                  <span>
                    Rank #{summary.promotionCutoffRank} Cutoff: {summary.promotionCutoffLp}{" "}
                    LP required for Diamond promotion
                  </span>
                </TooltipContent>
              </Tooltip>

              {/* Glowing YOU Marker Pin */}
              <div
                aria-hidden="true"
                className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#22d3ee] bg-white shadow-[0_0_12px_rgba(34,211,238,0.95)]"
                style={{ left: `${youPercent}%` }}
              />
            </div>

            {/* Tick Labels directly under the spectrum */}
            <div className="relative mt-2.5 hidden h-5 sm:block">
              <span
                className="absolute -translate-x-1/2 whitespace-nowrap text-[11px] font-medium text-rose-400"
                style={{ left: `${relegationTickPercent}%` }}
              >
                Relegation #{summary.relegationCutoffRank} ({summary.relegationCutoffLp} LP)
              </span>
              <span
                className="absolute -translate-x-1/2 whitespace-nowrap text-[11px] font-medium text-emerald-400"
                style={{ left: `${promotionTickPercent}%` }}
              >
                Cutoff #{summary.promotionCutoffRank} ({summary.promotionCutoffLp} LP)
              </span>
            </div>

            <div className="mt-2.5 flex items-center justify-between text-[11px] font-medium sm:hidden">
              <span className="text-rose-400">
                Relegation #{summary.relegationCutoffRank} ({summary.relegationCutoffLp} LP)
              </span>
              <span className="text-emerald-400">
                Cutoff #{summary.promotionCutoffRank} ({summary.promotionCutoffLp} LP)
              </span>
            </div>
          </div>
        </TooltipProvider>

        {/* Bottom 3 Zone Summaries */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          <div className="text-left">
            <div className="text-xs font-semibold text-rose-400">
              Silver Tier Relegation
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-400">
              Rank #76 – #100 (&lt; {summary.relegationCutoffLp} LP)
            </div>
          </div>

          <div className="text-left sm:text-center">
            <div className="text-xs font-semibold text-cyan-300">
              Gold Retention Zone
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-400">
              Rank #26 – #75 ({summary.relegationCutoffLp} – {summary.promotionCutoffLp - 1}{" "}
              LP)
            </div>
          </div>

          <div className="text-left sm:text-right">
            <div className="text-xs font-semibold text-emerald-400">
              Diamond Tier Promotion
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-400">
              Rank #1 – #25 (&gt; {summary.promotionCutoffLp} LP)
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default DivisionSpectrumCard;
