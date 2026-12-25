import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { pool } from "../config/db.js";
import { runMigrations } from "../migrations/runner.js";
import {
  getLeagueDivisionsOverview,
  getPlayerLeagueOverview,
} from "./leagueService.js";
import {
  createChallengeGame,
  getAllPlayerRatings,
  joinChallengeGame,
  joinMatchmaking,
  processPvpMove,
  resignPvpGame,
} from "./pvpService.js";
import { liveStateStore } from "./liveStateStore.js";
import { flushInProcessJobs } from "./jobQueueService.js";

describe("leagueService dedicated LR calibration, LP ranking, and ELO isolation", () => {
  let userA = "";
  let userB = "";
  const suffix = Date.now().toString().slice(-6);

  before(async () => {
    await runMigrations();
    const resA = await pool.query<{ id: string }>(
      `INSERT INTO users (display_name, handle, email, password_hash, avatar_piece, auth_provider)
       VALUES ($1, $2, $3, 'not_for_login', 'queen', 'local')
       RETURNING id`,
      ["League Alpha", `lg_alpha_${suffix}`, `lg_alpha_${suffix}@chesscoin.test`]
    );
    const resB = await pool.query<{ id: string }>(
      `INSERT INTO users (display_name, handle, email, password_hash, avatar_piece, auth_provider)
       VALUES ($1, $2, $3, 'not_for_login', 'rook', 'local')
       RETURNING id`,
      ["League Beta", `lg_beta_${suffix}`, `lg_beta_${suffix}@chesscoin.test`]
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

  async function playQuickMatch(
    winnerId: string,
    loserId: string,
    mode: "pvp" | "league",
    useChallenge = false
  ) {
    let gameId: string;
    let whiteId: string;
    let blackId: string;

    if (useChallenge) {
      const challenge = await createChallengeGame(winnerId, {
        timeControl: "180+2",
        rated: true,
        mode,
        preferredColor: "random",
      });
      const joined = await joinChallengeGame(loserId, challenge.gameId);
      assert.equal(joined.mode, mode);
      gameId = joined.gameId;
      whiteId = joined.white.userId!;
      blackId = joined.black.userId!;
    } else {
      const q1 = await joinMatchmaking(winnerId, {
        timeControl: "180+2",
        rated: true,
        mode,
      });
      assert.equal(q1.status, "queued");
      const q2 = await joinMatchmaking(loserId, {
        timeControl: "180+2",
        rated: true,
        mode,
      });
      assert.equal(q2.status, "matched");
      if (q2.status !== "matched") return;

      assert.equal(q2.game.mode, mode);
      gameId = q2.game.gameId;
      whiteId = q2.game.white.userId!;
      blackId = q2.game.black.userId!;
    }

    await processPvpMove(whiteId, { gameId, expectedSequence: 0, from: "e2", to: "e4" });
    await processPvpMove(blackId, { gameId, expectedSequence: 1, from: "e7", to: "e5" });
    await processPvpMove(whiteId, { gameId, expectedSequence: 2, from: "g1", to: "f3" });
    await processPvpMove(blackId, { gameId, expectedSequence: 3, from: "b8", to: "c6" });
    await resignPvpGame(loserId, gameId);
  }

  it("isolates league matches from standard ELO, calibrates after 5 league games, and tracks LP from game 6", async () => {
    const initial = await getPlayerLeagueOverview(userA);
    assert.equal(initial.calibration.calibrated, false);
    assert.equal(initial.calibration.placementGamesPlayed, 0);
    assert.equal(initial.calibration.placementGamesRequired, 5);
    assert.equal(initial.calibration.leagueRating, 1000);
    assert.equal(initial.currentTier, null);

    // Standard PvP match updates ELO, NOT league calibration
    await playQuickMatch(userA, userB, "pvp");
    const ratingsAfterPvp = await getAllPlayerRatings(userA);
    assert.equal(ratingsAfterPvp.blitz.gamesCount, 1);
    const leagueAfterPvp = await getPlayerLeagueOverview(userA);
    assert.equal(leagueAfterPvp.calibration.placementGamesPlayed, 0);
    assert.equal(leagueAfterPvp.calibration.leagueRating, 1000);

    // Play 4 League matches (match 1 via matchmaking queue, matches 2-4 via league challenge)
    for (let i = 0; i < 4; i++) {
      await playQuickMatch(userA, userB, "league", i > 0);
    }

    const midLeague = await getPlayerLeagueOverview(userA);
    assert.equal(midLeague.calibration.calibrated, false);
    assert.equal(midLeague.calibration.placementGamesPlayed, 4);
    assert.equal(midLeague.calibration.remainingGames, 1);
    assert.equal(midLeague.calibration.wins, 4);
    assert.equal(midLeague.calibration.losses, 0);
    assert.equal(midLeague.calibration.draws, 0);
    assert.equal(midLeague.calibration.winStreak, 4);
    assert.equal(midLeague.careerStats.matchesPlayed, 4);
    assert.equal(midLeague.careerStats.wins, 4);
    assert.ok(midLeague.calibration.leagueRating > 1000);
    const midLeagueB = await getPlayerLeagueOverview(userB);
    assert.equal(midLeagueB.calibration.losses, 4);
    assert.equal(midLeagueB.careerStats.losses, 4);
    const ratingsMidLeague = await getAllPlayerRatings(userA);
    assert.equal(ratingsMidLeague.blitz.gamesCount, 1);

    // 5th League match completes calibration and places userA using LR
    await playQuickMatch(userA, userB, "league", true);

    const calibratedA = await getPlayerLeagueOverview(userA);
    assert.equal(calibratedA.calibration.calibrated, true);
    assert.equal(calibratedA.calibration.placementGamesPlayed, 5);
    assert.equal(calibratedA.careerStats.wins, 5);
    assert.equal(calibratedA.careerStats.matchesPlayed, 5);
    assert.equal(calibratedA.careerStats.winStreak, 5);
    assert.equal(calibratedA.careerStats.bestWinStreak, 5);
    assert.ok(calibratedA.currentTier !== null);
    assert.ok(calibratedA.summary !== null);
    assert.equal(calibratedA.summary?.lp, 0);

    // 6th League match earns LP in the active cohort without touching Blitz ELO
    await playQuickMatch(userA, userB, "league", true);
    const afterSixth = await getPlayerLeagueOverview(userA);
    assert.ok((afterSixth.summary?.lp ?? 0) > 0);
    assert.equal(afterSixth.summary?.wins, 1);
    assert.equal(afterSixth.careerStats.wins, 6);
    assert.equal(afterSixth.careerStats.matchesPlayed, 6);
    assert.equal(afterSixth.careerStats.totalLp, afterSixth.summary?.lp);
    assert.equal(afterSixth.careerStats.winStreak, 6);
    assert.equal(afterSixth.careerStats.bestWinStreak, 6);

    const ratingsAfterLeague = await getAllPlayerRatings(userA);
    assert.equal(ratingsAfterLeague.blitz.gamesCount, 1);

    const divisionsOverview = await getLeagueDivisionsOverview(userA);
    assert.equal(divisionsOverview.divisions.length, 6);
  });
});
