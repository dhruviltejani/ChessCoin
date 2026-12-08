import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, FileSpreadsheet } from "lucide-react";
import MovePlaybackControls, { type MovePlaybackControlsProps } from "./MovePlaybackControls";
import ClassificationBadgeIcon from "./ClassificationBadgeIcon";
import type { EvaluatedMove, MoveClassificationType } from "../../services/stockfishService";

interface NotationLedgerProps {
  moves: EvaluatedMove[];
  currentMoveIndex: number;
  onSelectMove: (index: number) => void;
  result?: string;
  title?: string;
  showClassifications?: boolean;
  showResultInHeader?: boolean;
  emptyMessage?: string;
  className?: string;
  playbackControls?: Omit<MovePlaybackControlsProps, "layout">;
  onCopyPgn?: () => Promise<boolean | void> | boolean | void;
}

// Render small badge icon for move classification
const RenderBadge: React.FC<{ classification: MoveClassificationType }> = ({ classification }) => (
  <span className="ml-1.5 inline-flex">
    <ClassificationBadgeIcon classification={classification} size="xs" />
  </span>
);

export const NotationLedger: React.FC<NotationLedgerProps> = ({
  moves,
  currentMoveIndex,
  onSelectMove,
  result = "1-0",
  title = "NOTATION LEDGER",
  showClassifications = true,
  showResultInHeader = true,
  emptyMessage = "Make a move to start ledger",
  className = "max-h-[220px]",
  playbackControls,
  onCopyPgn,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [pgnCopied, setPgnCopied] = useState(false);

  const handleCopyClick = async () => {
    if (!onCopyPgn) return;
    try {
      const outcome = await onCopyPgn();
      if (outcome !== false) {
        setPgnCopied(true);
        setTimeout(() => setPgnCopied(false), 2000);
      }
    } catch {
      // Ignore clipboard rejection in header badge
    }
  };

  // Group plies into full move turns (White + Black)
  const fullMoves: { moveNumber: number; white?: EvaluatedMove; black?: EvaluatedMove; whiteIdx?: number; blackIdx?: number }[] = [];
  for (let i = 0; i < moves.length; i += 2) {
    const white = moves[i];
    const black = moves[i + 1];
    fullMoves.push({
      moveNumber: Math.floor(i / 2) + 1,
      white,
      black,
      whiteIdx: i,
      blackIdx: i + 1 < moves.length ? i + 1 : undefined,
    });
  }

  const shortResult =
    showResultInHeader && moves.length > 0 && result ? result.trim().split(/\s+/)[0] : "";

  // Auto-scroll to active move (or top when viewing the starting position)
  useEffect(() => {
    if (!scrollRef.current) return;
    if (currentMoveIndex < 0) {
      scrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const activeEl = scrollRef.current.querySelector('[data-active="true"]');
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [currentMoveIndex]);

  return (
    <div
      className={`rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-3.5 shadow-xl flex flex-col select-none ${className}`}
    >
      {/* Top Header */}
      <div className="flex items-center justify-between pb-2.5 border-b border-zinc-800/80 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
            <FileSpreadsheet className="h-3 w-3" />
          </div>
          <h2 className="text-xs font-bold tracking-wider text-white uppercase">
            {title}
          </h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-semibold text-zinc-400 font-mono whitespace-nowrap">
            {fullMoves.length} Moves{shortResult ? ` (${shortResult})` : ""}
          </span>
          {onCopyPgn && moves.length > 0 && (
            <button
              type="button"
              onClick={() => void handleCopyClick()}
              title="Copy PGN to clipboard"
              aria-label="Copy PGN"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold transition cursor-pointer ${
                pgnCopied
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:text-white hover:border-cyan-500/40"
              }`}
            >
              {pgnCopied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3 text-cyan-400" />
                  <span>PGN</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Move History Table */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto mt-2 pr-1 space-y-0.5 text-xs">
        {fullMoves.length === 0 ? (
          <div className="h-full min-h-[100px] py-6 flex flex-col items-center justify-center text-zinc-500 text-xs">
            <span>{emptyMessage}</span>
          </div>
        ) : (
          fullMoves.map((fm) => {
            const isWhiteActive = currentMoveIndex === fm.whiteIdx;
            const isBlackActive = currentMoveIndex === fm.blackIdx;
            const isRowActive = isWhiteActive || isBlackActive;

            return (
              <div
                key={fm.moveNumber}
                data-active={isRowActive}
                className={`flex items-center py-1 px-2 rounded-lg transition-colors ${
                  isRowActive ? "bg-cyan-950/40 border border-cyan-500/30" : "hover:bg-zinc-800/30"
                }`}
              >
                {/* Move Number */}
                <span className="w-7 text-[11px] font-mono text-zinc-500 font-semibold shrink-0">
                  {fm.moveNumber}.
                </span>

                {/* White Move */}
                <div
                  onClick={() => fm.whiteIdx !== undefined && onSelectMove(fm.whiteIdx)}
                  className={`flex-1 flex items-center cursor-pointer px-1.5 py-0.5 rounded transition ${
                    isWhiteActive
                      ? "bg-cyan-500/20 text-cyan-300 font-bold"
                      : "text-zinc-200 hover:text-white"
                  }`}
                >
                  <span className="font-mono text-xs font-semibold">{fm.white?.san}</span>
                  {showClassifications && fm.white && (
                    <RenderBadge classification={fm.white.classification} />
                  )}
                </div>

                {/* Black Move */}
                <div
                  onClick={() => fm.blackIdx !== undefined && onSelectMove(fm.blackIdx)}
                  className={`flex-1 flex items-center cursor-pointer px-1.5 py-0.5 rounded transition ${
                    isBlackActive
                      ? "bg-cyan-500/20 text-cyan-300 font-bold"
                      : "text-zinc-300 hover:text-white"
                  }`}
                >
                  {fm.black && (
                    <>
                      <span className="font-mono text-xs font-semibold">{fm.black.san}</span>
                      {showClassifications && (
                        <RenderBadge classification={fm.black.classification} />
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Move Navigation & Auto-Play Controls */}
      {playbackControls && (
        <div className="pt-2.5 mt-2 border-t border-zinc-800/80 shrink-0">
          <MovePlaybackControls {...playbackControls} layout="stretch" />
        </div>
      )}
    </div>
  );
};

export default NotationLedger;
