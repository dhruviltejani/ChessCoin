import { Chess, DEFAULT_POSITION, validateFen } from "chess.js";
import { pool, query } from "../config/db.js";
import { decodeTcnToMoves } from "../utils/chessUtils.js";

const MAX_EXPLORER_PLIES = 30; // First 15 full moves

export function normalizePositionKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(" ");
}

function evaluateMaterialCp(fen: string): number {
  const pieceValues: Record<string, number> = {
    p: -100,
    n: -320,
    b: -330,
    r: -500,
    q: -900,
    k: 0,
    P: 100,
    N: 320,
    B: 330,
    R: 500,
    Q: 900,
    K: 0,
  };
  const boardPart = fen.split(" ")[0] || "";
  let score = 0;
  for (const ch of boardPart) {
    if (pieceValues[ch] !== undefined) {
      score += pieceValues[ch];
    }
  }
  return score;
}

function winChance(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

function moveAccuracy(wcBefore: number, wcAfter: number, color: "w" | "b"): number {
  const diff = color === "w" ? wcBefore - wcAfter : wcAfter - wcBefore;
  const loss = Math.max(0, diff);
  const acc = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.min(100, Math.max(0, Math.round(acc * 10) / 10));
}

function computeTimingStats(thinkTimesMs: number[]): {
  avgMs: number | null;
  cv: number | null;
} {
  const valid = thinkTimesMs.filter((t) => Number.isFinite(t) && t >= 0);
  if (valid.length === 0) return { avgMs: null, cv: null };
  const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
  if (mean <= 0) return { avgMs: 0, cv: null };
  const variance = valid.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / valid.length;
  const stdDev = Math.sqrt(variance);
  return {
    avgMs: Math.round(mean),
    cv: Number((stdDev / mean).toFixed(4)),
  };
}

/**
 * Index a completed game's opening moves into opening_position_stats idempotently.
 */
export async function indexGameIntoExplorer(
  gameId: string
): Promise<{ indexed: boolean; pliesIndexed: number }> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const gameRes = await client.query(
      `SELECT id, status, initial_fen, tcn, result, white_rating_before, black_rating_before, indexed_for_explorer
       FROM games
       WHERE id = $1
       FOR UPDATE`,
      [gameId]
    );

    if (gameRes.rows.length === 0) {
      await client.query("COMMIT");
      return { indexed: false, pliesIndexed: 0 };
    }

    const row = gameRes.rows[0];
    if (row.status !== "completed" || row.indexed_for_explorer) {
      await client.query("COMMIT");
      return { indexed: false, pliesIndexed: 0 };
    }

    const tcn = String(row.tcn || "");
    if (!tcn) {
      await client.query("UPDATE games SET indexed_for_explorer = true WHERE id = $1", [gameId]);
      await client.query("COMMIT");
      return { indexed: true, pliesIndexed: 0 };
    }

    const decodedMoves = decodeTcnToMoves(tcn).slice(0, MAX_EXPLORER_PLIES);
    const chess = new Chess(String(row.initial_fen || DEFAULT_POSITION));
    const result = String(row.result || "*");
    const whiteWinInc = result === "1-0" ? 1 : 0;
    const drawInc = result === "1/2-1/2" ? 1 : 0;
    const blackWinInc = result === "0-1" ? 1 : 0;

    const ratings: number[] = [];
    if (typeof row.white_rating_before === "number") ratings.push(row.white_rating_before);
    if (typeof row.black_rating_before === "number") ratings.push(row.black_rating_before);
    const avgGameRating =
      ratings.length > 0 ? Math.round(ratings.reduce((a, b) => a + b, 0) / ratings.length) : null;

    let pliesIndexed = 0;

    for (const raw of decodedMoves) {
      const posKey = normalizePositionKey(chess.fen());
      const executed = chess.move({
        from: raw.from,
        to: raw.to,
        ...(raw.promotion ? { promotion: raw.promotion } : {}),
      });
      if (!executed) break;

      const uci = `${executed.from}${executed.to}${executed.promotion || ""}`;
      const nextPosKey = normalizePositionKey(executed.after);

      await client.query(
        `INSERT INTO opening_position_stats (
          position_key,
          move_uci,
          move_san,
          next_position_key,
          white_wins,
          draws,
          black_wins,
          total_games,
          avg_rating_sum,
          avg_rating_count,
          updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, CURRENT_TIMESTAMP)
        ON CONFLICT (position_key, move_uci) DO UPDATE SET
          white_wins = opening_position_stats.white_wins + EXCLUDED.white_wins,
          draws = opening_position_stats.draws + EXCLUDED.draws,
          black_wins = opening_position_stats.black_wins + EXCLUDED.black_wins,
          total_games = opening_position_stats.total_games + 1,
          avg_rating_sum = opening_position_stats.avg_rating_sum + EXCLUDED.avg_rating_sum,
          avg_rating_count = opening_position_stats.avg_rating_count + EXCLUDED.avg_rating_count,
          updated_at = CURRENT_TIMESTAMP`,
        [
          posKey,
          uci,
          executed.san,
          nextPosKey,
          whiteWinInc,
          drawInc,
          blackWinInc,
          avgGameRating ?? 0,
          avgGameRating !== null ? 1 : 0,
        ]
      );

      pliesIndexed += 1;
    }

    await client.query("UPDATE games SET indexed_for_explorer = true WHERE id = $1", [gameId]);
    await client.query("COMMIT");
    return { indexed: true, pliesIndexed };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Compute lightweight baseline move evaluations and anti-cheat timing signals asynchronously.
 */
export async function analyzeAndScanGame(gameId: string): Promise<void> {
  const res = await query(
    `SELECT id, status, mode, initial_fen, tcn, move_timestamps_ms, base_time_ms, increment_ms
     FROM games
     WHERE id = $1
     LIMIT 1`,
    [gameId]
  );

  if (res.rows.length === 0) return;
  const row = res.rows[0];
  if (row.status !== "completed") return;

  const tcn = String(row.tcn || "");
  const timestamps: number[] = Array.isArray(row.move_timestamps_ms) ? row.move_timestamps_ms : [];

  // 1. Baseline evaluation curve (does not overwrite deeper Stockfish analysis if already cached)
  if (tcn) {
    const decoded = decodeTcnToMoves(tcn);
    const chess = new Chess(String(row.initial_fen || DEFAULT_POSITION));
    const evalMoves: Array<Record<string, unknown>> = [];
    let prevCp = evaluateMaterialCp(chess.fen());

    for (let i = 0; i < decoded.length; i++) {
      const mv = decoded[i];
      const executed = chess.move({
        from: mv.from,
        to: mv.to,
        ...(mv.promotion ? { promotion: mv.promotion } : {}),
      });
      if (!executed) break;

      const nextCp = chess.isCheckmate()
        ? executed.color === "w"
          ? 1500
          : -1500
        : evaluateMaterialCp(executed.after);

      const wcBefore = winChance(prevCp);
      const wcAfter = winChance(nextCp);
      const acc = moveAccuracy(wcBefore, wcAfter, executed.color);
      const loss = executed.color === "w" ? Math.max(0, wcBefore - wcAfter) : Math.max(0, wcAfter - wcBefore);

      const classification =
        i < 8
          ? "book"
          : loss <= 2
            ? "best"
            : loss <= 6
              ? "good"
              : loss <= 15
                ? "inaccuracy"
                : loss <= 30
                  ? "mistake"
                  : "blunder";

      evalMoves.push({
        moveNumber: Math.floor(i / 2) + 1,
        ply: i + 1,
        san: executed.san,
        from: executed.from,
        to: executed.to,
        color: executed.color,
        fen: executed.after,
        evalBefore: { cp: prevCp, depth: 1 },
        evalAfter: { cp: nextCp, depth: 1 },
        classification,
        accuracy: acc,
      });

      prevCp = nextCp;
    }

    if (evalMoves.length > 0) {
      const whiteMoves = evalMoves.filter((m) => m.color === "w");
      const blackMoves = evalMoves.filter((m) => m.color === "b");
      const whiteAcc =
        whiteMoves.length > 0
          ? Math.round(
              (whiteMoves.reduce((s, m) => s + Number(m.accuracy), 0) / whiteMoves.length) * 10
            ) / 10
          : 100;
      const blackAcc =
        blackMoves.length > 0
          ? Math.round(
              (blackMoves.reduce((s, m) => s + Number(m.accuracy), 0) / blackMoves.length) * 10
            ) / 10
          : 100;

      await query(
        `INSERT INTO game_analysis (
          game_id, engine_depth, white_accuracy, black_accuracy, move_evaluations
        ) VALUES ($1, 1, $2, $3, $4::jsonb)
        ON CONFLICT (game_id) DO NOTHING`,
        [gameId, whiteAcc, blackAcc, JSON.stringify(evalMoves)]
      );

      await query(
        `UPDATE games
         SET white_accuracy = COALESCE(white_accuracy, $2),
             black_accuracy = COALESCE(black_accuracy, $3)
         WHERE id = $1`,
        [gameId, whiteAcc, blackAcc]
      );

      await query(
        `UPDATE player_games pg
         SET user_accuracy = CASE
           WHEN pg.color = 'w' THEN COALESCE(pg.user_accuracy, $2)
           ELSE COALESCE(pg.user_accuracy, $3)
         END
         WHERE pg.game_id = $1`,
        [gameId, whiteAcc, blackAcc]
      );
    }
  }

  // 2. Timing variance anti-cheat signals
  const whiteThinkMs: number[] = [];
  const blackThinkMs: number[] = [];

  if (row.mode === "pvp") {
    const baseMs = Number(row.base_time_ms ?? 600_000);
    const incMs = Number(row.increment_ms ?? 0);
    let prevW = baseMs;
    let prevB = baseMs;

    for (let i = 0; i < timestamps.length; i++) {
      const rem = timestamps[i];
      if (i % 2 === 0) {
        const spent = Math.max(0, prevW + (i > 0 ? incMs : 0) - rem);
        whiteThinkMs.push(spent);
        prevW = rem;
      } else {
        const spent = Math.max(0, prevB + incMs - rem);
        blackThinkMs.push(spent);
        prevB = rem;
      }
    }
  } else {
    for (let i = 0; i < timestamps.length; i++) {
      if (i % 2 === 0) whiteThinkMs.push(timestamps[i]);
      else blackThinkMs.push(timestamps[i]);
    }
  }

  const whiteTiming = computeTimingStats(whiteThinkMs);
  const blackTiming = computeTimingStats(blackThinkMs);
  const flagReasons: string[] = [];

  if (
    row.mode === "pvp" &&
    whiteThinkMs.length >= 15 &&
    whiteTiming.cv !== null &&
    whiteTiming.cv < 0.08
  ) {
    flagReasons.push("white_robotic_move_timing");
  }
  if (
    row.mode === "pvp" &&
    blackThinkMs.length >= 15 &&
    blackTiming.cv !== null &&
    blackTiming.cv < 0.08
  ) {
    flagReasons.push("black_robotic_move_timing");
  }

  await query(
    `INSERT INTO anti_cheat_signals (
      game_id,
      white_avg_move_ms,
      black_avg_move_ms,
      white_timing_cv,
      black_timing_cv,
      flagged_suspicious,
      flag_reasons,
      updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, CURRENT_TIMESTAMP)
    ON CONFLICT (game_id) DO UPDATE SET
      white_avg_move_ms = EXCLUDED.white_avg_move_ms,
      black_avg_move_ms = EXCLUDED.black_avg_move_ms,
      white_timing_cv = EXCLUDED.white_timing_cv,
      black_timing_cv = EXCLUDED.black_timing_cv,
      flagged_suspicious = EXCLUDED.flagged_suspicious,
      flag_reasons = EXCLUDED.flag_reasons,
      updated_at = CURRENT_TIMESTAMP`,
    [
      gameId,
      whiteTiming.avgMs,
      blackTiming.avgMs,
      whiteTiming.cv,
      blackTiming.cv,
      flagReasons.length > 0,
      JSON.stringify(flagReasons),
    ]
  );
}

/**
 * Query Opening Explorer position statistics for a given FEN.
 */
export async function getOpeningExplorerPosition(fenInput?: string) {
  const fen = fenInput?.trim() || DEFAULT_POSITION;
  const check = validateFen(fen);
  if (!check.ok) {
    throw new Error(`Invalid FEN: ${check.error || "malformed position"}`);
  }

  const positionKey = normalizePositionKey(fen);
  const res = await query(
    `SELECT move_uci, move_san, next_position_key, white_wins, draws, black_wins,
            total_games, avg_rating_sum, avg_rating_count
     FROM opening_position_stats
     WHERE position_key = $1
     ORDER BY total_games DESC, white_wins DESC
     LIMIT 25`,
    [positionKey]
  );

  let totalGames = 0;
  let whiteWins = 0;
  let draws = 0;
  let blackWins = 0;

  const moves = res.rows.map((r) => {
    const w = Number(r.white_wins);
    const d = Number(r.draws);
    const b = Number(r.black_wins);
    const tot = Number(r.total_games);
    const ratingCnt = Number(r.avg_rating_count);
    const ratingSum = Number(r.avg_rating_sum);

    totalGames += tot;
    whiteWins += w;
    draws += d;
    blackWins += b;

    return {
      uci: r.move_uci as string,
      san: r.move_san as string,
      nextPositionKey: r.next_position_key as string,
      totalGames: tot,
      whiteWins: w,
      draws: d,
      blackWins: b,
      whiteWinPct: tot > 0 ? Math.round((w / tot) * 1000) / 10 : 0,
      drawPct: tot > 0 ? Math.round((d / tot) * 1000) / 10 : 0,
      blackWinPct: tot > 0 ? Math.round((b / tot) * 1000) / 10 : 0,
      avgRating: ratingCnt > 0 ? Math.round(ratingSum / ratingCnt) : null,
    };
  });

  return {
    positionKey,
    totalGames,
    whiteWins,
    draws,
    blackWins,
    moves,
  };
}

/**
 * Rebuild the entire opening_position_stats read model from completed games.
 */
export async function rebuildOpeningExplorerIndex(): Promise<{
  gamesProcessed: number;
  pliesIndexed: number;
}> {
  await query("TRUNCATE TABLE opening_position_stats");
  await query("UPDATE games SET indexed_for_explorer = false WHERE status = 'completed'");

  const gamesRes = await query(
    `SELECT id FROM games
     WHERE status = 'completed'
     ORDER BY ended_at ASC NULLS LAST
     LIMIT 5000`
  );

  let gamesProcessed = 0;
  let pliesIndexed = 0;

  for (const row of gamesRes.rows) {
    const outcome = await indexGameIntoExplorer(row.id as string);
    if (outcome.indexed) {
      gamesProcessed += 1;
      pliesIndexed += outcome.pliesIndexed;
    }
  }

  return { gamesProcessed, pliesIndexed };
}
