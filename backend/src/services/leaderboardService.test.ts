import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildLeaderboardSlices,
  computeWinRate,
  type LeaderboardEntryBase,
} from "./leaderboardService.js";

function makeEntry(
  rank: number,
  userId: string,
  displayName: string,
  score: number,
  isYou = false
): LeaderboardEntryBase {
  return {
    rank,
    userId,
    displayName,
    handle: displayName.toLowerCase().replace(/\s+/g, "_"),
    avatarPiece: "queen",
    score,
    rating: score,
    lp: null,
    wins: 10,
    losses: 2,
    draws: 0,
    gamesCount: 12,
    winRate: computeWinRate(10, 12),
    provisional: false,
    tierId: "gold",
    tierBadge: "GOLD",
    isYou,
  };
}

describe("leaderboardService helpers", () => {
  it("computes win rate with single decimal precision", () => {
    assert.equal(computeWinRate(0, 0), 0);
    assert.equal(computeWinRate(10, 12), 83.3);
    assert.equal(computeWinRate(3, 4), 75);
  });

  it("slices podium, paginated entries, myStanding, and neighborEntries when viewer is outside current page", () => {
    const rows: LeaderboardEntryBase[] = Array.from({ length: 12 }, (_, idx) =>
      makeEntry(idx + 1, `u-${idx + 1}`, `Player ${idx + 1}`, 2500 - idx * 25, idx + 1 === 9)
    );

    const result = buildLeaderboardSlices({
      rankedRows: rows,
      search: "",
      page: 1,
      limit: 5,
      viewerUserId: "u-9",
    });

    assert.equal(result.podium.length, 3);
    assert.equal(result.entries.length, 5);
    assert.equal(result.totalPages, 3);
    assert.ok(result.myStanding);
    assert.equal(result.myStanding.rank, 9);
    assert.equal(result.myStanding.nextRankPlayer?.rank, 8);
    assert.equal(result.myStanding.nextRankPlayer?.gap, 25);
    assert.deepEqual(
      result.neighborEntries.map((r) => r.rank),
      [8, 9, 10]
    );
  });

  it("omits neighborEntries when viewer is visible on the active page or filtering by search", () => {
    const rows: LeaderboardEntryBase[] = Array.from({ length: 8 }, (_, idx) =>
      makeEntry(idx + 1, `u-${idx + 1}`, `Player ${idx + 1}`, 2200 - idx * 30, idx + 1 === 3)
    );

    const onPage = buildLeaderboardSlices({
      rankedRows: rows,
      search: "",
      page: 1,
      limit: 5,
      viewerUserId: "u-3",
    });
    assert.equal(onPage.neighborEntries.length, 0);

    const searched = buildLeaderboardSlices({
      rankedRows: rows,
      search: "Player 8",
      page: 1,
      limit: 5,
      viewerUserId: "u-3",
    });
    assert.equal(searched.filteredTotal, 1);
    assert.equal(searched.entries[0].rank, 8);
    assert.equal(searched.neighborEntries.length, 0);
  });
});
