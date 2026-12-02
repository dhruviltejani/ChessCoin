import React from "react";
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
} from "lucide-react";

export interface MovePlaybackControlsProps {
  canGoBack: boolean;
  canGoForward: boolean;
  canPlay?: boolean;
  isPlaying: boolean;
  onFirstMove: () => void;
  onPrevMove: () => void;
  onTogglePlay: () => void;
  onNextMove: () => void;
  onLastMove: () => void;
  layout?: "compact" | "stretch";
}

/**
 * Shared 5-button chess move navigation bar: Starting Position, Previous, Play/Pause, Next, Last Position.
 */
export const MovePlaybackControls: React.FC<MovePlaybackControlsProps> = ({
  canGoBack,
  canGoForward,
  canPlay = canGoBack || canGoForward,
  isPlaying,
  onFirstMove,
  onPrevMove,
  onTogglePlay,
  onNextMove,
  onLastMove,
  layout = "compact",
}) => {
  const isStretch = layout === "stretch";

  const containerClass = isStretch
    ? "grid grid-cols-5 gap-1.5 w-full"
    : "flex items-center gap-0.5 sm:gap-1";

  const navButtonClass = isStretch
    ? "py-1.5 px-2 rounded-lg bg-zinc-900/70 border border-zinc-800/80 text-zinc-300 hover:text-white hover:bg-zinc-800/70 hover:border-zinc-700 disabled:opacity-30 disabled:hover:bg-zinc-900/70 disabled:hover:border-zinc-800/80 disabled:hover:text-zinc-300 disabled:cursor-default transition cursor-pointer flex items-center justify-center"
    : "p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60 disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-default transition cursor-pointer";

  const playButtonClass = isStretch
    ? "py-1.5 px-2 rounded-lg bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-bold shadow-md shadow-cyan-500/25 active:scale-95 disabled:opacity-35 disabled:hover:bg-[#00bcd4] disabled:active:scale-100 disabled:cursor-default transition cursor-pointer flex items-center justify-center"
    : "p-1.5 sm:p-2 rounded-lg bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-bold shadow-md shadow-cyan-500/25 active:scale-95 disabled:opacity-35 disabled:hover:bg-[#00bcd4] disabled:active:scale-100 disabled:cursor-default transition cursor-pointer flex items-center justify-center";

  return (
    <div className={containerClass}>
      <button
        type="button"
        onClick={onFirstMove}
        disabled={!canGoBack}
        title="Starting Position"
        aria-label="First Move"
        className={navButtonClass}
      >
        <ChevronFirst className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={onPrevMove}
        disabled={!canGoBack}
        title="Previous Move (Left Arrow)"
        aria-label="Previous Move"
        className={navButtonClass}
      >
        <ChevronLeft className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={onTogglePlay}
        disabled={!canPlay && !isPlaying}
        title={isPlaying ? "Pause Auto-Play" : "Play Moves Automatically"}
        aria-label={isPlaying ? "Pause" : "Play"}
        className={playButtonClass}
      >
        {isPlaying ? (
          <Pause className="h-3.5 w-3.5 stroke-[2.5]" />
        ) : (
          <Play className="h-3.5 w-3.5 stroke-[2.5] fill-zinc-950" />
        )}
      </button>

      <button
        type="button"
        onClick={onNextMove}
        disabled={!canGoForward}
        title="Next Move (Right Arrow)"
        aria-label="Next Move"
        className={navButtonClass}
      >
        <ChevronRight className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={onLastMove}
        disabled={!canGoForward}
        title="Last Position"
        aria-label="Last Move"
        className={navButtonClass}
      >
        <ChevronLast className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};

export default MovePlaybackControls;
