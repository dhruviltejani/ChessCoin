import { apiFetch } from "./api";

export type LeagueTierId =
  | "bronze"
  | "silver"
  | "gold"
  | "diamond"
  | "master"
  | "grandmaster";

export type LeagueAccentColor =
  | "amber"
  | "slate"
  | "gold"
  | "cyan"
  | "violet"
  | "emerald";

export type LeagueStandingStatus =
  | "Promote"
  | "Promoting"
  | "Crown Zone"
  | "Safe"
  | "Relegation";

export interface LeagueCalibrationStatus {
  calibrated: boolean;
  placementGamesPlayed: number;
  placementGamesRequired: number;
  remainingGames: number;
  leagueRating: number;
  startingLeagueRating?: number;
  ratingDeviation: number;
  calibratedLr: number | null;
  calibratedAt: string | null;
  assignedTierId: LeagueTierId | null;
  peakTierId: LeagueTierId | null;
  wins?: number;
  losses?: number;
  draws?: number;
  winStreak?: number;
  message: string;
}

export interface LeagueCareerStatsDto {
  wins: number;
  losses: number;
  draws: number;
  matchesPlayed: number;
  totalLp: number;
  winStreak: number;
  bestWinStreak: number;
  leagueRating: number;
}

export interface LeagueCalibrationDefaults {
  placementGamesRequired: number;
  startingLeagueRating: number;
}

export interface LeagueSeasonDto {
  id: string;
  seasonNumber: number;
  label: string;
  startsAt: string;
  endsAt: string;
}

export interface LeagueTierDefinition {
  id: LeagueTierId;
  order: number;
  name: string;
  shortName: string;
  badgeLabel: string;
  minSeedLr: number;
  maxSeedLr: number | null;
  lrBracketLabel: string;
  minEntryLrFloor: number;
  allowInitialSeed: boolean;
  cohortSize: number;
  promotionSlots: number;
  relegationSlots: number;
  minEligibleGames: number;
  maxEligibleGames: number;
  accentColor: LeagueAccentColor;
}

export interface LeagueDivisionDto extends LeagueTierDefinition {
  isCurrent: boolean;
  activePlayers: number;
  promotionRule: string;
  relegationRule: string;
}

export interface LeagueStandingRowDto {
  rank: number;
  trend: "up" | "down" | "same";
  userId: string;
  initials: string;
  name: string;
  handle: string;
  avatarPiece: string;
  leagueRating: number;
  wins: number;
  losses: number;
  draws: number;
  lp: number;
  dailyDelta: number;
  status: LeagueStandingStatus;
  isYou: boolean;
}

export interface LeagueSummaryDto {
  tierId: LeagueTierId;
  leagueName: string;
  badgeLabel: string;
  seasonNumber: number;
  seasonLabel: string;
  cohortId: string;
  cohortName: string;
  totalPlayers: number;
  rank: number;
  topPercentile: number;
  promotionCutoffRank: number;
  relegationCutoffRank: number;
  promotionCutoffLp: number;
  relegationCutoffLp: number;
  lp: number;
  lpToday: number;
  weeklyMatches: number;
  wins: number;
  losses: number;
  draws: number;
  winStreak: number;
  leagueRating: number;
  ratingDeviation: number;
  nextTierId: LeagueTierId | null;
  nextTierName: string | null;
  previousTierId: LeagueTierId | null;
  previousTierName: string | null;
  maxEligibleGames: number;
  minEligibleGames: number;
}

export interface PlayerLeagueOverviewResponse {
  calibration: LeagueCalibrationStatus;
  careerStats?: LeagueCareerStatsDto;
  season: LeagueSeasonDto;
  currentTier: LeagueTierDefinition | null;
  needsWeeklyMatchForCohort: boolean;
  summary: LeagueSummaryDto | null;
  standings: LeagueStandingRowDto[];
  divisions: LeagueDivisionDto[];
}

export interface TierStandingsResponse {
  tier: LeagueTierDefinition;
  season: LeagueSeasonDto;
  cohortName: string;
  promotionCutoffRank?: number;
  relegationCutoffRank?: number;
  promotionCutoffLp?: number;
  relegationCutoffLp?: number;
  standings: LeagueStandingRowDto[];
}

export async function fetchMyLeague(): Promise<PlayerLeagueOverviewResponse> {
  const res = await apiFetch("/api/v1/leagues/me");
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load league status");
  }
  return data as PlayerLeagueOverviewResponse;
}

export async function fetchLeagueDivisions(): Promise<{
  season: LeagueSeasonDto;
  calibrationDefaults?: LeagueCalibrationDefaults;
  divisions: LeagueDivisionDto[];
}> {
  const res = await apiFetch("/api/v1/leagues/divisions");
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load league divisions");
  }
  return {
    season: data.season as LeagueSeasonDto,
    calibrationDefaults: data.calibrationDefaults as LeagueCalibrationDefaults | undefined,
    divisions: data.divisions as LeagueDivisionDto[],
  };
}

export async function fetchTierStandings(
  tierId: LeagueTierId
): Promise<TierStandingsResponse> {
  const res = await apiFetch(
    `/api/v1/leagues/tiers/${encodeURIComponent(tierId)}/standings`
  );
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load tier standings");
  }
  return data as TierStandingsResponse;
}
