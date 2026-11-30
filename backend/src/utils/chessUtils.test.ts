import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  decodeTcnToMoves,
  encodeMovesToTcn,
  formatPgnClock,
  isValidTcn,
  replayAndVerifyGame,
} from "./chessUtils.js";

describe("chessUtils TCN codec and authoritative replay", () => {
  it("encodes and decodes a Scholar's Mate game via TCN and derives checkmate", () => {
    const sanMoves = ["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6", "Qxf7#"];
    const firstReplay = replayAndVerifyGame({
      moves: sanMoves,
      moveTimestampsMs: [179000, 178500, 177000, 175200, 174000, 170000, 169500],
      headers: {
        White: "Alice",
        Black: "Bob",
        TimeControl: "180+0",
      },
    });

    assert.equal(firstReplay.valid, true);
    if (!firstReplay.valid) return;

    assert.equal(firstReplay.plyCount, 7);
    assert.equal(firstReplay.tcn.length, 14);
    assert.equal(firstReplay.isGameOver, true);
    assert.equal(firstReplay.derivedResult, "1-0");
    assert.equal(firstReplay.derivedTermination, "checkmate");
    assert.match(firstReplay.pgn, /\[White "Alice"\]/);
    assert.match(firstReplay.pgn, /\[Result "1-0"\]/);
    assert.match(firstReplay.pgn, /\[%clk 0:02:59\]/);

    // Round-trip back from TCN
    const secondReplay = replayAndVerifyGame({ tcn: firstReplay.tcn });
    assert.equal(secondReplay.valid, true);
    if (!secondReplay.valid) return;

    assert.equal(secondReplay.finalFen, firstReplay.finalFen);
    assert.equal(secondReplay.tcn, firstReplay.tcn);
    assert.equal(secondReplay.derivedResult, "1-0");
  });

  it("round-trips pawn promotion moves accurately through TCN", () => {
    // White pawn on b7 promotes to queen or knight, capturing or pushing
    const customFen = "4k3/1P6/8/8/8/8/8/4K3 w - - 0 1";
    const moves = [{ from: "b7", to: "b8", promotion: "n" as const }];
    const encoded = encodeMovesToTcn(moves);
    assert.equal(encoded.length, 2);

    const decoded = decodeTcnToMoves(encoded);
    assert.deepEqual(decoded, [{ from: "b7", to: "b8", promotion: "n" }]);

    const replay = replayAndVerifyGame({ initialFen: customFen, tcn: encoded });
    assert.equal(replay.valid, true);
    if (!replay.valid) return;
    assert.equal(replay.moves[0].san, "b8=N");
    assert.equal(replay.moves[0].uci, "b7b8n");
    assert.match(replay.pgn, /\[SetUp "1"\]/);
  });

  it("rejects illegal moves and malformed TCN strings", () => {
    const illegalReplay = replayAndVerifyGame({
      moves: ["e4", "e5", "Qh5", "Ke7", "Qxe8#"], // illegal capture through pieces
    });
    assert.equal(illegalReplay.valid, false);

    assert.equal(isValidTcn("abc"), false);
    assert.equal(isValidTcn("mC0K"), true);
    const badTcnReplay = replayAndVerifyGame({ tcn: "abc" });
    assert.equal(badTcnReplay.valid, false);
  });

  it("formats PGN clock tags cleanly", () => {
    assert.equal(formatPgnClock(180000), "0:03:00");
    assert.equal(formatPgnClock(0), "0:00:00");
    assert.equal(formatPgnClock(3665000), "1:01:05");
  });
});
