import { Chess } from "chess.js";
import type { MoveClassificationType, StockfishEvaluation } from "../services/stockfishService";

export interface ClassificationMeta {
  type: MoveClassificationType;
  label: string;
  symbol: string;
  description: string;
  badgeClass: string;
  pillClass: string;
  squareHighlight?: string;
}

export const MOVE_CLASSIFICATION_ORDER: MoveClassificationType[] = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "book",
  "inaccuracy",
  "mistake",
  "miss",
  "blunder",
];

export const MOVE_CLASSIFICATION_META: Record<MoveClassificationType, ClassificationMeta> = {
  brilliant: {
    type: "brilliant",
    label: "Brilliant",
    symbol: "!!",
    description: "A strong, creative sacrifice that keeps or improves your advantage.",
    badgeClass: "bg-cyan-500/20 text-cyan-300 border-cyan-400",
    pillClass: "bg-cyan-500/15 text-cyan-200 border-cyan-400/50",
    squareHighlight: "rgba(34, 211, 238, 0.42)",
  },
  great: {
    type: "great",
    label: "Great",
    symbol: "!",
    description: "The only strong move that holds or seizes the advantage.",
    badgeClass: "bg-sky-500/20 text-sky-300 border-sky-400",
    pillClass: "bg-sky-500/15 text-sky-200 border-sky-400/50",
    squareHighlight: "rgba(56, 189, 248, 0.38)",
  },
  best: {
    type: "best",
    label: "Best",
    symbol: "★",
    description: "The top engine move in this position.",
    badgeClass: "bg-[#81b64c] text-white border-[#96c95f]/60",
    pillClass: "bg-[#81b64c]/20 text-[#a8dc71] border-[#81b64c]/55",
    squareHighlight: "rgba(129, 182, 76, 0.36)",
  },
  excellent: {
    type: "excellent",
    label: "Excellent",
    symbol: "✓",
    description: "Nearly as accurate as the engine's top choice.",
    badgeClass: "bg-green-500/20 text-green-300 border-green-500/45",
    pillClass: "bg-green-500/15 text-green-200 border-green-500/40",
    squareHighlight: "rgba(34, 197, 94, 0.32)",
  },
  good: {
    type: "good",
    label: "Good",
    symbol: "✓",
    description: "A solid developing or positional move.",
    badgeClass: "bg-lime-500/15 text-lime-300 border-lime-500/40",
    pillClass: "bg-lime-500/10 text-lime-200 border-lime-500/35",
    squareHighlight: "rgba(132, 204, 22, 0.28)",
  },
  book: {
    type: "book",
    label: "Book",
    symbol: "B",
    description: "Standard opening theory.",
    badgeClass: "bg-amber-600/25 text-amber-300 border-amber-500/45",
    pillClass: "bg-amber-500/15 text-amber-200 border-amber-500/40",
  },
  inaccuracy: {
    type: "inaccuracy",
    label: "Inaccuracy",
    symbol: "?!",
    description: "Slightly imprecise; a stronger continuation was available.",
    badgeClass: "bg-amber-500/20 text-amber-300 border-amber-400",
    pillClass: "bg-amber-500/15 text-amber-200 border-amber-400/50",
    squareHighlight: "rgba(245, 158, 11, 0.36)",
  },
  mistake: {
    type: "mistake",
    label: "Mistake",
    symbol: "?",
    description: "Gives away a noticeable chunk of advantage.",
    badgeClass: "bg-orange-500/25 text-orange-300 border-orange-500/55",
    pillClass: "bg-orange-500/15 text-orange-200 border-orange-500/50",
    squareHighlight: "rgba(249, 115, 22, 0.4)",
  },
  miss: {
    type: "miss",
    label: "Miss",
    symbol: "×",
    description: "Missed a winning tactic or strong follow-up.",
    badgeClass: "bg-rose-500/20 text-rose-300 border-rose-400/60",
    pillClass: "bg-rose-500/15 text-rose-200 border-rose-400/50",
    squareHighlight: "rgba(251, 113, 133, 0.42)",
  },
  blunder: {
    type: "blunder",
    label: "Blunder",
    symbol: "??",
    description: "A critical error that severely worsens the position.",
    badgeClass: "bg-red-500/25 text-red-300 border-red-500/60",
    pillClass: "bg-red-500/15 text-red-200 border-red-500/50",
    squareHighlight: "rgba(239, 68, 68, 0.45)",
  },
};

/**
 * Convert a UCI engine bestMove string (e.g. "g1f3") to readable SAN using the position before the move.
 */
export function formatBestMoveSan(
  fenBefore: string | undefined,
  bestMoveUci: string | undefined
): string | null {
  if (!fenBefore || !bestMoveUci || bestMoveUci.length < 4) return null;
  try {
    const chess = new Chess(fenBefore);
    const from = bestMoveUci.slice(0, 2);
    const to = bestMoveUci.slice(2, 4);
    const promotion = bestMoveUci.length > 4 ? bestMoveUci[4] : undefined;
    const mv = chess.move({ from, to, ...(promotion ? { promotion } : {}) });
    return mv ? mv.san : bestMoveUci;
  } catch {
    return bestMoveUci;
  }
}

/**
 * Format a UCI principal variation (e.g. ["g1f3", "b8c6", "f1b5"]) into readable SAN continuation.
 */
export function formatPvLineSan(
  fen: string | undefined,
  pvUcis: string[] | undefined,
  maxPlies = 5
): string | null {
  if (!fen || !pvUcis || pvUcis.length === 0) return null;
  try {
    const chess = new Chess(fen);
    const parts: string[] = [];
    const limit = Math.min(maxPlies, pvUcis.length);

    for (let i = 0; i < limit; i++) {
      const uci = pvUcis[i];
      if (!uci || uci.length < 4) break;
      const moveNum = chess.moveNumber();
      const turn = chess.turn();
      const from = uci.slice(0, 2);
      const to = uci.slice(2, 4);
      const promotion = uci.length > 4 ? uci[4] : undefined;
      const mv = chess.move({ from, to, ...(promotion ? { promotion } : {}) });
      if (!mv) break;

      if (turn === "w") {
        parts.push(`${moveNum}. ${mv.san}`);
      } else if (i === 0) {
        parts.push(`${moveNum}... ${mv.san}`);
      } else {
        parts.push(mv.san);
      }
    }

    return parts.length > 0 ? parts.join(" ") : null;
  } catch {
    return null;
  }
}

/**
 * Format a Stockfish evaluation into a compact human-readable string (e.g. "+1.4", "-0.3", "M3").
 */
export function formatEvalLabel(ev: StockfishEvaluation | undefined): string {
  if (!ev) return "0.0";
  if (ev.mate !== undefined) {
    if (ev.mate !== 0) {
      return ev.mate > 0 ? `M${ev.mate}` : `-M${Math.abs(ev.mate)}`;
    }
    if (ev.wdl) {
      if (ev.wdl[0] > ev.wdl[2]) return "1-0";
      if (ev.wdl[2] > ev.wdl[0]) return "0-1";
    }
    return "#";
  }
  const pawns = Math.round(((ev.cp ?? 0) / 100) * 10) / 10;
  if (pawns > 0) return `+${pawns.toFixed(1)}`;
  if (pawns === 0) return "0.0";
  return pawns.toFixed(1);
}
