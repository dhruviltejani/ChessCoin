import { query } from "../config/db.js";
import { buildCanonicalGamePgn, type GameResult } from "../utils/chessUtils.js";
import { getAllPlayerRatings } from "./pvpService.js";

export class ArchiveServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

async function resolveUserByHandle(rawHandle: string) {
  const handle = rawHandle.replace(/^@/, "").trim();
  if (!handle) {
    throw new ArchiveServiceError("Player handle is required", 400);
  }

  const res = await query(
    `SELECT id, display_name, handle, avatar_piece, created_at
     FROM users
     WHERE LOWER(handle) = LOWER($1)
     LIMIT 1`,
    [handle]
  );

  if (res.rows.length === 0) {
    throw new ArchiveServiceError(`Player "${handle}" not found`, 404);
  }

  const row = res.rows[0];
  return {
    id: row.id as string,
    displayName: row.display_name as string,
    handle: row.handle as string,
    avatarPiece: row.avatar_piece as string,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

function resolveUtcMonthBounds(yearStr: string, monthStr: string) {
  if (!/^\d{4}$/.test(yearStr) || !/^(0[1-9]|1[0-2])$/.test(monthStr)) {
    throw new ArchiveServiceError("Year must be YYYY and month must be MM (01-12)", 400);
  }
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1;
  const start = new Date(Date.UTC(year, monthIdx, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIdx + 1, 1, 0, 0, 0, 0));
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/**
 * Return a player's public profile and current ratings across time classes.
 */
export async function getPublicPlayerProfile(handle: string) {
  const user = await resolveUserByHandle(handle);
  const ratings = await getAllPlayerRatings(user.id);
  return {
    player: {
      id: user.id,
      displayName: user.displayName,
      handle: user.handle,
      avatarPiece: user.avatarPiece,
      joinedAt: user.createdAt,
    },
    ratings,
  };
}

/**
 * Chess.com-style list of monthly game archive URLs for a player:
 * /api/v1/players/{handle}/games/{YYYY}/{MM}
 */
export async function getPlayerArchiveUrls(handle: string): Promise<{ archives: string[] }> {
  const user = await resolveUserByHandle(handle);

  const res = await query(
    `SELECT DISTINCT
       to_char(ended_at AT TIME ZONE 'UTC', 'YYYY') AS yr,
       to_char(ended_at AT TIME ZONE 'UTC', 'MM') AS mo
     FROM player_games
     WHERE user_id = $1
     ORDER BY yr ASC, mo ASC`,
    [user.id]
  );

  const archives = res.rows.map(
    (r) => `/api/v1/players/${encodeURIComponent(user.handle)}/games/${r.yr}/${r.mo}`
  );

  return { archives };
}

/**
 * Chess.com Published Data API-style monthly games JSON payload.
 */
export async function getPlayerMonthlyGames(
  handle: string,
  year: string,
  month: string
) {
  const user = await resolveUserByHandle(handle);
  const { startIso, endIso } = resolveUtcMonthBounds(year, month);

  const res = await query(
    `SELECT
       g.id,
       g.mode,
       g.rated,
       g.time_control,
       g.time_class,
       g.result,
       g.termination,
       g.initial_fen,
       g.final_fen,
       g.tcn,
       g.pgn,
       g.move_timestamps_ms,
       g.white_player_id,
       g.black_player_id,
       g.white_name,
       g.black_name,
       g.white_rating_after,
       g.white_rating_before,
       g.black_rating_after,
       g.black_rating_before,
       g.white_accuracy,
       g.black_accuracy,
       g.started_at,
       g.ended_at
     FROM player_games pg
     JOIN games g ON g.id = pg.game_id
     WHERE pg.user_id = $1
       AND pg.ended_at >= $2
       AND pg.ended_at < $3
     ORDER BY pg.ended_at ASC, pg.game_id ASC`,
    [user.id, startIso, endIso]
  );

  const games = res.rows.map((row) => {
    const result = String(row.result);
    const termination = String(row.termination);
    const whiteResult =
      result === "1-0" ? "win" : result === "1/2-1/2" ? "draw" : termination;
    const blackResult =
      result === "0-1" ? "win" : result === "1/2-1/2" ? "draw" : termination;

    const endedDate =
      row.ended_at instanceof Date ? row.ended_at : new Date(String(row.ended_at));

    const whiteRating =
      row.white_rating_after !== null
        ? Number(row.white_rating_after)
        : row.white_rating_before !== null
          ? Number(row.white_rating_before)
          : null;
    const blackRating =
      row.black_rating_after !== null
        ? Number(row.black_rating_after)
        : row.black_rating_before !== null
          ? Number(row.black_rating_before)
          : null;
    const moveTimestampsMs = Array.isArray(row.move_timestamps_ms)
      ? (row.move_timestamps_ms as number[])
      : [];
    const tcn = (row.tcn as string) ?? "";
    const mode = row.mode as string;
    const eventName =
      mode === "bot"
        ? !row.white_player_id && row.black_player_id
          ? `ChessCoin vs ${row.white_name}`
          : !row.black_player_id && row.white_player_id
            ? `ChessCoin vs ${row.black_name}`
            : "ChessCoin Bot Match"
        : undefined;

    const rebuilt =
      tcn.length > 0
        ? buildCanonicalGamePgn({
            mode,
            rated: Boolean(row.rated),
            eventName,
            initialFen: row.initial_fen as string,
            tcn,
            moveTimestampsMs,
            timeControl: row.time_control as string,
            result: (result as GameResult) || "*",
            termination,
            whiteName: row.white_name as string,
            blackName: row.black_name as string,
            whiteRating,
            blackRating,
            startedAt: (row.started_at as Date | string | null) ?? endedDate,
            endedAt: endedDate,
          })
        : null;

    const pgn =
      rebuilt && rebuilt.valid ? rebuilt.pgn : ((row.pgn as string | null) ?? "");

    return {
      uuid: row.id as string,
      url: `/games/${row.id}`,
      pgn,
      tcn,
      initial_setup: row.initial_fen as string,
      fen: (row.final_fen as string | null) ?? (row.initial_fen as string),
      move_timestamps_ms: moveTimestampsMs,
      time_control: row.time_control as string,
      time_class: row.time_class as string,
      end_time: Math.floor(endedDate.getTime() / 1000),
      rated: Boolean(row.rated),
      rules: "chess",
      mode: row.mode as string,
      accuracies:
        row.white_accuracy !== null || row.black_accuracy !== null
          ? {
              white: row.white_accuracy !== null ? Number(row.white_accuracy) : null,
              black: row.black_accuracy !== null ? Number(row.black_accuracy) : null,
            }
          : undefined,
      white: {
        uuid: (row.white_player_id as string | null) ?? null,
        username: row.white_name as string,
        rating:
          row.white_rating_after !== null
            ? Number(row.white_rating_after)
            : row.white_rating_before !== null
              ? Number(row.white_rating_before)
              : null,
        result: whiteResult,
      },
      black: {
        uuid: (row.black_player_id as string | null) ?? null,
        username: row.black_name as string,
        rating:
          row.black_rating_after !== null
            ? Number(row.black_rating_after)
            : row.black_rating_before !== null
              ? Number(row.black_rating_before)
              : null,
        result: blackResult,
      },
    };
  });

  return { games };
}

/**
 * Bulk PGN text for all of a player's games in a given YYYY/MM archive month.
 */
export async function getPlayerMonthlyGamesPgn(
  handle: string,
  year: string,
  month: string
): Promise<string> {
  const { games } = await getPlayerMonthlyGames(handle, year, month);
  return games
    .map((g) => g.pgn.trim())
    .filter(Boolean)
    .join("\n\n");
}
