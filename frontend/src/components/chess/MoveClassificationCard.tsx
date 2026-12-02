import React, { useMemo } from "react";
import type { EvaluatedMove, MoveClassificationType } from "../../services/stockfishService";
import ClassificationBadgeIcon from "./ClassificationBadgeIcon";
import {
  MOVE_CLASSIFICATION_META,
  MOVE_CLASSIFICATION_ORDER,
} from "../../lib/moveClassification";

interface MoveClassificationCardProps {
  moves: EvaluatedMove[];
  whiteName?: string;
  blackName?: string;
  className?: string;
  footer?: React.ReactNode;
}

export const MoveClassificationCard: React.FC<MoveClassificationCardProps> = ({
  moves,
  whiteName = "Dhruvil",
  blackName = "KnightKing",
  className = "",
  footer,
}) => {
  const counts = useMemo(() => {
    const table = {} as Record<MoveClassificationType, { w: number; b: number }>;
    for (const type of MOVE_CLASSIFICATION_ORDER) {
      table[type] = { w: 0, b: 0 };
    }
    for (const move of moves) {
      const bucket = table[move.classification];
      if (bucket) {
        bucket[move.color] += 1;
      }
    }
    return table;
  }, [moves]);

  return (
    <div
      className={`rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-3 shadow-xl flex flex-col select-none ${className}`}
    >
      {/* Table Header */}
      <div className="flex items-center justify-between pb-2 border-b border-zinc-800/80 text-[11px] shrink-0">
        <span className="font-bold text-white uppercase tracking-wider text-[11px]">
          Move Types
        </span>
        <div className="flex items-center gap-3 font-mono text-[10px] text-zinc-400 font-semibold">
          <span title={whiteName} className="w-11 text-right truncate">
            W ({whiteName.slice(0, 4)})
          </span>
          <span title={blackName} className="w-11 text-right truncate">
            B ({blackName.slice(0, 4)})
          </span>
        </div>
      </div>

      {/* Classification Rows */}
      <div className="flex-1 min-h-0 overflow-y-auto mt-1.5 pr-0.5 space-y-0.5 text-xs">
        {MOVE_CLASSIFICATION_ORDER.map((type) => {
          const meta = MOVE_CLASSIFICATION_META[type];
          const rowCounts = counts[type];

          return (
            <div
              key={type}
              className="flex items-center justify-between py-0.5 px-1.5 rounded-lg hover:bg-zinc-800/35 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <ClassificationBadgeIcon classification={type} size="sm" />
                <span className="text-zinc-200 font-medium text-xs truncate">
                  {meta.label}
                </span>
              </div>
              <div className="flex items-center gap-3 font-mono text-xs font-bold tabular-nums shrink-0">
                <span
                  className={`w-11 text-right ${
                    rowCounts.w > 0 ? "text-white" : "text-zinc-600"
                  }`}
                >
                  {rowCounts.w}
                </span>
                <span
                  className={`w-11 text-right ${
                    rowCounts.b > 0 ? "text-zinc-200" : "text-zinc-600"
                  }`}
                >
                  {rowCounts.b}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {footer && (
        <div className="pt-2.5 mt-2 border-t border-zinc-800/80 shrink-0">
          {footer}
        </div>
      )}
    </div>
  );
};

export default MoveClassificationCard;
