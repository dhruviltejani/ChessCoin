import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { isEcoBookPosition } from "../data/ecoBook.js";
import {
  calculateGameAccuracy,
  classifyMove,
  evalToWinChance,
  winChance,
  type EvaluatedMove,
} from "../utils/accuracyUtils.js";
import {
  analyzeGameWithStockfish,
  closeStockfishAnalyzer,
} from "./stockfishAnalysisService.js";

describe("Stockfish 19 NNUE analysis, Lichess AccuracyPercent & Advice rules", () => {
  after(async () => {
    await closeStockfishAnalyzer();
  });

  it("recognizes deep ECO opening theory and avoids marking Fool's Mate blunder as book", () => {
    const ruy = new Chess();
    for (const san of ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6", "O-O", "Be7"]) {
      ruy.move(san);
    }
    assert.equal(isEcoBookPosition(ruy.fen()), true);

    const fools = new Chess();
    fools.move("f3");
    fools.move("e5");
    const fenBefore = fools.fen();
    fools.move("g4");
    const fenAfter = fools.fen();

    const classified = classifyMove(
      3,
      "g4",
      "w",
      { cp: -60, bestMove: "d2d4", depth: 14 },
      { mate: -1, depth: 14 },
      false,
      false,
      false,
      { fenBefore, fenAfter, playedUci: "g2g4" }
    );
    assert.notEqual(classified.classification, "book");
    assert.equal(classified.classification, "blunder");
  });

  it("matches Lichess Cp.CEILING=1000, MateAdvice, and CpAdvice 5/10/15 thresholds", () => {
    assert.equal(evalToWinChance({ mate: 4 }), winChance(1000));
    assert.equal(evalToWinChance({ mate: -3 }), winChance(-1000));
    assert.equal(evalToWinChance({ cp: 2500 }), winChance(1000));
    assert.equal(evalToWinChance({ mate: 0, wdl: [1000, 0, 0] }), winChance(1000));
    assert.equal(evalToWinChance({ mate: 0, wdl: [0, 0, 1000] }), winChance(-1000));

    // Lichess MateAdvice: delaying mate (M2 -> M4) is never a blunder/mistake
    const delayed = classifyMove(40, "Qh5", "w", { mate: 2 }, { mate: 4 });
    assert.equal(delayed.classification, "excellent");
    assert.ok(delayed.accuracy >= 95);

    // Lichess MateAdvice: allowing mate when already -12.0 down is only an inaccuracy
    const alreadyLost = classifyMove(50, "Ke1", "w", { cp: -1200 }, { mate: -3 });
    assert.equal(alreadyLost.classification, "inaccuracy");

    // Lichess MateAdvice: missing mate while still +12.0 winning is inaccuracy, not blunder
    const stillCrushing = classifyMove(50, "Qd5", "w", { mate: 3 }, { cp: 1200 });
    assert.equal(stillCrushing.classification, "inaccuracy");

    // Lichess CpAdvice: dropping +2.50 (71.5%) to 0.0 (50.0%) = 21.5% winLoss -> miss/blunder
    const droppedWin = classifyMove(30, "Rc1", "w", { cp: 250 }, { cp: 0 });
    assert.equal(droppedWin.classification, "blunder");
  });

  it("matches Lichess AccuracyPercent sliding-window volatility and harmonic mean", () => {
    const baseMove: EvaluatedMove = {
      moveNumber: 1,
      ply: 1,
      san: "Nf3",
      from: "g1",
      to: "f3",
      color: "w",
      fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
      evalBefore: { cp: 30, bestMove: "g1f3" },
      evalAfter: { cp: 30 },
      classification: "best",
      accuracy: 100,
    };

    const twentyMoves: EvaluatedMove[] = [
      ...Array.from({ length: 19 }, (_, idx) => ({
        ...baseMove,
        ply: idx * 2 + 1,
        moveNumber: idx + 1,
      })),
      {
        ...baseMove,
        ply: 39,
        moveNumber: 20,
        evalBefore: { cp: 30 },
        evalAfter: { cp: -220 },
        classification: "mistake",
        accuracy: 25,
      },
    ];

    const realisticAcc = calculateGameAccuracy(twentyMoves, "w");
    assert.ok(
      realisticAcc > 70 && realisticAcc < 92,
      `Expected realistic ~70-92% Lichess accuracy, got ${realisticAcc}`
    );
  });

  it("analyzes Scholar's Mate end-to-end with Stockfish 19 NNUE, WDL, and PV", async () => {
    const uciMoves = [
      { from: "e2", to: "e4" },
      { from: "e7", to: "e5" },
      { from: "f1", to: "c4" },
      { from: "b8", to: "c6" },
      { from: "d1", to: "h5" },
      { from: "g8", to: "f6" },
      { from: "h5", to: "f7" },
    ];

    const result = await analyzeGameWithStockfish({
      decodedMoves: uciMoves,
      nodesPerPosition: 50_000,
    });

    assert.ok(result);
    assert.ok(result.engineDepth >= 10, `Expected depth >= 10, got ${result.engineDepth}`);
    assert.equal(result.moveEvaluations.length, 7);

    // PV continuation and WDL populated for non-terminal moves
    assert.ok(Array.isArray(result.moveEvaluations[0].evalBefore.pv));
    assert.ok((result.moveEvaluations[0].evalBefore.pv?.length ?? 0) >= 1);
    assert.ok(Array.isArray(result.moveEvaluations[0].evalBefore.wdl));

    // Move 6 (3...Nf6??) walks into Qxf7# — must be blunder
    const nf6Blunder = result.moveEvaluations[5];
    assert.equal(nf6Blunder.san, "Nf6");
    assert.equal(nf6Blunder.classification, "blunder");
    assert.equal(nf6Blunder.evalAfter.mate, 1);

    // Move 7 (4.Qxf7#) is checkmate — best & 100% accuracy, terminal WDL [1000, 0, 0]
    const mateMove = result.moveEvaluations[6];
    assert.equal(mateMove.san, "Qxf7#");
    assert.equal(mateMove.classification, "best");
    assert.equal(mateMove.accuracy, 100);
    assert.equal(mateMove.evalAfter.mate, 0);
    assert.deepEqual(mateMove.evalAfter.wdl, [1000, 0, 0]);

    assert.ok(result.whiteAccuracy >= 85, `White accuracy expected >= 85, got ${result.whiteAccuracy}`);
    assert.ok(result.blackAccuracy < 65, `Black accuracy expected < 65, got ${result.blackAccuracy}`);
  });

  it("detects threefold repetition draws accurately via irreversible-move history", async () => {
    const moves = [
      { from: "g1", to: "f3" },
      { from: "g8", to: "f6" },
      { from: "f3", to: "g1" },
      { from: "f6", to: "g8" },
      { from: "g1", to: "f3" },
      { from: "g8", to: "f6" },
      { from: "f3", to: "g1" },
      { from: "f6", to: "g8" },
    ];

    const result = await analyzeGameWithStockfish({
      decodedMoves: moves,
      nodesPerPosition: 30_000,
    });

    assert.ok(result);
    const lastMove = result.moveEvaluations[result.moveEvaluations.length - 1];
    assert.equal(lastMove.evalAfter.cp, 0);
    assert.deepEqual(lastMove.evalAfter.wdl, [0, 1000, 0]);
  });

  it("skips spawning Stockfish when STOCKFISH_ENABLED=false or STOCKFISH_FLAVOR=off", async () => {
    const prevEnabled = process.env.STOCKFISH_ENABLED;
    const prevFlavor = process.env.STOCKFISH_FLAVOR;
    try {
      process.env.STOCKFISH_ENABLED = "false";
      const disabledResult = await analyzeGameWithStockfish({
        decodedMoves: [{ from: "e2", to: "e4" }],
      });
      assert.equal(disabledResult, null);

      delete process.env.STOCKFISH_ENABLED;
      process.env.STOCKFISH_FLAVOR = "off";
      const flavorOffResult = await analyzeGameWithStockfish({
        decodedMoves: [{ from: "e2", to: "e4" }],
      });
      assert.equal(flavorOffResult, null);
    } finally {
      if (prevEnabled === undefined) delete process.env.STOCKFISH_ENABLED;
      else process.env.STOCKFISH_ENABLED = prevEnabled;
      if (prevFlavor === undefined) delete process.env.STOCKFISH_FLAVOR;
      else process.env.STOCKFISH_FLAVOR = prevFlavor;
    }
  });
});
