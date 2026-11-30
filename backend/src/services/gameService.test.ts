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
