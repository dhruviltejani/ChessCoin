import { Chess, DEFAULT_POSITION } from "chess.js";
import crypto from "crypto";
import { pool, query } from "../config/db.js";
import {
  PRESET_TIME_CONTROLS,
  type PvPGameMode,
  type TimeClass,
} from "../schemas/pvpSchema.js";
import {
  buildCanonicalGamePgn,
  encodeMovesToTcn,
  type GameResult,
  type GameTermination,
} from "../utils/chessUtils.js";
import {
  calculateEloDelta,
  DEFAULT_INITIAL_RATING,
  ELO_FORMULA_VERSION,
} from "../utils/elo.js";
import { DEFAULT_LEAGUE_RATING } from "../utils/leagueRules.js";
import {
  liveStateStore,
  type LiveGameState,
  type MatchTicket,
} from "./liveStateStore.js";
import { enqueuePostGameJobs } from "./jobQueueService.js";
import {
  finalizeLeagueMatchInTransaction,
  getPlayerLeagueRatingForMatchmaking,
} from "./leagueService.js";
import { syncUserInboxFromHistory } from "./inboxService.js";

export class PvpServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = "pvp_error") {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface PvpGameSnapshot {
  gameId: string;
  mode: PvPGameMode;
  status: "created" | "active" | "completed";
  rated: boolean;
  timeControl: string;
  timeClass: TimeClass;
  baseTimeMs: number;
  incrementMs: number;
  initialFen: string;
  fen: string;
  tcn: string;
  moveTimestampsMs: number[];
  white: {
    userId: string | null;
    name: string;
    rating: number;
    ratingDelta?: number;
  };
  black: {
    userId: string | null;
    name: string;
    rating: number;
    ratingDelta?: number;
  };
  whiteClockMs: number;
  blackClockMs: number;
  turn: "w" | "b";
  sequenceNo: number;
  drawOfferBy: "w" | "b" | null;
  result: GameResult;
  termination: GameTermination | null;
  startedAt: string | null;
  endedAt: string | null;
  serverNowEpochMs: number;
}

function resolveTimeControlConfig(timeControlRaw: string) {
  const preset = PRESET_TIME_CONTROLS[timeControlRaw];
  if (preset) return preset;

  const match = timeControlRaw.match(/^(\d+)\+(\d+)$/);
  if (!match) {
    throw new PvpServiceError(
      `Unsupported timeControl "${timeControlRaw}". Expected e.g. 60+0, 180+0, 600+0, 1800+0`,
      400
    );
  }
  const baseSec = Number(match[1]);
  const incSec = Number(match[2]);
  if (baseSec < 10 || baseSec > 7200 || incSec < 0 || incSec > 120) {
    throw new PvpServiceError("Time control bounds out of allowed range", 400);
  }

  const estimatedTotalSec = baseSec + incSec * 40;
  const timeClass: TimeClass =
    estimatedTotalSec < 180
      ? "bullet"
      : estimatedTotalSec < 600
        ? "blitz"
        : estimatedTotalSec < 1500
          ? "rapid"
          : "classical";

  return {
    timeControl: `${baseSec}+${incSec}`,
    timeClass,
    baseTimeMs: baseSec * 1000,
    incrementMs: incSec * 1000,
  };
}

/**
 * Snapshot clocks dynamically using elapsed server time on the active side's clock.
 */
function buildSnapshotFromLiveState(
  state: LiveGameState,
  nowMs = Date.now(),
  extra?: {
    result?: GameResult;
    termination?: GameTermination | null;
    whiteRatingDelta?: number;
    blackRatingDelta?: number;
    endedAt?: string | null;
  }
): PvpGameSnapshot {
  let whiteClockMs = state.whiteClockMs;
  let blackClockMs = state.blackClockMs;

  if (state.status === "active" && state.sequenceNo > 0) {
    const elapsed = Math.max(0, nowMs - state.lastMoveEpochMs);
    if (state.turn === "w") {
      whiteClockMs = Math.max(0, whiteClockMs - elapsed);
    } else {
      blackClockMs = Math.max(0, blackClockMs - elapsed);
    }
  }

  return {
    gameId: state.gameId,
    mode: state.mode,
    status: state.status,
    rated: state.rated,
    timeControl: state.timeControl,
    timeClass: state.timeClass,
    baseTimeMs: state.baseTimeMs,
    incrementMs: state.incrementMs,
    initialFen: state.initialFen,
    fen: state.fen,
    tcn: state.tcn,
    moveTimestampsMs: state.moveTimestampsMs,
    white: {
      userId: state.whiteUserId,
      name: state.whiteName,
      rating: state.whiteRating,
      ...(extra?.whiteRatingDelta !== undefined ? { ratingDelta: extra.whiteRatingDelta } : {}),
    },
    black: {
      userId: state.blackUserId,
      name: state.blackName,
      rating: state.blackRating,
      ...(extra?.blackRatingDelta !== undefined ? { ratingDelta: extra.blackRatingDelta } : {}),
    },
    whiteClockMs,
    blackClockMs,
    turn: state.turn,
    sequenceNo: state.sequenceNo,
    drawOfferBy: state.drawOfferBy,
    result: extra?.result ?? "*",
    termination: extra?.termination ?? null,
    startedAt: state.startedAtIso,
    endedAt: extra?.endedAt ?? null,
    serverNowEpochMs: nowMs,
  };
}

async function getUserProfileAndRating(userId: string, timeClass: TimeClass) {
  const userRes = await query(
    `SELECT u.id, u.display_name, u.handle,
            COALESCE(pr.rating, $3) AS rating,
            COALESCE(pr.games_count, 0) AS games_count
     FROM users u
     LEFT JOIN player_ratings pr ON pr.user_id = u.id AND pr.time_class = $2
     WHERE u.id = $1
     LIMIT 1`,
    [userId, timeClass, DEFAULT_INITIAL_RATING]
  );

  if (userRes.rows.length === 0) {
    throw new PvpServiceError("User account not found", 404);
  }

  const row = userRes.rows[0];
  return {
    userId: row.id as string,
    displayName: row.display_name as string,
    handle: row.handle as string,
    rating: Number(row.rating),
    gamesCount: Number(row.games_count),
  };
}

export async function getAllPlayerRatings(userId: string) {
  const res = await query(
    `SELECT time_class, rating, games_count, wins_count, losses_count, draws_count, provisional
     FROM player_ratings
     WHERE user_id = $1`,
    [userId]
  );

  const byClass: Record<
    TimeClass,
    {
      rating: number;
      gamesCount: number;
      winsCount: number;
      lossesCount: number;
      drawsCount: number;
      provisional: boolean;
    }
  > = {
    bullet: { rating: DEFAULT_INITIAL_RATING, gamesCount: 0, winsCount: 0, lossesCount: 0, drawsCount: 0, provisional: true },
    blitz: { rating: DEFAULT_INITIAL_RATING, gamesCount: 0, winsCount: 0, lossesCount: 0, drawsCount: 0, provisional: true },
    rapid: { rating: DEFAULT_INITIAL_RATING, gamesCount: 0, winsCount: 0, lossesCount: 0, drawsCount: 0, provisional: true },
    classical: { rating: DEFAULT_INITIAL_RATING, gamesCount: 0, winsCount: 0, lossesCount: 0, drawsCount: 0, provisional: true },
  };

  for (const row of res.rows) {
    const tc = row.time_class as TimeClass;
    if (byClass[tc]) {
      byClass[tc] = {
        rating: Number(row.rating),
        gamesCount: Number(row.games_count),
        winsCount: Number(row.wins_count),
        lossesCount: Number(row.losses_count),
        drawsCount: Number(row.draws_count),
        provisional: Boolean(row.provisional),
      };
    }
  }

  return byClass;
}

export async function getActiveUserGameSnapshot(userId: string): Promise<PvpGameSnapshot | null> {
  const activeGameId = await liveStateStore.getUserActiveGameId(userId);
  if (!activeGameId) return null;

  const live = await liveStateStore.getLiveGame(activeGameId);
  if (!live || live.status !== "active") {
    await liveStateStore.clearUserActiveGameId(userId);
    return null;
  }

  return buildSnapshotFromLiveState(live);
}

/**
 * Create an active PvP game in PostgreSQL and initialize its live Redis/in-memory state.
 */
async function createActivePvpGame(params: {
  mode: PvPGameMode;
  whiteUserId: string;
  blackUserId: string;
  whiteName: string;
  blackName: string;
  whiteRating: number;
  blackRating: number;
  timeControl: string;
  timeClass: TimeClass;
  baseTimeMs: number;
  incrementMs: number;
  rated: boolean;
}): Promise<PvpGameSnapshot> {
  const startedAt = new Date();
  const initialFen = DEFAULT_POSITION;

  const client = await pool.connect();
  let gameId: string;
  try {
    await client.query("BEGIN");
    const insertRes = await client.query<{ id: string }>(
      `INSERT INTO games (
        white_player_id,
        black_player_id,
        created_by_user_id,
        mode,
        rated,
        time_control,
        time_class,
        base_time_ms,
        increment_ms,
        white_clock_ms,
        black_clock_ms,
        sequence_no,
        status,
        result,
        termination,
        initial_fen,
        final_fen,
        tcn,
        white_name,
        black_name,
        white_rating_before,
        black_rating_before,
        started_at
      ) VALUES (
        $1, $2, $1, $3, $4, $5, $6, $7, $8, $7, $7, 0,
        'active', '*', 'unknown', $9, $9, '', $10, $11, $12, $13, $14
      )
      RETURNING id`,
      [
        params.whiteUserId,
        params.blackUserId,
        params.mode,
        params.rated,
        params.timeControl,
        params.timeClass,
        params.baseTimeMs,
        params.incrementMs,
        initialFen,
        params.whiteName,
        params.blackName,
        params.whiteRating,
        params.blackRating,
        startedAt.toISOString(),
      ]
    );
    gameId = insertRes.rows[0].id;

    await client.query(
      `INSERT INTO game_events (game_id, sequence_no, event_type, actor_user_id, payload)
       VALUES ($1, 0, 'game_started', $2, $3::jsonb)`,
      [
        gameId,
        params.whiteUserId,
        JSON.stringify({
          mode: params.mode,
          whiteUserId: params.whiteUserId,
          blackUserId: params.blackUserId,
          timeControl: params.timeControl,
          rated: params.rated,
        }),
      ]
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  const nowMs = Date.now();
  const liveState: LiveGameState = {
    gameId,
    mode: params.mode,
    whiteUserId: params.whiteUserId,
    blackUserId: params.blackUserId,
    whiteName: params.whiteName,
    blackName: params.blackName,
    whiteRating: params.whiteRating,
    blackRating: params.blackRating,
    rated: params.rated,
    timeControl: params.timeControl,
    timeClass: params.timeClass,
    baseTimeMs: params.baseTimeMs,
    incrementMs: params.incrementMs,
    initialFen,
    fen: initialFen,
    tcn: "",
    moveTimestampsMs: [],
    whiteClockMs: params.baseTimeMs,
    blackClockMs: params.baseTimeMs,
    turn: "w",
    lastMoveEpochMs: nowMs,
    sequenceNo: 0,
    drawOfferBy: null,
    status: "active",
    startedAtIso: startedAt.toISOString(),
    processedEventIds: [],
  };

  await Promise.all([
    liveStateStore.saveLiveGame(liveState),
    liveStateStore.setUserActiveGameId(params.whiteUserId, gameId),
    liveStateStore.setUserActiveGameId(params.blackUserId, gameId),
  ]);

  return buildSnapshotFromLiveState(liveState, nowMs);
}

export async function joinMatchmaking(
  userId: string,
  input: { timeControl: string; rated: boolean; mode?: PvPGameMode }
): Promise<
  | { status: "already_in_game"; game: PvpGameSnapshot }
  | { status: "matched"; game: PvpGameSnapshot }
  | { status: "queued"; ticket: MatchTicket }
> {
  const existing = await getActiveUserGameSnapshot(userId);
  if (existing) {
    return { status: "already_in_game", game: existing };
  }

  const mode: PvPGameMode = input.mode ?? "pvp";
  const effectiveRated = mode === "league" ? true : input.rated;
  const tc = resolveTimeControlConfig(input.timeControl);

  const player =
    mode === "league"
      ? await getPlayerLeagueRatingForMatchmaking(userId).then((lr) => ({
          userId: lr.userId,
          displayName: lr.displayName,
          handle: lr.handle,
          rating: lr.leagueRating,
        }))
      : await getUserProfileAndRating(userId, tc.timeClass);

  const ticket: MatchTicket = {
    ticketId: crypto.randomUUID(),
    mode,
    userId,
    displayName: player.displayName,
    handle: player.handle,
    rating: player.rating,
    timeControl: tc.timeControl,
    timeClass: tc.timeClass,
    baseTimeMs: tc.baseTimeMs,
    incrementMs: tc.incrementMs,
    rated: effectiveRated,
    enqueuedAtMs: Date.now(),
  };

  const opponent = await liveStateStore.findAndClaimOpponent(ticket);
  if (!opponent) {
    await liveStateStore.enqueueMatchTicket(ticket);
    return { status: "queued", ticket };
  }

  // Randomize colors fairly
  const creatorIsWhite = Math.random() < 0.5;
  const white = creatorIsWhite ? ticket : opponent;
  const black = creatorIsWhite ? opponent : ticket;

  const game = await createActivePvpGame({
    mode,
    whiteUserId: white.userId,
    blackUserId: black.userId,
    whiteName: white.displayName,
    blackName: black.displayName,
    whiteRating: white.rating,
    blackRating: black.rating,
    timeControl: tc.timeControl,
    timeClass: tc.timeClass,
    baseTimeMs: tc.baseTimeMs,
    incrementMs: tc.incrementMs,
    rated: effectiveRated,
  });

  return { status: "matched", game };
}

export async function leaveMatchmaking(userId: string): Promise<void> {
  await liveStateStore.cancelMatchTicket(userId);
}

export async function getUserMatchTicket(userId: string): Promise<MatchTicket | null> {
  return liveStateStore.getMatchTicket(userId);
}

/**
 * Create an open invite challenge link (/pvp/:id) waiting for an opponent to join.
 */
export async function createChallengeGame(
  userId: string,
  input: {
    timeControl: string;
    rated: boolean;
    mode?: PvPGameMode;
    preferredColor: "w" | "b" | "random";
  }
) {
  const existing = await getActiveUserGameSnapshot(userId);
  if (existing) {
    throw new PvpServiceError(
      "You already have an active live game in progress",
      409,
      "already_in_game"
    );
  }

  const mode: PvPGameMode = input.mode ?? "pvp";
  const effectiveRated = mode === "league" ? true : input.rated;
  const tc = resolveTimeControlConfig(input.timeControl);
  const creator =
    mode === "league"
      ? await getPlayerLeagueRatingForMatchmaking(userId).then((lr) => ({
          userId: lr.userId,
          displayName: lr.displayName,
          handle: lr.handle,
          rating: lr.leagueRating,
        }))
      : await getUserProfileAndRating(userId, tc.timeClass);
  const creatorColor: "w" | "b" =
    input.preferredColor === "random"
      ? Math.random() < 0.5
        ? "w"
        : "b"
      : input.preferredColor;

  const res = await query(
    `INSERT INTO games (
      white_player_id,
      black_player_id,
      created_by_user_id,
      mode,
      rated,
      time_control,
      time_class,
      base_time_ms,
      increment_ms,
      white_clock_ms,
      black_clock_ms,
      sequence_no,
      status,
      result,
      termination,
      initial_fen,
      final_fen,
      tcn,
      white_name,
      black_name,
      white_rating_before,
      black_rating_before
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $8, $8, 0,
      'created', '*', 'unknown', $10, $10, '', $11, $12, $13, $14
    )
    RETURNING id`,
    [
      creatorColor === "w" ? creator.userId : null,
      creatorColor === "b" ? creator.userId : null,
      creator.userId,
      mode,
      effectiveRated,
      tc.timeControl,
      tc.timeClass,
      tc.baseTimeMs,
      tc.incrementMs,
      DEFAULT_POSITION,
      creatorColor === "w" ? creator.displayName : "Waiting for opponent...",
      creatorColor === "b" ? creator.displayName : "Waiting for opponent...",
      creatorColor === "w" ? creator.rating : null,
      creatorColor === "b" ? creator.rating : null,
    ]
  );

  const gameId = res.rows[0].id as string;
  return {
    gameId,
    mode,
    timeControl: tc.timeControl,
    timeClass: tc.timeClass,
    rated: effectiveRated,
    creatorColor,
    invitePath: `/pvp/${gameId}`,
  };
}

/**
 * Join an open invite challenge as the missing opponent and activate the live game.
 */
export async function joinChallengeGame(userId: string, gameId: string): Promise<PvpGameSnapshot> {
  const existing = await getActiveUserGameSnapshot(userId);
  if (existing && existing.gameId !== gameId) {
    throw new PvpServiceError(
      "You already have an active live game in progress",
      409,
      "already_in_game"
    );
  }

  const client = await pool.connect();
  let mode: PvPGameMode = "pvp";
  let whiteUserId = "";
  let blackUserId = "";
  let timeControl = "600+0";
  let timeClass: TimeClass = "rapid";
  let baseTimeMs = 600_000;
  let incrementMs = 0;
  let rated = true;
  let whiteName = "";
  let blackName = "";
  let whiteRating = DEFAULT_INITIAL_RATING;
  let blackRating = DEFAULT_INITIAL_RATING;
  const startedAt = new Date();

  try {
    await client.query("BEGIN");
    const gameRes = await client.query(
      `SELECT id, mode, white_player_id, black_player_id, status, rated, time_control, time_class,
              base_time_ms, increment_ms, white_name, black_name, white_rating_before, black_rating_before
       FROM games
       WHERE id = $1
       FOR UPDATE`,
      [gameId]
    );

    if (gameRes.rows.length === 0) {
      throw new PvpServiceError("Challenge game not found", 404);
    }

    const row = gameRes.rows[0];
    if (row.status === "active") {
      await client.query("COMMIT");
      const live = await liveStateStore.getLiveGame(gameId);
      if (live) return buildSnapshotFromLiveState(live);
      throw new PvpServiceError("Game is already active", 409);
    }

    if (row.status !== "created") {
      throw new PvpServiceError("This challenge has already ended or been cancelled", 409);
    }

    if (row.white_player_id === userId || row.black_player_id === userId) {
      throw new PvpServiceError("Waiting for an opponent to accept your challenge", 400);
    }

    mode = row.mode === "league" ? "league" : "pvp";
    timeControl = row.time_control as string;
    timeClass = row.time_class as TimeClass;
    baseTimeMs = Number(row.base_time_ms);
    incrementMs = Number(row.increment_ms);
    rated = Boolean(row.rated);

    const defaultRatingFallback =
      mode === "league" ? DEFAULT_LEAGUE_RATING : DEFAULT_INITIAL_RATING;

    const joiner =
      mode === "league"
        ? await getPlayerLeagueRatingForMatchmaking(userId).then((lr) => ({
            userId: lr.userId,
            displayName: lr.displayName,
            handle: lr.handle,
            rating: lr.leagueRating,
          }))
        : await getUserProfileAndRating(userId, timeClass);

    if (!row.white_player_id) {
      whiteUserId = joiner.userId;
      whiteName = joiner.displayName;
      whiteRating = joiner.rating;
      blackUserId = row.black_player_id as string;
      blackName = row.black_name as string;
      blackRating = Number(row.black_rating_before ?? defaultRatingFallback);
    } else {
      whiteUserId = row.white_player_id as string;
      whiteName = row.white_name as string;
      whiteRating = Number(row.white_rating_before ?? defaultRatingFallback);
      blackUserId = joiner.userId;
      blackName = joiner.displayName;
      blackRating = joiner.rating;
    }

    await client.query(
      `UPDATE games
       SET white_player_id = $2,
           black_player_id = $3,
           white_name = $4,
           black_name = $5,
           white_rating_before = $6,
           black_rating_before = $7,
           status = 'active',
           started_at = $8
       WHERE id = $1`,
      [
        gameId,
        whiteUserId,
        blackUserId,
        whiteName,
        blackName,
        whiteRating,
        blackRating,
        startedAt.toISOString(),
      ]
    );

    await client.query(
      `INSERT INTO game_events (game_id, sequence_no, event_type, actor_user_id, payload)
       VALUES ($1, 0, 'game_started', $2, $3::jsonb)`,
      [
        gameId,
        userId,
        JSON.stringify({ whiteUserId, blackUserId, timeControl, rated }),
      ]
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  const nowMs = Date.now();
  const liveState: LiveGameState = {
    gameId,
    mode,
    whiteUserId,
    blackUserId,
    whiteName,
    blackName,
    whiteRating,
    blackRating,
    rated,
    timeControl,
    timeClass,
    baseTimeMs,
    incrementMs,
    initialFen: DEFAULT_POSITION,
    fen: DEFAULT_POSITION,
    tcn: "",
    moveTimestampsMs: [],
    whiteClockMs: baseTimeMs,
    blackClockMs: baseTimeMs,
    turn: "w",
    lastMoveEpochMs: nowMs,
    sequenceNo: 0,
    drawOfferBy: null,
    status: "active",
    startedAtIso: startedAt.toISOString(),
    processedEventIds: [],
  };

  await Promise.all([
    liveStateStore.saveLiveGame(liveState),
    liveStateStore.setUserActiveGameId(whiteUserId, gameId),
    liveStateStore.setUserActiveGameId(blackUserId, gameId),
  ]);

  return buildSnapshotFromLiveState(liveState, nowMs);
}

/**
 * Load a PvP game snapshot from Redis hot state or PostgreSQL fallback.
 */
export async function getPvpGameSnapshot(gameId: string): Promise<PvpGameSnapshot> {
  const live = await liveStateStore.getLiveGame(gameId);
  if (live) {
    return buildSnapshotFromLiveState(live);
  }

  const res = await query(
    `SELECT id, mode, white_player_id, black_player_id, status, rated, time_control, time_class,
            base_time_ms, increment_ms, white_clock_ms, black_clock_ms, sequence_no,
            initial_fen, final_fen, tcn, move_timestamps_ms, result, termination,
            white_name, black_name, white_rating_before, white_rating_after,
            black_rating_before, black_rating_after, started_at, ended_at
     FROM games
     WHERE id = $1
     LIMIT 1`,
    [gameId]
  );

  if (res.rows.length === 0) {
    throw new PvpServiceError("Game not found", 404);
  }

  const row = res.rows[0];
  const mode: PvPGameMode = row.mode === "league" ? "league" : "pvp";
  const fallbackRating =
    mode === "league" ? DEFAULT_LEAGUE_RATING : DEFAULT_INITIAL_RATING;
  const fen = (row.final_fen as string | null) || (row.initial_fen as string);
  const turn = (fen.split(" ")[1] === "b" ? "b" : "w") as "w" | "b";
  const whiteBefore = Number(row.white_rating_before ?? fallbackRating);
  const blackBefore = Number(row.black_rating_before ?? fallbackRating);
  const whiteAfter = row.white_rating_after !== null ? Number(row.white_rating_after) : whiteBefore;
  const blackAfter = row.black_rating_after !== null ? Number(row.black_rating_after) : blackBefore;

  return {
    gameId: row.id as string,
    mode,
    status: row.status as "created" | "active" | "completed",
    rated: Boolean(row.rated),
    timeControl: row.time_control as string,
    timeClass: row.time_class as TimeClass,
    baseTimeMs: Number(row.base_time_ms ?? 600_000),
    incrementMs: Number(row.increment_ms ?? 0),
    initialFen: row.initial_fen as string,
    fen,
    tcn: (row.tcn as string) ?? "",
    moveTimestampsMs: Array.isArray(row.move_timestamps_ms) ? row.move_timestamps_ms : [],
    white: {
      userId: (row.white_player_id as string | null) ?? null,
      name: row.white_name as string,
      rating: whiteAfter,
      ...(row.status === "completed" && row.rated ? { ratingDelta: whiteAfter - whiteBefore } : {}),
    },
    black: {
      userId: (row.black_player_id as string | null) ?? null,
      name: row.black_name as string,
      rating: blackAfter,
      ...(row.status === "completed" && row.rated ? { ratingDelta: blackAfter - blackBefore } : {}),
    },
    whiteClockMs: Number(row.white_clock_ms ?? row.base_time_ms ?? 600_000),
    blackClockMs: Number(row.black_clock_ms ?? row.base_time_ms ?? 600_000),
    turn,
    sequenceNo: Number(row.sequence_no ?? 0),
    drawOfferBy: null,
    result: row.result as GameResult,
    termination: row.termination === "unknown" ? null : (row.termination as GameTermination),
    startedAt: row.started_at ? new Date(row.started_at).toISOString() : null,
    endedAt: row.ended_at ? new Date(row.ended_at).toISOString() : null,
    serverNowEpochMs: Date.now(),
  };
}

/**
 * Finalize an active PvP game inside an atomic PostgreSQL transaction,
 * updating games, 2x player_games, Elo ratings, and clearing live state.
 */
async function finalizePvpGame(
  state: LiveGameState,
  outcome: { result: GameResult; termination: GameTermination }
): Promise<PvpGameSnapshot> {
  const endedAt = new Date();
  const nowMs = endedAt.getTime();
  state.status = "completed";

  const client = await pool.connect();
  let whiteRatingAfter = state.whiteRating;
  let blackRatingAfter = state.blackRating;
  let whiteDelta = 0;
  let blackDelta = 0;

  try {
    await client.query("BEGIN");

    const lockRes = await client.query(
      `SELECT id, status, white_rating_before, black_rating_before, white_rating_after, black_rating_after
       FROM games
       WHERE id = $1
       FOR UPDATE`,
      [state.gameId]
    );

    if (lockRes.rows.length === 0) {
      throw new PvpServiceError("Game record missing during finalization", 404);
    }

    const dbGame = lockRes.rows[0];
    if (dbGame.status !== "active") {
      await client.query("COMMIT");
      return getPvpGameSnapshot(state.gameId);
    }

    const whiteOutcome =
      outcome.result === "1-0" ? "win" : outcome.result === "0-1" ? "loss" : "draw";
    const blackOutcome =
      outcome.result === "0-1" ? "win" : outcome.result === "1-0" ? "loss" : "draw";

    const replay = buildCanonicalGamePgn({
      mode: state.mode,
      rated: state.rated,
      initialFen: state.initialFen,
      tcn: state.tcn,
      moveTimestampsMs: state.moveTimestampsMs,
      timeControl: state.timeControl,
      result: outcome.result,
      termination: outcome.termination,
      whiteName: state.whiteName,
      blackName: state.blackName,
      whiteRating: state.whiteRating,
      blackRating: state.blackRating,
      startedAt: state.startedAtIso,
      endedAt,
    });

    const pgn = replay.valid ? replay.pgn : "";
    const plyCount = replay.valid ? replay.plyCount : state.moveTimestampsMs.length;

    if (state.mode === "league") {
      // League matches NEVER update standard Chess ELO (player_ratings / rating_history).
      // They use the dedicated Glicko-style League Rating (LR) & weekly cohort LP system.
      const leagueRes = await finalizeLeagueMatchInTransaction(client, {
        gameId: state.gameId,
        whiteUserId: state.whiteUserId,
        blackUserId: state.blackUserId,
        timeClass: state.timeClass,
        whiteOutcome,
        blackOutcome,
        plyCount,
        termination: outcome.termination,
      });

      whiteRatingAfter = leagueRes.whiteLrAfter;
      blackRatingAfter = leagueRes.blackLrAfter;
      whiteDelta = leagueRes.whiteLrDelta;
      blackDelta = leagueRes.blackLrDelta;
    } else if (state.rated) {
      // Standard PvP rated games update Bullet/Blitz/Rapid/Classical Chess ELO only.
      const [wRatingRes, bRatingRes] = await Promise.all([
        client.query(
          "SELECT rating, games_count FROM player_ratings WHERE user_id = $1 AND time_class = $2 FOR UPDATE",
          [state.whiteUserId, state.timeClass]
        ),
        client.query(
          "SELECT rating, games_count FROM player_ratings WHERE user_id = $1 AND time_class = $2 FOR UPDATE",
          [state.blackUserId, state.timeClass]
        ),
      ]);

      const wBefore = wRatingRes.rows[0]
        ? Number(wRatingRes.rows[0].rating)
        : state.whiteRating;
      const wGames = wRatingRes.rows[0] ? Number(wRatingRes.rows[0].games_count) : 0;
      const bBefore = bRatingRes.rows[0]
        ? Number(bRatingRes.rows[0].rating)
        : state.blackRating;
      const bGames = bRatingRes.rows[0] ? Number(bRatingRes.rows[0].games_count) : 0;

      const whiteScore: 1 | 0.5 | 0 =
        outcome.result === "1-0" ? 1 : outcome.result === "0-1" ? 0 : 0.5;
      const blackScore: 1 | 0.5 | 0 =
        outcome.result === "0-1" ? 1 : outcome.result === "1-0" ? 0 : 0.5;

      const wCalc = calculateEloDelta({
        rating: wBefore,
        opponentRating: bBefore,
        score: whiteScore,
        gamesCount: wGames,
      });
      const bCalc = calculateEloDelta({
        rating: bBefore,
        opponentRating: wBefore,
        score: blackScore,
        gamesCount: bGames,
      });

      whiteRatingAfter = wCalc.newRating;
      blackRatingAfter = bCalc.newRating;
      whiteDelta = wCalc.delta;
      blackDelta = bCalc.delta;

      const upsertRating = async (
        uid: string,
        calc: typeof wCalc,
        score: 1 | 0.5 | 0,
        prevGames: number
      ) => {
        const nextGames = prevGames + 1;
        await client.query(
          `INSERT INTO player_ratings (
            user_id, time_class, rating, games_count, wins_count, losses_count, draws_count, provisional, updated_at
          ) VALUES (
            $1, $2, $3, 1, $4, $5, $6, true, CURRENT_TIMESTAMP
          )
          ON CONFLICT (user_id, time_class) DO UPDATE SET
            rating = EXCLUDED.rating,
            games_count = player_ratings.games_count + 1,
            wins_count = player_ratings.wins_count + EXCLUDED.wins_count,
            losses_count = player_ratings.losses_count + EXCLUDED.losses_count,
            draws_count = player_ratings.draws_count + EXCLUDED.draws_count,
            provisional = $7,
            updated_at = CURRENT_TIMESTAMP`,
          [
            uid,
            state.timeClass,
            calc.newRating,
            score === 1 ? 1 : 0,
            score === 0 ? 1 : 0,
            score === 0.5 ? 1 : 0,
            nextGames < 30,
          ]
        );

        await client.query(
          `INSERT INTO rating_history (
            game_id, user_id, time_class, old_rating, new_rating, delta, formula_version
          ) VALUES ($1, $2, $3, $4, $5, $6, $7)
          ON CONFLICT (game_id, user_id) DO NOTHING`,
          [
            state.gameId,
            uid,
            state.timeClass,
            calc.oldRating,
            calc.newRating,
            calc.delta,
            ELO_FORMULA_VERSION,
          ]
        );
      };

      await upsertRating(state.whiteUserId, wCalc, whiteScore, wGames);
      await upsertRating(state.blackUserId, bCalc, blackScore, bGames);
    }

    await client.query(
      `UPDATE games
       SET status = 'completed',
           result = $2,
           termination = $3,
           final_fen = $4,
           tcn = $5,
           pgn = $6,
           move_timestamps_ms = $7,
           ply_count = $8,
           white_clock_ms = $9,
           black_clock_ms = $10,
           sequence_no = $11,
           white_rating_after = $12,
           black_rating_after = $13,
           ended_at = $14
       WHERE id = $1`,
      [
        state.gameId,
        outcome.result,
        outcome.termination,
        state.fen,
        state.tcn,
        pgn,
        state.moveTimestampsMs,
        plyCount,
        state.whiteClockMs,
        state.blackClockMs,
        state.sequenceNo,
        whiteRatingAfter,
        blackRatingAfter,
        endedAt.toISOString(),
      ]
    );

    const insertPlayerGameSql = `
      INSERT INTO player_games (
        user_id, game_id, ended_at, color, outcome, result, termination, mode, rated,
        time_control, time_class, opponent_id, opponent_bot_id, opponent_name, opponent_rating,
        user_rating_after, rating_delta, user_accuracy, ply_count
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NULL, $13, $14, $15, $16, NULL, $17
      )
      ON CONFLICT (user_id, game_id) DO NOTHING
    `;

    await client.query(insertPlayerGameSql, [
      state.whiteUserId,
      state.gameId,
      endedAt.toISOString(),
      "w",
      whiteOutcome,
      outcome.result,
      outcome.termination,
      state.mode,
      state.rated,
      state.timeControl,
      state.timeClass,
      state.blackUserId,
      state.blackName,
      state.blackRating,
      whiteRatingAfter,
      whiteDelta,
      plyCount,
    ]);

    await client.query(insertPlayerGameSql, [
      state.blackUserId,
      state.gameId,
      endedAt.toISOString(),
      "b",
      blackOutcome,
      outcome.result,
      outcome.termination,
      state.mode,
      state.rated,
      state.timeControl,
      state.timeClass,
      state.whiteUserId,
      state.whiteName,
      state.whiteRating,
      blackRatingAfter,
      blackDelta,
      plyCount,
    ]);

    await client.query(
      `INSERT INTO game_events (game_id, sequence_no, event_type, actor_user_id, payload)
       VALUES ($1, $2, 'game_finished', NULL, $3::jsonb)
       ON CONFLICT (game_id, sequence_no) DO NOTHING`,
      [
        state.gameId,
        state.sequenceNo + 1,
        JSON.stringify({
          result: outcome.result,
          termination: outcome.termination,
          whiteRatingAfter,
          blackRatingAfter,
        }),
      ]
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  await Promise.all([
    liveStateStore.deleteLiveGame(state.gameId),
    liveStateStore.clearUserActiveGameId(state.whiteUserId),
    liveStateStore.clearUserActiveGameId(state.blackUserId),
  ]);

  void enqueuePostGameJobs(state.gameId).catch((err) => {
    console.error("Failed to enqueue post-PvP jobs:", err);
  });

  if (state.mode === "league") {
    void Promise.all([
      syncUserInboxFromHistory(state.whiteUserId),
      syncUserInboxFromHistory(state.blackUserId),
    ]).catch(() => undefined);
  }

  return buildSnapshotFromLiveState(
    {
      ...state,
      whiteRating: whiteRatingAfter,
      blackRating: blackRatingAfter,
    },
    nowMs,
    {
      result: outcome.result,
      termination: outcome.termination,
      whiteRatingDelta: whiteDelta,
      blackRatingDelta: blackDelta,
      endedAt: endedAt.toISOString(),
    }
  );
}

/**
 * Authoritatively validate and apply a player move inside a per-game lock.
 */
export async function processPvpMove(
  userId: string,
  input: {
    gameId: string;
    clientEventId?: string;
    expectedSequence?: number;
    from: string;
    to: string;
    promotion?: "q" | "r" | "b" | "n";
  }
): Promise<
  | { accepted: true; duplicate?: boolean; finished: boolean; snapshot: PvpGameSnapshot }
  | { accepted: false; reason: string; snapshot?: PvpGameSnapshot }
> {
  return liveStateStore.withGameLock(input.gameId, async () => {
    const state = await liveStateStore.getLiveGame(input.gameId);
    if (!state) {
      return { accepted: false, reason: "Game is not active or does not exist" };
    }

    if (state.status !== "active") {
      return {
        accepted: false,
        reason: "Game has already ended",
        snapshot: buildSnapshotFromLiveState(state),
      };
    }

    if (input.clientEventId && state.processedEventIds.includes(input.clientEventId)) {
      return {
        accepted: true,
        duplicate: true,
        finished: false,
        snapshot: buildSnapshotFromLiveState(state),
      };
    }

    const expectedPlayerId = state.turn === "w" ? state.whiteUserId : state.blackUserId;
    if (userId !== expectedPlayerId) {
      return {
        accepted: false,
        reason: "It is not your turn",
        snapshot: buildSnapshotFromLiveState(state),
      };
    }

    if (
      input.expectedSequence !== undefined &&
      input.expectedSequence !== state.sequenceNo
    ) {
      return {
        accepted: false,
        reason: "Stale sequence number; resyncing board",
        snapshot: buildSnapshotFromLiveState(state),
      };
    }

    const nowMs = Date.now();
    // Clocks start running once at least 1 move has been played (sequenceNo > 0)
    const elapsedMs = state.sequenceNo > 0 ? Math.max(0, nowMs - state.lastMoveEpochMs) : 0;

    if (state.turn === "w") {
      state.whiteClockMs = Math.max(0, state.whiteClockMs - elapsedMs);
      if (state.whiteClockMs <= 0) {
        const snapshot = await finalizePvpGame(state, {
          result: "0-1",
          termination: "timeout",
        });
        return { accepted: false, reason: "White flagged on time", snapshot };
      }
    } else {
      state.blackClockMs = Math.max(0, state.blackClockMs - elapsedMs);
      if (state.blackClockMs <= 0) {
        const snapshot = await finalizePvpGame(state, {
          result: "1-0",
          termination: "timeout",
        });
        return { accepted: false, reason: "Black flagged on time", snapshot };
      }
    }

    const chess = new Chess(state.fen);
    let executed;
    try {
      executed = chess.move({
        from: input.from,
        to: input.to,
        ...(input.promotion ? { promotion: input.promotion } : {}),
      });
    } catch {
      executed = null;
    }

    if (!executed) {
      return {
        accepted: false,
        reason: "Illegal move",
        snapshot: buildSnapshotFromLiveState(state, nowMs),
      };
    }

    // Apply increment after legal move (skip increment on very first ply if standard, or apply uniformly)
    if (state.sequenceNo > 0) {
      if (executed.color === "w") {
        state.whiteClockMs += state.incrementMs;
      } else {
        state.blackClockMs += state.incrementMs;
      }
    }

    const moveTcn = encodeMovesToTcn([
      {
        from: executed.from,
        to: executed.to,
        ...(input.promotion ? { promotion: input.promotion } : {}),
      },
    ]);

    state.tcn += moveTcn;
    state.fen = chess.fen();
    state.turn = chess.turn();
    state.sequenceNo += 1;
    state.lastMoveEpochMs = nowMs;
    state.drawOfferBy = null;
    state.moveTimestampsMs.push(
      executed.color === "w" ? state.whiteClockMs : state.blackClockMs
    );

    if (input.clientEventId) {
      state.processedEventIds.push(input.clientEventId);
      if (state.processedEventIds.length > 50) {
        state.processedEventIds.shift();
      }
    }

    if (chess.isGameOver()) {
      let result: GameResult = "1/2-1/2";
      let termination: GameTermination = "agreement";

      if (chess.isCheckmate()) {
        result = chess.turn() === "w" ? "0-1" : "1-0";
        termination = "checkmate";
      } else if (chess.isStalemate()) {
        termination = "stalemate";
      } else if (chess.isThreefoldRepetition()) {
        termination = "threefold_repetition";
      } else if (chess.isInsufficientMaterial()) {
        termination = "insufficient_material";
      } else if (chess.isDraw()) {
        termination = "fifty_move_rule";
      }

      const snapshot = await finalizePvpGame(state, { result, termination });
      return { accepted: true, finished: true, snapshot };
    }

    const nextActiveClock =
      state.turn === "w" ? state.whiteClockMs : state.blackClockMs;
    await Promise.all([
      liveStateStore.saveLiveGame(state),
      liveStateStore.setDeadline(state.gameId, nowMs + nextActiveClock),
    ]);

    return {
      accepted: true,
      finished: false,
      snapshot: buildSnapshotFromLiveState(state, nowMs),
    };
  });
}

export async function resignPvpGame(userId: string, gameId: string): Promise<PvpGameSnapshot> {
  return liveStateStore.withGameLock(gameId, async () => {
    const state = await liveStateStore.getLiveGame(gameId);
    if (!state || state.status !== "active") {
      throw new PvpServiceError("Game is not active", 409);
    }

    if (userId !== state.whiteUserId && userId !== state.blackUserId) {
      throw new PvpServiceError("Only players in this game can resign", 403);
    }

    const result: GameResult = userId === state.whiteUserId ? "0-1" : "1-0";
    return finalizePvpGame(state, { result, termination: "resignation" });
  });
}

export async function offerPvpDraw(userId: string, gameId: string): Promise<PvpGameSnapshot> {
  return liveStateStore.withGameLock(gameId, async () => {
    const state = await liveStateStore.getLiveGame(gameId);
    if (!state || state.status !== "active") {
      throw new PvpServiceError("Game is not active", 409);
    }

    if (userId !== state.whiteUserId && userId !== state.blackUserId) {
      throw new PvpServiceError("Only players in this game can offer a draw", 403);
    }

    state.drawOfferBy = userId === state.whiteUserId ? "w" : "b";
    await liveStateStore.saveLiveGame(state);
    return buildSnapshotFromLiveState(state);
  });
}

export async function respondPvpDraw(
  userId: string,
  gameId: string,
  accept: boolean
): Promise<{ finished: boolean; snapshot: PvpGameSnapshot }> {
  return liveStateStore.withGameLock(gameId, async () => {
    const state = await liveStateStore.getLiveGame(gameId);
    if (!state || state.status !== "active") {
      throw new PvpServiceError("Game is not active", 409);
    }

    if (userId !== state.whiteUserId && userId !== state.blackUserId) {
      throw new PvpServiceError("Only players in this game can respond to draw offers", 403);
    }

    const responderSide: "w" | "b" = userId === state.whiteUserId ? "w" : "b";
    if (!state.drawOfferBy || state.drawOfferBy === responderSide) {
      throw new PvpServiceError("No incoming draw offer to respond to", 400);
    }

    if (!accept) {
      state.drawOfferBy = null;
      await liveStateStore.saveLiveGame(state);
      return { finished: false, snapshot: buildSnapshotFromLiveState(state) };
    }

    const snapshot = await finalizePvpGame(state, {
      result: "1/2-1/2",
      termination: "agreement",
    });
    return { finished: true, snapshot };
  });
}

export async function checkAndFinalizeTimeout(gameId: string): Promise<PvpGameSnapshot | null> {
  return liveStateStore.withGameLock(gameId, async () => {
    const state = await liveStateStore.getLiveGame(gameId);
    if (!state || state.status !== "active") {
      await liveStateStore.removeDeadline(gameId);
      return null;
    }

    if (state.sequenceNo === 0) {
      return null;
    }

    const nowMs = Date.now();
    const elapsed = Math.max(0, nowMs - state.lastMoveEpochMs);

    if (state.turn === "w" && state.whiteClockMs - elapsed <= 0) {
      state.whiteClockMs = 0;
      return finalizePvpGame(state, { result: "0-1", termination: "timeout" });
    }

    if (state.turn === "b" && state.blackClockMs - elapsed <= 0) {
      state.blackClockMs = 0;
      return finalizePvpGame(state, { result: "1-0", termination: "timeout" });
    }

    // Move occurred concurrently before lock acquisition; keep deadline aligned with active clock
    const remainingMs =
      state.turn === "w"
        ? state.whiteClockMs - elapsed
        : state.blackClockMs - elapsed;
    await liveStateStore.setDeadline(gameId, nowMs + Math.max(50, remainingMs));

    return null;
  });
}
