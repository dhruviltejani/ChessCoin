import React from "react";
import { Crown, Flame, Laugh, Sparkles } from "lucide-react";
import type { ChessBot } from "../../data/chessBots";

interface BotAvatarProps {
  bot: ChessBot;
  size?: "xs" | "sm" | "md" | "lg";
  isThinking?: boolean;
  isActive?: boolean;
  showEmblem?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<BotAvatarProps["size"]>, string> = {
  xs: "w-6 h-6 text-[10px] rounded-lg",
  sm: "w-8 h-8 text-xs rounded-xl",
  md: "w-11 h-11 text-sm rounded-xl",
  lg: "w-12 h-12 text-sm rounded-xl",
};

const ICON_SIZE_CLASSES: Record<NonNullable<BotAvatarProps["size"]>, string> = {
  xs: "w-2.5 h-2.5",
  sm: "w-3 h-3",
  md: "w-3.5 h-3.5",
  lg: "w-4 h-4",
};

export const BotAvatar: React.FC<BotAvatarProps> = ({
  bot,
  size = "sm",
  isThinking = false,
  isActive = false,
  showEmblem = true,
}) => {
  const TierIcon =
    bot.tier === "beginner"
      ? Flame
      : bot.tier === "intermediate"
      ? Laugh
      : bot.tier === "advanced"
      ? Sparkles
      : Crown;

  return (
    <div className="relative shrink-0">
      <div
        className={`${SIZE_CLASSES[size]} flex items-center justify-center font-black select-none transition-all duration-200 ${
          isActive
            ? "bg-[#00bcd4] text-zinc-950 shadow-[0_0_18px_rgba(0,188,212,0.35)] ring-1 ring-cyan-300/60"
            : `bg-[#181b23] bg-gradient-to-br ${bot.avatarGradient} ${bot.badgeTextClass} shadow-md ring-1 ${bot.ringColor}`
        }`}
      >
        <span>{bot.initials}</span>
      </div>

      {/* Tier corner emblem */}
      {showEmblem && size !== "xs" && (
        <span className="absolute -bottom-1 -right-1 rounded-full bg-[#12141a] p-0.5 border border-zinc-800 shadow">
          <TierIcon
            className={`${ICON_SIZE_CLASSES[size]} ${
              bot.tier === "beginner"
                ? "text-rose-400"
                : bot.tier === "intermediate"
                ? "text-emerald-400"
                : bot.tier === "advanced"
                ? "text-cyan-400"
                : "text-amber-400"
            }`}
          />
        </span>
      )}

      {/* Thinking pulse */}
      {isThinking && (
        <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-cyan-400 ring-2 ring-[#12141a] animate-ping" />
      )}
    </div>
  );
};

export default BotAvatar;
