import type { TimeClass } from "../schemas/pvpSchema.js";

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

export type LeagueOutcome = "win" | "loss" | "draw";

export type LeagueStandingStatus =
  | "Promote"
  | "Promoting"
  | "Crown Zone"
  | "Safe"
  | "Relegation";

export interface LeagueTierDefinition {
  id: LeagueTierId;
  order: number;
  name: string;
  shortName: string;
  badgeLabel: string;
  minSeedLr: number;
  maxSeedLr: number | null;
  lrBracketLabel: string;
  /** Minimum League Rating (LR) required to promote INTO this tier (anti-grinding guardrail). */
  minEntryLrFloor: number;
  /** Whether a player can be seeded directly into this tier after placement games. */
  allowInitialSeed: boolean;
  cohortSize: number;
  promotionSlots: number;
  relegationSlots: number;
  minEligibleGames: number;
  maxEligibleGames: number;
  accentColor: LeagueAccentColor;
}

export const PLACEMENT_GAMES_REQUIRED = 5;
export const MIN_PLACEMENT_PLY_COUNT = 2;
export const MIN_LEAGUE_MATCH_PLY_COUNT = 4;
export const MAX_SAME_OPPONENT_GAMES_PER_SEASON = 2;

export const DEFAULT_LEAGUE_RATING = 1000;
export const DEFAULT_LEAGUE_RD = 220;
export const MIN_LEAGUE_RD = 60;
export const MAX_LEAGUE_RD = 300;
export const MIN_LEAGUE_RATING = 100;
export const LEAGUE_RATING_FORMULA_VERSION = "league_glicko_v1";

export const LEAGUE_TIERS: readonly LeagueTierDefinition[] = [
  {
    id: "bronze",
    order: 1,
    name: "Bronze League",
    shortName: "Bronze",
    badgeLabel: "BRONZE",
    minSeedLr: 0,
    maxSeedLr: 949,
    lrBracketLabel: "Below 950 LR",
    minEntryLrFloor: 0,
    allowInitialSeed: true,
    cohortSize: 100,
    promotionSlots: 30,
    relegationSlots: 0,
    minEligibleGames: 5,
    maxEligibleGames: 50,
    accentColor: "amber",
  },
  {
    id: "silver",
    order: 2,
    name: "Silver League",
    shortName: "Silver",
    badgeLabel: "SILVER",
    minSeedLr: 950,
    maxSeedLr: 1099,
    lrBracketLabel: "950 – 1,099 LR",
    minEntryLrFloor: 0,
    allowInitialSeed: true,
    cohortSize: 100,
    promotionSlots: 25,
    relegationSlots: 20,
    minEligibleGames: 5,
    maxEligibleGames: 50,
    accentColor: "slate",
  },
  {
    id: "gold",
    order: 3,
    name: "Gold League",
    shortName: "Gold",
    badgeLabel: "GOLD",
    minSeedLr: 1100,
    maxSeedLr: 1249,
    lrBracketLabel: "1,100 – 1,249 LR",
    minEntryLrFloor: 0,
    allowInitialSeed: true,
    cohortSize: 100,
    promotionSlots: 25,
    relegationSlots: 25,
    minEligibleGames: 5,
    maxEligibleGames: 50,
    accentColor: "gold",
  },
  {
    id: "diamond",
    order: 4,
    name: "Diamond League",
    shortName: "Diamond",
    badgeLabel: "DIAMOND",
    minSeedLr: 1250,
    maxSeedLr: 1449,
    lrBracketLabel: "1,250 – 1,449 LR",
    minEntryLrFloor: 0,
    allowInitialSeed: true,
    cohortSize: 100,
    promotionSlots: 15,
    relegationSlots: 25,
    minEligibleGames: 5,
    maxEligibleGames: 50,
    accentColor: "cyan",
  },
  {
    id: "master",
    order: 5,
    name: "Master League",
    shortName: "Master",
    badgeLabel: "MASTER",
    minSeedLr: 1450,
    maxSeedLr: 1699,
    lrBracketLabel: "1,450 – 1,699 LR",
    minEntryLrFloor: 1400,
    allowInitialSeed: false,
    cohortSize: 50,
    promotionSlots: 10,
    relegationSlots: 15,
    minEligibleGames: 5,
    maxEligibleGames: 50,
    accentColor: "violet",
  },
  {
    id: "grandmaster",
    order: 6,
    name: "Grandmaster League",
    shortName: "Grandmaster",
    badgeLabel: "GM APEX",
    minSeedLr: 1700,
    maxSeedLr: null,
    lrBracketLabel: "1,700+ LR",
    minEntryLrFloor: 1650,
    allowInitialSeed: false,
    cohortSize: 50,
    promotionSlots: 0,
    relegationSlots: 10,
    minEligibleGames: 5,
    maxEligibleGames: 50,
    accentColor: "emerald",
  },
] as const;

const TIER_MAP = new Map<LeagueTierId, LeagueTierDefinition>(
  LEAGUE_TIERS.map((tier) => [tier.id, tier])
);

export function isLeagueTierId(value: string): value is LeagueTierId {
  return TIER_MAP.has(value as LeagueTierId);
}

export function getLeagueTier(tierId: LeagueTierId): LeagueTierDefinition {
  const tier = TIER_MAP.get(tierId);
  if (!tier) {
    throw new Error(`Unknown league tier: ${tierId}`);
  }
  return tier;
}

export function getNextLeagueTier(tierId: LeagueTierId): LeagueTierDefinition | null {
  const current = getLeagueTier(tierId);
  return LEAGUE_TIERS.find((t) => t.order === current.order + 1) ?? null;
}

export function getPreviousLeagueTier(tierId: LeagueTierId): LeagueTierDefinition | null {
  const current = getLeagueTier(tierId);
  return LEAGUE_TIERS.find((t) => t.order === current.order - 1) ?? null;
}

export interface LeagueRatingUpdateInput {
  rating: number;
  rd: number;
  opponentRating: number;
  opponentRd: number;
  /** 1 = win, 0.5 = draw, 0 = loss */
  score: 1 | 0.5 | 0;
}

export interface LeagueRatingUpdateResult {
  oldRating: number;
  newRating: number;
  delta: number;
  oldRd: number;
  newRd: number;
  formulaVersion: string;
}

const GLICKO_Q = Math.LN10 / 400;

function glickoG(rd: number): number {
  return 1 / Math.sqrt(1 + (3 * GLICKO_Q * GLICKO_Q * rd * rd) / (Math.PI * Math.PI));
}

/**
 * Calculate dedicated Glicko-style League Rating (LR) update.
 * Completely independent of standard Bullet/Blitz/Rapid/Classical Chess ELO.
 *
 * High RD during the 5 calibration games (starts at 220) allows rapid placement
 * across Bronze..Diamond, then shrinks toward 60 as more League games are played.
 */
export function calculateLeagueRatingDelta(
  input: LeagueRatingUpdateInput
): LeagueRatingUpdateResult {
  const oldRating = Math.max(MIN_LEAGUE_RATING, Math.round(input.rating));
  const oldRd = clamp(Math.round(input.rd), MIN_LEAGUE_RD, MAX_LEAGUE_RD);
  const oppRd = clamp(Math.round(input.opponentRd), MIN_LEAGUE_RD, MAX_LEAGUE_RD);

  const gOpp = glickoG(oppRd);
  const expected = 1 / (1 + Math.pow(10, (-gOpp * (oldRating - input.opponentRating)) / 400));
  const dSquared =
    1 / (GLICKO_Q * GLICKO_Q * gOpp * gOpp * expected * (1 - expected));
  const invVarSum = 1 / (oldRd * oldRd) + 1 / dSquared;

  const rawDelta = Math.round((GLICKO_Q / invVarSum) * gOpp * (input.score - expected));
  const newRating = Math.max(MIN_LEAGUE_RATING, oldRating + rawDelta);
  const newRd = clamp(Math.round(Math.sqrt(1 / invVarSum)), MIN_LEAGUE_RD, MAX_LEAGUE_RD);

  return {
    oldRating,
    newRating,
    delta: newRating - oldRating,
    oldRd,
    newRd,
    formulaVersion: LEAGUE_RATING_FORMULA_VERSION,
  };
}

/**
 * Resolve a player's initial league after completing 5 calibration League games.
 * Initial placement is capped at Diamond so Master & Grandmaster must be earned in season play.
 */
export function resolveInitialLeagueTier(calibratedLr: number): LeagueTierId {
  if (calibratedLr >= 1250) return "diamond";
  if (calibratedLr >= 1100) return "gold";
  if (calibratedLr >= 950) return "silver";
  return "bronze";
}

export interface MatchLpCalculationInput {
  tierId: LeagueTierId;
  timeClass: TimeClass;
  outcome: LeagueOutcome;
  termination?: string;
  playerLr: number;
  opponentLr: number;
  currentLp: number;
  nextWinStreak: number;
  eligibleGamesSoFar: number;
}

export interface MatchLpCalculationResult {
  lpDelta: number;
  lpAfter: number;
  capped: boolean;
}

const BASE_LP_BY_TIME_CLASS: Record<
  TimeClass,
  { win: number; draw: number; loss: number }
> = {
  bullet: { win: 18, draw: 6, loss: -9 },
  blitz: { win: 25, draw: 8, loss: -12 },
  rapid: { win: 30, draw: 10, loss: -14 },
  classical: { win: 35, draw: 12, loss: -15 },
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Calculate League Points (LP) gained or lost for a completed League match.
 * Combines time-control weight, opponent League Rating (LR) bonus, checkmate quality bonus, and win streaks.
 */
export function calculateMatchLpDelta(
  input: MatchLpCalculationInput
): MatchLpCalculationResult {
  const tier = getLeagueTier(input.tierId);
  if (input.eligibleGamesSoFar >= tier.maxEligibleGames) {
    return {
      lpDelta: 0,
      lpAfter: Math.max(0, input.currentLp),
      capped: true,
    };
  }

  const baseTable = BASE_LP_BY_TIME_CLASS[input.timeClass] ?? BASE_LP_BY_TIME_CLASS.blitz;
  const lrDiff = input.opponentLr - input.playerLr;

  let rawDelta: number;
  if (input.outcome === "win") {
    const oppBonus = clamp(Math.round(lrDiff / 40), -8, 12);
    const streakBonus =
      input.nextWinStreak >= 3 ? Math.min(10, (input.nextWinStreak - 2) * 5) : 0;
    const checkmateBonus = input.termination === "checkmate" ? 3 : 0;
    rawDelta = baseTable.win + oppBonus + streakBonus + checkmateBonus;
  } else if (input.outcome === "draw") {
    const oppBonus = clamp(Math.round(lrDiff / 50), -3, 6);
    rawDelta = baseTable.draw + oppBonus;
  } else {
    if (tier.id === "bronze") {
      // Entry tier protects beginners from dropping into negative LP
      rawDelta = 0;
    } else {
      const soften = clamp(Math.round(lrDiff / 60), -4, 6);
      rawDelta = Math.min(-3, baseTable.loss + soften);
    }
  }

  const lpAfter = Math.max(0, input.currentLp + rawDelta);
  return {
    lpDelta: lpAfter - input.currentLp,
    lpAfter,
    capped: false,
  };
}

/**
 * Scale promotion/relegation slot counts proportionally when a cohort has fewer
 * active players than its full target capacity, while preserving exact counts when full.
 */
export function resolveDynamicCutoffSlots(
  totalPlayers: number,
  tier: LeagueTierDefinition
): {
  promotionCutoffRank: number;
  relegationCutoffRank: number;
} {
  if (totalPlayers <= 1) {
    return {
      promotionCutoffRank: tier.promotionSlots > 0 ? 1 : 0,
      relegationCutoffRank: totalPlayers,
    };
  }

  let promotionCutoffRank = 0;
  if (tier.promotionSlots > 0) {
    const ratio = tier.promotionSlots / tier.cohortSize;
    promotionCutoffRank = Math.max(
      1,
      Math.min(
        totalPlayers - (tier.relegationSlots > 0 && totalPlayers > 2 ? 1 : 0),
        Math.round(totalPlayers * ratio)
      )
    );
    if (totalPlayers >= tier.cohortSize) {
      promotionCutoffRank = tier.promotionSlots;
    }
  }

  let relegationCutoffRank = totalPlayers;
  if (tier.relegationSlots > 0 && totalPlayers >= 4) {
    const ratio = tier.relegationSlots / tier.cohortSize;
    const relCount =
      totalPlayers >= tier.cohortSize
        ? tier.relegationSlots
        : Math.max(1, Math.round(totalPlayers * ratio));
    relegationCutoffRank = Math.max(promotionCutoffRank + 1, totalPlayers - relCount);
  }

  return { promotionCutoffRank, relegationCutoffRank };
}

export function resolveStandingStatus(params: {
  rank: number;
  totalPlayers: number;
  tier: LeagueTierDefinition;
  isYou?: boolean;
}): LeagueStandingStatus {
  const { rank, totalPlayers, tier, isYou } = params;
  const { promotionCutoffRank, relegationCutoffRank } = resolveDynamicCutoffSlots(
    totalPlayers,
    tier
  );

  if (tier.id === "grandmaster") {
    if (rank <= 3) return "Crown Zone";
    if (tier.relegationSlots > 0 && totalPlayers >= 4 && rank > relegationCutoffRank) {
      return "Relegation";
    }
    return "Safe";
  }

  if (promotionCutoffRank > 0 && rank <= promotionCutoffRank) {
    return isYou ? "Promoting" : "Promote";
  }

  if (tier.relegationSlots > 0 && totalPlayers >= 4 && rank > relegationCutoffRank) {
    return "Relegation";
  }

  return "Safe";
}

export interface SeasonSettlementCandidate {
  userId: string;
  rank: number;
  lp: number;
  eligibleGames: number;
  currentLr: number;
}

export interface SeasonSettlementOutcome {
  userId: string;
  nextTierId: LeagueTierId;
  finalStatus: "promoted" | "safe" | "relegated" | "crown";
}

/**
 * Compute end-of-season promotion/relegation transitions for a single cohort.
 */
export function computeCohortSettlement(
  tierId: LeagueTierId,
  rankedMembers: SeasonSettlementCandidate[]
): SeasonSettlementOutcome[] {
  const tier = getLeagueTier(tierId);
  const nextTier = getNextLeagueTier(tierId);
  const prevTier = getPreviousLeagueTier(tierId);
  const { promotionCutoffRank, relegationCutoffRank } = resolveDynamicCutoffSlots(
    rankedMembers.length,
    tier
  );

  return rankedMembers.map((member) => {
    if (tier.id === "grandmaster") {
      if (member.rank <= 3 && member.eligibleGames >= tier.minEligibleGames) {
        return { userId: member.userId, nextTierId: "grandmaster", finalStatus: "crown" };
      }
      if (
        prevTier &&
        tier.relegationSlots > 0 &&
        rankedMembers.length >= 4 &&
        member.rank > relegationCutoffRank
      ) {
        return { userId: member.userId, nextTierId: prevTier.id, finalStatus: "relegated" };
      }
      return { userId: member.userId, nextTierId: "grandmaster", finalStatus: "safe" };
    }

    if (
      nextTier &&
      promotionCutoffRank > 0 &&
      member.rank <= promotionCutoffRank &&
      member.eligibleGames >= tier.minEligibleGames &&
      member.currentLr >= nextTier.minEntryLrFloor
    ) {
      return { userId: member.userId, nextTierId: nextTier.id, finalStatus: "promoted" };
    }

    if (
      prevTier &&
      tier.relegationSlots > 0 &&
      rankedMembers.length >= 4 &&
      member.rank > relegationCutoffRank
    ) {
      return { userId: member.userId, nextTierId: prevTier.id, finalStatus: "relegated" };
    }

    return { userId: member.userId, nextTierId: tier.id, finalStatus: "safe" };
  });
}

/**
 * Compute Monday 00:00 UTC to next Monday 00:00 UTC boundaries for a given reference date.
 */
export function getUtcWeekBounds(reference = new Date()): {
  startsAt: Date;
  endsAt: Date;
} {
  const utcDay = reference.getUTCDay();
  const daysSinceMonday = (utcDay + 6) % 7;
  const startsAt = new Date(
    Date.UTC(
      reference.getUTCFullYear(),
      reference.getUTCMonth(),
      reference.getUTCDate() - daysSinceMonday,
      0,
      0,
      0,
      0
    )
  );
  const endsAt = new Date(startsAt.getTime() + 7 * 24 * 60 * 60 * 1000);
  return { startsAt, endsAt };
}
