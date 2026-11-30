import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { Chess } from "chess.js";
import { pool } from "../config/db.js";
import { runMigrations } from "../migrations/runner.js";
import { saveCompletedGame } from "./gameService.js";
import {
  getOpeningExplorerPosition,
  indexGameIntoExplorer,
} from "./explorerService.js";
import {
  enqueuePostGameJobs,
  flushInProcessJobs,
  listRecentBackgroundJobs,
} from "./jobQueueService.js";
import {
  getPlayerArchiveUrls,
  getPlayerMonthlyGames,
  getPlayerMonthlyGamesPgn,
  getPublicPlayerProfile,
} from "./playerArchiveService.js";

describe("Phase 4: Opening Explorer, Async Jobs, Anti-Cheat Signals & PubAPI Archives", () => {
  let userId = "";
  const suffix = Date.now().toString().slice(-6);
  const handle = `explorer_${suffix}`;
  const email = `${handle}@chesscoin.test`;
  let savedGameId = "";

  before(async () => {
    await runMigrations();
    const res = await pool.query<{ id: string }>(
      `INSERT INTO users (display_name, handle, email, password_hash, avatar_piece, auth_provider)
       VALUES ($1, $2, $3, 'not_for_login', 'knight', 'local')
       RETURNING id`,
      ["Explorer Tester", handle, email]
    );
    userId = res.rows[0].id;
  });

  after(async () => {
    await flushInProcessJobs();
    if (userId) {
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    }
    await pool.end();
  });

  it("indexes completed games asynchronously into Opening Explorer, scans signals, and exposes PubAPI archives", async () => {
    const beforeStart = await getOpeningExplorerPosition();
    const beforeE4 = beforeStart.moves.find((m) => m.uci === "e2e4")?.totalGames ?? 0;

    const saved = await saveCompletedGame(userId, {
      clientGameKey: crypto.randomUUID(),
      mode: "bot",
      botId: "ishowspeed",
      playerColor: "w",
      timeControl: "600+0",
      timeClass: "rapid",
      moves: [
        { from: "e2", to: "e4" },
        { from: "e7", to: "e5" },
        { from: "f1", to: "c4" },
        { from: "b8", to: "c6" },
        { from: "d1", to: "h5" },
        { from: "g8", to: "f6" },
        { from: "h5", to: "f7" },
      ],
      moveTimestampsMs: [900, 750, 1100, 620, 1300, 840, 500],
    });
    savedGameId = saved.id;

    // Ensure background jobs complete synchronously in test
    await enqueuePostGameJobs(savedGameId, { awaitInProcess: true });
    await flushInProcessJobs();

    // Idempotency check: indexing same game again does not double-count
    const secondRun = await indexGameIntoExplorer(savedGameId);
    assert.equal(secondRun.indexed, false);

    // Check Opening Explorer stats at starting position and after 1. e4
    // (Use >= because parallel test suites may also index e4 games concurrently)
    const afterStart = await getOpeningExplorerPosition();
    const afterE4Move = afterStart.moves.find((m) => m.uci === "e2e4");
    assert.ok(afterE4Move);
    assert.ok(afterE4Move.totalGames >= beforeE4 + 1);
    assert.equal(afterE4Move.san, "e4");

    const gameIndexedRes = await pool.query(
      "SELECT indexed_for_explorer FROM games WHERE id = $1",
      [savedGameId]
    );
    assert.equal(gameIndexedRes.rows[0]?.indexed_for_explorer, true);

    const chess = new Chess();
    chess.move("e4");
    const afterE4Pos = await getOpeningExplorerPosition(chess.fen());
    const replyE5 = afterE4Pos.moves.find((m) => m.uci === "e7e5");
    assert.ok(replyE5);
    assert.ok(replyE5.whiteWins >= 1);

    // Check anti_cheat_signals & background_jobs rows
    const sigRes = await pool.query(
      "SELECT white_avg_move_ms, black_avg_move_ms, flagged_suspicious FROM anti_cheat_signals WHERE game_id = $1",
      [savedGameId]
    );
    assert.equal(sigRes.rows.length, 1);
    assert.ok(Number(sigRes.rows[0].white_avg_move_ms) > 0);
    assert.equal(sigRes.rows[0].flagged_suspicious, false);

    const jobs = await listRecentBackgroundJobs(20);
    const matchingJobs = jobs.filter((j) => j.gameId === savedGameId);
    assert.equal(matchingJobs.length, 2);
    assert.ok(matchingJobs.every((j) => j.status === "completed"));

    // Check Chess.com-style PubAPI profile + monthly archive list + monthly games + PGN
    const profile = await getPublicPlayerProfile(handle);
    assert.equal(profile.player.handle, handle);
    assert.equal(profile.ratings.rapid.rating, 1200);

    const archiveList = await getPlayerArchiveUrls(handle);
    assert.equal(archiveList.archives.length, 1);
    const parts = archiveList.archives[0].split("/");
    const year = parts[parts.length - 2];
    const month = parts[parts.length - 1];

    const monthlyJson = await getPlayerMonthlyGames(handle, year, month);
    assert.equal(monthlyJson.games.length, 1);
    assert.equal(monthlyJson.games[0].uuid, savedGameId);
    assert.equal(monthlyJson.games[0].tcn, saved.tcn);
    assert.equal(monthlyJson.games[0].white.result, "win");

    const monthlyPgn = await getPlayerMonthlyGamesPgn(handle, year, month);
    assert.match(monthlyPgn, /Qxf7#/);

    // Verify monthly archive partition helper SQL function
    const partRes = await pool.query<{ ensure_monthly_archive_partition: string }>(
      "SELECT ensure_monthly_archive_partition(CURRENT_TIMESTAMP)"
    );
    assert.match(partRes.rows[0].ensure_monthly_archive_partition, /^games_cold_archive_\d{4}_\d{2}$/);
  });
});
