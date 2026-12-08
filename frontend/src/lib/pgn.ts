import { Chess, DEFAULT_POSITION } from "chess.js";

export type ClientGameResult = "1-0" | "0-1" | "1/2-1/2" | "*";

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

/**
 * Format a game termination string into a human-readable UI label.
 */
export function formatTerminationReason(raw?: string | null): string {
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

/**
 * Copy text to the user's clipboard using navigator.clipboard with an execCommand fallback.
 */
export async function copyTextToClipboard(text: string): Promise<void> {
  if (!text) {
    throw new Error("Nothing to copy");
  }

  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to execCommand fallback (e.g. HTTP LAN context or lost focus)
    }
  }

  if (typeof document === "undefined") {
    throw new Error("Clipboard is unavailable");
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);

  const selection = document.getSelection();
  const savedRange =
    selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);

  try {
    const copied = document.execCommand("copy");
    if (!copied) {
      throw new Error("Failed to copy PGN to clipboard");
    }
  } finally {
    document.body.removeChild(textarea);
    if (savedRange && selection) {
      selection.removeAllRanges();
      selection.addRange(savedRange);
    }
  }
}

function formatPgnClock(ms: number): string {
  const safeSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatPgnDateUtc(dateInput: Date | string | number): string | null {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return null;
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}.${m}.${d}`;
}

function formatPgnTimeUtc(dateInput: Date | string | number): string | null {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return null;
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function formatPgnTermination(
  termination: string | null | undefined,
  result: ClientGameResult,
  whiteName: string,
  blackName: string
): string {
  const normalized = (termination || "").trim().toLowerCase();
  if (result === "1-0") {
    if (normalized.includes("checkmate")) return `${whiteName} won by checkmate`;
    if (normalized.includes("resign")) return `${whiteName} won by resignation`;
    if (normalized.includes("time")) return `${whiteName} won on time`;
    if (normalized.includes("abort")) return "Game aborted";
    return `${whiteName} won`;
  }
  if (result === "0-1") {
    if (normalized.includes("checkmate")) return `${blackName} won by checkmate`;
    if (normalized.includes("resign")) return `${blackName} won by resignation`;
    if (normalized.includes("time")) return `${blackName} won on time`;
    if (normalized.includes("abort")) return "Game aborted";
    return `${blackName} won`;
  }
  if (result === "1/2-1/2") {
    if (normalized.includes("stalemate")) return "Game drawn by stalemate";
    if (normalized.includes("repetition")) return "Game drawn by repetition";
    if (normalized.includes("insufficient")) return "Game drawn by insufficient material";
    if (normalized.includes("fifty") || normalized.includes("50")) {
      return "Game drawn by 50-move rule";
    }
    if (normalized.includes("agreement") || normalized === "draw") {
      return "Game drawn by agreement";
    }
    return "Game drawn";
  }
  return normalized.includes("abort") ? "Game aborted" : "Unterminated";
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").replace(/"/g, "'").trim();
}

export interface BuildClientPgnParams {
  initialFen?: string;
  moves: Array<{ from: string; to: string; san?: string }>;
  moveTimestampsMs?: number[];
  eventName?: string;
  mode?: "bot" | "local" | "pvp";
  rated?: boolean;
  timeControl?: string;
  whiteName: string;
  blackName: string;
  whiteRating?: number | null;
  blackRating?: number | null;
  result?: ClientGameResult;
  termination?: string | null;
  startedAt?: Date | string | null;
  endedAt?: Date | string | null;
}

/**
 * Build a complete PGN string on the client with UTC date/time tags and {[%clk ...]} comments.
 */
export function buildClientPgn(params: BuildClientPgnParams): string {
  const startFen = params.initialFen?.trim() || DEFAULT_POSITION;
  const chess = new Chess(startFen);

  for (let i = 0; i < params.moves.length; i++) {
    const mv = params.moves[i];
    const promoMatch = mv.san?.match(/=([QRBN])/i);
    const promo = promoMatch?.[1]?.toLowerCase() as "q" | "r" | "b" | "n" | undefined;
    const executed = chess.move({
      from: mv.from,
      to: mv.to,
      ...(promo ? { promotion: promo } : {}),
    });
    if (!executed) break;

    const clkMs = params.moveTimestampsMs?.[i];
    if (typeof clkMs === "number" && Number.isFinite(clkMs) && clkMs >= 0) {
      chess.setComment(`[%clk ${formatPgnClock(clkMs)}]`);
    }
  }

  let derivedResult: ClientGameResult = params.result || "*";
  let derivedTermination = params.termination || null;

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
      : params.mode === "bot"
        ? "ChessCoin Bot Match"
        : "ChessCoin Local Match";

  const headers: Record<string, string> = {
    Event: params.eventName || defaultEvent,
    Site: "ChessCoin",
    ...(startDate ? { Date: startDate } : {}),
    White: params.whiteName || "White",
    Black: params.blackName || "Black",
    Result: derivedResult,
    ...(startDate ? { UTCDate: startDate } : {}),
    ...(startTime ? { UTCTime: startTime, StartTime: startTime } : {}),
    ...(endDate ? { EndDate: endDate } : {}),
    ...(endTime ? { EndTime: endTime } : {}),
    ...(startTime || endTime ? { Timezone: "UTC" } : {}),
    ...(params.whiteRating !== null && params.whiteRating !== undefined
      ? { WhiteElo: String(params.whiteRating) }
      : {}),
    ...(params.blackRating !== null && params.blackRating !== undefined
      ? { BlackElo: String(params.blackRating) }
      : {}),
    TimeControl: params.timeControl || "600+0",
    Termination: formatPgnTermination(
      derivedTermination,
      derivedResult,
      params.whiteName || "White",
      params.blackName || "Black"
    ),
  };

  if (startFen !== DEFAULT_POSITION) {
    headers.SetUp = "1";
    headers.FEN = startFen;
  }

  for (const [key, value] of Object.entries(headers)) {
    const sanitized = sanitizeHeaderValue(value);
    if (sanitized !== "") {
      chess.setHeader(key, sanitized);
    }
  }

  let pgn = chess.pgn();
  if (params.moves.length === 0) {
    pgn = pgn.replace(/\n ([01*/-]+)$/, "\n\n$1");
  }
  return pgn;
}
