import React from "react";
import { ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { TimeClass } from "@/lib/gamesApi";
import DashboardActionCard from "./DashboardActionCard";
import { TIME_CLASS_META } from "./timeClassMeta";

interface QuickPlayCardProps {
  timeClass: TimeClass;
  rating: number;
  onClick?: () => void;
}

/**
 * Interactive Quick Play time-control card built with shadcn Card and Badge primitives.
 */
export const QuickPlayCard: React.FC<QuickPlayCardProps> = ({
  timeClass,
  rating,
  onClick,
}) => {
  const meta = TIME_CLASS_META[timeClass];
  const { Icon } = meta;

  return (
    <DashboardActionCard
      aria-label={`Play ${meta.label} (${meta.quickTime} min)`}
      onClick={onClick}
      className={cn("pt-4 ring-1 ring-zinc-800/80", meta.hoverRingClass)}
    >
      <CardHeader className="items-center gap-0">
        <CardTitle className="flex items-center">
          <Badge
            variant="outline"
            className={cn(
              "h-auto rounded-md px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase",
              meta.badgeClass
            )}
          >
            <Icon className="h-3 w-3" />
            <span>{meta.label}</span>
          </Badge>
        </CardTitle>
        <CardAction className="row-span-1 self-center">
          <span
            aria-hidden="true"
            className={cn(
              buttonVariants({ variant: "ghost", size: "icon-sm" }),
              "rounded-lg bg-[#141926] text-zinc-400 transition-colors",
              meta.actionHoverClass
            )}
          >
            <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover/card:translate-x-0.5 group-hover/card:-translate-y-0.5" />
          </span>
        </CardAction>
      </CardHeader>

      <CardContent className="flex-1 space-y-2">
        <div>
          <div className="text-2xl sm:text-3xl font-black text-white leading-none tracking-tight tabular-nums">
            {meta.quickTime}
          </div>
          <div className="text-[11px] font-semibold text-zinc-400 mt-1">min</div>
        </div>
        <CardDescription className="text-[11px] text-zinc-400 leading-snug line-clamp-2">
          {meta.description}
        </CardDescription>
      </CardContent>

      <CardFooter className="border-zinc-800/60 bg-transparent px-(--card-spacing) py-2.5 text-[11px]">
        <span className="text-zinc-400 font-medium tabular-nums">
          Rating: <span className="text-zinc-200 font-semibold">{rating}</span>
        </span>
      </CardFooter>
    </DashboardActionCard>
  );
};

export default QuickPlayCard;
