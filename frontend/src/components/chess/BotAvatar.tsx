import React from "react";
import { Crown, Flame, Laugh, Sparkles, type LucideIcon } from "lucide-react";
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import type { ChessBot } from "../../data/chessBots";

interface BotAvatarProps {
  bot: ChessBot;
  size?: "xs" | "sm" | "md" | "lg";
  isThinking?: boolean;
  isActive?: boolean;
  showEmblem?: boolean;
  showImage?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<BotAvatarProps["size"]>, string> = {
  xs: "size-6",
  sm: "size-8",
  md: "size-11",
  lg: "size-12",
};

const RADIUS_CLASSES: Record<NonNullable<BotAvatarProps["size"]>, string> = {
  xs: "rounded-lg",
  sm: "rounded-xl",
  md: "rounded-xl",
  lg: "rounded-xl",
};

const FALLBACK_TEXT_CLASSES: Record<
  NonNullable<BotAvatarProps["size"]>,
  string
> = {
  xs: "text-[10px]",
  sm: "text-xs",
  md: "text-sm",
  lg: "text-sm",
};

const BADGE_ICON_CLASSES: Record<NonNullable<BotAvatarProps["size"]>, string> = {
  xs: "group-data-[size=default]/avatar:[&>svg]:size-2.5",
  sm: "group-data-[size=default]/avatar:[&>svg]:size-3",
  md: "group-data-[size=default]/avatar:[&>svg]:size-3.5",
  lg: "group-data-[size=default]/avatar:[&>svg]:size-4",
};

const TIER_EMBLEM_META: Record<
  ChessBot["tier"],
  { Icon: LucideIcon; colorClass: string }
> = {
  beginner: { Icon: Flame, colorClass: "text-rose-400" },
  intermediate: { Icon: Laugh, colorClass: "text-emerald-400" },
  advanced: { Icon: Sparkles, colorClass: "text-cyan-400" },
  master: { Icon: Crown, colorClass: "text-amber-400" },
};

/**
 * Renders a bot's cartoon portrait avatar (with monogram fallback) and tier badge using shadcn Avatar primitives.
 */
export const BotAvatar: React.FC<BotAvatarProps> = ({
  bot,
  size = "sm",
  isThinking = false,
  isActive = false,
  showEmblem = true,
  showImage = true,
}) => {
  const { Icon: TierIcon, colorClass } = TIER_EMBLEM_META[bot.tier];
  const radiusClass = RADIUS_CLASSES[size];
  const hasImage = showImage && Boolean(bot.avatarImage);

  return (
    <Avatar
      className={cn(
        SIZE_CLASSES[size],
        radiusClass,
        "after:hidden transition-all duration-200",
        isActive
          ? cn(
              "shadow-[0_0_18px_rgba(0,188,212,0.35)] ring-1 ring-cyan-300/60",
              hasImage
                ? "bg-gradient-to-br from-cyan-500/25 via-cyan-900/20 to-[#121820]"
                : "bg-[#00bcd4]"
            )
          : cn(
              "bg-[#181b23] bg-gradient-to-br shadow-md ring-1",
              bot.avatarGradient,
              bot.ringColor
            )
      )}
    >
      {hasImage && (
        <AvatarImage
          src={bot.avatarImage}
          alt={bot.name}
          className={cn(radiusClass, "object-contain object-bottom")}
        />
      )}

      <AvatarFallback
        className={cn(
          radiusClass,
          FALLBACK_TEXT_CLASSES[size],
          "font-black select-none transition-all duration-200",
          isActive
            ? "bg-[#00bcd4] text-zinc-950"
            : cn(
                "bg-[#181b23] bg-gradient-to-br",
                bot.avatarGradient,
                bot.badgeTextClass
              )
        )}
      >
        {bot.initials}
      </AvatarFallback>

      {/* Tier corner emblem */}
      {showEmblem && size !== "xs" && (
        <AvatarBadge
          className={cn(
            "-right-1 -bottom-1 border border-zinc-800 bg-[#12141a] p-0.5 shadow ring-0 group-data-[size=default]/avatar:size-auto",
            BADGE_ICON_CLASSES[size],
            colorClass
          )}
        >
          <TierIcon />
        </AvatarBadge>
      )}

      {/* Thinking pulse */}
      {isThinking && (
        <span
          aria-hidden="true"
          className="absolute -top-1 -right-1 z-10 h-2.5 w-2.5 rounded-full bg-cyan-400 ring-2 ring-[#12141a] animate-ping"
        />
      )}
    </Avatar>
  );
};

export default BotAvatar;
