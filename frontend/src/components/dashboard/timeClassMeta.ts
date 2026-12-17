import { Clock, Flame, Hourglass, Zap, type LucideIcon } from "lucide-react";
import type { TimeClass } from "@/lib/gamesApi";




export interface TimeClassMeta {
  id: TimeClass;
  label: string;
  Icon: LucideIcon;
  iconClass: string;
  badgeClass: string;
  hoverRingClass: string;
  actionHoverClass: string;
  quickTime: string;
  quickTc: string;
  description: string;
}

export const TIME_CLASS_ORDER: readonly TimeClass[] = [
  "bullet",
  "blitz",
  "rapid",
  "classical",
];

export const TIME_CLASS_META: Record<TimeClass, TimeClassMeta> = {
  bullet: {
    id: "bullet",
    label: "Bullet",
    Icon: Flame,
    iconClass: "text-cyan-400",
    badgeClass: "bg-cyan-500/10 border-cyan-500/25 text-cyan-400",
    hoverRingClass: "hover:ring-cyan-500/35 hover:shadow-cyan-500/10",
    actionHoverClass: "group-hover/card:text-cyan-300 group-hover/card:bg-cyan-500/10",
    quickTime: "1",
    quickTc: "60+0",
    description: "Fast & high-intensity reflex calculation",
  },
  blitz: {
    id: "blitz",
    label: "Blitz",
    Icon: Zap,
    iconClass: "text-amber-400",
    badgeClass: "bg-amber-500/10 border-amber-500/25 text-amber-400",
    hoverRingClass: "hover:ring-amber-500/35 hover:shadow-amber-500/10",
    actionHoverClass: "group-hover/card:text-amber-300 group-hover/card:bg-amber-500/10",
    quickTime: "3",
    quickTc: "180+0",
    description: "Fast competitive tactical games",
  },
  rapid: {
    id: "rapid",
    label: "Rapid",
    Icon: Clock,
    iconClass: "text-emerald-400",
    badgeClass: "bg-emerald-500/10 border-emerald-500/25 text-emerald-400",
    hoverRingClass: "hover:ring-emerald-500/35 hover:shadow-emerald-500/10",
    actionHoverClass: "group-hover/card:text-emerald-300 group-hover/card:bg-emerald-500/10",
    quickTime: "10",
    quickTc: "600+0",
    description: "Balanced strategic & positional play",
  },
  classical: {
    id: "classical",
    label: "Classical",
    Icon: Hourglass,
    iconClass: "text-sky-400",
    badgeClass: "bg-sky-500/10 border-sky-500/25 text-sky-400",
    hoverRingClass: "hover:ring-sky-500/35 hover:shadow-sky-500/10",
    actionHoverClass: "group-hover/card:text-sky-300 group-hover/card:bg-sky-500/10",
    quickTime: "30",
    quickTc: "1800+0",
    description: "Deep intellectual calculation & endgames",
  },
};
