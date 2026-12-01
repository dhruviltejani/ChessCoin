import React, { useEffect } from "react";
import { Crown, Eye, Handshake, Loader2, RotateCcw, Swords, Trophy, X } from "lucide-react";

export interface GameOverModalProps {
  isOpen: boolean;
  resultScore: string;
  termination?: string | null;
  viewerColor?: "w" | "b" | null;
  rated?: boolean;
  isReviewLoading?: boolean;
  reviewLabel?: string;
  newMatchLabel?: string;
  onReview: () => void;
  onNewMatch: () => void;
  onClose: () => void;
}

type ModalOutcome = "win" | "loss" | "draw" | "decisive";

const TERMINATION_LABELS: Record<string, string> = {
  checkmate: "Checkmate",
  resignation: "Resignation",
  time_forfeit: "Time Out",
  timeout: "Time Out",
  "time out": "Time Out",
  stalemate: "Stalemate",
  threefold_repetition: "Threefold Repetition",
  "draw by repetition": "Threefold Repetition",
  repetition: "Threefold Repetition",
  insufficient_material: "Insufficient Material",
  "insufficient material": "Insufficient Material",
  fifty_move_rule: "50-Move Rule",
  "50-move rule": "50-Move Rule",
  agreement: "Agreement",
  draw: "Agreement",
  abandoned: "Abandonment",
};

function formatTerminationReason(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const normalized = trimmed.toLowerCase();
  if (TERMINATION_LABELS[normalized]) {
    return TERMINATION_LABELS[normalized];
  }
  if (normalized.endsWith("resigned")) {
    return "Resignation";
  }
  if (normalized.includes("_")) {
    return normalized
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }
  return trimmed;
}

function formatScoreDisplay(score: string): string {
  if (score.startsWith("1-0")) return "1 - 0";
  if (score.startsWith("0-1")) return "0 - 1";
  if (score.startsWith("1/2-1/2")) return "½ - ½";
  return score;
}

function resolveWinnerColor(score: string): "w" | "b" | null {
  if (score.startsWith("1-0")) return "w";
  if (score.startsWith("0-1")) return "b";
  return null;
}

interface OutcomeTheme {
  topLineClass: string;
  auraClass: string;
  iconOuterClass: string;
  iconInnerClass: string;
  scoreBadgeClass: string;
  Icon: React.ComponentType<{ className?: string }>;
}

function getOutcomeTheme(outcome: ModalOutcome): OutcomeTheme {
  switch (outcome) {
    case "win":
      return {
        topLineClass: "from-transparent via-emerald-400/80 to-transparent",
        auraClass:
          "bg-[radial-gradient(ellipse_80%_70%_at_50%_0%,rgba(16,185,129,0.22),transparent_75%)]",
        iconOuterClass: "bg-emerald-500/10 border-emerald-400/30 shadow-[0_0_32px_rgba(16,185,129,0.22)]",
        iconInnerClass: "bg-emerald-500/15 border-emerald-400/45 text-emerald-300",
        scoreBadgeClass: "bg-emerald-500/12 border-emerald-500/35 text-emerald-300",
        Icon: Trophy,
      };
    case "loss":
      return {
        topLineClass: "from-transparent via-cyan-400/50 to-transparent",
        auraClass: "",
        iconOuterClass: "bg-white/[0.04] border-white/[0.1]",
        iconInnerClass: "bg-[#1a1f2b] border-white/[0.12] text-zinc-200",
        scoreBadgeClass: "bg-[#161b24] border-white/[0.12] text-zinc-200",
        Icon: Swords,
      };
    case "draw":
      return {
        topLineClass: "from-transparent via-amber-400/75 to-transparent",
        auraClass:
          "bg-[radial-gradient(ellipse_80%_70%_at_50%_0%,rgba(251,191,36,0.18),transparent_75%)]",
        iconOuterClass: "bg-amber-500/10 border-amber-400/25 shadow-[0_0_32px_rgba(251,191,36,0.16)]",
        iconInnerClass: "bg-amber-500/15 border-amber-400/40 text-amber-300",
        scoreBadgeClass: "bg-amber-500/12 border-amber-500/35 text-amber-300",
        Icon: Handshake,
      };
    default:
      return {
        topLineClass: "from-transparent via-cyan-400/80 to-transparent",
        auraClass:
          "bg-[radial-gradient(ellipse_80%_70%_at_50%_0%,rgba(0,188,212,0.22),transparent_75%)]",
        iconOuterClass: "bg-cyan-500/10 border-cyan-400/30 shadow-[0_0_32px_rgba(0,188,212,0.22)]",
        iconInnerClass: "bg-cyan-500/15 border-cyan-400/45 text-cyan-300",
        scoreBadgeClass: "bg-cyan-500/12 border-cyan-500/35 text-cyan-300",
        Icon: Crown,
      };
  }
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  isOpen,
  resultScore,
  termination,
  viewerColor = null,
  rated,
  isReviewLoading = false,
  reviewLabel = "Review Match",
  newMatchLabel = "New Match",
  onReview,
  onNewMatch,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const winnerColor = resolveWinnerColor(resultScore);
  const outcome: ModalOutcome =
    winnerColor === null
      ? "draw"
      : viewerColor
      ? winnerColor === viewerColor
        ? "win"
        : "loss"
      : "decisive";

  const theme = getOutcomeTheme(outcome);
  const OutcomeIcon = theme.Icon;
  const formattedScore = formatScoreDisplay(resultScore);
  const reason = formatTerminationReason(termination);

  const resultHeadline =
    winnerColor === "w" ? "White Won" : winnerColor === "b" ? "Black Won" : "Draw";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="game-over-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[390px] rounded-2xl bg-gradient-to-b from-[#161a23] via-[#12141a] to-[#0e1015] border border-white/[0.09] shadow-[0_24px_64px_rgba(0,0,0,0.75)] overflow-hidden relative"
      >
        {/* Top Accent Hairline */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${theme.topLineClass}`}
        />

        {/* Atmospheric Outcome Aura */}
        {theme.auraClass && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 h-44 ${theme.auraClass}`}
          />
        )}

        {/* Top Bar */}
        <div
          className={`relative z-10 flex items-center px-4 pt-3.5 pb-1 ${
            rated !== undefined ? "justify-between" : "justify-end"
          }`}
        >
          {rated !== undefined && (
            <span
              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider border shrink-0 ${
                rated
                  ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-300"
                  : "bg-zinc-800/80 border-white/[0.08] text-zinc-400"
              }`}
            >
              {rated ? "Rated" : "Casual"}
            </span>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Center Result Showcase */}
        <div className="relative z-10 px-6 pt-3 pb-6 flex flex-col items-center text-center">
          <div
            className={`w-16 h-16 rounded-2xl border p-1.5 flex items-center justify-center mb-4 ${theme.iconOuterClass}`}
          >
            <div
              className={`w-full h-full rounded-xl border flex items-center justify-center ${theme.iconInnerClass}`}
            >
              <OutcomeIcon className="w-7 h-7 stroke-[2.2]" />
            </div>
          </div>

          <h2
            id="game-over-modal-title"
            className="text-2xl sm:text-[28px] font-black tracking-tight text-white leading-none"
          >
            {resultHeadline}
          </h2>

          <p className="mt-2 text-sm text-zinc-400 font-medium">
            {reason ? (
              <>
                by <span className="text-zinc-100 font-semibold">{reason}</span>
              </>
            ) : (
              "Match Finished"
            )}
          </p>

          {/* Clean Score Divider */}
          <div className="mt-5 flex items-center gap-3 w-full">
            <div className="h-px flex-1 bg-white/[0.07]" />
            <span
              className={`px-3.5 py-1 rounded-full font-mono text-xs font-extrabold tracking-widest border ${theme.scoreBadgeClass}`}
            >
              {formattedScore}
            </span>
            <div className="h-px flex-1 bg-white/[0.07]" />
          </div>
        </div>

        {/* Footer Actions: Review & New Match */}
        <div className="relative z-10 px-6 pb-6 pt-1">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={isReviewLoading}
              onClick={onReview}
              className="py-3 px-4 rounded-xl border border-cyan-500/35 bg-[#151c28] hover:bg-cyan-500/15 hover:border-cyan-400/60 text-cyan-200 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition cursor-pointer disabled:opacity-60"
            >
              {isReviewLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
              <span>{isReviewLoading ? "Saving..." : reviewLabel}</span>
            </button>

            <button
              type="button"
              onClick={onNewMatch}
              className="py-3 px-4 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-[0_4px_22px_rgba(0,188,212,0.3)] active:scale-[0.98] transition cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 stroke-[2.3]" />
              <span>{newMatchLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default GameOverModal;
