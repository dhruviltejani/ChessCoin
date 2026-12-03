import { apiFetch } from "./api";
import type { EvaluatedMove } from "../services/stockfishService";

export type TimeClass = "bullet" | "blitz" | "rapid" | "classical";
export type GameOutcome = "win" | "loss" | "draw";

export interface CompleteGamePayload {
  clientGameKey?: string;
  mode: "bot" | "local";
  botId?: string | null;
  playerColor: "w" | "b";
  timeControl?: string;
  timeClass?: TimeClass;
  initialFen?: string;
  moves: Array<{ from: string; to: string; promotion?: "q" | "r" | "b" | "n" }>;
  moveTimestampsMs?: number[];
  termination?:
    | "checkmate"
    | "resignation"
    | "stalemate"
    | "threefold_repetition"
    | "insufficient_material"
    | "fifty_move_rule"
    | "agreement";
  resignedBy?: "w" | "b";
  whiteAccuracy?: number | null;
  blackAccuracy?: number | null;
  engineDepth?: number;
  moveEvaluations?: EvaluatedMove[];
  startedAt?: string;
}

export interface GameHistoryItem {
  gameId: string;
  endedAt: string;
  color: "w" | "b";
  outcome: GameOutcome;
  result: string;
  termination: string;
  mode: string;
  rated: boolean;
  timeControl: string;
  timeClass: TimeClass;
  opponentId: string | null;
  opponentBotId: string | null;
  opponentName: string;
  opponentRating: number | null;
  userRatingAfter: number | null;
  ratingDelta: number;
  accuracy: number | null;
  plyCount: number;
}

export interface GameHistoryResponse {
  items: GameHistoryItem[];
  nextCursor: string | null;
  availableMonths: string[];
}

export interface DashboardTimeClassRating {
  rating: number;
  gamesCount: number;
  winsCount: number;
  lossesCount: number;
  drawsCount: number;
  provisional: boolean;
  latestDelta: number | null;
}

export interface DashboardStatsResponse {
  ratings: Record<TimeClass, DashboardTimeClassRating>;
  summary: {
    totalGames: number;
    wins: number;
    losses: number;
    draws: number;
    winRate: number;
    nonLossRate: number;
    pvpGames: number;
    pvpWins: number;
    pvpLosses: number;
    pvpDraws: number;
    pvpWinRate: number;
    botGames: number;
    botWins: number;
    ratedGames: number;
    ratedWins: number;
    ratedWinRate: number;
    analyzedGames: number;
    avgAccuracy: number | null;
    peakRating: number;
  };
  ratingMomentum: Array<{
    gameId: string;
    timeClass: TimeClass;
    oldRating: number;
    newRating: number;
    delta: number;
    createdAt: string;
  }>;
}

export interface GameAnalysisData {
  engineDepth: number;
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
  moveEvaluations: EvaluatedMove[];
}

export interface GameDetailResponse {
  id: string;
  mode: string;
  botId: string | null;
  rated: boolean;
  timeControl: string;
  timeClass: string;
  status: string;
  result: string;
  termination: string;
  initialFen: string;
  finalFen: string | null;
  tcn: string;
  pgn: string;
  moveTimestampsMs: number[];
  plyCount: number;
  white: {
    id: string | null;
    name: string;
    rating: number | null;
    accuracy: number | null;
  };
  black: {
    id: string | null;
    name: string;
    rating: number | null;
    accuracy: number | null;
  };
  startedAt: string;
  endedAt: string | null;
  analysis: GameAnalysisData | null;
}

export async function saveCompletedGame(
  payload: CompleteGamePayload
): Promise<GameDetailResponse> {
  const res = await apiFetch("/api/v1/games/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data?.success || !data.game) {
    throw new Error(data?.message || "Failed to save completed game");
  }
  return data.game as GameDetailResponse;
}

export async function fetchGameHistory(params?: {
  cursor?: string | null;
  limit?: number;
  month?: string;
  timeClass?: TimeClass | "";
  outcome?: GameOutcome | "";
}): Promise<GameHistoryResponse> {
  const query = new URLSearchParams();
  if (params?.limit) query.set("limit", String(params.limit));
  if (params?.cursor) query.set("cursor", params.cursor);
  if (params?.month) query.set("month", params.month);
  if (params?.timeClass) query.set("timeClass", params.timeClass);
  if (params?.outcome) query.set("outcome", params.outcome);

  const qs = query.toString();
  const res = await apiFetch(`/api/v1/games/history${qs ? `?${qs}` : ""}`);
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load game history");
  }
  return {
    items: data.items || [],
    nextCursor: data.nextCursor ?? null,
    availableMonths: data.availableMonths || [],
  };
}

export async function fetchDashboardStats(): Promise<DashboardStatsResponse> {
  const res = await apiFetch("/api/v1/games/stats");
  const data = await res.json();
  if (!res.ok || !data?.success || !data.stats) {
    throw new Error(data?.message || "Failed to load dashboard stats");
  }
  return data.stats as DashboardStatsResponse;
}

export async function fetchGameDetail(gameId: string): Promise<GameDetailResponse> {
  const res = await apiFetch(`/api/v1/games/${encodeURIComponent(gameId)}`);
  const data = await res.json();
  if (!res.ok || !data?.success || !data.game) {
    throw new Error(data?.message || "Failed to load game");
  }
  return data.game as GameDetailResponse;
}

export async function saveGameAnalysisApi(
  gameId: string,
  payload: {
    engineDepth: number;
    whiteAccuracy?: number | null;
    blackAccuracy?: number | null;
    moveEvaluations: EvaluatedMove[];
  }
): Promise<GameDetailResponse> {
  const res = await apiFetch(`/api/v1/games/${encodeURIComponent(gameId)}/analysis`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data?.success || !data.game) {
    throw new Error(data?.message || "Failed to save analysis");
  }
  return data.game as GameDetailResponse;
}

function triggerTextDownload(content: string, filename: string): void {
  const blob = new Blob([content], { type: "application/x-chess-pgn;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export async function downloadHistoryPgn(params?: {
  month?: string;
  timeClass?: TimeClass | "";
  outcome?: GameOutcome | "";
}): Promise<boolean> {
  const query = new URLSearchParams();
  if (params?.month) query.set("month", params.month);
  if (params?.timeClass) query.set("timeClass", params.timeClass);
  if (params?.outcome) query.set("outcome", params.outcome);

  const qs = query.toString();
  const res = await apiFetch(`/api/v1/games/history/pgn${qs ? `?${qs}` : ""}`);
  if (!res.ok) {
    throw new Error("Failed to export PGN archive");
  }
  const pgn = await res.text();
  if (!pgn.trim()) {
    return false;
  }
  const filename = params?.month
    ? `chesscoin_games_${params.month}.pgn`
    : `chesscoin_games_${Date.now()}.pgn`;
  triggerTextDownload(pgn, filename);
  return true;
}

export async function downloadGamePgn(gameId: string): Promise<void> {
  const res = await apiFetch(`/api/v1/games/${encodeURIComponent(gameId)}/pgn`);
  if (!res.ok) {
    throw new Error("Failed to export game PGN");
  }
  const pgn = await res.text();
  triggerTextDownload(pgn, `chesscoin_${gameId}.pgn`);
}
