import type pg from "pg";
import { pool, query } from "../config/db.js";
import type { TimeClass } from "../schemas/pvpSchema.js";
import {
  DEFAULT_LEAGUE_RATING,
  DEFAULT_LEAGUE_RD,
  LEAGUE_TIERS,
  MAX_SAME_OPPONENT_GAMES_PER_SEASON,
  MIN_LEAGUE_MATCH_PLY_COUNT,
  MIN_PLACEMENT_PLY_COUNT,
  PLACEMENT_GAMES_REQUIRED,
  calculateLeagueRatingDelta,
  calculateMatchLpDelta,
  computeCohortSettlement,
  getLeagueTier,
  getNextLeagueTier,
  getPreviousLeagueTier,
  getUtcWeekBounds,
  isLeagueTierId,
  resolveDynamicCutoffSlots,
  resolveInitialLeagueTier,
  resolveStandingStatus,
  type LeagueOutcome,
  type LeagueStandingStatus,
  type LeagueTierDefinition,
  type LeagueTierId,
} from "../utils/leagueRules.js";

export class LeagueServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = "league_error") {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface LeagueCalibrationStatus {
  calibrated: boolean;
  placementGamesPlayed: number;
  placementGamesRequired: number;
  remainingGames: number;
  leagueRating: number;
  startingLeagueRating: number;
  ratingDeviation: number;
  calibratedLr: number | null;
  calibratedAt: string | null;
  assignedTierId: LeagueTierId | null;
  peakTierId: LeagueTierId | null;
  wins: number;
  losses: number;
  draws: number;
  winStreak: number;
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

export interface LeagueDivisionDto extends LeagueTierDefinition {
  isCurrent: boolean;
  activePlayers: number;
  promotionRule: string;
  relegationRule: string;
}

export interface PlayerLeagueOverviewResponse {
  calibration: LeagueCalibrationStatus;
  careerStats: LeagueCareerStatsDto;
  season: {
    id: string;
    seasonNumber: number;
    label: string;
    startsAt: string;
    endsAt: string;
  };
  currentTier: LeagueTierDefinition | null;
  needsWeeklyMatchForCohort: boolean;
  summary: LeagueSummaryDto | null;
  standings: LeagueStandingRowDto[];
  divisions: LeagueDivisionDto[];
}

interface SeasonRow {
  id: string;
  season_number: number;
  label: string;
  starts_at: Date;
  ends_at: Date;
  status: string;
}

interface ProfileRow {
  user_id: string;
  tier_id: LeagueTierId | null;
  calibrated: boolean;
  league_rating: number;
  rating_deviation: number;
  placement_games_required: number;
  placement_games_played: number;
  calibrated_lr: number | null;
  calibrated_at: Date | null;
  peak_tier_id: LeagueTierId | null;
  wins: number;
  losses: number;
  draws: number;
  matches_played: number;
  total_lp: number;
  win_streak: number;
  best_win_streak: number;
}

interface MembershipRow {
  id: string;
  season_id: string;
  cohort_id: string;
  tier_id: LeagueTierId;
  user_id: string;
  lp: number;
  wins: number;
  losses: number;
  draws: number;
  eligible_games: number;
  win_streak: number;
  starting_lr: number;
  current_lr: number;
}

function formatCohortName(index: number): string {
  if (index >= 1 && index <= 26) {
    return `Leaderboard ${String.fromCharCode(64 + index)}`;
  }
  return `Leaderboard ${index}`;
}

function toLeaderboardDisplayName(rawName?: string | null): string {
  const trimmed = rawName?.trim();
  if (!trimmed) return "Leaderboard A";
  return trimmed.replace(/^Cohort\b/i, "Leaderboard");
}

function computeInitials(name: string): string {
  const parts = name
    .trim()
    .replace(/[^a-zA-Z0-9\s_]/g, " ")
    .split(/[\s_]+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (name.trim().slice(0, 2) || "P").toUpperCase();
}

function buildPromotionRuleLabel(tier: LeagueTierDefinition): string {
  if (tier.id === "grandmaster") {
    return "Top 3 earn Season ChessCoin Crown";
  }
  const next = getNextLeagueTier(tier.id);
  const targetName = next ? next.shortName : "Next Tier";
  const floorNote =
    next && next.minEntryLrFloor > 0
      ? ` (${next.minEntryLrFloor.toLocaleString("en-US")}+ LR)`
      : "";
  return `Top ${tier.promotionSlots} promote to ${targetName}${floorNote}`;
}

function buildRelegationRuleLabel(tier: LeagueTierDefinition): string {
  if (tier.relegationSlots <= 0) {
    return "Entry floor (No demotion)";
  }
  const prev = getPreviousLeagueTier(tier.id);
  const targetName = prev ? prev.shortName : "Lower Tier";
  return `Bottom ${tier.relegationSlots} demote to ${targetName}`;
}

/**
 * Settle an expired active season inside an open transaction:
 * freeze cohort standings, promote/relegate players with LR guardrails,
 * and archive immutable snapshots.
 */
async function settleSeasonInternal(
  client: pg.PoolClient,
  season: SeasonRow
): Promise<void> {
  await client.query(
    `UPDATE league_seasons SET status = 'settling' WHERE id = $1`,
    [season.id]
  );

  const cohortsRes = await client.query<{ id: string; tier_id: LeagueTierId }>(
    `SELECT id, tier_id FROM league_cohorts WHERE season_id = $1 ORDER BY created_at ASC`,
    [season.id]
  );

  for (const cohort of cohortsRes.rows) {
    const membersRes = await client.query<{
      user_id: string;
      lp: number;
      eligible_games: number;
      current_lr: number;
      wins: number;
    }>(
      `SELECT user_id, lp, eligible_games, current_lr, wins
       FROM league_memberships
       WHERE cohort_id = $1
       ORDER BY lp DESC, current_lr DESC, (current_lr - starting_lr) DESC, wins DESC, eligible_games ASC, joined_at ASC, user_id ASC`,
      [cohort.id]
    );

    const ranked = membersRes.rows.map((m, idx) => ({
      userId: m.user_id,
      rank: idx + 1,
      lp: Number(m.lp),
      eligibleGames: Number(m.eligible_games),
      currentLr: Number(m.current_lr),
    }));

    const outcomes = computeCohortSettlement(cohort.tier_id, ranked);
    const outcomeMap = new Map(outcomes.map((o) => [o.userId, o]));

    const snapshotRows = ranked.map((m) => {
      const outcome = outcomeMap.get(m.userId);
      return {
        rank: m.rank,
        userId: m.userId,
        lp: m.lp,
        eligibleGames: m.eligibleGames,
        currentLr: m.currentLr,
        finalStatus: outcome?.finalStatus ?? "safe",
        nextTierId: outcome?.nextTierId ?? cohort.tier_id,
      };
    });

    for (const row of snapshotRows) {
      await client.query(
        `UPDATE league_memberships
         SET rank_snapshot = $2,
             final_status = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE season_id = $1 AND user_id = $4`,
        [season.id, row.rank, row.finalStatus, row.userId]
      );

      const nextTierOrder = getLeagueTier(row.nextTierId).order;
      const peakRes = await client.query<{ peak_tier_id: LeagueTierId | null }>(
        `SELECT peak_tier_id FROM player_league_profiles WHERE user_id = $1 FOR UPDATE`,
        [row.userId]
      );
      const currentPeak = peakRes.rows[0]?.peak_tier_id ?? null;
      const currentPeakOrder = currentPeak ? getLeagueTier(currentPeak).order : 0;
      const newPeakTier = nextTierOrder > currentPeakOrder ? row.nextTierId : currentPeak;

      await client.query(
        `UPDATE player_league_profiles
         SET tier_id = $2,
             peak_tier_id = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $1`,
        [row.userId, row.nextTierId, newPeakTier]
      );
    }

    await client.query(
      `INSERT INTO league_standings_snapshots (season_id, cohort_id, tier_id, ranked_rows)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (season_id, cohort_id) DO NOTHING`,
      [season.id, cohort.id, cohort.tier_id, JSON.stringify(snapshotRows)]
    );
  }

  await client.query(
    `UPDATE league_seasons SET status = 'completed' WHERE id = $1`,
    [season.id]
  );
}

/**
 * Return the currently active weekly season, settling any expired season
 * and creating the next weekly season automatically when needed.
 */
async function ensureActiveSeason(client: pg.PoolClient): Promise<SeasonRow> {
  await client.query(`SELECT pg_advisory_xact_lock(982451)`);

  const activeRes = await client.query<SeasonRow>(
    `SELECT id, season_number, label, starts_at, ends_at, status
     FROM league_seasons
     WHERE status = 'active'
     ORDER BY season_number DESC
     LIMIT 1
     FOR UPDATE`
  );

  const now = new Date();
  if (activeRes.rows.length > 0) {
    const active = activeRes.rows[0];
    if (new Date(active.ends_at).getTime() > now.getTime()) {
      return active;
    }
    await settleSeasonInternal(client, active);
  }

  const maxRes = await client.query<{ max_num: number | null }>(
    `SELECT COALESCE(MAX(season_number), 0)::int AS max_num FROM league_seasons`
  );
  const nextNumber = Number(maxRes.rows[0]?.max_num ?? 0) + 1;
  const { startsAt, endsAt } = getUtcWeekBounds(now);

  const insertRes = await client.query<SeasonRow>(
    `INSERT INTO league_seasons (season_number, label, starts_at, ends_at, status)
     VALUES ($1, $2, $3, $4, 'active')
     RETURNING id, season_number, label, starts_at, ends_at, status`,
    [nextNumber, `Season ${nextNumber}`, startsAt.toISOString(), endsAt.toISOString()]
  );

  return insertRes.rows[0];
}

/**
 * Ensure a user has a locked `player_league_profiles` row initialized with
 * League Rating (LR) = 1000, RD = 220, and calibrated = false.
 */
const PROFILE_COLUMNS = `
  user_id, tier_id, calibrated, league_rating, rating_deviation,
  placement_games_required, placement_games_played,
  calibrated_lr, calibrated_at, peak_tier_id,
  wins, losses, draws, matches_played, total_lp, win_streak, best_win_streak
`;

async function ensurePlayerLeagueProfile(
  client: pg.PoolClient,
  userId: string
): Promise<ProfileRow> {
  const existingRes = await client.query<ProfileRow>(
    `SELECT ${PROFILE_COLUMNS}
     FROM player_league_profiles
     WHERE user_id = $1
     FOR UPDATE`,
    [userId]
  );

  if (existingRes.rows.length > 0) {
    return existingRes.rows[0];
  }

  await client.query(
    `INSERT INTO player_league_profiles (
      user_id, tier_id, calibrated, league_rating, rating_deviation,
      placement_games_required, placement_games_played,
      wins, losses, draws, matches_played, total_lp, win_streak, best_win_streak
    ) VALUES ($1, NULL, false, $2, $3, $4, 0, 0, 0, 0, 0, 0, 0, 0)
    ON CONFLICT (user_id) DO NOTHING`,
    [userId, DEFAULT_LEAGUE_RATING, DEFAULT_LEAGUE_RD, PLACEMENT_GAMES_REQUIRED]
  );

  const lockedRes = await client.query<ProfileRow>(
    `SELECT ${PROFILE_COLUMNS}
     FROM player_league_profiles
     WHERE user_id = $1
     FOR UPDATE`,
    [userId]
  );

  return lockedRes.rows[0];
}

/**
 * Read a player's dedicated League Rating (LR) and profile info for League matchmaking.
 * Completely independent of standard Bullet/Blitz/Rapid/Classical Chess ELO.
 */
export async function getPlayerLeagueRatingForMatchmaking(userId: string): Promise<{
  userId: string;
  displayName: string;
  handle: string;
  leagueRating: number;
  ratingDeviation: number;
  calibrated: boolean;
}> {
  const res = await query(
    `SELECT u.id, u.display_name, u.handle,
            COALESCE(plp.league_rating, $2)::int AS league_rating,
            COALESCE(plp.rating_deviation, $3)::int AS rating_deviation,
            COALESCE(plp.calibrated, false) AS calibrated
     FROM users u
     LEFT JOIN player_league_profiles plp ON plp.user_id = u.id
     WHERE u.id = $1
     LIMIT 1`,
    [userId, DEFAULT_LEAGUE_RATING, DEFAULT_LEAGUE_RD]
  );

  if (res.rows.length === 0) {
    throw new LeagueServiceError("User account not found", 404);
  }

  const row = res.rows[0];
  return {
    userId: row.id as string,
    displayName: row.display_name as string,
    handle: row.handle as string,
    leagueRating: Number(row.league_rating),
    ratingDeviation: Number(row.rating_deviation),
    calibrated: Boolean(row.calibrated),
  };
}

/**
 * Lazily assign a calibrated player to an open cohort in their current league tier
 * for the given weekly season.
 */
async function ensureCohortMembership(
  client: pg.PoolClient,
  seasonId: string,
  tierId: LeagueTierId,
  userId: string,
  currentLr: number
): Promise<MembershipRow> {
  const existing = await client.query<MembershipRow>(
    `SELECT id, season_id, cohort_id, tier_id, user_id, lp, wins, losses, draws,
            eligible_games, win_streak, starting_lr, current_lr
     FROM league_memberships
     WHERE season_id = $1 AND user_id = $2
     FOR UPDATE`,
    [seasonId, userId]
  );

  if (existing.rows.length > 0) {
    return existing.rows[0];
  }

  const tier = getLeagueTier(tierId);

  const openCohortRes = await client.query<{ id: string }>(
    `SELECT id
     FROM league_cohorts
     WHERE season_id = $1 AND tier_id = $2 AND member_count < max_players
     ORDER BY cohort_index ASC
     LIMIT 1
     FOR UPDATE`,
    [seasonId, tierId]
  );

  let cohortId: string;
  if (openCohortRes.rows.length > 0) {
    cohortId = openCohortRes.rows[0].id;
  } else {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `cohort:${seasonId}:${tierId}`,
    ]);
    const recheckRes = await client.query<{ id: string }>(
      `SELECT id
       FROM league_cohorts
       WHERE season_id = $1 AND tier_id = $2 AND member_count < max_players
       ORDER BY cohort_index ASC
       LIMIT 1
       FOR UPDATE`,
      [seasonId, tierId]
    );

    if (recheckRes.rows.length > 0) {
      cohortId = recheckRes.rows[0].id;
    } else {
      const idxRes = await client.query<{ next_idx: number }>(
        `SELECT COALESCE(MAX(cohort_index), 0)::int + 1 AS next_idx
         FROM league_cohorts
         WHERE season_id = $1 AND tier_id = $2`,
        [seasonId, tierId]
      );
      const cohortIndex = Number(idxRes.rows[0]?.next_idx ?? 1);
      const cohortName = formatCohortName(cohortIndex);

      const createdCohort = await client.query<{ id: string }>(
        `INSERT INTO league_cohorts (season_id, tier_id, cohort_index, cohort_name, max_players, member_count)
         VALUES ($1, $2, $3, $4, $5, 0)
         RETURNING id`,
        [seasonId, tierId, cohortIndex, cohortName, tier.cohortSize]
      );
      cohortId = createdCohort.rows[0].id;
    }
  }

  const prevRankRes = await client.query<{ rank_snapshot: number | null }>(
    `SELECT rank_snapshot
     FROM league_memberships
     WHERE user_id = $1 AND season_id <> $2
     ORDER BY joined_at DESC
     LIMIT 1`,
    [userId, seasonId]
  );
  const prevRank = prevRankRes.rows[0]?.rank_snapshot ?? null;

  const insertMember = await client.query<MembershipRow>(
    `INSERT INTO league_memberships (
      season_id, cohort_id, tier_id, user_id, lp, wins, losses, draws,
      eligible_games, win_streak, starting_lr, current_lr, prev_rank_snapshot
    ) VALUES ($1, $2, $3, $4, 0, 0, 0, 0, 0, 0, $5, $5, $6)
    ON CONFLICT (season_id, user_id) DO NOTHING
    RETURNING id, season_id, cohort_id, tier_id, user_id, lp, wins, losses, draws,
              eligible_games, win_streak, starting_lr, current_lr`,
    [seasonId, cohortId, tierId, userId, currentLr, prevRank]
  );

  if (insertMember.rows.length > 0) {
    await client.query(
      `UPDATE league_cohorts SET member_count = member_count + 1 WHERE id = $1`,
      [cohortId]
    );
    return insertMember.rows[0];
  }

  const refetch = await client.query<MembershipRow>(
    `SELECT id, season_id, cohort_id, tier_id, user_id, lp, wins, losses, draws,
            eligible_games, win_streak, starting_lr, current_lr
     FROM league_memberships
     WHERE season_id = $1 AND user_id = $2
     FOR UPDATE`,
    [seasonId, userId]
  );
  return refetch.rows[0];
}

export interface FinalizeLeagueMatchInput {
  gameId: string;
  whiteUserId: string;
  blackUserId: string;
  timeClass: TimeClass;
  whiteOutcome: LeagueOutcome;
  blackOutcome: LeagueOutcome;
  plyCount: number;
  termination: string;
}

export interface FinalizeLeagueMatchResult {
  whiteLrBefore: number;
  whiteLrAfter: number;
  whiteLrDelta: number;
  blackLrBefore: number;
  blackLrAfter: number;
  blackLrDelta: number;
}

/**
 * Atomically update both players' dedicated Glicko-style League Rating (LR),
 * 5-game calibration progress, and weekly cohort LP inside the PvP finalization
 * transaction — leaving standard Bullet/Blitz/Rapid/Classical Chess ELO untouched.
 */
export async function finalizeLeagueMatchInTransaction(
  client: pg.PoolClient,
  input: FinalizeLeagueMatchInput
): Promise<FinalizeLeagueMatchResult> {
  // Lock profiles in deterministic UUID order to prevent deadlocks
  const [firstId, secondId] =
    input.whiteUserId < input.blackUserId
      ? [input.whiteUserId, input.blackUserId]
      : [input.blackUserId, input.whiteUserId];

  const firstProfile = await ensurePlayerLeagueProfile(client, firstId);
  const secondProfile = await ensurePlayerLeagueProfile(client, secondId);

  const whiteProfile = firstId === input.whiteUserId ? firstProfile : secondProfile;
  const blackProfile = firstId === input.blackUserId ? firstProfile : secondProfile;

  const isCheckmate = input.termination === "checkmate";
  if (!isCheckmate && input.plyCount < MIN_PLACEMENT_PLY_COUNT) {
    return {
      whiteLrBefore: whiteProfile.league_rating,
      whiteLrAfter: whiteProfile.league_rating,
      whiteLrDelta: 0,
      blackLrBefore: blackProfile.league_rating,
      blackLrAfter: blackProfile.league_rating,
      blackLrDelta: 0,
    };
  }

  const [existingW, existingB] = await Promise.all([
    client.query(
      `SELECT lr_before, lr_after, lr_delta FROM league_lp_ledger WHERE game_id = $1 AND user_id = $2 LIMIT 1`,
      [input.gameId, input.whiteUserId]
    ),
    client.query(
      `SELECT lr_before, lr_after, lr_delta FROM league_lp_ledger WHERE game_id = $1 AND user_id = $2 LIMIT 1`,
      [input.gameId, input.blackUserId]
    ),
  ]);

  if (existingW.rows.length > 0 && existingB.rows.length > 0) {
    return {
      whiteLrBefore: Number(existingW.rows[0].lr_before),
      whiteLrAfter: Number(existingW.rows[0].lr_after),
      whiteLrDelta: Number(existingW.rows[0].lr_delta),
      blackLrBefore: Number(existingB.rows[0].lr_before),
      blackLrAfter: Number(existingB.rows[0].lr_after),
      blackLrDelta: Number(existingB.rows[0].lr_delta),
    };
  }

  const season = await ensureActiveSeason(client);

  const whiteScore: 1 | 0.5 | 0 =
    input.whiteOutcome === "win" ? 1 : input.whiteOutcome === "loss" ? 0 : 0.5;
  const blackScore: 1 | 0.5 | 0 =
    input.blackOutcome === "win" ? 1 : input.blackOutcome === "loss" ? 0 : 0.5;

  const whiteLrCalc = calculateLeagueRatingDelta({
    rating: whiteProfile.league_rating,
    rd: whiteProfile.rating_deviation,
    opponentRating: blackProfile.league_rating,
    opponentRd: blackProfile.rating_deviation,
    score: whiteScore,
  });

  const blackLrCalc = calculateLeagueRatingDelta({
    rating: blackProfile.league_rating,
    rd: blackProfile.rating_deviation,
    opponentRating: whiteProfile.league_rating,
    opponentRd: whiteProfile.rating_deviation,
    score: blackScore,
  });

  const applyPlayerUpdate = async (
    profile: ProfileRow,
    opponentUserId: string,
    opponentOldLr: number,
    outcome: LeagueOutcome,
    lrCalc: typeof whiteLrCalc
  ) => {
    const alreadyRecorded = await client.query(
      `SELECT 1 FROM league_lp_ledger WHERE game_id = $1 AND user_id = $2 LIMIT 1`,
      [input.gameId, profile.user_id]
    );
    if (alreadyRecorded.rows.length > 0) return;

    const winInc = outcome === "win" ? 1 : 0;
    const lossInc = outcome === "loss" ? 1 : 0;
    const drawInc = outcome === "draw" ? 1 : 0;
    const nextProfileWinStreak = outcome === "win" ? Number(profile.win_streak) + 1 : 0;
    const nextBestWinStreak = Math.max(Number(profile.best_win_streak), nextProfileWinStreak);

    // Stage 1: Calibration (first 5 League matches)
    if (!profile.calibrated) {
      const nextPlayed = profile.placement_games_played + 1;

      await client.query(
        `INSERT INTO league_lp_ledger (
          game_id, user_id, season_id, cohort_id, event_kind, time_class, outcome,
          lp_delta, lp_after, lr_before, lr_after, lr_delta, opponent_lr
        ) VALUES ($1, $2, $3, NULL, 'placement', $4, $5, 0, 0, $6, $7, $8, $9)
        ON CONFLICT (game_id, user_id) DO NOTHING`,
        [
          input.gameId,
          profile.user_id,
          season.id,
          input.timeClass,
          outcome,
          lrCalc.oldRating,
          lrCalc.newRating,
          lrCalc.delta,
          opponentOldLr,
        ]
      );

      if (nextPlayed >= profile.placement_games_required) {
        const initialTier = resolveInitialLeagueTier(lrCalc.newRating);

        await client.query(
          `UPDATE player_league_profiles
           SET calibrated = true,
               tier_id = $2,
               peak_tier_id = $2,
               league_rating = $3,
               rating_deviation = $4,
               placement_games_played = $5,
               calibrated_lr = $3,
               calibrated_at = CURRENT_TIMESTAMP,
               wins = wins + $6,
               losses = losses + $7,
               draws = draws + $8,
               matches_played = matches_played + 1,
               win_streak = $9,
               best_win_streak = GREATEST(best_win_streak, $10),
               updated_at = CURRENT_TIMESTAMP
           WHERE user_id = $1`,
          [
            profile.user_id,
            initialTier,
            lrCalc.newRating,
            lrCalc.newRd,
            nextPlayed,
            winInc,
            lossInc,
            drawInc,
            nextProfileWinStreak,
            nextBestWinStreak,
          ]
        );

        await ensureCohortMembership(
          client,
          season.id,
          initialTier,
          profile.user_id,
          lrCalc.newRating
        );
      } else {
        await client.query(
          `UPDATE player_league_profiles
           SET league_rating = $2,
               rating_deviation = $3,
               placement_games_played = $4,
               wins = wins + $5,
               losses = losses + $6,
               draws = draws + $7,
               matches_played = matches_played + 1,
               win_streak = $8,
               best_win_streak = GREATEST(best_win_streak, $9),
               updated_at = CURRENT_TIMESTAMP
           WHERE user_id = $1`,
          [
            profile.user_id,
            lrCalc.newRating,
            lrCalc.newRd,
            nextPlayed,
            winInc,
            lossInc,
            drawInc,
            nextProfileWinStreak,
            nextBestWinStreak,
          ]
        );
      }
      return;
    }

    // Stage 2: Calibrated — update dedicated LR + Weekly Cohort LP + Career W/L/D
    const tierId: LeagueTierId = profile.tier_id ?? "bronze";
    const tooShortForLp = !isCheckmate && input.plyCount < MIN_LEAGUE_MATCH_PLY_COUNT;

    const membership = await ensureCohortMembership(
      client,
      season.id,
      tierId,
      profile.user_id,
      lrCalc.newRating
    );

    const rematchRes = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM league_lp_ledger l
       JOIN games g ON g.id = l.game_id
       WHERE l.user_id = $1
         AND l.season_id = $2
         AND l.event_kind = 'league_match'
         AND (g.white_player_id = $3 OR g.black_player_id = $3)`,
      [profile.user_id, season.id, opponentUserId]
    );
    const sameOpponentGames = Number(rematchRes.rows[0]?.count ?? 0);
    const rematchCapped = sameOpponentGames >= MAX_SAME_OPPONENT_GAMES_PER_SEASON;

    const nextWinStreak = tooShortForLp
      ? membership.win_streak
      : outcome === "win"
        ? membership.win_streak + 1
        : 0;
    const lpCalc =
      rematchCapped || tooShortForLp
        ? { lpDelta: 0, lpAfter: membership.lp, capped: true }
        : calculateMatchLpDelta({
            tierId,
            timeClass: input.timeClass,
            outcome,
            termination: input.termination,
            playerLr: lrCalc.newRating,
            opponentLr: opponentOldLr,
            currentLp: membership.lp,
            nextWinStreak,
            eligibleGamesSoFar: membership.eligible_games,
          });

    await client.query(
      `INSERT INTO league_lp_ledger (
        game_id, user_id, season_id, cohort_id, event_kind, time_class, outcome,
        lp_delta, lp_after, lr_before, lr_after, lr_delta, opponent_lr
      ) VALUES ($1, $2, $3, $4, 'league_match', $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (game_id, user_id) DO NOTHING`,
      [
        input.gameId,
        profile.user_id,
        season.id,
        membership.cohort_id,
        input.timeClass,
        outcome,
        lpCalc.lpDelta,
        lpCalc.lpAfter,
        lrCalc.oldRating,
        lrCalc.newRating,
        lrCalc.delta,
        opponentOldLr,
      ]
    );

    await client.query(
      `UPDATE player_league_profiles
       SET league_rating = $2,
           rating_deviation = $3,
           wins = wins + $4,
           losses = losses + $5,
           draws = draws + $6,
           matches_played = matches_played + 1,
           total_lp = GREATEST(0, total_lp + $7),
           win_streak = $8,
           best_win_streak = GREATEST(best_win_streak, $9),
           updated_at = CURRENT_TIMESTAMP
       WHERE user_id = $1`,
      [
        profile.user_id,
        lrCalc.newRating,
        lrCalc.newRd,
        winInc,
        lossInc,
        drawInc,
        lpCalc.lpDelta,
        nextProfileWinStreak,
        nextBestWinStreak,
      ]
    );

    await client.query(
      `UPDATE league_memberships
       SET lp = $2,
           wins = wins + $3,
           losses = losses + $4,
           draws = draws + $5,
           eligible_games = eligible_games + $6,
           win_streak = $7,
           current_lr = $8,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [
        membership.id,
        lpCalc.lpAfter,
        winInc,
        lossInc,
        drawInc,
        lpCalc.capped ? 0 : 1,
        nextWinStreak,
        lrCalc.newRating,
      ]
    );
  };

  await applyPlayerUpdate(
    whiteProfile,
    input.blackUserId,
    blackLrCalc.oldRating,
    input.whiteOutcome,
    whiteLrCalc
  );
  await applyPlayerUpdate(
    blackProfile,
    input.whiteUserId,
    whiteLrCalc.oldRating,
    input.blackOutcome,
    blackLrCalc
  );

  return {
    whiteLrBefore: whiteLrCalc.oldRating,
    whiteLrAfter: whiteLrCalc.newRating,
    whiteLrDelta: whiteLrCalc.delta,
    blackLrBefore: blackLrCalc.oldRating,
    blackLrAfter: blackLrCalc.newRating,
    blackLrDelta: blackLrCalc.delta,
  };
}

async function fetchCohortStandingsRows(
  cohortId: string,
  tier: LeagueTierDefinition,
  viewerUserId?: string
): Promise<LeagueStandingRowDto[]> {
  const res = await query(
    `SELECT
       m.user_id,
       m.lp,
       m.wins,
       m.losses,
       m.draws,
       m.eligible_games,
       m.current_lr,
       m.starting_lr,
       m.prev_rank_snapshot,
       u.display_name,
       u.handle,
       u.avatar_piece,
       COALESCE(today.lp_today, 0)::int AS daily_delta
     FROM league_memberships m
     JOIN users u ON u.id = m.user_id
     LEFT JOIN (
       SELECT user_id, SUM(lp_delta)::int AS lp_today
       FROM league_lp_ledger
       WHERE cohort_id = $1
         AND event_kind = 'league_match'
         AND created_at >= date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
       GROUP BY user_id
     ) today ON today.user_id = m.user_id
     WHERE m.cohort_id = $1
     ORDER BY m.lp DESC, m.current_lr DESC, (m.current_lr - m.starting_lr) DESC, m.wins DESC, m.eligible_games ASC, m.joined_at ASC, m.user_id ASC`,
    [cohortId]
  );

  const totalPlayers = res.rows.length;
  return res.rows.map((row, idx) => {
    const rank = idx + 1;
    const isYou = Boolean(viewerUserId && row.user_id === viewerUserId);
    const prevRank =
      row.prev_rank_snapshot !== null && row.prev_rank_snapshot !== undefined
        ? Number(row.prev_rank_snapshot)
        : null;
    const trend: "up" | "down" | "same" =
      prevRank === null
        ? Number(row.daily_delta) > 0
          ? "up"
          : Number(row.daily_delta) < 0
            ? "down"
            : "same"
        : rank < prevRank
          ? "up"
          : rank > prevRank
            ? "down"
            : "same";

    const name = String(row.display_name || row.handle || "Player");
    return {
      rank,
      trend,
      userId: row.user_id as string,
      initials: computeInitials(name),
      name,
      handle: row.handle as string,
      avatarPiece: String(row.avatar_piece || "queen"),
      leagueRating: Number(row.current_lr),
      wins: Number(row.wins),
      losses: Number(row.losses),
      draws: Number(row.draws),
      lp: Number(row.lp),
      dailyDelta: Number(row.daily_delta ?? 0),
      status: resolveStandingStatus({ rank, totalPlayers, tier, isYou }),
      isYou,
    };
  });
}

async function fetchTierPopulationCounts(seasonId: string): Promise<Map<LeagueTierId, number>> {
  const res = await query(
    `SELECT tier_id, COUNT(*)::int AS cnt
     FROM player_league_profiles
     WHERE calibrated = true AND tier_id IS NOT NULL
     GROUP BY tier_id`
  );
  const seasonRes = await query(
    `SELECT tier_id, COUNT(*)::int AS cnt
     FROM league_memberships
     WHERE season_id = $1
     GROUP BY tier_id`,
    [seasonId]
  );

  const map = new Map<LeagueTierId, number>();
  for (const row of res.rows) {
    map.set(row.tier_id as LeagueTierId, Number(row.cnt));
  }
  for (const row of seasonRes.rows) {
    const tid = row.tier_id as LeagueTierId;
    map.set(tid, Math.max(map.get(tid) ?? 0, Number(row.cnt)));
  }
  return map;
}

function buildDivisionsList(
  currentTierId: LeagueTierId | null,
  counts: Map<LeagueTierId, number>
): LeagueDivisionDto[] {
  return LEAGUE_TIERS.map((tier) => ({
    ...tier,
    isCurrent: tier.id === currentTierId,
    activePlayers: counts.get(tier.id) ?? 0,
    promotionRule: buildPromotionRuleLabel(tier),
    relegationRule: buildRelegationRuleLabel(tier),
  }));
}

function resolveCohortCutoffMetrics(
  tier: LeagueTierDefinition,
  standings: LeagueStandingRowDto[]
) {
  const totalPlayers = standings.length;
  const { promotionCutoffRank: rulePromoRank, relegationCutoffRank } =
    resolveDynamicCutoffSlots(totalPlayers, tier);
  const promotionCutoffRank =
    tier.id === "grandmaster"
      ? totalPlayers > 0
        ? Math.min(3, totalPlayers)
        : 0
      : rulePromoRank;

  const promoCutoffRow =
    promotionCutoffRank > 0
      ? standings[Math.min(totalPlayers - 1, promotionCutoffRank - 1)]
      : undefined;
  const relegationCutoffRow =
    tier.relegationSlots > 0 && totalPlayers >= 4
      ? standings[Math.min(totalPlayers - 1, relegationCutoffRank - 1)]
      : undefined;

  return {
    promotionCutoffRank,
    relegationCutoffRank,
    promotionCutoffLp: promoCutoffRow?.lp ?? 0,
    relegationCutoffLp: relegationCutoffRow?.lp ?? 0,
  };
}

/**
 * Load the authenticated player's calibration status, dedicated League Rating (LR),
 * active season summary KPIs, cohort standings, and all 6 division tiers.
 */
export async function getPlayerLeagueOverview(
  userId: string
): Promise<PlayerLeagueOverviewResponse> {
  const client = await pool.connect();
  let season: SeasonRow;
  let profile: ProfileRow;
  let membership: (MembershipRow & { cohort_name: string }) | null = null;

  try {
    await client.query("BEGIN");
    season = await ensureActiveSeason(client);
    profile = await ensurePlayerLeagueProfile(client, userId);

    if (profile.calibrated && profile.tier_id) {
      const memRes = await client.query<MembershipRow & { cohort_name: string }>(
        `SELECT m.id, m.season_id, m.cohort_id, m.tier_id, m.user_id, m.lp,
                m.wins, m.losses, m.draws, m.eligible_games, m.win_streak,
                m.starting_lr, m.current_lr, c.cohort_name
         FROM league_memberships m
         JOIN league_cohorts c ON c.id = m.cohort_id
         WHERE m.season_id = $1 AND m.user_id = $2
         LIMIT 1`,
        [season.id, userId]
      );

      if (memRes.rows.length > 0) {
        membership = memRes.rows[0];
      } else if (
        profile.calibrated_at &&
        new Date(profile.calibrated_at).getTime() >= new Date(season.starts_at).getTime()
      ) {
        const enrolled = await ensureCohortMembership(
          client,
          season.id,
          profile.tier_id,
          userId,
          profile.league_rating
        );
        const cohortNameRes = await client.query<{ cohort_name: string }>(
          `SELECT cohort_name FROM league_cohorts WHERE id = $1`,
          [enrolled.cohort_id]
        );
        membership = {
          ...enrolled,
          cohort_name: toLeaderboardDisplayName(cohortNameRes.rows[0]?.cohort_name),
        };
      }
    }

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  const counts = await fetchTierPopulationCounts(season.id);
  const currentTier =
    profile.calibrated && profile.tier_id ? getLeagueTier(profile.tier_id) : null;
  const remainingGames = Math.max(
    0,
    profile.placement_games_required - profile.placement_games_played
  );

  const calibration: LeagueCalibrationStatus = {
    calibrated: profile.calibrated,
    placementGamesPlayed: profile.placement_games_played,
    placementGamesRequired: profile.placement_games_required,
    remainingGames,
    leagueRating: profile.league_rating,
    startingLeagueRating: DEFAULT_LEAGUE_RATING,
    ratingDeviation: profile.rating_deviation,
    calibratedLr: profile.calibrated_lr,
    calibratedAt: profile.calibrated_at ? new Date(profile.calibrated_at).toISOString() : null,
    assignedTierId: profile.tier_id,
    peakTierId: profile.peak_tier_id,
    wins: Number(profile.wins ?? 0),
    losses: Number(profile.losses ?? 0),
    draws: Number(profile.draws ?? 0),
    winStreak: Number(profile.win_streak ?? 0),
    message: profile.calibrated
      ? `Calibrated at ${profile.calibrated_lr ?? profile.league_rating} LR in ${currentTier?.name ?? "Bronze League"}`
      : `Play ${profile.placement_games_required} rated games to calibrate your league`,
  };

  const careerStats: LeagueCareerStatsDto = {
    wins: Number(profile.wins ?? 0),
    losses: Number(profile.losses ?? 0),
    draws: Number(profile.draws ?? 0),
    matchesPlayed: Number(profile.matches_played ?? 0),
    totalLp: Number(profile.total_lp ?? 0),
    winStreak: Number(profile.win_streak ?? 0),
    bestWinStreak: Number(profile.best_win_streak ?? 0),
    leagueRating: Number(profile.league_rating),
  };

  let standings: LeagueStandingRowDto[] = [];
  let summary: LeagueSummaryDto | null = null;

  if (currentTier && membership) {
    standings = await fetchCohortStandingsRows(membership.cohort_id, currentTier, userId);
    const totalPlayers = standings.length;
    const youRow = standings.find((r) => r.isYou);
    const rank = youRow?.rank ?? 1;
    const {
      promotionCutoffRank,
      relegationCutoffRank,
      promotionCutoffLp,
      relegationCutoffLp,
    } = resolveCohortCutoffMetrics(currentTier, standings);

    const nextTier = getNextLeagueTier(currentTier.id);
    const prevTier = getPreviousLeagueTier(currentTier.id);

    summary = {
      tierId: currentTier.id,
      leagueName: currentTier.name,
      badgeLabel: currentTier.badgeLabel,
      seasonNumber: season.season_number,
      seasonLabel: season.label,
      cohortId: membership.cohort_id,
      cohortName: toLeaderboardDisplayName(membership.cohort_name),
      totalPlayers,
      rank,
      topPercentile: Math.max(1, Math.round((rank / Math.max(1, totalPlayers)) * 100)),
      promotionCutoffRank,
      relegationCutoffRank,
      promotionCutoffLp,
      relegationCutoffLp,
      lp: membership.lp,
      lpToday: youRow?.dailyDelta ?? 0,
      weeklyMatches: membership.eligible_games,
      wins: membership.wins,
      losses: membership.losses,
      draws: membership.draws,
      winStreak: membership.win_streak,
      leagueRating: profile.league_rating,
      ratingDeviation: profile.rating_deviation,
      nextTierId: nextTier?.id ?? null,
      nextTierName: nextTier?.name ?? null,
      previousTierId: prevTier?.id ?? null,
      previousTierName: prevTier?.name ?? null,
      maxEligibleGames: currentTier.maxEligibleGames,
      minEligibleGames: currentTier.minEligibleGames,
    };
  }

  return {
    calibration,
    careerStats,
    season: {
      id: season.id,
      seasonNumber: season.season_number,
      label: season.label,
      startsAt: new Date(season.starts_at).toISOString(),
      endsAt: new Date(season.ends_at).toISOString(),
    },
    currentTier,
    needsWeeklyMatchForCohort: Boolean(profile.calibrated && !membership),
    summary,
    standings,
    divisions: buildDivisionsList(currentTier?.id ?? null, counts),
  };
}

/**
 * Public/shared endpoint returning all 6 league tiers and active season metadata.
 */
export async function getLeagueDivisionsOverview(viewerUserId?: string) {
  const client = await pool.connect();
  let season: SeasonRow;
  let currentTierId: LeagueTierId | null = null;

  try {
    await client.query("BEGIN");
    season = await ensureActiveSeason(client);
    if (viewerUserId) {
      const profile = await ensurePlayerLeagueProfile(client, viewerUserId);
      currentTierId = profile.calibrated ? profile.tier_id : null;
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  const counts = await fetchTierPopulationCounts(season.id);
  return {
    season: {
      id: season.id,
      seasonNumber: season.season_number,
      label: season.label,
      startsAt: new Date(season.starts_at).toISOString(),
      endsAt: new Date(season.ends_at).toISOString(),
    },
    calibrationDefaults: {
      placementGamesRequired: PLACEMENT_GAMES_REQUIRED,
      startingLeagueRating: DEFAULT_LEAGUE_RATING,
    },
    divisions: buildDivisionsList(currentTierId, counts),
  };
}

/**
 * Inspect top standings for any of the 6 league tiers in the active season.
 */
export async function getLeagueTierStandings(
  tierIdRaw: string,
  viewerUserId?: string
): Promise<{
  tier: LeagueTierDefinition;
  season: { id: string; seasonNumber: number; label: string; startsAt: string; endsAt: string };
  cohortName: string;
  promotionCutoffRank: number;
  relegationCutoffRank: number;
  promotionCutoffLp: number;
  relegationCutoffLp: number;
  standings: LeagueStandingRowDto[];
}> {
  if (!isLeagueTierId(tierIdRaw)) {
    throw new LeagueServiceError(`Invalid league tier "${tierIdRaw}"`, 400, "invalid_tier");
  }

  const tier = getLeagueTier(tierIdRaw);
  const client = await pool.connect();
  let season: SeasonRow;

  try {
    await client.query("BEGIN");
    season = await ensureActiveSeason(client);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  let targetCohort: { id: string; cohort_name: string } | null = null;
  if (viewerUserId) {
    const viewerCohort = await query(
      `SELECT c.id, c.cohort_name
       FROM league_memberships m
       JOIN league_cohorts c ON c.id = m.cohort_id
       WHERE m.season_id = $1 AND m.tier_id = $2 AND m.user_id = $3
       LIMIT 1`,
      [season.id, tier.id, viewerUserId]
    );
    if (viewerCohort.rows.length > 0) {
      targetCohort = {
        id: viewerCohort.rows[0].id as string,
        cohort_name: viewerCohort.rows[0].cohort_name as string,
      };
    }
  }

  if (!targetCohort) {
    const topCohort = await query(
      `SELECT id, cohort_name
       FROM league_cohorts
       WHERE season_id = $1 AND tier_id = $2
       ORDER BY cohort_index ASC
       LIMIT 1`,
      [season.id, tier.id]
    );
    if (topCohort.rows.length > 0) {
      targetCohort = {
        id: topCohort.rows[0].id as string,
        cohort_name: topCohort.rows[0].cohort_name as string,
      };
    }
  }

  const standings = targetCohort
    ? await fetchCohortStandingsRows(targetCohort.id, tier, viewerUserId)
    : [];
  const cutoffs = resolveCohortCutoffMetrics(tier, standings);

  return {
    tier,
    season: {
      id: season.id,
      seasonNumber: season.season_number,
      label: season.label,
      startsAt: new Date(season.starts_at).toISOString(),
      endsAt: new Date(season.ends_at).toISOString(),
    },
    cohortName: toLeaderboardDisplayName(targetCohort?.cohort_name),
    ...cutoffs,
    standings,
  };
}
