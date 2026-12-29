import React from "react";
import { Award, Loader2 } from "lucide-react";
import type { EngineLoadState } from "../../services/stockfishService";

interface PlayerAccuracyCardProps {
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteName?: string;
  blackName?: string;
  analysisProgress?: { completed: number; total: number } | null;
  engineLoadState?: EngineLoadState;
}

export const PlayerAccuracyCard: React.FC<PlayerAccuracyCardProps> = ({
  whiteAccuracy = 91.4,
  blackAccuracy = 76.9,
  whiteName = "Dhruvil",
  blackName = "KnightKing",
  analysisProgress = null,
  engineLoadState,
}) => {
  const isAnalyzing = Boolean(analysisProgress && analysisProgress.completed < analysisProgress.total);
  const isDownloadingEngine = Boolean(isAnalyzing && engineLoadState?.status === "downloading");
  const progressPct = isDownloadingEngine
    ? (engineLoadState?.percent ?? 0)
    : analysisProgress && analysisProgress.total > 0
      ? Math.round((analysisProgress.completed / analysisProgress.total) * 100)
      : 100;
  const advantageDelta = Math.round((whiteAccuracy - blackAccuracy) * 10) / 10;
  const isWhiteLeading = advantageDelta >= 0;

  return (
    <div className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-3 shadow-xl select-none space-y-2.5 shrink-0">
      {/* Top Header */}
      <div className="flex items-center justify-between pb-1.5 border-b border-zinc-800/80 text-[11px]">
        <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-white">
          <Award className="h-3.5 w-3.5 text-cyan-400" />
          <span>Accuracy</span>
        </div>
        {isDownloadingEngine && engineLoadState ? (
          <span
            title={
              engineLoadState.totalBytes > 0
                ? `${(engineLoadState.loadedBytes / 1_048_576).toFixed(1)} / ${(engineLoadState.totalBytes / 1_048_576).toFixed(1)} MB`
                : undefined
            }
            className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-cyan-300"
          >
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>Downloading {engineLoadState.percent}%</span>
          </span>
        ) : isAnalyzing && analysisProgress ? (
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-cyan-300">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>
              {analysisProgress.completed}/{analysisProgress.total}
            </span>
          </span>
        ) : (
          <span
            className={`font-semibold text-[10px] font-mono ${
              isWhiteLeading ? "text-cyan-400" : "text-rose-400"
            }`}
          >
            {isWhiteLeading ? `+${advantageDelta.toFixed(1)}% Lead` : `${advantageDelta.toFixed(1)}% Lead`}
          </span>
        )}
      </div>

      {isAnalyzing && (
        <div className="h-1 w-full rounded-full bg-zinc-800/90 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-cyan-500 to-[#22d3ee] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Accuracy Badges for Both Players */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        {/* White Player */}
        <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#121724] border border-cyan-500/25">
          <div className="flex flex-col min-w-0">
            <span className="text-[10px] text-zinc-400 truncate leading-tight">
              {whiteName} (W)
            </span>
            <span className="text-base font-extrabold text-white mt-0.5 tabular-nums">
              {whiteAccuracy.toFixed(1)}%
            </span>
          </div>
          <div className="w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.6)] shrink-0" />
        </div>

        {/* Black Player */}
        <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#121724] border border-zinc-800/80">
          <div className="flex flex-col min-w-0">
            <span className="text-[10px] text-zinc-400 truncate leading-tight">
              {blackName} (B)
            </span>
            <span className="text-base font-extrabold text-zinc-200 mt-0.5 tabular-nums">
              {blackAccuracy.toFixed(1)}%
            </span>
          </div>
          <div className="w-2 h-2 rounded-full bg-zinc-500 shrink-0" />
        </div>
      </div>
    </div>
  );
};

export default PlayerAccuracyCard;
