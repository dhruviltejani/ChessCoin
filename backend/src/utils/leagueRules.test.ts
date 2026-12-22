import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LEAGUE_RATING,
  DEFAULT_LEAGUE_RD,
  LEAGUE_TIERS,
  PLACEMENT_GAMES_REQUIRED,
  calculateLeagueRatingDelta,
  calculateMatchLpDelta,
  computeCohortSettlement,
  getLeagueTier,
  resolveDynamicCutoffSlots,
  resolveInitialLeagueTier,
  resolveStandingStatus,
} from "./leagueRules.js";

describe("leagueRules dedicated League Rating (LR), LP scoring, and season settlement", () => {
  it("defines all 6 tiers from Bronze through Grandmaster using League Rating (LR)", () => {
    assert.equal(PLACEMENT_GAMES_REQUIRED, 5);
    assert.equal(DEFAULT_LEAGUE_RATING, 1000);
    assert.equal(DEFAULT_LEAGUE_RD, 220);
    assert.deepEqual(
      LEAGUE_TIERS.map((t) => t.id),
      ["bronze", "silver", "gold", "diamond", "master", "grandmaster"]
    );
  });

  it("uses Glicko-style volatile LR updates during placement and narrows RD over time", () => {
    const firstWin = calculateLeagueRatingDelta({
      rating: DEFAULT_LEAGUE_RATING,
      rd: DEFAULT_LEAGUE_RD,
      opponentRating: 1000,
      opponentRd: 220,
      score: 1,
    });
    assert.ok(firstWin.delta >= 70 && firstWin.delta <= 110);
    assert.ok(firstWin.newRd < DEFAULT_LEAGUE_RD);

    const establishedWin = calculateLeagueRatingDelta({
      rating: 1200,
      rd: 65,
      opponentRating: 1200,
      opponentRd: 65,
      score: 1,
    });
    assert.ok(establishedWin.delta > 0 && establishedWin.delta < firstWin.delta);
  });

  it("seeds calibrated players into Bronze..Diamond by LR and caps initial placement at Diamond", () => {
    assert.equal(resolveInitialLeagueTier(840), "bronze");
    assert.equal(resolveInitialLeagueTier(949), "bronze");
    assert.equal(resolveInitialLeagueTier(950), "silver");
    assert.equal(resolveInitialLeagueTier(1099), "silver");
    assert.equal(resolveInitialLeagueTier(1100), "gold");
    assert.equal(resolveInitialLeagueTier(1249), "gold");
    assert.equal(resolveInitialLeagueTier(1250), "diamond");
    assert.equal(resolveInitialLeagueTier(1900), "diamond");
  });

  it("awards opponent-adjusted LP with checkmate & streak bonuses and protects Bronze from negative LP", () => {
    const equalWin = calculateMatchLpDelta({
      tierId: "gold",
      timeClass: "blitz",
      outcome: "win",
      termination: "resignation",
      playerLr: 1150,
      opponentLr: 1150,
      currentLp: 100,
      nextWinStreak: 1,
      eligibleGamesSoFar: 4,
    });
    assert.equal(equalWin.lpDelta, 25);
    assert.equal(equalWin.lpAfter, 125);

    const upsetCheckmateStreakWin = calculateMatchLpDelta({
      tierId: "gold",
      timeClass: "blitz",
      outcome: "win",
      termination: "checkmate",
      playerLr: 1100,
      opponentLr: 1300,
      currentLp: 125,
      nextWinStreak: 4,
      eligibleGamesSoFar: 5,
    });
    // 25 base + 5 oppBonus (200/40) + 10 streakBonus (4-streak) + 3 checkmate = 43
    assert.equal(upsetCheckmateStreakWin.lpDelta, 43);
    assert.equal(upsetCheckmateStreakWin.lpAfter, 168);

    const bronzeLoss = calculateMatchLpDelta({
      tierId: "bronze",
      timeClass: "blitz",
      outcome: "loss",
      playerLr: 900,
      opponentLr: 950,
      currentLp: 30,
      nextWinStreak: 0,
      eligibleGamesSoFar: 2,
    });
    assert.equal(bronzeLoss.lpDelta, 0);
    assert.equal(bronzeLoss.lpAfter, 30);

    const capped = calculateMatchLpDelta({
      tierId: "gold",
      timeClass: "blitz",
      outcome: "win",
      playerLr: 1150,
      opponentLr: 1150,
      currentLp: 800,
      nextWinStreak: 5,
      eligibleGamesSoFar: 50,
    });
    assert.equal(capped.capped, true);
    assert.equal(capped.lpDelta, 0);
  });

  it("enforces LR guardrails and promotion/relegation transitions at season end", () => {
    const goldTier = getLeagueTier("gold");
    const slots = resolveDynamicCutoffSlots(100, goldTier);
    assert.equal(slots.promotionCutoffRank, 25);
    assert.equal(slots.relegationCutoffRank, 75);

    assert.equal(
      resolveStandingStatus({ rank: 18, totalPlayers: 100, tier: goldTier, isYou: true }),
      "Promoting"
    );
    assert.equal(
      resolveStandingStatus({ rank: 40, totalPlayers: 100, tier: goldTier }),
      "Safe"
    );
    assert.equal(
      resolveStandingStatus({ rank: 80, totalPlayers: 100, tier: goldTier }),
      "Relegation"
    );

    const diamondSettlement = computeCohortSettlement("diamond", [
      { userId: "u1", rank: 1, lp: 900, eligibleGames: 12, currentLr: 1480 },
      { userId: "u2", rank: 2, lp: 880, eligibleGames: 20, currentLr: 1020 }, // below Master 1400 LR floor
      { userId: "u3", rank: 3, lp: 700, eligibleGames: 6, currentLr: 1420 },
      { userId: "u4", rank: 4, lp: 200, eligibleGames: 5, currentLr: 1250 },
    ]);

    assert.deepEqual(diamondSettlement, [
      { userId: "u1", nextTierId: "master", finalStatus: "promoted" },
      { userId: "u2", nextTierId: "diamond", finalStatus: "safe" },
      { userId: "u3", nextTierId: "diamond", finalStatus: "safe" },
      { userId: "u4", nextTierId: "gold", finalStatus: "relegated" },
    ]);

    const gmSettlement = computeCohortSettlement("grandmaster", [
      { userId: "g1", rank: 1, lp: 1200, eligibleGames: 15, currentLr: 1850 },
      { userId: "g2", rank: 2, lp: 1100, eligibleGames: 10, currentLr: 1790 },
      { userId: "g3", rank: 3, lp: 1050, eligibleGames: 8, currentLr: 1740 },
      { userId: "g4", rank: 4, lp: 400, eligibleGames: 5, currentLr: 1660 },
    ]);
    assert.equal(gmSettlement[0].finalStatus, "crown");
    assert.equal(gmSettlement[3].nextTierId, "master");
    assert.equal(gmSettlement[3].finalStatus, "relegated");
  });
});
