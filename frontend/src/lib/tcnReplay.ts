import { Chess } from "chess.js";
import { decodeTCN } from "chess-tcn";
import type { EvaluatedMove } from "../services/stockfishService";
import type { GameDetailResponse } from "./gamesApi";

export interface ReconstructedReplayState {
  initialFen: string;
  moves: EvaluatedMove[];
  fens: string[];
  finalGame: Chess;
  capturedByWhite: string[];
  capturedByBlack: string[];
  lastMove: { from: string; to: string } | null;
}

/**
 * Reconstruct board history, captured pieces, and cached evaluations from a saved game's TCN string.
 */
export function rebuildReplayStateFromGame(
  gameDetail: GameDetailResponse
): ReconstructedReplayState {
  const initialFen = gameDetail.initialFen;
  const chess = new Chess(initialFen);
  const fens: string[] = [chess.fen()];
  const moves: EvaluatedMove[] = [];
  const capturedByWhite: string[] = [];
  const capturedByBlack: string[] = [];
  const cachedMoves = gameDetail.analysis?.moveEvaluations || [];

  const decodedMoves = gameDetail.tcn ? decodeTCN(gameDetail.tcn) : [];

  for (let i = 0; i < decodedMoves.length; i++) {
    const raw = decodedMoves[i];
    if (!raw.from || !raw.to) continue;

    const executed = chess.move({
      from: raw.from,
      to: raw.to,
      ...(raw.promotion ? { promotion: raw.promotion } : {}),
    });

    if (!executed) break;

    if (executed.captured) {
      const sym = executed.captured.toUpperCase();
      if (executed.color === "w") {
        capturedByWhite.push(sym);
      } else {
        capturedByBlack.push(sym);
      }
    }

    const cached = cachedMoves[i];
    moves.push({
      moveNumber: Math.floor(i / 2) + 1,
      ply: i + 1,
      san: executed.san,
      from: executed.from,
      to: executed.to,
      color: executed.color,
      fen: executed.after,
      evalBefore: cached?.evalBefore ?? { cp: 0 },
      evalAfter: cached?.evalAfter ?? { cp: 0 },
      classification: cached?.classification ?? "good",
      accuracy: cached?.accuracy ?? 100,
    });

    fens.push(executed.after);
  }

  const last = moves[moves.length - 1];

  return {
    initialFen,
    moves,
    fens,
    finalGame: chess,
    capturedByWhite,
    capturedByBlack,
    lastMove: last ? { from: last.from, to: last.to } : null,
  };
}
