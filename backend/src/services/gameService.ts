import { pool, query } from "../config/db.js";
import { enqueuePostGameJobs } from "./jobQueueService.js";
import { DEFAULT_INITIAL_RATING } from "../utils/elo.js";
import {
  buildCanonicalGamePgn,
  parseTimeControl,
  replayAndVerifyGame,
  type GameResult,
  type GameTermination,
} from "../utils/chessUtils.js";
import type {
  CompleteGameInput,
  HistoryQueryInput,
  SaveAnalysisInput,
} from "../schemas/gameSchema.js";

export class GameServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

interface BotMetadata {
  id: string;
  name: string;
  rating: number;
}

const BOT_CATALOG: Record<string, BotMetadata> = {
  ishowspeed: { id: "ishowspeed", name: "IShowSpeed", rating: 450 },
  "samay-raina": { id: "samay-raina", name: "Samay Raina", rating: 1250 },
  "gotham-chess": { id: "gotham-chess", name: "GothamChess", rating: 2350 },
  "gukesh-dommaraju": { id: "gukesh-dommaraju", name: "Gukesh Dommaraju", rating: 2780 },
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface HistoryCursor {
  endedAt: string;
  gameId: string;
}

function encodeCursor(endedAt: Date | string, gameId: string): string {
  const iso = endedAt instanceof Date ? endedAt.toISOString() : new Date(endedAt).toISOString();
  return Buffer.from(`${iso}|${gameId}`, "utf-8").toString("base64url");
}

function decodeCursor(raw?: string): HistoryCursor | null {
  if (!raw) return null;
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf-8");
    const [endedAt, gameId] = decoded.split("|");
    if (!endedAt || !gameId || !UUID_REGEX.test(gameId) || Number.isNaN(Date.parse(endedAt))) {
      return null;
    }
    return { endedAt: new Date(endedAt).toISOString(), gameId };
  } catch {
    return null;
  }
}

function resolveEventName(params: {
  mode: string;
  botId?: string | null;
  whiteId?: string | null;
  blackId?: string | null;
  whiteName: string;
  blackName: string;
}): string | undefined {
  if (params.mode !== "bot") return undefined;
  const catalogBot = params.botId ? BOT_CATALOG[params.botId] : undefined;
  if (catalogBot) return `ChessCoin vs ${catalogBot.name}`;
  if (!params.whiteId && params.blackId) return `ChessCoin vs ${params.whiteName}`;
  if (!params.blackId && params.whiteId) return `ChessCoin vs ${params.blackName}`;
  return "ChessCoin Bot Match";
}

function buildPgnFromGameRow(row: {
  mode: string;
  rated: unknown;
  bot_id?: string | null;
  white_player_id?: string | null;
  black_player_id?: string | null;
  time_control: string;
  result: string;
  termination: string;
  initial_fen: string;
  tcn: string;
  pgn?: string | null;
  move_timestamps_ms?: unknown;
  ply_count?: unknown;
  white_name: string;
  black_name: string;
  white_rating_after?: number | null;
  white_rating_before?: number | null;
  black_rating_after?: number | null;
  black_rating_before?: number | null;
  started_at?: Date | string | null;
  ended_at?: Date | string | null;
}): string {
  const tcn = typeof row.tcn === "string" ? row.tcn : "";
  const plyCount = Number(row.ply_count ?? 0);
  if (tcn.length > 0 || plyCount === 0) {
    const whiteRating =
      row.white_rating_after !== null && row.white_rating_after !== undefined
        ? Number(row.white_rating_after)
        : row.white_rating_before !== null && row.white_rating_before !== undefined
          ? Number(row.white_rating_before)
          : null;
    const blackRating =
      row.black_rating_after !== null && row.black_rating_after !== undefined
        ? Number(row.black_rating_after)
        : row.black_rating_before !== null && row.black_rating_before !== undefined
          ? Number(row.black_rating_before)
          : null;

    const rebuilt = buildCanonicalGamePgn({
      mode: row.mode,
      rated: Boolean(row.rated),
      eventName: resolveEventName({
        mode: row.mode,
        botId: row.bot_id ?? null,
        whiteId: row.white_player_id ?? null,
        blackId: row.black_player_id ?? null,
        whiteName: row.white_name,
        blackName: row.black_name,
      }),
      initialFen: row.initial_fen,
      tcn,
      moveTimestampsMs: Array.isArray(row.move_timestamps_ms)
        ? (row.move_timestamps_ms as number[])
        : [],
      timeControl: row.time_control,
      result: (row.result as GameResult) || "*",
      termination: row.termination,
      whiteName: row.white_name,
      blackName: row.black_name,
      whiteRating,
      blackRating,
      startedAt: row.started_at ?? null,
      endedAt: row.ended_at ?? null,
    });
    if (rebuilt.valid) {
      return rebuilt.pgn;
    }
  }
  return typeof row.pgn === "string" ? row.pgn : "";
}

function resolveMonthRangeUtc(month: string): { startIso: string; endIso: string } {
  const [yearStr, monthStr] = month.split("-");
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1;
  const start = new Date(Date.UTC(year, monthIdx, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIdx + 1, 1, 0, 0, 0, 0));
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

function computeOutcomeForColor(result: GameResult, color: "w" | "b"): "win" | "loss" | "draw" {
  if (result === "1/2-1/2") return "draw";
  if (result === "1-0") return color === "w" ? "win" : "loss";
  if (result === "0-1") return color === "b" ? "win" : "loss";
  return "draw";
}

/**
 * Authoritatively validate moves, derive PGN/TCN/FEN, and persist a completed bot or local game.
 */
export async function saveCompletedGame(userId: string, input: CompleteGameInput) {
  const userRes = await query(
    "SELECT id, display_name, handle FROM users WHERE id = $1 LIMIT 1",
    [userId]
  );
  if (userRes.rows.length === 0) {
    throw new GameServiceError("Authenticated user not found", 404);
  }
  const user = userRes.rows[0] as { id: string; display_name: string; handle: string };

  let bot: BotMetadata | null = null;
  if (input.mode === "bot") {
    if (!input.botId) {
      throw new GameServiceError("botId is required when mode is 'bot'", 400);
    }
    bot = BOT_CATALOG[input.botId] ?? null;
    if (!bot) {
      throw new GameServiceError(`Unknown botId: ${input.botId}`, 400);
    }
  }

  // Idempotency shortcut before doing heavy replay work
  if (input.clientGameKey) {
    const existingRes = await query(
      `SELECT id FROM games
       WHERE created_by_user_id = $1 AND client_game_key = $2
       LIMIT 1`,
      [userId, input.clientGameKey]
    );
    if (existingRes.rows.length > 0) {
      return getGameDetail(existingRes.rows[0].id as string, userId);
    }
  }

  // First pass: replay moves and verify legality
  const initialReplay = replayAndVerifyGame({
    initialFen: input.initialFen,
    tcn: input.tcn,
    moves: input.moves,
    moveTimestampsMs: input.moveTimestampsMs,
  });

  if (!initialReplay.valid) {
    throw new GameServiceError(initialReplay.error, 400);
  }

  let finalResult: GameResult;
  let finalTermination: GameTermination;

  if (initialReplay.isGameOver && initialReplay.derivedTermination) {
    finalResult = initialReplay.derivedResult;
    finalTermination = initialReplay.derivedTermination;
  } else if (input.termination === "resignation") {
    const resignedSide = input.resignedBy || input.playerColor;
    finalResult = resignedSide === "w" ? "0-1" : "1-0";
    finalTermination = "resignation";
  } else if (input.termination === "timeout") {
    const flaggedSide = input.resignedBy || initialReplay.turn;
    finalResult = flaggedSide === "w" ? "0-1" : "1-0";
    finalTermination = "timeout";
  } else if (input.termination === "agreement") {
    finalResult = "1/2-1/2";
    finalTermination = "agreement";
  } else {
    throw new GameServiceError(
      "Game is not finished on the board and no valid resignation or draw agreement was provided",
      400
    );
  }

  const endedAt = new Date();
  const parsedStarted = input.startedAt ? new Date(input.startedAt) : endedAt;
  const startedAt = Number.isNaN(parsedStarted.getTime()) ? endedAt : parsedStarted;
  const parsedTc = parseTimeControl(input.timeControl);

  const isPlayerWhite = input.playerColor === "w";
  const whitePlayerId = isPlayerWhite ? user.id : null;
  const blackPlayerId = !isPlayerWhite ? user.id : null;

  const whiteName = isPlayerWhite
    ? user.display_name
    : bot
      ? bot.name
      : "White (Local)";
  const blackName = !isPlayerWhite
    ? user.display_name
    : bot
      ? bot.name
      : "Black (Local)";

  const whiteRating = !isPlayerWhite && bot ? bot.rating : null;
  const blackRating = isPlayerWhite && bot ? bot.rating : null;

  // Second pass with final headers, normalized clock comments, & UTC date/time tags embedded in PGN
  const finalReplay = buildCanonicalGamePgn({
    mode: input.mode,
    rated: false,
    eventName: bot ? `ChessCoin vs ${bot.name}` : "ChessCoin Local Match",
    initialFen: initialReplay.initialFen,
    tcn: initialReplay.tcn,
    moveTimestampsMs: input.moveTimestampsMs,
    timeControl: parsedTc.timeControl,
    result: finalResult,
    termination: finalTermination,
    whiteName,
    blackName,
    whiteRating,
    blackRating,
    startedAt,
    endedAt,
  });

  if (!finalReplay.valid) {
    throw new GameServiceError(finalReplay.error, 400);
  }

  const timestamps = (input.moveTimestampsMs || []).slice(0, finalReplay.plyCount);
  const opponentName = bot ? bot.name : "Local Opponent";
  const opponentRating = bot ? bot.rating : null;
  const userOutcome = computeOutcomeForColor(finalResult, input.playerColor);
  const userAccuracy = isPlayerWhite
    ? (input.whiteAccuracy ?? null)
    : (input.blackAccuracy ?? null);

  const client = await pool.connect();
  let savedGameId: string;

  try {
    await client.query("BEGIN");

    if (input.clientGameKey) {
      const dupCheck = await client.query(
        `SELECT id FROM games
         WHERE created_by_user_id = $1 AND client_game_key = $2
         LIMIT 1`,
        [userId, input.clientGameKey]
      );
      if (dupCheck.rows.length > 0) {
        await client.query("COMMIT");
        return getGameDetail(dupCheck.rows[0].id as string, userId);
      }
    }

    const insertGameRes = await client.query<{ id: string }>(
      `INSERT INTO games (
        white_player_id,
        black_player_id,
        created_by_user_id,
        client_game_key,
        bot_id,
        mode,
        rated,
        time_control,
        time_class,
        base_time_ms,
        increment_ms,
        status,
        result,
        termination,
        initial_fen,
        final_fen,
        tcn,
        pgn,
        move_timestamps_ms,
        ply_count,
        white_name,
        black_name,
        white_rating_before,
        white_rating_after,
        black_rating_before,
        black_rating_after,
        white_accuracy,
        black_accuracy,
        started_at,
        ended_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, false, $7, $8, $9, $10, 'completed', $11, $12,
        $13, $14, $15, $16, $17, $18, $19, $20, $21, $21, $22, $22, $23, $24, $25, $26
      )
      RETURNING id`,
      [
        whitePlayerId,
        blackPlayerId,
        userId,
        input.clientGameKey || null,
        bot?.id || null,
        input.mode,
        parsedTc.timeControl,
        input.timeClass,
        parsedTc.baseTimeMs,
        parsedTc.incrementMs,
        finalResult,
        finalTermination,
        finalReplay.initialFen,
        finalReplay.finalFen,
        finalReplay.tcn,
        finalReplay.pgn,
        timestamps,
        finalReplay.plyCount,
        whiteName,
        blackName,
        whiteRating,
        blackRating,
        input.whiteAccuracy ?? null,
        input.blackAccuracy ?? null,
        startedAt.toISOString(),
        endedAt.toISOString(),
      ]
    );

    savedGameId = insertGameRes.rows[0].id;

    await client.query(
      `INSERT INTO player_games (
        user_id,
        game_id,
        ended_at,
        color,
        outcome,
        result,
        termination,
        mode,
        rated,
        time_control,
        time_class,
        opponent_id,
        opponent_bot_id,
        opponent_name,
        opponent_rating,
        user_rating_after,
        rating_delta,
        user_accuracy,
        ply_count
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, false, $9, $10,
        NULL, $11, $12, $13, NULL, 0, $14, $15
      )`,
      [
        userId,
        savedGameId,
        endedAt.toISOString(),
        input.playerColor,
        userOutcome,
        finalResult,
        finalTermination,
        input.mode,
        input.timeControl,
        input.timeClass,
        bot?.id || null,
        opponentName,
        opponentRating,
        userAccuracy,
        finalReplay.plyCount,
      ]
    );

    if (input.moveEvaluations && input.moveEvaluations.length > 0) {
      await client.query(
        `INSERT INTO game_analysis (
          game_id,
          engine_depth,
          white_accuracy,
          black_accuracy,
          move_evaluations
        ) VALUES ($1, $2, $3, $4, $5::jsonb)
        ON CONFLICT (game_id) DO UPDATE SET
          engine_depth = EXCLUDED.engine_depth,
          white_accuracy = EXCLUDED.white_accuracy,
          black_accuracy = EXCLUDED.black_accuracy,
          move_evaluations = EXCLUDED.move_evaluations,
          updated_at = CURRENT_TIMESTAMP`,
        [
          savedGameId,
          input.engineDepth ?? 8,
          input.whiteAccuracy ?? null,
          input.blackAccuracy ?? null,
          JSON.stringify(input.moveEvaluations),
        ]
      );
    }

    await client.query(
      `INSERT INTO game_events (
        game_id,
        sequence_no,
        event_type,
        actor_user_id,
        payload
      ) VALUES ($1, 1, 'game_completed', $2, $3::jsonb)`,
      [
        savedGameId,
        userId,
        JSON.stringify({
          mode: input.mode,
          botId: bot?.id || null,
          result: finalResult,
          termination: finalTermination,
          plyCount: finalReplay.plyCount,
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

  void enqueuePostGameJobs(savedGameId).catch((err) => {
    console.error("Failed to enqueue post-game jobs:", err);
  });

  return getGameDetail(savedGameId, userId);
}

/**
 * Fetch cursor-paginated game history for a user from player_games,
 * plus Chess.com-style available YYYY-MM monthly archive buckets.
 */
export async function getUserGameHistory(userId: string, filters: HistoryQueryInput) {
  const conditions: string[] = ["user_id = $1"];
  const params: unknown[] = [userId];
  let paramIdx = 2;

  if (filters.month) {
    const { startIso, endIso } = resolveMonthRangeUtc(filters.month);
    conditions.push(`ended_at >= $${paramIdx} AND ended_at < $${paramIdx + 1}`);
    params.push(startIso, endIso);
    paramIdx += 2;
  }

  if (filters.timeClass) {
    conditions.push(`time_class = $${paramIdx}`);
    params.push(filters.timeClass);
    paramIdx += 1;
  }

  if (filters.outcome) {
    conditions.push(`outcome = $${paramIdx}`);
    params.push(filters.outcome);
    paramIdx += 1;
  }

  const parsedCursor = decodeCursor(filters.cursor);
  if (filters.cursor && !parsedCursor) {
    throw new GameServiceError("Invalid pagination cursor", 400);
  }
  if (parsedCursor) {
    conditions.push(`(ended_at, game_id) < ($${paramIdx}::timestamptz, $${paramIdx + 1}::uuid)`);
    params.push(parsedCursor.endedAt, parsedCursor.gameId);
    paramIdx += 2;
  }

  const fetchLimit = filters.limit + 1;
  params.push(fetchLimit);

  const sql = `
    SELECT
      game_id,
      ended_at,
      color,
      outcome,
      result,
      termination,
      mode,
      rated,
      time_control,
      time_class,
      opponent_id,
      opponent_bot_id,
      opponent_name,
      opponent_rating,
      user_rating_after,
      rating_delta,
      user_accuracy,
      ply_count
    FROM player_games
    WHERE ${conditions.join(" AND ")}
    ORDER BY ended_at DESC, game_id DESC
    LIMIT $${paramIdx}
  `;

  const [rowsRes, monthsRes] = await Promise.all([
    query(sql, params),
    query(
      `SELECT DISTINCT to_char(ended_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month
       FROM player_games
       WHERE user_id = $1
       ORDER BY month DESC`,
      [userId]
    ),
  ]);

  const hasMore = rowsRes.rows.length > filters.limit;
  const pageRows = hasMore ? rowsRes.rows.slice(0, filters.limit) : rowsRes.rows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeCursor(lastRow.ended_at as Date, lastRow.game_id as string) : null;

  const items = pageRows.map((row) => ({
    gameId: row.game_id as string,
    endedAt:
      row.ended_at instanceof Date ? row.ended_at.toISOString() : String(row.ended_at),
    color: row.color as "w" | "b",
    outcome: row.outcome as "win" | "loss" | "draw",
    result: row.result as string,
    termination: row.termination as string,
    mode: row.mode as string,
    rated: Boolean(row.rated),
    timeControl: row.time_control as string,
    timeClass: row.time_class as "bullet" | "blitz" | "rapid" | "classical",
    opponentId: (row.opponent_id as string | null) ?? null,
    opponentBotId: (row.opponent_bot_id as string | null) ?? null,
    opponentName: row.opponent_name as string,
    opponentRating: (row.opponent_rating as number | null) ?? null,
    userRatingAfter: (row.user_rating_after as number | null) ?? null,
    ratingDelta: Number(row.rating_delta ?? 0),
    accuracy: row.user_accuracy !== null ? Number(row.user_accuracy) : null,
    plyCount: Number(row.ply_count ?? 0),
  }));

  return {
    items,
    nextCursor,
    availableMonths: monthsRes.rows.map((r) => String(r.month)),
  };
}

/**
 * Retrieve a single game record (with TCN, timestamps, PGN, and cached Stockfish analysis).
 */
export async function getGameDetail(gameId: string, viewerUserId?: string) {
  if (!UUID_REGEX.test(gameId)) {
    throw new GameServiceError("Invalid game ID format", 400);
  }

  const res = await query(
    `SELECT
      g.id,
      g.white_player_id,
      g.black_player_id,
      g.created_by_user_id,
      g.bot_id,
      g.mode,
      g.rated,
      g.time_control,
      g.time_class,
      g.status,
      g.result,
      g.termination,
      g.initial_fen,
      g.final_fen,
      g.tcn,
      g.pgn,
      g.move_timestamps_ms,
      g.ply_count,
      g.white_name,
      g.black_name,
      g.white_rating_before,
      g.white_rating_after,
      g.black_rating_before,
      g.black_rating_after,
      g.white_accuracy,
      g.black_accuracy,
      g.started_at,
      g.ended_at,
      ga.engine_depth AS analysis_depth,
      ga.white_accuracy AS analysis_white_accuracy,
      ga.black_accuracy AS analysis_black_accuracy,
      ga.move_evaluations AS analysis_move_evaluations
    FROM games g
    LEFT JOIN game_analysis ga ON ga.game_id = g.id
    WHERE g.id = $1
    LIMIT 1`,
    [gameId]
  );

  if (res.rows.length === 0) {
    throw new GameServiceError("Game not found", 404);
  }

  const row = res.rows[0];
  if (
    row.status !== "completed" &&
    viewerUserId !== row.white_player_id &&
    viewerUserId !== row.black_player_id &&
    viewerUserId !== row.created_by_user_id
  ) {
    throw new GameServiceError("You do not have permission to view this game", 403);
  }

  return {
    id: row.id as string,
    mode: row.mode as string,
    botId: (row.bot_id as string | null) ?? null,
    rated: Boolean(row.rated),
    timeControl: row.time_control as string,
    timeClass: row.time_class as string,
    status: row.status as string,
    result: row.result as string,
    termination: row.termination as string,
    initialFen: row.initial_fen as string,
    finalFen: (row.final_fen as string | null) ?? null,
    tcn: row.tcn as string,
    pgn: buildPgnFromGameRow({
      mode: row.mode as string,
      rated: row.rated,
      bot_id: (row.bot_id as string | null) ?? null,
      white_player_id: (row.white_player_id as string | null) ?? null,
      black_player_id: (row.black_player_id as string | null) ?? null,
      time_control: row.time_control as string,
      result: row.result as string,
      termination: row.termination as string,
      initial_fen: row.initial_fen as string,
      tcn: row.tcn as string,
      pgn: (row.pgn as string | null) ?? null,
      move_timestamps_ms: row.move_timestamps_ms,
      ply_count: row.ply_count,
      white_name: row.white_name as string,
      black_name: row.black_name as string,
      white_rating_after: (row.white_rating_after as number | null) ?? null,
      white_rating_before: (row.white_rating_before as number | null) ?? null,
      black_rating_after: (row.black_rating_after as number | null) ?? null,
      black_rating_before: (row.black_rating_before as number | null) ?? null,
      started_at: row.started_at as Date | string | null,
      ended_at: row.ended_at as Date | string | null,
    }),
    moveTimestampsMs: Array.isArray(row.move_timestamps_ms)
      ? (row.move_timestamps_ms as number[])
      : [],
    plyCount: Number(row.ply_count ?? 0),
    white: {
      id: (row.white_player_id as string | null) ?? null,
      name: row.white_name as string,
      rating: (row.white_rating_after as number | null) ?? null,
      accuracy: row.white_accuracy !== null ? Number(row.white_accuracy) : null,
    },
    black: {
      id: (row.black_player_id as string | null) ?? null,
      name: row.black_name as string,
      rating: (row.black_rating_after as number | null) ?? null,
      accuracy: row.black_accuracy !== null ? Number(row.black_accuracy) : null,
    },
    startedAt:
      row.started_at instanceof Date ? row.started_at.toISOString() : String(row.started_at),
    endedAt: row.ended_at
      ? row.ended_at instanceof Date
        ? row.ended_at.toISOString()
        : String(row.ended_at)
      : null,
    analysis: row.analysis_move_evaluations
      ? {
          engineDepth: Number(row.analysis_depth ?? 8),
          whiteAccuracy:
            row.analysis_white_accuracy !== null ? Number(row.analysis_white_accuracy) : null,
          blackAccuracy:
            row.analysis_black_accuracy !== null ? Number(row.analysis_black_accuracy) : null,
          moveEvaluations: row.analysis_move_evaluations,
        }
      : null,
  };
}

/**
 * Export a single game's canonical PGN text.
 */
export async function getGamePgn(gameId: string, viewerUserId?: string): Promise<string> {
  const detail = await getGameDetail(gameId, viewerUserId);
  return detail.pgn;
}

/**
 * Export up to 100 matching games from a user's history as a multi-game PGN text.
 */
export async function exportUserHistoryPgn(
  userId: string,
  filters: Pick<HistoryQueryInput, "month" | "timeClass" | "outcome">
): Promise<string> {
  const conditions: string[] = ["pg.user_id = $1"];
  const params: unknown[] = [userId];
  let idx = 2;

  if (filters.month) {
    const { startIso, endIso } = resolveMonthRangeUtc(filters.month);
    conditions.push(`pg.ended_at >= $${idx} AND pg.ended_at < $${idx + 1}`);
    params.push(startIso, endIso);
    idx += 2;
  }
  if (filters.timeClass) {
    conditions.push(`pg.time_class = $${idx}`);
    params.push(filters.timeClass);
    idx += 1;
  }
  if (filters.outcome) {
    conditions.push(`pg.outcome = $${idx}`);
    params.push(filters.outcome);
    idx += 1;
  }

  const res = await query(
    `SELECT
       g.mode,
       g.rated,
       g.bot_id,
       g.white_player_id,
       g.black_player_id,
       g.time_control,
       g.result,
       g.termination,
       g.initial_fen,
       g.tcn,
       g.pgn,
       g.move_timestamps_ms,
       g.ply_count,
       g.white_name,
       g.black_name,
       g.white_rating_after,
       g.white_rating_before,
       g.black_rating_after,
       g.black_rating_before,
       g.started_at,
       g.ended_at
     FROM player_games pg
     JOIN games g ON g.id = pg.game_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY pg.ended_at DESC, pg.game_id DESC
     LIMIT 100`,
    params
  );

  return res.rows
    .map((r) =>
      buildPgnFromGameRow({
        mode: r.mode as string,
        rated: r.rated,
        bot_id: (r.bot_id as string | null) ?? null,
        white_player_id: (r.white_player_id as string | null) ?? null,
        black_player_id: (r.black_player_id as string | null) ?? null,
        time_control: r.time_control as string,
        result: r.result as string,
        termination: r.termination as string,
        initial_fen: r.initial_fen as string,
        tcn: r.tcn as string,
        pgn: (r.pgn as string | null) ?? null,
        move_timestamps_ms: r.move_timestamps_ms,
        ply_count: r.ply_count,
        white_name: r.white_name as string,
        black_name: r.black_name as string,
        white_rating_after: (r.white_rating_after as number | null) ?? null,
        white_rating_before: (r.white_rating_before as number | null) ?? null,
        black_rating_after: (r.black_rating_after as number | null) ?? null,
        black_rating_before: (r.black_rating_before as number | null) ?? null,
        started_at: r.started_at as Date | string | null,
        ended_at: r.ended_at as Date | string | null,
      }).trim()
    )
    .filter((p) => Boolean(p))
    .join("\n\n");
}

/**
 * Save or update Stockfish move evaluations for an existing game.
 */
export async function saveGameAnalysis(
  gameId: string,
  userId: string,
  input: SaveAnalysisInput
) {
  if (!UUID_REGEX.test(gameId)) {
    throw new GameServiceError("Invalid game ID format", 400);
  }

  const gameRes = await query(
    `SELECT id, white_player_id, black_player_id, created_by_user_id
     FROM games WHERE id = $1 LIMIT 1`,
    [gameId]
  );

  if (gameRes.rows.length === 0) {
    throw new GameServiceError("Game not found", 404);
  }

  const game = gameRes.rows[0];
  if (
    game.white_player_id !== userId &&
    game.black_player_id !== userId &&
    game.created_by_user_id !== userId
  ) {
    throw new GameServiceError("You can only save analysis for your own games", 403);
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO game_analysis (
        game_id,
        engine_depth,
        white_accuracy,
        black_accuracy,
        move_evaluations
      ) VALUES ($1, $2, $3, $4, $5::jsonb)
      ON CONFLICT (game_id) DO UPDATE SET
        engine_depth = EXCLUDED.engine_depth,
        white_accuracy = EXCLUDED.white_accuracy,
        black_accuracy = EXCLUDED.black_accuracy,
        move_evaluations = EXCLUDED.move_evaluations,
        updated_at = CURRENT_TIMESTAMP`,
      [
        gameId,
        input.engineDepth,
        input.whiteAccuracy ?? null,
        input.blackAccuracy ?? null,
        JSON.stringify(input.moveEvaluations),
      ]
    );

    await client.query(
      `UPDATE games
       SET white_accuracy = COALESCE($2, white_accuracy),
           black_accuracy = COALESCE($3, black_accuracy)
       WHERE id = $1`,
      [gameId, input.whiteAccuracy ?? null, input.blackAccuracy ?? null]
    );

    await client.query(
      `UPDATE player_games pg
       SET user_accuracy = CASE
         WHEN pg.color = 'w' THEN COALESCE($2, pg.user_accuracy)
         ELSE COALESCE($3, pg.user_accuracy)
       END
       WHERE pg.game_id = $1`,
      [gameId, input.whiteAccuracy ?? null, input.blackAccuracy ?? null]
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  return getGameDetail(gameId, userId);
}

type DashboardTimeClass = "bullet" | "blitz" | "rapid" | "classical";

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
  ratings: Record<DashboardTimeClass, DashboardTimeClassRating>;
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
    timeClass: DashboardTimeClass;
    oldRating: number;
    newRating: number;
    delta: number;
    createdAt: string;
  }>;
}

function createEmptyTimeClassRating(): DashboardTimeClassRating {
  return {
    rating: DEFAULT_INITIAL_RATING,
    gamesCount: 0,
    winsCount: 0,
    lossesCount: 0,
    drawsCount: 0,
    provisional: true,
    latestDelta: null,
  };
}

/**
 * Aggregate real ratings, W/L/D counts, accuracy, peak rating, and recent rating momentum
 * for a player directly from PostgreSQL.
 */
export async function getUserDashboardStats(
  userId: string
): Promise<DashboardStatsResponse> {
  const [ratingsRes, latestDeltasRes, summaryRes, peakRes, momentumRes] = await Promise.all([
    query(
      `SELECT time_class, rating, games_count, wins_count, losses_count, draws_count, provisional
       FROM player_ratings
       WHERE user_id = $1`,
      [userId]
    ),
    query(
      `SELECT DISTINCT ON (time_class)
         time_class,
         delta
       FROM rating_history
       WHERE user_id = $1
       ORDER BY time_class, created_at DESC, id DESC`,
      [userId]
    ),
    query(
      `SELECT
         COUNT(*)::int AS total_games,
         COUNT(*) FILTER (WHERE outcome = 'win')::int AS wins,
         COUNT(*) FILTER (WHERE outcome = 'loss')::int AS losses,
         COUNT(*) FILTER (WHERE outcome = 'draw')::int AS draws,
         COUNT(*) FILTER (WHERE mode = 'pvp')::int AS pvp_games,
         COUNT(*) FILTER (WHERE mode = 'pvp' AND outcome = 'win')::int AS pvp_wins,
         COUNT(*) FILTER (WHERE mode = 'pvp' AND outcome = 'loss')::int AS pvp_losses,
         COUNT(*) FILTER (WHERE mode = 'pvp' AND outcome = 'draw')::int AS pvp_draws,
         COUNT(*) FILTER (WHERE mode = 'bot')::int AS bot_games,
         COUNT(*) FILTER (WHERE mode = 'bot' AND outcome = 'win')::int AS bot_wins,
         COUNT(*) FILTER (WHERE rated = true)::int AS rated_games,
         COUNT(*) FILTER (WHERE rated = true AND outcome = 'win')::int AS rated_wins,
         COUNT(user_accuracy)::int AS analyzed_games,
         ROUND(AVG(user_accuracy)::numeric, 1) AS avg_accuracy
       FROM player_games
       WHERE user_id = $1`,
      [userId]
    ),
    query(
      `SELECT GREATEST(
         COALESCE((SELECT MAX(rating) FROM player_ratings WHERE user_id = $1), $2),
         COALESCE((SELECT MAX(new_rating) FROM rating_history WHERE user_id = $1), $2)
       )::int AS peak_rating`,
      [userId, DEFAULT_INITIAL_RATING]
    ),
    query(
      `SELECT game_id, time_class, old_rating, new_rating, delta, created_at
       FROM rating_history
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 10`,
      [userId]
    ),
  ]);

  const ratings: Record<DashboardTimeClass, DashboardTimeClassRating> = {
    bullet: createEmptyTimeClassRating(),
    blitz: createEmptyTimeClassRating(),
    rapid: createEmptyTimeClassRating(),
    classical: createEmptyTimeClassRating(),
  };

  for (const row of ratingsRes.rows) {
    const tc = row.time_class as DashboardTimeClass;
    if (ratings[tc]) {
      ratings[tc] = {
        ...ratings[tc],
        rating: Number(row.rating),
        gamesCount: Number(row.games_count),
        winsCount: Number(row.wins_count),
        lossesCount: Number(row.losses_count),
        drawsCount: Number(row.draws_count),
        provisional: Boolean(row.provisional),
      };
    }
  }

  for (const row of latestDeltasRes.rows) {
    const tc = row.time_class as DashboardTimeClass;
    if (ratings[tc]) {
      ratings[tc].latestDelta = Number(row.delta);
    }
  }

  const s = summaryRes.rows[0] ?? {};
  const totalGames = Number(s.total_games ?? 0);
  const wins = Number(s.wins ?? 0);
  const losses = Number(s.losses ?? 0);
  const draws = Number(s.draws ?? 0);
  const pvpGames = Number(s.pvp_games ?? 0);
  const pvpWins = Number(s.pvp_wins ?? 0);
  const pvpLosses = Number(s.pvp_losses ?? 0);
  const pvpDraws = Number(s.pvp_draws ?? 0);
  const botGames = Number(s.bot_games ?? 0);
  const botWins = Number(s.bot_wins ?? 0);
  const ratedGames = Number(s.rated_games ?? 0);
  const ratedWins = Number(s.rated_wins ?? 0);
  const analyzedGames = Number(s.analyzed_games ?? 0);
  const avgAccuracy =
    s.avg_accuracy !== null && s.avg_accuracy !== undefined
      ? Number(s.avg_accuracy)
      : null;

  const peakRating = Number(peakRes.rows[0]?.peak_rating ?? DEFAULT_INITIAL_RATING);

  const ratingMomentum = [...momentumRes.rows].reverse().map((row) => ({
    gameId: row.game_id as string,
    timeClass: row.time_class as DashboardTimeClass,
    oldRating: Number(row.old_rating),
    newRating: Number(row.new_rating),
    delta: Number(row.delta),
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  }));

  return {
    ratings,
    summary: {
      totalGames,
      wins,
      losses,
      draws,
      winRate: totalGames > 0 ? Math.round((wins / totalGames) * 100) : 0,
      nonLossRate: totalGames > 0 ? Math.round(((wins + draws) / totalGames) * 100) : 0,
      pvpGames,
      pvpWins,
      pvpLosses,
      pvpDraws,
      pvpWinRate: pvpGames > 0 ? Math.round((pvpWins / pvpGames) * 100) : 0,
      botGames,
      botWins,
      ratedGames,
      ratedWins,
      ratedWinRate: ratedGames > 0 ? Math.round((ratedWins / ratedGames) * 100) : 0,
      analyzedGames,
      avgAccuracy,
      peakRating,
    },
    ratingMomentum,
  };
}
