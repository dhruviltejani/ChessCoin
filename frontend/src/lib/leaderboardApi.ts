import { apiFetch } from "./api";
import type { ChessPieceId } from "../components/chessPieces";

export type LeaderboardCategory =
  | "blitz"
  | "rapid"
  | "bullet"
  | "classical"
  | "league_points";

export type LeaderboardPresence = "online" | "in_game" | "offline";

export interface LeaderboardEntryDto {
  rank: number;
  userId: string;
  displayName: string;
  handle: string;
  avatarPiece: ChessPieceId | string;
  score: number;
  rating: number;
  lp: number | null;
  wins: number;
  losses: number;
  draws: number;
  gamesCount: number;
  winRate: number;
  provisional: boolean;
  tierId: string | null;
  tierBadge: string | null;
  isYou: boolean;
  presence: LeaderboardPresence;
  activeGameId: string | null;
}

export interface LeaderboardStandingSummary {
  rank: number;
  totalPlayers: number;
  score: number;
  rating: number;
  lp: number | null;
  wins: number;
  losses: number;
  draws: number;
  gamesCount: number;
  winRate: number;
  tierId: string | null;
  tierBadge: string | null;
  nextRankPlayer: {
    rank: number;
    displayName: string;
    handle: string;
    score: number;
    gap: number;
  } | null;
}

export interface LeaderboardResponse {
  category: LeaderboardCategory;
  search: string;
  page: number;
  limit: number;
  totalPlayers: number;
  filteredTotal: number;
  totalPages: number;
  podium: LeaderboardEntryDto[];
  entries: LeaderboardEntryDto[];
  neighborEntries: LeaderboardEntryDto[];
  myStanding: LeaderboardStandingSummary | null;
}

export interface FetchLeaderboardParams {
  category: LeaderboardCategory;
  search?: string;
  page?: number;
  limit?: number;
}

export async function fetchLeaderboard(
  params: FetchLeaderboardParams
): Promise<LeaderboardResponse> {
  const qs = new URLSearchParams();
  qs.set("category", params.category);
  if (params.search && params.search.trim().length > 0) {
    qs.set("search", params.search.trim());
  }
  qs.set("page", String(params.page ?? 1));
  qs.set("limit", String(params.limit ?? 15));

  const res = await apiFetch(`/api/v1/leaderboard?${qs.toString()}`);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load leaderboard");
  }

  return {
    category: data.category as LeaderboardCategory,
    search: String(data.search ?? ""),
    page: Number(data.page ?? 1),
    limit: Number(data.limit ?? 15),
    totalPlayers: Number(data.totalPlayers ?? 0),
    filteredTotal: Number(data.filteredTotal ?? 0),
    totalPages: Number(data.totalPages ?? 1),
    podium: (data.podium ?? []) as LeaderboardEntryDto[],
    entries: (data.entries ?? []) as LeaderboardEntryDto[],
    neighborEntries: (data.neighborEntries ?? []) as LeaderboardEntryDto[],
    myStanding: (data.myStanding ?? null) as LeaderboardStandingSummary | null,
  };
}
