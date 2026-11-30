export const ELO_FORMULA_VERSION = "elo_v1";
export const DEFAULT_INITIAL_RATING = 1200;
const MIN_RATING = 100;

export interface EloCalculationInput {
  rating: number;
  opponentRating: number;
  /** 1 = win, 0.5 = draw, 0 = loss */
  score: 1 | 0.5 | 0;
  gamesCount: number;
}

export interface EloCalculationResult {
  oldRating: number;
  newRating: number;
  delta: number;
  kFactor: number;
  formulaVersion: string;
}

/**
 * Determine K-factor based on provisional state (<30 games) and rating band.
 */
export function resolveKFactor(rating: number, gamesCount: number): number {
  if (gamesCount < 30) return 40;
  if (rating >= 2400) return 10;
  return 20;
}

/**
 * Calculate standard Elo rating update per ChessCoin Spec Section 6.5:
 * R' = R + K * (S - E), where E = 1 / (1 + 10^((R_opponent - R) / 400)).
 */
export function calculateEloDelta(input: EloCalculationInput): EloCalculationResult {
  const kFactor = resolveKFactor(input.rating, input.gamesCount);
  const expected = 1 / (1 + Math.pow(10, (input.opponentRating - input.rating) / 400));
  const rawDelta = Math.round(kFactor * (input.score - expected));
  const newRating = Math.max(MIN_RATING, input.rating + rawDelta);

  return {
    oldRating: input.rating,
    newRating,
    delta: newRating - input.rating,
    kFactor,
    formulaVersion: ELO_FORMULA_VERSION,
  };
}
