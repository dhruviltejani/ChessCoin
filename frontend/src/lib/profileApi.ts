import { apiFetch } from "./api";
import type { StoredUser } from "./auth";
import type { TimeClass } from "./gamesApi";
import type { LeagueTierId } from "./leaguesApi";
import type { ChessPieceId } from "../components/chessPieces";

export type AchievementAccent = "cyan" | "amber" | "emerald";

export interface ProfileRatingSparkPoint {
  rating: number;
  delta: number;
  createdAt: string;
}

export interface ProfileTimeControlStats {
  timeClass: TimeClass;
  rating: number;
  peakRating: number;
  todayDelta: number | null;
  matchesCount: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  provisional: boolean;
  sparkline: ProfileRatingSparkPoint[];
}

export interface ProfileRecentMatch {
  gameId: string;
  endedAt: string;
  color: "w" | "b";
  outcome: "win" | "loss" | "draw";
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
  ratingDelta: number;
  accuracy: number | null;
  brilliantMoves: number;
  plyCount: number;
}

export interface ProfileLeagueStanding {
  calibrated: boolean;
  placementGamesPlayed: number;
  placementGamesRequired: number;
  leagueRating: number;
  seasonLabel: string;
  seasonEndsAt: string;
  tierId: LeagueTierId | null;
  leagueName: string | null;
  cohortName: string | null;
  rank: number | null;
  totalPlayers: number | null;
  lp: number | null;
  promotionCutoffRank: number | null;
  promotionCutoffLp: number | null;
  relegationCutoffLp: number | null;
  needsWeeklyMatchForCohort: boolean;
}

export interface ProfileTournamentHighlight {
  id: string;
  name: string;
  format: string;
  timeControl: string;
  timeClass: TimeClass;
  startsAt: string;
  status: string;
  prizePool: number;
}

export interface ProfileTournamentGlory {
  played: number;
  wins: number;
  podiums: number;
  trophies: number;
  totalPrizeEarnings: number;
  latestCompleted: ProfileTournamentHighlight | null;
  nextEnrolled: ProfileTournamentHighlight | null;
}

export interface ProfileAchievement {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  accent: AchievementAccent;
  featured: boolean;
  unlocked: boolean;
  progress: number;
  target: number;
}

export interface FullPlayerProfileResponse {
  isSelf: boolean;
  identity: {
    id: string;
    displayName: string;
    handle: string;
    email?: string;
    avatarPiece: ChessPieceId | string;
    joinedAt: string;
    globalRank: number;
    totalPlayers: number;
  };
  summary: {
    totalGames: number;
    wins: number;
    losses: number;
    draws: number;
    winRate: number;
    allTimePeak: number;
  };
  timeControls: Record<TimeClass, ProfileTimeControlStats>;
  recentMatches: ProfileRecentMatch[];
  league: ProfileLeagueStanding;
  tournaments: ProfileTournamentGlory;
  achievements: {
    unlockedCount: number;
    totalCount: number;
    percentage: number;
    items: ProfileAchievement[];
  };
}

export interface UpdateMyProfilePayload {
  displayName: string;
  handle: string;
  avatarPiece: ChessPieceId;
}

export interface UpdateMyProfileResponse {
  token: string;
  user: StoredUser;
  message: string;
}

export async function fetchMyFullProfile(): Promise<FullPlayerProfileResponse> {
  const res = await apiFetch("/api/v1/players/me/profile");
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data.profile) {
    throw new Error(data?.message || "Failed to load your profile");
  }
  return data.profile as FullPlayerProfileResponse;
}

export async function fetchPublicFullProfile(
  handle: string
): Promise<FullPlayerProfileResponse> {
  const clean = handle.replace(/^@/, "").trim();
  const res = await apiFetch(`/api/v1/players/${encodeURIComponent(clean)}/profile`);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data.profile) {
    throw new Error(data?.message || "Failed to load player profile");
  }
  return data.profile as FullPlayerProfileResponse;
}

export async function updateMyProfileApi(
  payload: UpdateMyProfilePayload
): Promise<UpdateMyProfileResponse> {
  const res = await apiFetch("/api/v1/players/me/profile", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data.user || !data.token) {
    const err = new Error(data?.message || "Failed to update profile") as Error & {
      field?: string;
    };
    if (data?.field) err.field = String(data.field);
    throw err;
  }
  return {
    token: String(data.token),
    user: data.user as StoredUser,
    message: String(data.message || "Profile updated successfully"),
  };
}
