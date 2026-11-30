import { apiFetch } from "./api";

export interface ExplorerMoveStat {
  uci: string;
  san: string;
  nextPositionKey: string;
  totalGames: number;
  whiteWins: number;
  draws: number;
  blackWins: number;
  whiteWinPct: number;
  drawPct: number;
  blackWinPct: number;
  avgRating: number | null;
}

export interface ExplorerPositionResponse {
  positionKey: string;
  totalGames: number;
  whiteWins: number;
  draws: number;
  blackWins: number;
  moves: ExplorerMoveStat[];
}

export interface PubApiMonthlyGame {
  uuid: string;
  url: string;
  pgn: string;
  tcn: string;
  initial_setup: string;
  fen: string;
  time_control: string;
  time_class: string;
  end_time: number;
  rated: boolean;
  mode: string;
  accuracies?: {
    white: number | null;
    black: number | null;
  };
  white: {
    uuid: string | null;
    username: string;
    rating: number | null;
    result: string;
  };
  black: {
    uuid: string | null;
    username: string;
    rating: number | null;
    result: string;
  };
}

export async function fetchExplorerPosition(fen?: string): Promise<ExplorerPositionResponse> {
  const qs = fen ? `?fen=${encodeURIComponent(fen)}` : "";
  const res = await apiFetch(`/api/v1/explorer/position${qs}`);
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load opening explorer stats");
  }
  return {
    positionKey: data.positionKey,
    totalGames: data.totalGames,
    whiteWins: data.whiteWins,
    draws: data.draws,
    blackWins: data.blackWins,
    moves: data.moves || [],
  };
}

export async function backfillExplorerIndex(): Promise<{ enqueued: number }> {
  const res = await apiFetch("/api/v1/explorer/backfill", { method: "POST" });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to backfill opening explorer");
  }
  return { enqueued: Number(data.enqueued ?? 0) };
}

export async function fetchPlayerArchivesList(handle: string): Promise<string[]> {
  const cleanHandle = handle.replace(/^@/, "").trim();
  const res = await apiFetch(`/api/v1/players/${encodeURIComponent(cleanHandle)}/games/archives`);
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load player archives");
  }
  return data.archives || [];
}

export async function fetchPlayerMonthlyArchive(
  handle: string,
  year: string,
  month: string
): Promise<PubApiMonthlyGame[]> {
  const cleanHandle = handle.replace(/^@/, "").trim();
  const res = await apiFetch(
    `/api/v1/players/${encodeURIComponent(cleanHandle)}/games/${year}/${month}`
  );
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load monthly archive");
  }
  return data.games || [];
}
