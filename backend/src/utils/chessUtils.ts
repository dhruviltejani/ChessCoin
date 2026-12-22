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

export interface ParsedTimeControl {
  timeControl: string;
  baseTimeMs: number;
  incrementMs: number;
}

/**
 * Parse a time control string (e.g. "600+0", "180+2", or "600") into normalized base/increment ms.
 */
export function parseTimeControl(timeControlRaw?: string): ParsedTimeControl {
  const raw = (timeControlRaw || "").trim();
  const plusMatch = raw.match(/^(\d+)\+(\d+)$/);
  if (plusMatch) {
    const baseSec = Number(plusMatch[1]);
    const incSec = Number(plusMatch[2]);
    if (Number.isFinite(baseSec) && Number.isFinite(incSec) && baseSec > 0 && incSec >= 0) {
      return {
        timeControl: `${baseSec}+${incSec}`,
        baseTimeMs: baseSec * 1000,
        incrementMs: incSec * 1000,
      };
    }
  }

  const suddenMatch = raw.match(/^(\d+)$/);
  if (suddenMatch) {
    const baseSec = Number(suddenMatch[1]);
    if (Number.isFinite(baseSec) && baseSec > 0) {
      return {
        timeControl: `${baseSec}+0`,
        baseTimeMs: baseSec * 1000,
        incrementMs: 0,
      };
    }
  }

  return {
    timeControl: "600+0",
    baseTimeMs: 600_000,
    incrementMs: 0,
  };
}

/**
 * Detect whether a non-PvP moveTimestampsMs array contains elapsed per-move think times
 * (from legacy client recordings or tests) rather than remaining clock milliseconds.
 */
export function isElapsedThinkTimeArray(
  timestamps: number[],
  baseTimeMs: number,
  incrementMs: number,
  mode?: string
): boolean {
  if (mode === "pvp" || timestamps.length === 0 || baseTimeMs <= 0) {
    return false;
  }

  let prevW = baseTimeMs;
  let prevB = baseTimeMs;
  let total = 0;

  for (let i = 0; i < timestamps.length; i++) {
    const val = timestamps[i];
    if (!Number.isFinite(val) || val < 0) continue;
    total += val;
    if (i % 2 === 0) {
      if (i > 0 && val > prevW + incrementMs) {
        return true;
      }
      prevW = val;
    } else {
      if (i > 1 && val > prevB + incrementMs) {
        return true;
      }
      prevB = val;
    }
  }

  const firstTiny = timestamps[0] < baseTimeMs * 0.5;
  const secondTiny = timestamps.length < 2 || timestamps[1] < baseTimeMs * 0.5;
  const maxBudget = baseTimeMs * 2 + incrementMs * timestamps.length;
  return firstTiny && secondTiny && total <= maxBudget;
}

/**
 * Normalize move timestamps into remaining clock milliseconds per ply for PGN {[%clk ...]} tags.
 */
export function toRemainingClockTimestampsMs(
  timestamps: number[] | undefined,
  timeControl?: string,
  mode?: string
): number[] {
  if (!Array.isArray(timestamps) || timestamps.length === 0) {
    return [];
  }

  const { baseTimeMs, incrementMs } = parseTimeControl(timeControl);
  if (!isElapsedThinkTimeArray(timestamps, baseTimeMs, incrementMs, mode)) {
    return timestamps.map((ms) => (Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : 0));
  }

  let whiteClock = baseTimeMs;
  let blackClock = baseTimeMs;
  const remaining: number[] = [];

  for (let i = 0; i < timestamps.length; i++) {
    const spent = Number.isFinite(timestamps[i]) && timestamps[i] >= 0 ? timestamps[i] : 0;
    if (i % 2 === 0) {
      whiteClock = Math.max(0, whiteClock - spent);
      if (i > 0) whiteClock += incrementMs;
      remaining.push(Math.round(whiteClock));
    } else {
      blackClock = Math.max(0, blackClock - spent);
      blackClock += incrementMs;
      remaining.push(Math.round(blackClock));
    }
  }

  return remaining;
}

/**
 * Extract per-side think times in milliseconds from either remaining clocks or elapsed timestamps.
 */
export function toThinkTimeTimestampsMs(
  timestamps: number[] | undefined,
  timeControl?: string,
  mode?: string
): { whiteThinkMs: number[]; blackThinkMs: number[] } {
  const whiteThinkMs: number[] = [];
  const blackThinkMs: number[] = [];
  if (!Array.isArray(timestamps) || timestamps.length === 0) {
    return { whiteThinkMs, blackThinkMs };
  }

  const { baseTimeMs, incrementMs } = parseTimeControl(timeControl);
  if (isElapsedThinkTimeArray(timestamps, baseTimeMs, incrementMs, mode)) {
    for (let i = 0; i < timestamps.length; i++) {
      const spent = Number.isFinite(timestamps[i]) && timestamps[i] >= 0 ? timestamps[i] : 0;
      if (i % 2 === 0) whiteThinkMs.push(spent);
      else blackThinkMs.push(spent);
    }
    return { whiteThinkMs, blackThinkMs };
  }

  let prevW = baseTimeMs;
  let prevB = baseTimeMs;
  for (let i = 0; i < timestamps.length; i++) {
    const rem = Number.isFinite(timestamps[i]) && timestamps[i] >= 0 ? timestamps[i] : 0;
    if (i % 2 === 0) {
      const spent = Math.max(0, prevW + (i > 0 ? incrementMs : 0) - rem);
      whiteThinkMs.push(spent);
      prevW = rem;
    } else {
      const spent = Math.max(0, prevB + incrementMs - rem);
      blackThinkMs.push(spent);
      prevB = rem;
    }
  }

  return { whiteThinkMs, blackThinkMs };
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

/**
 * Format a date into PGN UTC date format (YYYY.MM.DD).
 */
export function formatPgnDateUtc(dateInput: Date | string | number): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return "????.??.??";
  }
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}.${m}.${d}`;
}

/**
 * Format a date into PGN UTC time format (HH:MM:SS).
 */
export function formatPgnTimeUtc(dateInput: Date | string | number): string | null {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/**
 * Format a human-readable PGN Termination tag string.
 */
export function formatPgnTermination(
  termination: GameTermination | string | null | undefined,
  result: GameResult,
  whiteName: string,
  blackName: string
): string {
  if (result === "1-0") {
    switch (termination) {
      case "checkmate":
        return `${whiteName} won by checkmate`;
      case "resignation":
        return `${whiteName} won by resignation`;
      case "timeout":
        return `${whiteName} won on time`;
      case "aborted":
        return "Game aborted";
      default:
        return `${whiteName} won`;
    }
  }
  if (result === "0-1") {
    switch (termination) {
      case "checkmate":
        return `${blackName} won by checkmate`;
      case "resignation":
        return `${blackName} won by resignation`;
      case "timeout":
        return `${blackName} won on time`;
      case "aborted":
        return "Game aborted";
      default:
        return `${blackName} won`;
    }
  }
  if (result === "1/2-1/2") {
    switch (termination) {
      case "stalemate":
        return "Game drawn by stalemate";
      case "threefold_repetition":
        return "Game drawn by repetition";
      case "insufficient_material":
        return "Game drawn by insufficient material";
      case "fifty_move_rule":
        return "Game drawn by 50-move rule";
      case "agreement":
        return "Game drawn by agreement";
      default:
        return "Game drawn";
    }
  }
  return termination === "aborted" ? "Game aborted" : "Unterminated";
}

function sanitizePgnHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").replace(/"/g, "'").trim();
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

  const mergedHeaders: Record<string, string> = {
    Event: input.headers?.Event || "ChessCoin Match",
    Site: input.headers?.Site || "ChessCoin",
    ...(input.headers || {}),
    Result: derivedResult,
  };

  if (startFen !== DEFAULT_POSITION) {
    mergedHeaders.SetUp = "1";
    mergedHeaders.FEN = startFen;
  }

  for (const [key, value] of Object.entries(mergedHeaders)) {
    if (value !== undefined && value !== null && value !== "") {
      const sanitized = sanitizePgnHeaderValue(String(value));
      if (sanitized !== "") {
        chess.setHeader(key, sanitized);
      }
    }
  }

  let pgn = chess.pgn();
  if (replayedMoves.length === 0) {
    pgn = pgn.replace(/\n ([01*\/-]+)$/, "\n\n$1");
  }

  return {
    valid: true,
    initialFen: startFen,
    finalFen: chess.fen(),
    tcn: encodeMovesToTcn(rawMovesForTcn),
    pgn,
    plyCount: replayedMoves.length,
    moves: replayedMoves,
    isGameOver: chess.isGameOver(),
    turn: chess.turn(),
    derivedResult,
    derivedTermination,
  };
}

export interface CanonicalPgnParams {
  mode: string;
  rated?: boolean;
  eventName?: string;
  initialFen?: string;
  tcn: string;
  moveTimestampsMs?: number[];
  timeControl?: string;
  result: GameResult;
  termination?: GameTermination | string | null;
  whiteName: string;
  blackName: string;
  whiteRating?: number | null;
  blackRating?: number | null;
  startedAt?: Date | string | null;
  endedAt?: Date | string | null;
}

const VALID_TERMINATIONS = new Set<string>([
  "checkmate",
  "resignation",
  "timeout",
  "stalemate",
  "threefold_repetition",
  "insufficient_material",
  "fifty_move_rule",
  "agreement",
  "aborted",
  "unknown",
]);

/**
 * Build a complete, standard-compliant PGN string with normalized clock comments
 * and UTC start/end date & time tags from canonical game data.
 */
export function buildCanonicalGamePgn(params: CanonicalPgnParams): ReplayGameOutput {
  const tc = parseTimeControl(params.timeControl);
  const normalizedClocks = toRemainingClockTimestampsMs(
    params.moveTimestampsMs,
    tc.timeControl,
    params.mode
  );

  const startSource = params.startedAt ?? params.endedAt ?? null;
  const endSource = params.endedAt ?? null;
  const startDate = startSource ? formatPgnDateUtc(startSource) : null;
  const startTime = startSource ? formatPgnTimeUtc(startSource) : null;
  const endDate = endSource ? formatPgnDateUtc(endSource) : null;
  const endTime = endSource ? formatPgnTimeUtc(endSource) : null;

  const defaultEvent =
    params.mode === "pvp"
      ? params.rated
        ? "ChessCoin Rated PvP"
        : "ChessCoin Casual PvP"
      : params.mode === "league"
        ? "ChessCoin League Match"
        : params.mode === "bot"
          ? "ChessCoin Bot Match"
          : "ChessCoin Local Match";

  const headers: Record<string, string> = {
    Event: params.eventName || defaultEvent,
    Site: "ChessCoin",
    ...(startDate && startDate !== "????.??.??" ? { Date: startDate } : {}),
    White: params.whiteName || "White",
    Black: params.blackName || "Black",
    Result: params.result,
    ...(startDate && startDate !== "????.??.??" ? { UTCDate: startDate } : {}),
    ...(startTime ? { UTCTime: startTime, StartTime: startTime } : {}),
    ...(endDate && endDate !== "????.??.??" ? { EndDate: endDate } : {}),
    ...(endTime ? { EndTime: endTime } : {}),
    ...(startTime || endTime ? { Timezone: "UTC" } : {}),
    ...(params.whiteRating !== null && params.whiteRating !== undefined
      ? { WhiteElo: String(params.whiteRating) }
      : {}),
    ...(params.blackRating !== null && params.blackRating !== undefined
      ? { BlackElo: String(params.blackRating) }
      : {}),
    TimeControl: tc.timeControl,
    Termination: formatPgnTermination(
      params.termination,
      params.result,
      params.whiteName || "White",
      params.blackName || "Black"
    ),
  };

  const terminationOverride =
    params.termination && VALID_TERMINATIONS.has(params.termination)
      ? (params.termination as GameTermination)
      : undefined;

  return replayAndVerifyGame({
    initialFen: params.initialFen,
    tcn: params.tcn,
    moveTimestampsMs: normalizedClocks,
    headers,
    resultOverride: params.result,
    terminationOverride,
  });
}
