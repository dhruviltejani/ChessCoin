import React from "react";
import { CheckCircle2, Compass, Shield, Swords, Trophy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { LeagueCalibrationStatus } from "@/lib/leaguesApi";

interface LeagueCalibrationCardProps {
  calibration: LeagueCalibrationStatus;
  onPlayRatedMatch: () => void;
}

const PLACEMENT_BANDS = [
  { name: "Bronze League", lr: "Below 950 LR", tone: "text-amber-300 border-amber-500/30 bg-amber-500/10" },
  { name: "Silver League", lr: "950 – 1,099 LR", tone: "text-slate-200 border-slate-400/30 bg-slate-500/10" },
  { name: "Gold League", lr: "1,100 – 1,249 LR", tone: "text-yellow-300 border-yellow-500/35 bg-yellow-500/10" },
  { name: "Diamond League", lr: "1,250+ LR (Entry Cap)", tone: "text-cyan-300 border-cyan-500/35 bg-cyan-500/10" },
];

/**
 * Calibration hero card shown before a player completes 5 League matches.
 */
export const LeagueCalibrationCard: React.FC<LeagueCalibrationCardProps> = ({
  calibration,
  onPlayRatedMatch,
}) => {
  const played = Math.min(
    calibration.placementGamesRequired,
    Math.max(0, calibration.placementGamesPlayed)
  );
  const total = Math.max(1, calibration.placementGamesRequired);
  const progressPct = Math.round((played / total) * 100);
  const remaining = Math.max(0, total - played);

  return (
    <Card className="relative w-full overflow-hidden rounded-2xl border border-cyan-500/30 bg-[#0d121d] py-0 ring-0 shadow-2xl">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-24 h-72 w-96 rounded-full bg-gradient-to-br from-cyan-500/18 via-sky-500/8 to-transparent blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-16 -bottom-24 h-64 w-80 rounded-full bg-amber-500/8 blur-3xl"
      />

      <CardContent className="relative z-10 space-y-6 p-6 sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="rounded-full border-cyan-500/40 bg-cyan-500/15 px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-300"
              >
                <Compass className="h-3 w-3" />
                <span>League Calibration</span>
              </Badge>
              <Badge
                variant="outline"
                className="rounded-full border-zinc-700 bg-zinc-900/70 px-2.5 py-0.5 text-[10px] font-semibold text-zinc-300 tabular-nums"
              >
                {played} / {total} League Games Played
              </Badge>
              <Badge
                variant="outline"
                className="rounded-full border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300 tabular-nums"
              >
                League Rating: {calibration.leagueRating} LR
              </Badge>
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Play {total} rated games to calibrate your league
            </h1>

            <p className="text-xs sm:text-sm leading-relaxed text-zinc-400">
              League matches use their own{" "}
              <span className="text-cyan-300 font-semibold">
                League Rating (LR) &amp; Weekly Leaderboard LP
              </span>{" "}
              system — completely separate from your standard Bullet, Blitz, Rapid, and
              Classical Chess ELO. Finish {total} League matches to place into Bronze,
              Silver, Gold, or Diamond, then climb weekly to{" "}
              <span className="text-zinc-200 font-semibold">Master &amp; Grandmaster</span>.
            </p>
          </div>

          <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0">
            <Button
              type="button"
              size="lg"
              onClick={onPlayRatedMatch}
              className="h-12 rounded-xl bg-[#22d3ee] px-6 text-sm font-bold text-[#041820] shadow-[0_0_24px_-4px_rgba(34,211,238,0.55)] hover:bg-[#38e0fa] cursor-pointer"
            >
              <Swords className="h-4 w-4 stroke-[2.2]" />
              <span>
                {remaining === 1
                  ? "Play Final Calibration Match"
                  : `Play League Match (${remaining} left)`}
              </span>
            </Button>
            <span className="text-[11px] text-zinc-400 text-center sm:text-right">
              Standard Chess ELO is never modified by League matches
            </span>
          </div>
        </div>

        {/* 5-Game Calibration Tracker */}
        <div className="rounded-2xl border border-zinc-800/80 bg-[#080b12]/90 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-zinc-200">Placement Progress</span>
            <span className="font-bold text-cyan-400 tabular-nums">
              {played} of {total} completed ({progressPct}%)
            </span>
          </div>

          <Progress
            value={progressPct}
            aria-label="League calibration progress"
            className="h-2.5 bg-zinc-800/90"
            indicatorClassName="rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400"
          />

          <div className="grid grid-cols-5 gap-2 sm:gap-3 pt-1">
            {Array.from({ length: total }, (_, idx) => {
              const stepNum = idx + 1;
              const isDone = stepNum <= played;
              const isNext = stepNum === played + 1;
              return (
                <div
                  key={stepNum}
                  className={`rounded-xl border px-2.5 py-2.5 flex flex-col items-center justify-center gap-1 text-center transition ${
                    isDone
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : isNext
                        ? "border-cyan-500/45 bg-cyan-500/10 text-cyan-300"
                        : "border-zinc-800/80 bg-[#0d121d] text-zinc-500"
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <Shield className="h-4 w-4 opacity-70" />
                  )}
                  <span className="text-[11px] font-bold">Game {stepNum}</span>
                  <span className="text-[10px] opacity-80 hidden sm:inline">
                    {isDone ? "Completed" : isNext ? "Up Next" : "Pending"}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* How Calibration Maps Into the 6 Leagues */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Initial League Rating (LR) Seed Brackets (Master &amp; GM Unlock Weekly)
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-amber-400 font-medium">
              <Trophy className="h-3.5 w-3.5" />
              <span>Starts at 1,000 LR</span>
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {PLACEMENT_BANDS.map((band) => (
              <div
                key={band.name}
                className="rounded-xl border border-zinc-800/80 bg-[#0a0e17] px-3.5 py-2.5 space-y-1"
              >
                <Badge
                  variant="outline"
                  className={`text-[10px] font-bold rounded-md px-2 py-0.5 ${band.tone}`}
                >
                  {band.name}
                </Badge>
                <div className="text-xs font-semibold text-zinc-200">{band.lr}</div>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default LeagueCalibrationCard;
