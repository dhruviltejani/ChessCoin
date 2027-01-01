import type React from "react";
import { Flame, Hourglass, Star, Timer, Zap } from "lucide-react";
import type { LeaderboardCategory, LeaderboardPresence } from "@/lib/leaderboardApi";

export interface LeaderboardCategoryConfig {
  id: LeaderboardCategory;
  label: string;
  shortLabel: string;
  scoreHeading: string;
  unitLabel: string;
  challengeTimeControl: string;
  Icon: React.ComponentType<{ className?: string }>;
}

export const LEADERBOARD_CATEGORIES: readonly LeaderboardCategoryConfig[] = [
  {
    id: "blitz",
    label: "Blitz",
    shortLabel: "BLITZ ELO",
    scoreHeading: "RATING",
    unitLabel: "ELO Pts",
    challengeTimeControl: "180+0",
    Icon: Zap,
  },
  {
    id: "rapid",
    label: "Rapid",
    shortLabel: "RAPID ELO",
    scoreHeading: "RATING",
    unitLabel: "ELO Pts",
    challengeTimeControl: "600+0",
    Icon: Timer,
  },
  {
    id: "bullet",
    label: "Bullet",
    shortLabel: "BULLET ELO",
    scoreHeading: "RATING",
    unitLabel: "ELO Pts",
    challengeTimeControl: "60+0",
    Icon: Flame,
  },
  {
    id: "classical",
    label: "Classical",
    shortLabel: "CLASSICAL ELO",
    scoreHeading: "RATING",
    unitLabel: "ELO Pts",
    challengeTimeControl: "1800+0",
    Icon: Hourglass,
  },
  {
    id: "league_points",
    label: "League Points",
    shortLabel: "LEAGUE PTS",
    scoreHeading: "LEAGUE PTS",
    unitLabel: "LP",
    challengeTimeControl: "300+0",
    Icon: Star,
  },
] as const;

export function getLeaderboardCategoryConfig(
  category: LeaderboardCategory
): LeaderboardCategoryConfig {
  return (
    LEADERBOARD_CATEGORIES.find((item) => item.id === category) ??
    LEADERBOARD_CATEGORIES[0]
  );
}

export function getTierPillClass(tierId: string | null): string {
  switch (tierId) {
    case "grandmaster":
      return "border-amber-400/40 bg-amber-400/15 text-amber-300";
    case "master":
      return "border-violet-400/40 bg-violet-500/15 text-violet-300";
    case "diamond":
      return "border-cyan-400/40 bg-cyan-500/15 text-cyan-300";
    case "gold":
      return "border-amber-500/35 bg-amber-500/15 text-amber-300";
    case "silver":
      return "border-slate-400/35 bg-slate-400/15 text-slate-200";
    case "bronze":
      return "border-orange-400/35 bg-orange-500/15 text-orange-300";
    default:
      return "border-cyan-500/30 bg-cyan-500/10 text-cyan-300";
  }
}

export function getPresenceDisplay(presence: LeaderboardPresence): {
  label: string;
  textClass: string;
  dotClass: string;
} {
  switch (presence) {
    case "online":
      return {
        label: "Online",
        textClass: "text-emerald-400",
        dotClass: "bg-emerald-400 ring-[#0d121d]",
      };
    case "in_game":
      return {
        label: "In-Game",
        textClass: "text-amber-400",
        dotClass: "bg-amber-400 ring-[#0d121d]",
      };
    case "offline":
    default:
      return {
        label: "Offline",
        textClass: "text-zinc-400",
        dotClass: "bg-zinc-500 ring-[#0d121d]",
      };
  }
}
