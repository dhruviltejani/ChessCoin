import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateEloDelta, resolveKFactor } from "./elo.js";

describe("elo rating calculations", () => {
  it("uses provisional K=40 below 30 games and standard K=20/K=10 afterwards", () => {
    assert.equal(resolveKFactor(1200, 0), 40);
    assert.equal(resolveKFactor(1600, 29), 40);
    assert.equal(resolveKFactor(1600, 30), 20);
    assert.equal(resolveKFactor(2450, 50), 10);
  });

  it("produces symmetric zero-sum deltas for equal-rated players", () => {
    const winner = calculateEloDelta({
      rating: 1200,
      opponentRating: 1200,
      score: 1,
      gamesCount: 0,
    });
    const loser = calculateEloDelta({
      rating: 1200,
      opponentRating: 1200,
      score: 0,
      gamesCount: 0,
    });

    assert.equal(winner.delta, 20);
    assert.equal(loser.delta, -20);
    assert.equal(winner.newRating, 1220);
    assert.equal(loser.newRating, 1180);
  });
});
