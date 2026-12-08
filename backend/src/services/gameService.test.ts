import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { pool } from "../config/db.js";
import { runMigrations } from "../migrations/runner.js";
import { flushInProcessJobs } from "./jobQueueService.js";
import {
  exportUserHistoryPgn,
  GameServiceError,
  getGameDetail,
  getGamePgn,
  getUserDashboardStats,
  getUserGameHistory,
  saveCompletedGame,
  saveGameAnalysis,
} from "./gameService.js";

describe("gameService persistence and history integration", () => {
  let testUserId = "";
  const testHandle = `test_gm_${Date.now().toString().slice(-6)}`;
  const testEmail = `${testHandle}@chesscoin.test`;

  before(async () => {
    await runMigrations();
    const res = await pool.query<{ id: string }>(
      `INSERT INTO users (display_name, handle, email, password_hash, avatar_piece, auth_provider)
       VALUES ($1, $2, $3, 'not_for_login', 'queen', 'local')
       RETURNING id`,
      ["Test GM", testHandle, testEmail]
    );
    testUserId = res.rows[0].id;
  });

  after(async () => {
    await flushInProcessJobs();
    if (testUserId) {
      await pool.query("DELETE FROM users WHERE id = $1", [testUserId]);
    }
    await pool.end();
  });

  it("validates, stores TCN/PGN/timestamps, enforces idempotency, and returns history", async () => {
    const clientGameKey = crypto.randomUUID();
    const moves = [
      { from: "e2", to: "e4" },
      { from: "e7", to: "e5" },
      { from: "f1", to: "c4" },
      { from: "b8", to: "c6" },
      { from: "d1", to: "h5" },
      { from: "g8", to: "f6" },
      { from: "h5", to: "f7" },
    ];
    const timestamps = [1200, 800, 1500, 950, 2100, 700, 1100];

    const saved = await saveCompletedGame(testUserId, {
      clientGameKey,
      mode: "bot",
      botId: "ishowspeed",
      playerColor: "w",
      timeControl: "600+0",
      timeClass: "rapid",
      moves,
      moveTimestampsMs: timestamps,
      whiteAccuracy: 94.5,
      blackAccuracy: 51.2,
    });

    assert.equal(saved.result, "1-0");
    assert.equal(saved.termination, "checkmate");
    assert.equal(saved.plyCount, 7);
    assert.equal(saved.tcn.length, 14);
    assert.deepEqual(saved.moveTimestampsMs, timestamps);
    assert.match(saved.pgn, /\[Black "IShowSpeed"\]/);
    assert.match(saved.pgn, /\[UTCDate "\d{4}\.\d{2}\.\d{2}"\]/);
    assert.match(saved.pgn, /\[UTCTime "\d{2}:\d{2}:\d{2}"\]/);
    assert.match(saved.pgn, /\[StartTime "\d{2}:\d{2}:\d{2}"\]/);
    assert.match(saved.pgn, /\[EndTime "\d{2}:\d{2}:\d{2}"\]/);
    assert.match(saved.pgn, /1\. e4 \{\[%clk 0:09:58\]\}/);

    // Duplicate clientGameKey should return the exact same game ID idempotently
    const duplicate = await saveCompletedGame(testUserId, {
      clientGameKey,
      mode: "bot",
      botId: "ishowspeed",
      playerColor: "w",
      timeControl: "600+0",
      timeClass: "rapid",
      moves,
      moveTimestampsMs: timestamps,
    });
    assert.equal(duplicate.id, saved.id);

    // Save resignation game to test pagination + outcome
    const resigned = await saveCompletedGame(testUserId, {
      clientGameKey: crypto.randomUUID(),
      mode: "bot",
      botId: "gotham-chess",
      playerColor: "b",
      timeControl: "180+0",
      timeClass: "blitz",
      moves: [
        { from: "e2", to: "e4" },
        { from: "c7", to: "c6" },
      ],
      moveTimestampsMs: [500, 900],
      termination: "resignation",
      resignedBy: "b",
    });
    assert.equal(resigned.result, "1-0");
    assert.equal(resigned.termination, "resignation");

    // Cursor pagination (limit 1)
    const page1 = await getUserGameHistory(testUserId, { limit: 1 });
    assert.equal(page1.items.length, 1);
    assert.equal(page1.items[0].gameId, resigned.id);
    assert.equal(page1.items[0].outcome, "loss");
    assert.ok(page1.nextCursor);
    assert.ok(page1.availableMonths.length >= 1);

    const page2 = await getUserGameHistory(testUserId, {
      limit: 1,
      cursor: page1.nextCursor || undefined,
    });
    assert.equal(page2.items.length, 1);
    assert.equal(page2.items[0].gameId, saved.id);
    assert.equal(page2.items[0].outcome, "win");

    // Month & timeClass filter
    const currentMonth = page1.availableMonths[0];
    const blitzOnly = await getUserGameHistory(testUserId, {
      limit: 10,
      month: currentMonth,
      timeClass: "blitz",
    });
    assert.equal(blitzOnly.items.length, 1);
    assert.equal(blitzOnly.items[0].gameId, resigned.id);

    // PGN exports
    const singlePgn = await getGamePgn(saved.id, testUserId);
    assert.match(singlePgn, /Qxf7#/);
    const bulkPgn = await exportUserHistoryPgn(testUserId, { month: currentMonth });
    assert.match(bulkPgn, /IShowSpeed/);
    assert.match(bulkPgn, /GothamChess/);

    // Save cached Stockfish analysis
    const withAnalysis = await saveGameAnalysis(saved.id, testUserId, {
      engineDepth: 8,
      whiteAccuracy: 95.1,
      blackAccuracy: 52.0,
      moveEvaluations: [
        {
          moveNumber: 1,
          ply: 1,
          san: "e4",
          from: "e2",
          to: "e4",
          color: "w",
          fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
          evalBefore: { cp: 0 },
          evalAfter: { cp: 28, bestMove: "e7e5", depth: 8 },
          classification: "book",
          accuracy: 99,
        },
      ],
    });
    assert.ok(withAnalysis.analysis);
    assert.equal(withAnalysis.analysis?.engineDepth, 8);
    assert.equal(withAnalysis.white.accuracy, 95.1);

    const fetched = await getGameDetail(saved.id, testUserId);
    assert.equal(fetched.tcn, saved.tcn);

    await flushInProcessJobs();

    // Seed rated PvP rating & rating_history rows and verify aggregated dashboard stats
    await pool.query(
      `INSERT INTO player_ratings (user_id, time_class, rating, games_count, wins_count, losses_count, draws_count, provisional)
       VALUES ($1, 'blitz', 1236, 2, 2, 0, 0, true),
              ($1, 'rapid', 1184, 1, 0, 1, 0, true)`,
      [testUserId]
    );
    await pool.query(
      `INSERT INTO rating_history (game_id, user_id, time_class, old_rating, new_rating, delta, created_at)
       VALUES ($1, $2, 'blitz', 1200, 1220, 20, NOW() - INTERVAL '2 minutes'),
              ($3, $2, 'blitz', 1220, 1236, 16, NOW() - INTERVAL '1 minute')`,
      [saved.id, testUserId, resigned.id]
    );

    const stats = await getUserDashboardStats(testUserId);
    assert.equal(stats.ratings.blitz.rating, 1236);
    assert.equal(stats.ratings.blitz.latestDelta, 16);
    assert.equal(stats.ratings.rapid.rating, 1184);
    assert.equal(stats.ratings.rapid.latestDelta, null);
    assert.equal(stats.ratings.bullet.rating, 1200);
    assert.equal(stats.ratings.bullet.latestDelta, null);
    assert.equal(stats.summary.totalGames, 2);
    assert.equal(stats.summary.wins, 1);
    assert.equal(stats.summary.losses, 1);
    assert.equal(stats.summary.draws, 0);
    assert.equal(stats.summary.winRate, 50);
    assert.equal(stats.summary.nonLossRate, 50);
    assert.equal(stats.summary.analyzedGames, 2);
    assert.ok(stats.summary.avgAccuracy !== null && stats.summary.avgAccuracy > 0);
    assert.equal(stats.summary.peakRating, 1236);
    assert.equal(stats.ratingMomentum.length, 2);
    assert.equal(stats.ratingMomentum[0].newRating, 1220);
    assert.equal(stats.ratingMomentum[1].newRating, 1236);
  });

  it("rejects illegal move sequences", async () => {
    await assert.rejects(
      () =>
        saveCompletedGame(testUserId, {
          mode: "bot",
          botId: "ishowspeed",
          playerColor: "w",
          timeControl: "600+0",
          timeClass: "rapid",
          moves: [
            { from: "e2", to: "e5" }, // illegal pawn jump
          ],
          termination: "resignation",
          resignedBy: "w",
        }),
      (err: unknown) => err instanceof GameServiceError && err.statusCode === 400
    );
  });
});
