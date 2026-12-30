import {
  Award,
  CheckCircle2,
  Crown,
  Flame,
  Gauge,
  Medal,
  Sparkles,
  Star,
  Target,
  Trophy,
  Zap,
} from "lucide-react";
import type { AchievementAccent } from "@/lib/profileApi";

export function getAchievementIcon(id: string) {
  switch (id) {
    case "sniper":
      return Target;
    case "speed_demon":
    case "bullet_spark":
      return Gauge;
    case "gm_scalp":
      return Star;
    case "crusher":
      return Flame;
    case "champion":
    case "arena_entrant":
      return Medal;
    case "centurion":
    case "veteran":
      return CheckCircle2;
    case "first_victory":
      return Trophy;
    case "brilliant_mind":
      return Sparkles;
    case "checkmate_artist":
      return Crown;
    case "blitz_ace":
      return Zap;
    default:
      return Award;
  }
}

export function getAccentClasses(accent: AchievementAccent, unlocked: boolean) {
  if (!unlocked) {
    return {
      card: "border-zinc-800/80 bg-[#0d121c]/80 opacity-75",
      iconWrap: "border-zinc-700/70 bg-zinc-800/60 text-zinc-500",
      bar: "bg-zinc-600",
    };
  }
  switch (accent) {
    case "cyan":
      return {
        card: "border-cyan-500/35 bg-cyan-500/[0.06]",
        iconWrap: "border-cyan-400/40 bg-cyan-500/15 text-cyan-400",
        bar: "bg-cyan-400",
      };
    case "amber":
      return {
        card: "border-amber-500/35 bg-amber-500/[0.06]",
        iconWrap: "border-amber-400/40 bg-amber-500/15 text-amber-400",
        bar: "bg-amber-400",
      };
    case "emerald":
      return {
        card: "border-emerald-500/35 bg-emerald-500/[0.06]",
        iconWrap: "border-emerald-400/40 bg-emerald-500/15 text-emerald-400",
        bar: "bg-emerald-400",
      };
  }
}
