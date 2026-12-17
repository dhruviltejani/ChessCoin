import React from "react";
import { Swords } from "lucide-react";
import BotAvatar from "@/components/chess/BotAvatar";
import { Badge } from "@/components/ui/badge";
import {
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { ChessBot } from "@/data/chessBots";
import { cn } from "@/lib/utils";
import DashboardActionCard from "./DashboardActionCard";

interface ChessBotCardProps {
  bot: ChessBot;
  onClick?: () => void;
}

/**
 * Interactive Chess Bot challenge card built with shadcn Card, Badge, and Avatar primitives.
 */
export const ChessBotCard: React.FC<ChessBotCardProps> = ({ bot, onClick }) => (
  <DashboardActionCard
    aria-label={`Challenge ${bot.name} (${bot.rating})`}
    onClick={onClick}
    className={cn("border pt-3.5 ring-0", bot.borderClass)}
  >
    <CardHeader className="items-center gap-0 px-3.5">
      <CardTitle className="flex items-center">
        <Badge
          variant="outline"
          className={cn(
            "h-auto rounded-md px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider",
            bot.badgeBgClass,
            bot.badgeTextClass
          )}
        >
          {bot.tierLabel}
        </Badge>
      </CardTitle>
      <CardAction className="row-span-1 self-center">
        <Badge
          variant="secondary"
          className="h-auto rounded-md border border-zinc-800/80 bg-[#141926] px-1.5 py-0.5 font-mono text-[10px] font-bold text-zinc-300 tabular-nums"
        >
          {bot.rating}
        </Badge>
      </CardAction>
    </CardHeader>

    <CardContent className="flex-1 px-3.5">
      <div className="flex items-center gap-2.5">
        <BotAvatar bot={bot} size="md" />
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-bold text-white truncate">
            {bot.name}
          </div>
          <CardDescription className="text-[10px] text-zinc-400 truncate">
            {bot.title}
          </CardDescription>
        </div>
      </div>
    </CardContent>

    <CardFooter className="justify-between border-zinc-800/60 bg-transparent px-3.5 py-2 text-[11px] font-semibold text-cyan-400 group-hover/card:text-cyan-300">
      <span>Challenge</span>
      <Swords className="h-3.5 w-3.5 transition-transform group-hover/card:translate-x-0.5" />
    </CardFooter>
  </DashboardActionCard>
);

export default ChessBotCard;
