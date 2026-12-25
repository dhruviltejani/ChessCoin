import type { ComponentType } from "react";
import { Award, Crown, Gem, Hexagon, Shield, Trophy } from "lucide-react";
import type { LeagueTierId } from "@/lib/leaguesApi";

export interface LeagueTierTheme {
  Icon: ComponentType<{ className?: string }>;
  iconBoxClass: string;
  statusHeaderClass: string;
  currentCardClass: string;
  currentPillClass: string;
  badgeClass: string;
  accentTextClass: string;
  rowHighlightClass: string;
}

const THEME_BY_TIER: Record<LeagueTierId, LeagueTierTheme> = {
  grandmaster: {
    Icon: Crown,
    iconBoxClass:
      "border-emerald-400/35 bg-emerald-500/12 text-emerald-300 shadow-[0_0_16px_-6px_rgba(52,211,153,0.45)]",
    statusHeaderClass:
      "border-emerald-400/35 bg-gradient-to-r from-emerald-950/60 via-[#0f1f1c] to-[#0c101a]",
    currentCardClass:
      "border-emerald-400/50 bg-gradient-to-r from-[#0e2d25] via-[#101c1d] to-[#0f141f] shadow-[0_0_32px_-10px_rgba(52,211,153,0.35)]",
    currentPillClass:
      "border-emerald-400/35 bg-emerald-500/15 text-emerald-300",
    badgeClass:
      "border-emerald-400/40 bg-emerald-500/15 text-emerald-300",
    accentTextClass: "text-emerald-400",
    rowHighlightClass:
      "bg-emerald-500/10 hover:bg-emerald-500/15",
  },
  master: {
    Icon: Award,
    iconBoxClass:
      "border-sky-400/35 bg-sky-500/12 text-sky-300 shadow-[0_0_16px_-6px_rgba(56,189,248,0.4)]",
    statusHeaderClass:
      "border-sky-400/35 bg-gradient-to-r from-sky-950/60 via-[#101a2a] to-[#0c101a]",
    currentCardClass:
      "border-sky-400/50 bg-gradient-to-r from-[#10273b] via-[#121a28] to-[#0f141f] shadow-[0_0_32px_-10px_rgba(56,189,248,0.35)]",
    currentPillClass:
      "border-sky-400/35 bg-sky-500/15 text-sky-300",
    badgeClass:
      "border-sky-400/40 bg-sky-500/15 text-sky-300",
    accentTextClass: "text-sky-400",
    rowHighlightClass:
      "bg-sky-500/10 hover:bg-sky-500/15",
  },
  diamond: {
    Icon: Gem,
    iconBoxClass:
      "border-cyan-400/35 bg-cyan-500/12 text-cyan-300 shadow-[0_0_16px_-6px_rgba(34,211,238,0.4)]",
    statusHeaderClass:
      "border-cyan-400/35 bg-gradient-to-r from-cyan-950/60 via-[#0e1d26] to-[#0c101a]",
    currentCardClass:
      "border-cyan-400/50 bg-gradient-to-r from-[#0e2a35] via-[#101b24] to-[#0f141f] shadow-[0_0_32px_-10px_rgba(34,211,238,0.35)]",
    currentPillClass:
      "border-cyan-400/35 bg-cyan-500/15 text-cyan-300",
    badgeClass:
      "border-cyan-400/40 bg-cyan-500/15 text-cyan-300",
    accentTextClass: "text-cyan-300",
    rowHighlightClass:
      "bg-cyan-500/10 hover:bg-cyan-500/15",
  },
  gold: {
    Icon: Trophy,
    iconBoxClass:
      "border-amber-400/40 bg-amber-500/15 text-amber-300 shadow-[0_0_16px_-6px_rgba(245,158,11,0.45)]",
    statusHeaderClass:
      "border-amber-400/40 bg-gradient-to-r from-[#362611] via-[#211a14] to-[#111520]",
    currentCardClass:
      "border-amber-400/55 bg-gradient-to-r from-[#382712] via-[#221b15] to-[#111622] shadow-[0_0_36px_-10px_rgba(245,158,11,0.35)]",
    currentPillClass:
      "border-amber-400/40 bg-amber-500/15 text-amber-300",
    badgeClass:
      "border-amber-400/45 bg-amber-500/15 text-amber-300",
    accentTextClass: "text-amber-400",
    rowHighlightClass:
      "bg-amber-500/12 hover:bg-amber-500/18",
  },
  silver: {
    Icon: Shield,
    iconBoxClass:
      "border-slate-400/30 bg-slate-500/12 text-slate-300",
    statusHeaderClass:
      "border-slate-400/35 bg-gradient-to-r from-slate-800/55 via-[#151a24] to-[#0c101a]",
    currentCardClass:
      "border-slate-300/45 bg-gradient-to-r from-[#232936] via-[#171c27] to-[#10141f] shadow-[0_0_30px_-10px_rgba(148,163,184,0.3)]",
    currentPillClass:
      "border-slate-300/35 bg-slate-400/15 text-slate-200",
    badgeClass:
      "border-slate-400/35 bg-slate-500/15 text-slate-200",
    accentTextClass: "text-slate-300",
    rowHighlightClass:
      "bg-slate-400/10 hover:bg-slate-400/15",
  },
  bronze: {
    Icon: Hexagon,
    iconBoxClass:
      "border-orange-500/35 bg-orange-500/12 text-orange-300",
    statusHeaderClass:
      "border-orange-500/35 bg-gradient-to-r from-[#311d11] via-[#1f1614] to-[#0c101a]",
    currentCardClass:
      "border-orange-400/50 bg-gradient-to-r from-[#331e12] via-[#1f1715] to-[#10141f] shadow-[0_0_32px_-10px_rgba(249,115,22,0.3)]",
    currentPillClass:
      "border-orange-400/35 bg-orange-500/15 text-orange-300",
    badgeClass:
      "border-orange-500/35 bg-orange-500/15 text-orange-300",
    accentTextClass: "text-orange-400",
    rowHighlightClass:
      "bg-orange-500/10 hover:bg-orange-500/15",
  },
};

export function getLeagueTierTheme(tierId: LeagueTierId = "gold"): LeagueTierTheme {
  return THEME_BY_TIER[tierId] ?? THEME_BY_TIER.gold;
}

export function formatWeeklyLeaderboardName(rawName?: string | null): string {
  const trimmed = rawName?.trim();
  if (!trimmed) return "Weekly Leaderboard A";
  if (/^weekly\s+leaderboard\b/i.test(trimmed)) return trimmed;
  if (/^leaderboard\b/i.test(trimmed)) return `Weekly ${trimmed}`;
  return `Weekly Leaderboard • ${trimmed}`;
}
