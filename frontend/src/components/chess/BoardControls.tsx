import React, { useState } from "react";
import {
  ArrowUpDown,
  Bot,
  Cpu,
  Download,
  Flag,
  Maximize2,
  Minimize2,
  Share2,
} from "lucide-react";
import MovePlaybackControls from "./MovePlaybackControls";

interface BoardControlsProps {
  canGoBack: boolean;
  canGoForward: boolean;
  isPlaying: boolean;
  isGameOver: boolean;
  isFocusMode: boolean;
  isAnalysisOn: boolean;
  repetitionCount?: number;
  activeBotName?: string | null;
  onOpenBotSelector?: () => void;
  onToggleAnalysis: () => void;
  onToggleFocusMode: () => void;
  onFirstMove: () => void;
  onPrevMove: () => void;
  onTogglePlay: () => void;
  onNextMove: () => void;
  onLastMove: () => void;
  onFlipBoard: () => void;
  onExportPgn: () => void;
  onShare: () => void;
  onResign: () => void;
}

export const BoardControls: React.FC<BoardControlsProps> = ({
  canGoBack,
  canGoForward,
  isPlaying,
  isGameOver,
  isFocusMode,
  isAnalysisOn,
  repetitionCount = 1,
  activeBotName = null,
  onOpenBotSelector,
  onToggleAnalysis,
  onToggleFocusMode,
  onFirstMove,
  onPrevMove,
  onTogglePlay,
  onNextMove,
  onLastMove,
  onFlipBoard,
  onExportPgn,
  onShare,
  onResign,
}) => {
  const [confirmResign, setConfirmResign] = useState(false);

  const handleResignClick = () => {
    if (confirmResign) {
      onResign();
      setConfirmResign(false);
    } else {
      setConfirmResign(true);
      setTimeout(() => setConfirmResign(false), 3000);
    }
  };

  return (
    <div className="flex items-center justify-between px-2 py-1 rounded-xl bg-[#0c101a]/95 border border-zinc-800/80 shadow-md select-none w-full">
      {/* Left: Move Navigation Controls */}
      <MovePlaybackControls
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        isPlaying={isPlaying}
        onFirstMove={onFirstMove}
        onPrevMove={onPrevMove}
        onTogglePlay={onTogglePlay}
        onNextMove={onNextMove}
        onLastMove={onLastMove}
        layout="compact"
      />

      {/* Right: Utilities (Repetition Alert, Bots, Analysis Toggle, Focus Mode, Resign, Flip, Export PGN, Share) */}
      <div className="flex items-center gap-1 sm:gap-1.5">
        {repetitionCount === 2 && !isGameOver && (
          <span
            title="This position has occurred twice. One more repetition triggers a Draw by Repetition."
            className="px-2 py-1 rounded-lg text-[10px] font-bold bg-amber-500/15 border border-amber-500/40 text-amber-300 animate-pulse shrink-0"
          >
            2× Repeat
          </span>
        )}

        {/* Opponent / Bots Selector Button */}
        {onOpenBotSelector && (
          <button
            type="button"
            onClick={onOpenBotSelector}
            title="Switch Bot Opponent or Pass & Play"
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer border ${
              activeBotName
                ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/25"
                : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-800/60"
            }`}
          >
            <Bot className={`h-3 w-3 ${activeBotName ? "text-cyan-400" : "text-zinc-400"}`} />
            <span className="hidden sm:inline truncate max-w-[90px]">
              {activeBotName || "Play Bots"}
            </span>
            <span className="sm:hidden">Bots</span>
          </button>
        )}

        {/* Analysis Toggle Switch (Stockfish on/off) */}
        <button
          type="button"
          onClick={onToggleAnalysis}
          title={isAnalysisOn ? "Turn Stockfish Analysis OFF" : "Turn Stockfish Analysis ON"}
          className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer border ${
            isAnalysisOn
              ? "bg-cyan-500/20 border-cyan-400 text-cyan-300 shadow-sm shadow-cyan-500/20"
              : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800/60"
          }`}
        >
          <Cpu className={`h-3 w-3 ${isAnalysisOn ? "text-cyan-400" : "text-zinc-500"}`} />
          <span className="hidden sm:inline">{isAnalysisOn ? "Analysis ON" : "Analysis"}</span>
          <span className="sm:hidden">{isAnalysisOn ? "ON" : "Eval"}</span>
        </button>

        {/* Focus Mode Button */}
        <button
          type="button"
          onClick={onToggleFocusMode}
          title={isFocusMode ? "Exit Focus Mode (Esc)" : "Enter Fullscreen Focus Mode"}
          className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer border ${
            isFocusMode
              ? "bg-cyan-500/20 border-cyan-400 text-cyan-300 shadow-sm shadow-cyan-500/20"
              : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800/60"
          }`}
        >
          {isFocusMode ? (
            <>
              <Minimize2 className="h-3 w-3 text-cyan-400" />
              <span>Exit</span>
            </>
          ) : (
            <>
              <Maximize2 className="h-3 w-3 text-zinc-400" />
              <span className="hidden sm:inline">Focus</span>
            </>
          )}
        </button>

        {/* Resign Button */}
        {!isGameOver && (
          <button
            type="button"
            onClick={handleResignClick}
            title={confirmResign ? "Click again to confirm Resign" : "Resign Game"}
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer border ${
              confirmResign
                ? "bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse"
                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-rose-400 hover:border-rose-500/30"
            }`}
          >
            <Flag className="h-3 w-3" />
            <span>{confirmResign ? "Confirm?" : "Resign"}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onFlipBoard}
          title="Flip Board"
          aria-label="Flip Board"
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition cursor-pointer"
        >
          <ArrowUpDown className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onExportPgn}
          title="Export PGN"
          aria-label="Export PGN"
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onShare}
          title="Share Game"
          aria-label="Share Game"
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition cursor-pointer"
        >
          <Share2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

export default BoardControls;
