import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { pool } from "../config/db.js";
import { runMigrations } from "../migrations/runner.js";
import {
  createChallengeGame,
  getAllPlayerRatings,
  getPvpGameSnapshot,
  joinChallengeGame,
  joinMatchmaking,
  offerPvpDraw,
  processPvpMove,
  resignPvpGame,
  respondPvpDraw,
} from "./pvpService.js";
import { liveStateStore } from "./liveStateStore.js";
import { flushInProcessJobs } from "./jobQueueService.js";

describe("pvpService live games, matchmaking, clocks, and Elo finalization", () => {
  let userA = "";
  let userB = "";
  const suffix = Date.now().toString().slice(-6);

  before(async () => {
    await runMigrations();
    const resA = await pool.query<{ id: string }>(
      `INSERT INTO users (display_name, handle, email, password_hash, avatar_piece, auth_provider)
       VALUES ($1, $2, $3, 'not_for_login', 'queen', 'local')
       RETURNING id`,
      ["Player Alpha", `alpha_${suffix}`, `alpha_${suffix}@chesscoin.test`]
    );
    const resB = await pool.query<{ id: string }>(
      `INSERT INTO users (display_name, handle, email, password_hash, avatar_piece, auth_provider)
       VALUES ($1, $2, $3, 'not_for_login', 'rook', 'local')
       RETURNING id`,
      ["Player Beta", `beta_${suffix}`, `beta_${suffix}@chesscoin.test`]
    );
    userA = resA.rows[0].id;
    userB = resB.rows[0].id;
  });

  after(async () => {
    await flushInProcessJobs();
    if (userA) await pool.query("DELETE FROM users WHERE id = $1", [userA]);
    if (userB) await pool.query("DELETE FROM users WHERE id = $1", [userB]);
    await liveStateStore.close();
    await pool.end();
  });

  it("pairs two players via matchmaking queue, validates moves, finalizes checkmate, and updates Elo", async () => {
    const q1 = await joinMatchmaking(userA, { timeControl: "180+0", rated: true });
    assert.equal(q1.status, "queued");

    const q2 = await joinMatchmaking(userB, { timeControl: "180+0", rated: true });
    assert.equal(q2.status, "matched");
    if (q2.status !== "matched") return;

    const gameId = q2.game.gameId;
    const whiteId = q2.game.white.userId!;
    const blackId = q2.game.black.userId!;

    // Out-of-turn move must be rejected
    const wrongTurn = await processPvpMove(blackId, {
      gameId,
      expectedSequence: 0,
      from: "e7",
      to: "e5",
    });
    assert.equal(wrongTurn.accepted, false);

    // Play Fool's Mate: 1. f3 e5 2. g4 Qh4#
    const m1 = await processPvpMove(whiteId, {
      gameId,
      clientEventId: "evt_1",
      expectedSequence: 0,
      from: "f2",
      to: "f3",
    });
    assert.equal(m1.accepted, true);
    if (!m1.accepted) return;
    assert.equal(m1.snapshot.sequenceNo, 1);

    // Duplicate clientEventId is idempotent
    const dup = await processPvpMove(whiteId, {
      gameId,
      clientEventId: "evt_1",
      expectedSequence: 0,
      from: "f2",
      to: "f3",
    });
    assert.equal(dup.accepted, true);
    if (dup.accepted) assert.equal(dup.duplicate, true);

    const m2 = await processPvpMove(blackId, {
      gameId,
      expectedSequence: 1,
      from: "e7",
      to: "e5",
    });
    assert.equal(m2.accepted, true);

    const m3 = await processPvpMove(whiteId, {
      gameId,
      expectedSequence: 2,
      from: "g2",
      to: "g4",
    });
    assert.equal(m3.accepted, true);

    const m4 = await processPvpMove(blackId, {
      gameId,
      expectedSequence: 3,
      from: "d8",
      to: "h4",
    });
    assert.equal(m4.accepted, true);
    if (!m4.accepted) return;

    assert.equal(m4.finished, true);
    assert.equal(m4.snapshot.status, "completed");
    assert.equal(m4.snapshot.result, "0-1");
    assert.equal(m4.snapshot.termination, "checkmate");
    assert.equal(m4.snapshot.tcn.length, 8);
    assert.equal(m4.snapshot.black.ratingDelta, 20);
    assert.equal(m4.snapshot.white.ratingDelta, -20);

    // Verify both players got updated ratings & player_games rows
    const ratingsB = await getAllPlayerRatings(blackId);
    const ratingsA = await getAllPlayerRatings(whiteId);
    assert.equal(ratingsB.blitz.rating, 1220);
    assert.equal(ratingsB.blitz.winsCount, 1);
    assert.equal(ratingsA.blitz.rating, 1180);
    assert.equal(ratingsA.blitz.lossesCount, 1);

    // Verify archived snapshot loads cleanly from Postgres after Redis deletion
    const archived = await getPvpGameSnapshot(gameId);
    assert.equal(archived.status, "completed");
    assert.equal(archived.tcn, m4.snapshot.tcn);
  });

  it("supports invite challenge creation, joining, draw offers, and resignation", async () => {
    const challenge = await createChallengeGame(userA, {
      timeControl: "600+0",
      rated: false,
      preferredColor: "w",
    });
    assert.equal(challenge.creatorColor, "w");

    const joined = await joinChallengeGame(userB, challenge.gameId);
    assert.equal(joined.status, "active");
    assert.equal(joined.white.userId, userA);
    assert.equal(joined.black.userId, userB);

    // Draw offer & decline
    const offered = await offerPvpDraw(userA, challenge.gameId);
    assert.equal(offered.drawOfferBy, "w");
    const declined = await respondPvpDraw(userB, challenge.gameId, false);
    assert.equal(declined.finished, false);
    assert.equal(declined.snapshot.drawOfferBy, null);

    // Resignation finalizes casual game cleanly
    const resigned = await resignPvpGame(userA, challenge.gameId);
    assert.equal(resigned.status, "completed");
    assert.equal(resigned.result, "0-1");
    assert.equal(resigned.termination, "resignation");
  });
});
