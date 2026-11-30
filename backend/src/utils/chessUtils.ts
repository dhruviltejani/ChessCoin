import { Chess, DEFAULT_POSITION, validateFen, type Move } from "chess.js";
import { decodeTCN, encodeTCN, type Move as TcnMove } from "chess-tcn";

export const TCN_ALPHABET =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?{~}(^)[_]@#$,./&-*++=";

const TCN_CHAR_SET = new Set(TCN_ALPHABET.split(""));

export type GameResult = "1-0" | "0-1" | "1/2-1/2" | "*";

export type GameTermination =
  | "checkmate"
  | "resignation"
  | "timeout"
  | "stalemate"
  | "threefold_repetition"
  | "insufficient_material"
  | "fifty_move_rule"
  | "agreement"
  | "aborted"
  | "unknown";

export interface RawMoveInput {
  from: string;
  to: string;
  promotion?: "q" | "r" | "b" | "n";
}

export interface ReplayGameInput {
  initialFen?: string;
  tcn?: string;
  moves?: Array<string | RawMoveInput>;
  moveTimestampsMs?: number[];
  headers?: Record<string, string>;
  resultOverride?: GameResult;
  terminationOverride?: GameTermination;
}

export interface ReplayedMove {
  ply: number;
  moveNumber: number;
  color: "w" | "b";
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: "q" | "r" | "b" | "n";
  captured?: string;
  fenAfter: string;
}

export interface ReplayGameSuccess {
  valid: true;
  initialFen: string;
  finalFen: string;
  tcn: string;
  pgn: string;
  plyCount: number;
  moves: ReplayedMove[];
  isGameOver: boolean;
  turn: "w" | "b";
  derivedResult: GameResult;
  derivedTermination: GameTermination | null;
}

export interface ReplayGameFailure {
  valid: false;
  error: string;
}

export type ReplayGameOutput = ReplayGameSuccess | ReplayGameFailure;

/**
 * Validate that a TCN string has even length and only uses characters in Chess.com's TCN alphabet.
 */
export function isValidTcn(tcn: string): boolean {
  if (typeof tcn !== "string" || tcn.length % 2 !== 0) {
    return false;
  }
  for (let i = 0; i < tcn.length; i++) {
    if (!TCN_CHAR_SET.has(tcn[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Encode an array of moves into Chess.com's 2-character-per-ply TCN format.
 */
export function encodeMovesToTcn(moves: RawMoveInput[]): string {
  const tcnMoves: TcnMove[] = moves.map((mv) => ({
    from: mv.from,
    to: mv.to,
    ...(mv.promotion ? { promotion: mv.promotion } : {}),
  }));
  return encodeTCN(tcnMoves);
}

/**
 * Decode a validated TCN string into coordinate moves.
 */
export function decodeTcnToMoves(tcn: string): RawMoveInput[] {
  if (!isValidTcn(tcn)) {
    throw new Error("Invalid TCN move string");
  }
  const decoded = decodeTCN(tcn);
  return decoded.map((mv) => {
    if (mv.drop || !mv.from || !mv.to) {
      throw new Error("Unsupported drop or malformed move in TCN string");
    }
    const promo =
      mv.promotion === "q" || mv.promotion === "r" || mv.promotion === "b" || mv.promotion === "n"
        ? mv.promotion
        : undefined;
    return {
      from: mv.from,
      to: mv.to,
      ...(promo ? { promotion: promo } : {}),
    };
  });
}

/**
 * Format remaining clock milliseconds as H:MM:SS for standard PGN {[%clk ...]} comments.
 */
export function formatPgnClock(ms: number): string {
  const safeSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function toPromotionPiece(p?: string): "q" | "r" | "b" | "n" | undefined {
  if (p === "q" || p === "r" || p === "b" || p === "n") {
    return p;
  }
  return undefined;
}

/**
 * Replay and authoritatively validate an entire move sequence or TCN string using chess.js.
 * Returns normalized TCN, FEN, move list, derived termination/result, and clock-annotated PGN.
 */
export function replayAndVerifyGame(input: ReplayGameInput): ReplayGameOutput {
  const startFen = input.initialFen?.trim() || DEFAULT_POSITION;
  const fenCheck = validateFen(startFen);
  if (!fenCheck.ok) {
    return { valid: false, error: `Invalid initial FEN: ${fenCheck.error || "unknown error"}` };
  }

  let moveInputs: Array<string | RawMoveInput>;
  if (typeof input.tcn === "string" && input.tcn.length > 0) {
    try {
      moveInputs = decodeTcnToMoves(input.tcn);
    } catch (err) {
      return { valid: false, error: err instanceof Error ? err.message : "Failed to decode TCN" };
    }
  } else if (Array.isArray(input.moves)) {
    moveInputs = input.moves;
  } else if (input.tcn === "") {
    moveInputs = [];
  } else {
    return { valid: false, error: "Either tcn or moves array must be provided" };
  }

  const chess = new Chess(startFen);
  const replayedMoves: ReplayedMove[] = [];
  const rawMovesForTcn: RawMoveInput[] = [];

  for (let i = 0; i < moveInputs.length; i++) {
    const rawMove = moveInputs[i];
    let executed: Move | null = null;
    try {
      executed = chess.move(rawMove);
    } catch {
      executed = null;
    }

    if (!executed) {
      return {
        valid: false,
        error: `Illegal move at ply ${i + 1}: ${typeof rawMove === "string" ? rawMove : `${rawMove.from}-${rawMove.to}`}`,
      };
    }

    const promo = toPromotionPiece(executed.promotion);
    rawMovesForTcn.push({
      from: executed.from,
      to: executed.to,
      ...(promo ? { promotion: promo } : {}),
    });

    if (
      Array.isArray(input.moveTimestampsMs) &&
      typeof input.moveTimestampsMs[i] === "number" &&
      Number.isFinite(input.moveTimestampsMs[i]) &&
      input.moveTimestampsMs[i] >= 0
    ) {
      chess.setComment(`[%clk ${formatPgnClock(input.moveTimestampsMs[i])}]`);
    }

    replayedMoves.push({
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
      color: executed.color,
      san: executed.san,
      uci: `${executed.from}${executed.to}${promo || ""}`,
      from: executed.from,
      to: executed.to,
      ...(promo ? { promotion: promo } : {}),
      ...(executed.captured ? { captured: executed.captured } : {}),
      fenAfter: executed.after,
    });
  }

  let derivedResult: GameResult = input.resultOverride || "*";
  let derivedTermination: GameTermination | null = input.terminationOverride || null;

  if (chess.isCheckmate()) {
    derivedResult = chess.turn() === "w" ? "0-1" : "1-0";
    derivedTermination = "checkmate";
  } else if (chess.isStalemate()) {
    derivedResult = "1/2-1/2";
    derivedTermination = "stalemate";
  } else if (chess.isThreefoldRepetition()) {
    derivedResult = "1/2-1/2";
    derivedTermination = "threefold_repetition";
  } else if (chess.isInsufficientMaterial()) {
    derivedResult = "1/2-1/2";
    derivedTermination = "insufficient_material";
  } else if (chess.isDraw()) {
    derivedResult = "1/2-1/2";
    derivedTermination = "fifty_move_rule";
  }

  if (startFen !== DEFAULT_POSITION) {
    chess.setHeader("SetUp", "1");
    chess.setHeader("FEN", startFen);
  }
  chess.setHeader("Event", input.headers?.Event || "ChessCoin Match");
  chess.setHeader("Site", input.headers?.Site || "ChessCoin");
  chess.setHeader("Result", derivedResult);

  if (input.headers) {
    for (const [key, value] of Object.entries(input.headers)) {
      if (value !== undefined && value !== null && value !== "") {
        chess.setHeader(key, value);
      }
    }
  }

  return {
    valid: true,
    initialFen: startFen,
    finalFen: chess.fen(),
    tcn: encodeMovesToTcn(rawMovesForTcn),
    pgn: chess.pgn(),
    plyCount: replayedMoves.length,
    moves: replayedMoves,
    isGameOver: chess.isGameOver(),
    turn: chess.turn(),
    derivedResult,
    derivedTermination,
  };
}
