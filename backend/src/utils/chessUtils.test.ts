import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  buildCanonicalGamePgn,
  decodeTcnToMoves,
  encodeMovesToTcn,
  formatPgnClock,
  isValidTcn,
  parseTimeControl,
  replayAndVerifyGame,
  toRemainingClockTimestampsMs,
  toThinkTimeTimestampsMs,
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

  it("normalizes both remaining-clock and legacy elapsed-time arrays and builds valid PGNs with UTC times", () => {
    assert.deepEqual(parseTimeControl("180+2"), {
      timeControl: "180+2",
      baseTimeMs: 180000,
      incrementMs: 2000,
    });

    // Legacy elapsed think times get converted to remaining clocks on 600+0
    const elapsedSample = [1200, 800, 1500, 950];
    assert.deepEqual(
      toRemainingClockTimestampsMs(elapsedSample, "600+0", "bot"),
      [598800, 599200, 597300, 598250]
    );
    assert.deepEqual(
      toThinkTimeTimestampsMs(elapsedSample, "600+0", "bot"),
      { whiteThinkMs: [1200, 1500], blackThinkMs: [800, 950] }
    );

    // Remaining clocks from live play are preserved and extracted back into think times
    const remainingSample = [600000, 599200, 597300, 598250];
    assert.deepEqual(
      toRemainingClockTimestampsMs(remainingSample, "600+0", "bot"),
      remainingSample
    );
    assert.deepEqual(
      toThinkTimeTimestampsMs(remainingSample, "600+0", "bot"),
      { whiteThinkMs: [0, 2700], blackThinkMs: [800, 950] }
    );

    const tcn = encodeMovesToTcn([
      { from: "e2", to: "e4" },
      { from: "e7", to: "e5" },
      { from: "f1", to: "c4" },
      { from: "b8", to: "c6" },
    ]);

    const built = buildCanonicalGamePgn({
      mode: "bot",
      eventName: 'ChessCoin vs "Test"',
      tcn,
      moveTimestampsMs: remainingSample,
      timeControl: "600+0",
      result: "1-0",
      termination: "timeout",
      whiteName: 'Alice "GM"',
      blackName: "IShowSpeed",
      blackRating: 450,
      startedAt: "2026-12-08T01:02:03.000Z",
      endedAt: "2026-12-08T01:05:45.000Z",
    });

    assert.equal(built.valid, true);
    if (!built.valid) return;

    assert.match(built.pgn, /\[Date "2026\.12\.08"\]/);
    assert.match(built.pgn, /\[UTCDate "2026\.12\.08"\]/);
    assert.match(built.pgn, /\[UTCTime "01:02:03"\]/);
    assert.match(built.pgn, /\[StartTime "01:02:03"\]/);
    assert.match(built.pgn, /\[EndDate "2026\.12\.08"\]/);
    assert.match(built.pgn, /\[EndTime "01:05:45"\]/);
    assert.match(built.pgn, /\[Timezone "UTC"\]/);
    assert.match(built.pgn, /\[TimeControl "600\+0"\]/);
    assert.match(built.pgn, /\[Termination "Alice 'GM' won on time"\]/);
    assert.match(built.pgn, /1\. e4 \{\[%clk 0:10:00\]\}/);
    assert.match(built.pgn, /e5 \{\[%clk 0:09:59\]\}/);
    assert.match(built.pgn, /2\. Bc4 \{\[%clk 0:09:57\]\}/);

    // Must round-trip cleanly through chess.js loadPgn
    const parsed = new Chess();
    parsed.loadPgn(built.pgn);
    assert.equal(parsed.history().length, 4);
    assert.equal(parsed.getHeaders().UTCTime, "01:02:03");

    // 0-move resignation PGN must also round-trip cleanly
    const zeroMove = buildCanonicalGamePgn({
      mode: "pvp",
      rated: true,
      tcn: "",
      moveTimestampsMs: [],
      timeControl: "180+0",
      result: "0-1",
      termination: "resignation",
      whiteName: "Alice",
      blackName: "Bob",
      startedAt: "2026-12-08T01:02:03.000Z",
      endedAt: "2026-12-08T01:02:10.000Z",
    });
    assert.equal(zeroMove.valid, true);
    if (!zeroMove.valid) return;
    const parsedZero = new Chess();
    parsedZero.loadPgn(zeroMove.pgn);
    assert.equal(parsedZero.getHeaders().Result, "0-1");
  });
});
