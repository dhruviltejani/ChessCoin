import React, { useMemo } from "react";
import {
  ArrowLeft,
  ArrowUpDown,
  Loader2,
  Maximize2,
  Play,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import type { EngineLoadState, EvaluatedMove } from "../../services/stockfishService";
import PlayerAccuracyCard from "./PlayerAccuracyCard";
import MoveClassificationCard from "./MoveClassificationCard";
import NotationLedger from "./NotationLedger";
import type { MovePlaybackControlsProps } from "./MovePlaybackControls";
import ClassificationBadgeIcon from "./ClassificationBadgeIcon";
import {
  MOVE_CLASSIFICATION_META,
  formatBestMoveSan,
  formatEvalLabel,
  formatPvLineSan,
} from "../../lib/moveClassification";

interface GameReviewPanelProps {
  isReviewStarted: boolean;
  moves: EvaluatedMove[];
  historyFens: string[];
  currentMoveIndex: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteName: string;
  blackName: string;
  gameResult: string;
  analysisProgress: { completed: number; total: number } | null;
  engineLoadState?: EngineLoadState;
  engineDepth?: number | null;
  rightColumnHeight: number | undefined;
  playbackControls: Omit<MovePlaybackControlsProps, "layout">;
  onStartReview: () => void;
  onShowOverview: () => void;
  onReanalyze?: () => void;
  onSelectMove: (index: number) => void;
  onFlipBoard: () => void;
  onToggleFocusMode?: () => void;
  onCopyPgn?: () => Promise<boolean | void> | boolean | void;
}

export const GameReviewPanel: React.FC<GameReviewPanelProps> = ({
  isReviewStarted,
  moves,
  historyFens,
  currentMoveIndex,
  whiteAccuracy,
  blackAccuracy,
  whiteName,
  blackName,
  gameResult,
  analysisProgress,
  engineLoadState,
  engineDepth,
  rightColumnHeight,
  playbackControls,
  onStartReview,
  onShowOverview,
  onReanalyze,
  onSelectMove,
  onFlipBoard,
  onToggleFocusMode,
  onCopyPgn,
}) => {
  const isAnalyzing = Boolean(
    analysisProgress && analysisProgress.completed < analysisProgress.total
  );
  const isDownloadingEngine = Boolean(
    isAnalyzing && engineLoadState?.status === "downloading"
  );

  const activeMove =
    currentMoveIndex >= 0 ? (moves[currentMoveIndex] ?? null) : null;

  const activeMeta = activeMove
    ? MOVE_CLASSIFICATION_META[activeMove.classification]
    : null;

  const bestMoveSan = useMemo(() => {
    if (!activeMove) return null;
    const bestUci = activeMove.evalBefore.bestMove;
    if (!bestUci) return null;
    const promoMatch = activeMove.san.match(/=([QRBN])/i);
    const playedUci = `${activeMove.from}${activeMove.to}${promoMatch?.[1]?.toLowerCase() ?? ""}`;
    if (playedUci === bestUci) return null;
    return formatBestMoveSan(historyFens[currentMoveIndex], bestUci);
  }, [activeMove, historyFens, currentMoveIndex]);

  const bestLineSan = useMemo(() => {
    if (!activeMove || !bestMoveSan) return null;
    return formatPvLineSan(historyFens[currentMoveIndex], activeMove.evalBefore.pv, 5);
  }, [activeMove, bestMoveSan, historyFens, currentMoveIndex]);

  if (!isReviewStarted) {
    return (
      <div
        style={{ maxHeight: rightColumnHeight }}
        className="w-full lg:w-[290px] xl:w-[330px] shrink-0 flex flex-col gap-2.5"
      >
        <PlayerAccuracyCard
          whiteAccuracy={whiteAccuracy}
          blackAccuracy={blackAccuracy}
          whiteName={whiteName}
          blackName={blackName}
          analysisProgress={analysisProgress}
          engineLoadState={engineLoadState}
        />

        <MoveClassificationCard
          moves={moves}
          whiteName={whiteName}
          blackName={blackName}
          className="min-h-0"
          footer={
            <div className="space-y-2">
              <button
                type="button"
                onClick={onStartReview}
                className="w-full py-2.5 px-4 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-sm font-black tracking-wide flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/25 active:scale-[0.98] transition cursor-pointer"
              >
                <Play className="h-4 w-4 fill-zinc-950 stroke-[2.5]" />
                <span>Start Review</span>
              </button>

              <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-zinc-400 px-1">
                <span className="truncate">
                  {isDownloadingEngine && engineLoadState
                    ? `Downloading Stockfish (${(engineLoadState.loadedBytes / 1_048_576).toFixed(1)}/${(engineLoadState.totalBytes / 1_048_576).toFixed(1)} MB)`
                    : `Stockfish 19 NNUE${engineDepth ? ` • d${engineDepth}` : ""}`}
                </span>
                {onReanalyze && (
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={onReanalyze}
                    className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 font-semibold disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    <RefreshCw className={`h-3 w-3 ${isAnalyzing ? "animate-spin" : ""}`} />
                    <span>
                      {isDownloadingEngine
                        ? "Downloading..."
                        : isAnalyzing
                          ? "Analyzing..."
                          : "Deep Re-analyze"}
                    </span>
                  </button>
                )}
              </div>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div
      style={{ height: rightColumnHeight }}
      className="w-full lg:w-[290px] xl:w-[330px] shrink-0 flex flex-col gap-2.5 min-h-[300px] lg:min-h-0 animate-in fade-in duration-150"
    >
      {/* Top Bar: Summary back button, compact accuracies, Re-analyze, Flip & Focus */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[#0c101a]/95 border border-zinc-800/80 shrink-0">
        <button
          type="button"
          onClick={onShowOverview}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] font-semibold text-zinc-300 hover:text-white hover:border-zinc-700 transition cursor-pointer"
        >
          <ArrowLeft className="h-3 w-3 text-cyan-400" />
          <span>Summary</span>
        </button>

        <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold">
          {isDownloadingEngine && engineLoadState ? (
            <span className="inline-flex items-center gap-1 text-cyan-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>Engine {engineLoadState.percent}%</span>
            </span>
          ) : isAnalyzing && analysisProgress ? (
            <span className="inline-flex items-center gap-1 text-cyan-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>
                {analysisProgress.completed}/{analysisProgress.total}
              </span>
            </span>
          ) : (
            <>
              <span className="px-1.5 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/25 text-cyan-200 tabular-nums">
                W {whiteAccuracy.toFixed(1)}%
              </span>
              <span className="px-1.5 py-0.5 rounded bg-zinc-800/80 border border-zinc-700/60 text-zinc-300 tabular-nums">
                B {blackAccuracy.toFixed(1)}%
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          {onReanalyze && (
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={onReanalyze}
              title={`Run deeper Stockfish 19 NNUE analysis${engineDepth ? ` (currently depth ${engineDepth})` : ""}`}
              aria-label="Re-analyze Game"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-cyan-300 hover:bg-zinc-800/60 disabled:opacity-40 transition cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isAnalyzing ? "animate-spin" : ""}`} />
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
          {onToggleFocusMode && (
            <button
              type="button"
              onClick={onToggleFocusMode}
              title="Enter Focus Mode"
              aria-label="Focus Mode"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Active Move Review Card */}
      <div className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-3 shadow-xl shrink-0">
        {activeMove && activeMeta ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ClassificationBadgeIcon classification={activeMove.classification} size="md" />
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <span className="font-mono text-sm font-black text-white">
                    {activeMove.color === "w"
                      ? `${activeMove.moveNumber}.`
                      : `${activeMove.moveNumber}...`}{" "}
                    {activeMove.san}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${activeMeta.pillClass}`}
                  >
                    {activeMeta.label}
                  </span>
                </div>
              </div>
              <span className="font-mono text-[11px] font-bold text-zinc-300 bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded-md shrink-0 tabular-nums">
                {formatEvalLabel(activeMove.evalAfter)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <p className="text-zinc-400 leading-snug truncate">
                {bestMoveSan ? (
                  <>
                    Best move was{" "}
                    <span className="font-mono font-bold text-emerald-300">
                      {bestMoveSan}
                    </span>
                  </>
                ) : (
                  activeMeta.description
                )}
              </p>
              <span className="font-mono text-[10px] text-zinc-500 shrink-0 tabular-nums">
                {activeMove.accuracy.toFixed(0)}% acc
              </span>
            </div>

            {bestLineSan && (
              <p className="text-[10px] font-mono text-emerald-300/80 truncate pt-0.5 border-t border-zinc-800/70">
                Line: {bestLineSan}
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-zinc-400 py-0.5">
            <Sparkles className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
            <span>Starting position — step forward or press Play to review.</span>
          </div>
        )}
      </div>

      {/* Moves Ledger with Classifications & Playback Controls */}
      <NotationLedger
        title="MOVES"
        showClassifications={true}
        showResultInHeader={true}
        emptyMessage="No moves in game"
        className="flex-1 min-h-0 max-h-[280px] lg:max-h-none"
        moves={moves}
        currentMoveIndex={currentMoveIndex}
        onSelectMove={onSelectMove}
        result={gameResult === "In Progress" ? "1-0" : gameResult}
        playbackControls={playbackControls}
        onCopyPgn={onCopyPgn}
      />
    </div>
  );
};

export default GameReviewPanel;
