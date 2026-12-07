import { Chess } from "chess.js";
import { ECO_BOOK_MAX_PLY, isEcoBookPosition } from "../data/ecoBook.js";

export type MoveClassificationType =
  | "brilliant"
  | "great"
  | "best"
  | "excellent"
  | "good"
  | "book"
  | "inaccuracy"
  | "mistake"
  | "miss"
  | "blunder";

export interface StockfishEvaluation {
  cp?: number; // Centipawns from White's perspective (+ = White advantage)
  mate?: number; // Moves to checkmate from White's perspective (+ = White mates, 0 = terminal mate)
  bestMove?: string; // UCI long algebraic notation, e.g. "e2e4"
  pv?: string[]; // Principal variation UCI moves
  depth?: number;
  nodes?: number;
  wdl?: [number, number, number]; // White win / draw / Black win per-mille [0..1000]
  secondBestCp?: number;
  secondBestMate?: number;
}

export interface EvaluatedMove {
  moveNumber: number;
  ply: number;
  san: string;
  from: string;
  to: string;
  color: "w" | "b";
  fen: string;
  evalBefore: StockfishEvaluation;
  evalAfter: StockfishEvaluation;
  classification: MoveClassificationType;
  accuracy: number;
}

export interface ClassifyMoveOptions {
  fenBefore?: string;
  fenAfter?: string;
  playedUci?: string;
}

const CP_CEILING = 1000; // Matches lichess-org/scalachess Eval.Cp.CEILING

const PIECE_VALUES: Record<string, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 0,
};

function sumMaterialWhitePerspective(chess: Chess): number {
  let score = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const val = PIECE_VALUES[sq.type] ?? 0;
      score += sq.color === "w" ? val : -val;
    }
  }
  return score;
}

/**
 * Detect whether the played move leaves material sacrificed compared to before the move.
 */
function isMaterialSacrifice(fenBefore: string, fenAfter: string, color: "w" | "b"): boolean {
  try {
    const before = new Chess(fenBefore);
    const after = new Chess(fenAfter);
    const sign = color === "w" ? 1 : -1;
    const matBefore = sumMaterialWhitePerspective(before) * sign;
    const matAfter = sumMaterialWhitePerspective(after) * sign;

    const oppMoves = after.moves({ verbose: true });
    let maxCaptureValue = 0;
    for (const m of oppMoves) {
      if (m.captured) {
        const capVal = PIECE_VALUES[m.captured] ?? 0;
        if (capVal > maxCaptureValue) {
          maxCaptureValue = capVal;
        }
      }
    }

    if (maxCaptureValue < 300) return false;
    const netAfterRecapture = matAfter - maxCaptureValue;
    return netAfterRecapture <= matBefore - 150;
  } catch {
    return false;
  }
}

/**
 * Lichess scalachess WinPercent.winningChances in [-1, +1] (PR #11148), clamped at Cp.CEILING = 1000.
 */
export function winningChances(cp: number): number {
  const ceiled = Math.max(-CP_CEILING, Math.min(CP_CEILING, cp));
  const raw = 2 / (1 + Math.exp(-0.00368208 * ceiled)) - 1;
  return Math.max(-1, Math.min(1, raw));
}

/**
 * Lichess scalachess WinPercent.fromCentiPawns in [0, 100].
 */
export function winChance(cp: number): number {
  return 50 + 50 * winningChances(cp);
}

/**
 * Convert a StockfishEvaluation into White WinPercent [0, 100], matching scalachess WinPercent.fromScore.
 */
export function evalToWinChance(ev: StockfishEvaluation): number {
  if (ev.mate !== undefined) {
    if (ev.mate !== 0) {
      return winChance(ev.mate > 0 ? CP_CEILING : -CP_CEILING);
    }
    if (ev.wdl) {
      if (ev.wdl[0] > ev.wdl[2]) return winChance(CP_CEILING);
      if (ev.wdl[2] > ev.wdl[0]) return winChance(-CP_CEILING);
      return 50;
    }
  }
  if (ev.cp !== undefined) {
    return winChance(ev.cp);
  }
  if (ev.wdl) {
    return (ev.wdl[0] + 0.5 * ev.wdl[1]) / 10;
  }
  return 50;
}

function evalToRawCp(ev: StockfishEvaluation): number {
  if (ev.mate !== undefined) {
    if (ev.mate > 0) return 2000;
    if (ev.mate < 0) return -2000;
    if (ev.wdl) return ev.wdl[0] >= ev.wdl[2] ? 2000 : -2000;
  }
  return Math.max(-2000, Math.min(2000, ev.cp ?? 0));
}

/**
 * Lichess AccuracyPercent.fromWinPercents (0-100%) with uncertainty bonus (+1).
 */
export function calculateMoveAccuracy(
  winChanceBefore: number,
  winChanceAfter: number,
  color: "w" | "b"
): number {
  const before = color === "w" ? winChanceBefore : 100 - winChanceBefore;
  const after = color === "w" ? winChanceAfter : 100 - winChanceAfter;
  if (after >= before) return 100;
  const winDiff = before - after;
  const raw =
    103.1668100711649 * Math.exp(-0.04354415386753951 * winDiff) -
    3.166924740191411 +
    1;
  return Math.min(100, Math.max(0, Math.round(raw * 10) / 10));
}

function populationStdDev(values: number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, x) => sum + (x - mean) * (x - mean), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Exact lichess-org/lila AccuracyPercent.gameAccuracy:
 * 50/50 blend of sliding-window volatility-weighted mean and harmonic mean (floor 1).
 */
export function calculateGameAccuracy(moves: EvaluatedMove[], color: "w" | "b"): number {
  if (moves.length === 0) return 100;

  const allWinPercents = [
    evalToWinChance(moves[0].evalBefore),
    ...moves.map((m) => evalToWinChance(m.evalAfter)),
  ];

  const windowSize = Math.max(2, Math.min(8, Math.floor(moves.length / 10)));
  const padCount = Math.max(0, Math.min(windowSize, allWinPercents.length) - 2);
  const firstWindow = allWinPercents.slice(0, windowSize);
  const windows: number[][] = Array.from({ length: padCount }, () => firstWindow);

  for (let k = 0; k <= allWinPercents.length - windowSize; k++) {
    windows.push(allWinPercents.slice(k, k + windowSize));
  }

  let weightedSum = 0;
  let weightTotal = 0;
  let reciprocalSum = 0;
  let sideCount = 0;

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (m.color !== color) continue;

    const winWindow = windows[i] ?? firstWindow;
    const weight = Math.max(0.5, Math.min(12, populationStdDev(winWindow)));

    weightedSum += m.accuracy * weight;
    weightTotal += weight;
    reciprocalSum += 1 / Math.max(1, m.accuracy);
    sideCount += 1;
  }

  if (sideCount === 0) return 100;

  const weightedMean = weightTotal > 0 ? weightedSum / weightTotal : 100;
  const harmonicMean = sideCount / reciprocalSum;
  const blended = (weightedMean + harmonicMean) / 2;
  return Math.min(100, Math.max(0, Math.round(blended * 10) / 10));
}

/**
 * Classify a move using MultiPV-2 engine evaluations, Lichess Advice.scala CpAdvice/MateAdvice rules,
 * and the 7,982-position ECO opening book.
 */
export function classifyMove(
  ply: number,
  _san: string,
  color: "w" | "b",
  evalBefore: StockfishEvaluation,
  evalAfter: StockfishEvaluation,
  _isCapture?: boolean,
  _isCheck?: boolean,
  isCheckmate = false,
  options?: ClassifyMoveOptions
): { classification: MoveClassificationType; accuracy: number } {
  if (isCheckmate) {
    return { classification: "best", accuracy: 100 };
  }

  const wcBefore = evalToWinChance(evalBefore);
  const wcAfter = evalToWinChance(evalAfter);

  const playerWcBefore = color === "w" ? wcBefore : 100 - wcBefore;
  const playerWcAfter = color === "w" ? wcAfter : 100 - wcAfter;
  const winLoss = Math.max(0, playerWcBefore - playerWcAfter);

  const sign = color === "w" ? 1 : -1;
  const prevPovCp = evalToRawCp(evalBefore) * sign;
  const nextPovCp = evalToRawCp(evalAfter) * sign;
  const cpLoss = Math.max(0, prevPovCp - nextPovCp);

  const isEngineBest = Boolean(
    options?.playedUci && evalBefore.bestMove && options.playedUci === evalBefore.bestMove
  );

  const accuracy = isEngineBest ? 100 : calculateMoveAccuracy(wcBefore, wcAfter, color);

  const hadMateForPlayer =
    evalBefore.mate !== undefined &&
    evalBefore.mate !== 0 &&
    (color === "w" ? evalBefore.mate > 0 : evalBefore.mate < 0);
  const hadMateAgainstPlayer =
    evalBefore.mate !== undefined &&
    evalBefore.mate !== 0 &&
    (color === "w" ? evalBefore.mate < 0 : evalBefore.mate > 0);
  const stillHasMateForPlayer =
    evalAfter.mate !== undefined &&
    evalAfter.mate !== 0 &&
    (color === "w" ? evalAfter.mate > 0 : evalAfter.mate < 0);
  const walkedIntoMate =
    evalAfter.mate !== undefined &&
    evalAfter.mate !== 0 &&
    (color === "w" ? evalAfter.mate < 0 : evalAfter.mate > 0);

  // Full Lichess ECO opening book check (blocks dubious lines / opening blunders)
  if (ply <= ECO_BOOK_MAX_PLY && options?.fenAfter && winLoss < 5.0 && !walkedIntoMate) {
    if (isEcoBookPosition(options.fenAfter)) {
      return { classification: "book", accuracy: 100 };
    }
  }

  // Brilliant Move (!!): Top-quality true piece sacrifice when not already completely winning
  if (
    options?.fenBefore &&
    options?.fenAfter &&
    (isEngineBest || winLoss <= 1.0) &&
    playerWcBefore < 88 &&
    playerWcAfter >= 50 &&
    isMaterialSacrifice(options.fenBefore, options.fenAfter, color)
  ) {
    return { classification: "brilliant", accuracy: 100 };
  }

  // Great Move (!): Engine #1 move where 2nd-best move drops >= 10% win chance
  if (isEngineBest && playerWcBefore < 88 && playerWcAfter >= 45) {
    if (evalBefore.secondBestCp !== undefined || evalBefore.secondBestMate !== undefined) {
      const secondWcWhite = evalToWinChance({
        cp: evalBefore.secondBestCp,
        mate: evalBefore.secondBestMate,
      });
      const secondPlayerWc = color === "w" ? secondWcWhite : 100 - secondWcWhite;
      if (playerWcAfter - secondPlayerWc >= 10.0) {
        return { classification: "great", accuracy: 100 };
      }
    }
  }

  // Lichess MateAdvice: MateDelayed -> never penalize (still a forced mate!)
  if (hadMateForPlayer && stillHasMateForPlayer) {
    return {
      classification: isEngineBest ? "best" : "excellent",
      accuracy: isEngineBest ? 100 : Math.max(95, accuracy),
    };
  }

  // Lichess MateAdvice: MateCreated (allowed forced mate when previously not mated)
  if (!hadMateAgainstPlayer && walkedIntoMate) {
    if (evalBefore.cp !== undefined && prevPovCp < -999) {
      return { classification: "inaccuracy", accuracy };
    }
    if (evalBefore.cp !== undefined && prevPovCp < -700) {
      return { classification: "mistake", accuracy };
    }
    return { classification: "blunder", accuracy };
  }

  // Lichess MateAdvice: MateLost (lost forced checkmate sequence)
  if (hadMateForPlayer && !stillHasMateForPlayer) {
    if (evalAfter.cp !== undefined && nextPovCp > 999) {
      return { classification: "inaccuracy", accuracy };
    }
    if (evalAfter.cp !== undefined && nextPovCp > 700) {
      return { classification: "mistake", accuracy };
    }
    if (playerWcAfter >= 50) {
      return { classification: "miss", accuracy };
    }
    return { classification: "blunder", accuracy };
  }

  // Positive classifications (< 5% win-chance loss, below Lichess's 0.1 Inaccuracy threshold)
  if (isEngineBest || (winLoss <= 0.5 && cpLoss <= 20)) {
    return { classification: "best", accuracy: isEngineBest ? 100 : accuracy };
  }
  if (winLoss <= 2.0) {
    return { classification: "excellent", accuracy };
  }
  if (winLoss < 5.0) {
    return { classification: "good", accuracy };
  }

  // Lichess Advice.scala CpAdvice thresholds: 5% Inaccuracy, 10% Mistake, 15% Blunder
  if (winLoss < 10.0) {
    return { classification: "inaccuracy", accuracy };
  }
  if (winLoss < 15.0) {
    return { classification: "mistake", accuracy };
  }
  if (playerWcBefore >= 72 && playerWcAfter >= 50) {
    return { classification: "miss", accuracy };
  }
  return { classification: "blunder", accuracy };
}
