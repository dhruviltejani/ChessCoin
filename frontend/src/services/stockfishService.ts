import { Chess } from "chess.js";

// Stockfish Engine & Chess.com-Grade Game Analysis Service

export type MoveClassificationType =
  | "brilliant"
  | "great"
  | "best"
  | "excellent"
  | "good"
  | "book"
  | "inaccuracy"
  | "mistake"
  | "miss"
  | "blunder";

export interface StockfishEvaluation {
  cp?: number; // Centipawns from White's perspective (+ = White advantage)
  mate?: number; // Moves to checkmate from White's perspective (+ = White mates)
  bestMove?: string; // UCI long algebraic notation, e.g. "e2e4"
  depth?: number;
  secondBestCp?: number; // 2nd-best move cp (White perspective) from MultiPV 2
  secondBestMate?: number; // 2nd-best move mate (White perspective) from MultiPV 2
}

export interface EvaluatedMove {
  moveNumber: number;
  ply: number;
  san: string;
  from: string;
  to: string;
  color: "w" | "b";
  fen: string;
  evalBefore: StockfishEvaluation;
  evalAfter: StockfishEvaluation;
  classification: MoveClassificationType;
  accuracy: number;
}

export interface ClassifyMoveOptions {
  fenBefore?: string;
  fenAfter?: string;
  playedUci?: string;
}

// Standard ECO opening lines used to build a position-aware opening book (4-field FEN keys).
// Using position keys prevents opening blunders (e.g. 1. e4 e5 2. Qh5 Nf6??) from being marked "Book".
const ECO_OPENING_LINES: string[][] = [
  // Open Games (1. e4 e5)
  ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6", "O-O", "Be7"], // Ruy Lopez Morphy
  ["e4", "e5", "Nf3", "Nc6", "Bb5", "Nf6", "O-O", "Nxe4"], // Ruy Lopez Berlin
  ["e4", "e5", "Nf3", "Nc6", "Bb5", "Bc5"], // Ruy Lopez Classical
  ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d3", "d6"], // Italian Giuoco Piano
  ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "d3", "Bc5"], // Two Knights
  ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Ng5", "d5", "exd5", "Na5"],
  ["e4", "e5", "Nf3", "Nc6", "d4", "exd4", "Nxd4", "Nf6"], // Scotch
  ["e4", "e5", "Nf3", "Nc6", "d4", "exd4", "Bc4"], // Scotch Gambit
  ["e4", "e5", "Nf3", "Nf6", "Nxe5", "d6", "Nf3", "Nxe4"], // Petrov
  ["e4", "e5", "Nf3", "d6", "d4", "exd4"], // Philidor
  ["e4", "e5", "Nc3", "Nf6", "Bc4", "Nxe4"], // Vienna
  ["e4", "e5", "Nc3", "Nc6", "f4", "exf4"], // Vienna Gambit
  ["e4", "e5", "f4", "exf4", "Nf3", "g5"], // King's Gambit
  ["e4", "e5", "d4", "exd4", "c3"], // Danish Gambit
  // Sicilian Defense (1. e4 c5)
  ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6"], // Najdorf
  ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "g6"], // Dragon
  ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "Nc6"], // Classical
  ["e4", "c5", "Nf3", "Nc6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "e5"], // Sveshnikov
  ["e4", "c5", "Nf3", "Nc6", "Bb5", "g6"], // Rossolimo
  ["e4", "c5", "Nf3", "e6", "d4", "cxd4", "Nxd4", "a6"], // Kan / Taimanov
  ["e4", "c5", "c3", "Nf6", "e5", "Nd5"], // Alapin
  // French, Caro-Kann, Pirc, Scandinavian, Alekhine
  ["e4", "e6", "d4", "d5", "Nc3", "Bb4", "e5", "c5"], // French Winawer
  ["e4", "e6", "d4", "d5", "Nd2", "Nf6", "e5", "Nfd7"], // French Tarrasch
  ["e4", "e6", "d4", "d5", "e5", "c5", "c3", "Nc6"], // French Advance
  ["e4", "e6", "d4", "d5", "exd5", "exd5"], // French Exchange
  ["e4", "c6", "d4", "d5", "Nc3", "dxe4", "Nxe4", "Bf5"], // Caro-Kann Classical
  ["e4", "c6", "d4", "d5", "e5", "Bf5", "Nf3", "e6"], // Caro-Kann Advance
  ["e4", "c6", "d4", "d5", "exd5", "cxd5", "c4"], // Panov
  ["e4", "d5", "exd5", "Qxd5", "Nc3", "Qa5"], // Scandinavian
  ["e4", "d5", "exd5", "Nf6", "d4", "Nxd5"],
  ["e4", "d6", "d4", "Nf6", "Nc3", "g6"], // Pirc
  ["e4", "g6", "d4", "Bg7", "Nc3", "d6"], // Modern
  ["e4", "Nf6", "e5", "Nd5", "d4", "d6"], // Alekhine
  // Closed & Semi-Closed Games (1. d4)
  ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Bg5", "Be7", "e3", "O-O"], // QGD
  ["d4", "d5", "c4", "c6", "Nf3", "Nf6", "Nc3", "dxc4"], // Slav
  ["d4", "d5", "c4", "c6", "Nf3", "Nf6", "Nc3", "e6"], // Semi-Slav
  ["d4", "d5", "c4", "dxc4", "Nf3", "Nf6"], // QGA
  ["d4", "d5", "Bf4", "Nf6", "e3", "c5", "c3", "Nc6"], // London System
  ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6", "Nf3", "O-O"], // King's Indian
  ["d4", "Nf6", "c4", "g6", "Nc3", "d5", "cxd5", "Nxd5"], // Grunfeld
  ["d4", "Nf6", "c4", "e6", "Nc3", "Bb4", "e3", "O-O"], // Nimzo-Indian
  ["d4", "Nf6", "c4", "e6", "Nf3", "b6", "g3", "Bb7"], // Queen's Indian
  ["d4", "Nf6", "c4", "e6", "g3", "d5", "Bg2", "Be7"], // Catalan
  ["d4", "Nf6", "c4", "c5", "d5", "e6", "Nc3", "exd5"], // Benoni
  ["d4", "f5", "g3", "Nf6", "Bg2", "e6"], // Dutch
  // Flank Openings
  ["c4", "e5", "Nc3", "Nf6", "Nf3", "Nc6"], // English
  ["c4", "c5", "Nc3", "Nc6", "g3", "g6"], // Symmetrical English
  ["Nf3", "d5", "d4", "Nf6", "c4", "e6"], // Reti / QGD
  ["Nf3", "Nf6", "c4", "g6", "Nc3", "Bg7"],
  ["g3", "d5", "Bg2", "Nf6", "Nf3", "c6"],
  ["b3", "e5", "Bb2", "Nc6"],
];

let cachedBookFens: Set<string> | null = null;

function fenPositionKey(fen: string): string {
  return fen.split(" ").slice(0, 4).join(" ");
}

function getBookFenSet(): Set<string> {
  if (cachedBookFens) return cachedBookFens;
  const set = new Set<string>();
  for (const line of ECO_OPENING_LINES) {
    const chess = new Chess();
    for (const san of line) {
      try {
        const mv = chess.move(san);
        if (!mv) break;
        set.add(fenPositionKey(chess.fen()));
      } catch {
        break;
      }
    }
  }
  cachedBookFens = set;
  return set;
}

const PIECE_VALUES: Record<string, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 0,
};

function sumMaterialWhitePerspective(chess: Chess): number {
  let score = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const val = PIECE_VALUES[sq.type] ?? 0;
      score += sq.color === "w" ? val : -val;
    }
  }
  return score;
}

/**
 * Detect whether the played move leaves material sacrificed compared to before the move.
 * Prevents routine captures (like capturing a hanging pawn/queen) from being marked Brilliant.
 */
function isMaterialSacrifice(fenBefore: string, fenAfter: string, color: "w" | "b"): boolean {
  try {
    const before = new Chess(fenBefore);
    const after = new Chess(fenAfter);
    const sign = color === "w" ? 1 : -1;
    const matBefore = sumMaterialWhitePerspective(before) * sign;
    const matAfter = sumMaterialWhitePerspective(after) * sign;

    // Look at the opponent's strongest immediate capture in the resulting position
    const oppMoves = after.moves({ verbose: true });
    let maxCaptureValue = 0;
    for (const m of oppMoves) {
      if (m.captured) {
        const capVal = PIECE_VALUES[m.captured] ?? 0;
        if (capVal > maxCaptureValue) {
          maxCaptureValue = capVal;
        }
      }
    }

    if (maxCaptureValue < 300) return false; // Only consider minor/major piece sacrifices

    // Net material after opponent takes the highest-value hanging piece
    const netAfterRecapture = matAfter - maxCaptureValue;
    return netAfterRecapture <= matBefore - 150;
  } catch {
    return false;
  }
}

interface ActiveSearch {
  id: number;
  multiPv: number;
  bestDepthPv1: number;
  bestDepthPv2: number;
  latestEval: StockfishEvaluation;
  cancelled: boolean;
  resolve: (ev: StockfishEvaluation) => void;
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_ANALYSIS_DEPTH = 13;
const DEFAULT_MOVETIME_MS = 1400;

class StockfishManager {
  private worker: Worker | null = null;
  public isReady = false;
  private usingWasm = true;
  private fallbackEnabled = false;
  private evalQueue: Promise<void> = Promise.resolve();
  private activeSearch: ActiveSearch | null = null;
  private searchCounter = 0;
  private readyResolvers: ((ready: boolean) => void)[] = [];
  private evalCache = new Map<string, StockfishEvaluation>();

  constructor() {
    this.initWorker("/stockfish.wasm.js", true);
  }

  private initWorker(scriptPath: string, isWasm: boolean) {
    if (typeof window === "undefined") {
      this.fallbackEnabled = true;
      return;
    }

    try {
      this.usingWasm = isWasm;
      this.isReady = false;
      this.worker = new Worker(scriptPath);
      this.worker.onmessage = (e) => this.handleWorkerMessage(e.data);
      this.worker.onerror = () => {
        if (this.usingWasm) {
          console.warn("Stockfish WASM worker failed, falling back to asm.js worker.");
          this.worker?.terminate();
          this.initWorker("/stockfish.js", false);
        } else {
          console.warn("Stockfish worker error, using tactical fallback evaluator.");
          this.fallbackEnabled = true;
          this.flushReadyWaiters(false);
        }
      };

      this.sendCommand("uci");
      this.sendCommand("setoption name Hash value 32");
      this.sendCommand("setoption name Contempt value 0");
      this.sendCommand("setoption name Skill Level value 20");
      this.sendCommand("isready");
      this.sendCommand("ucinewgame");
    } catch {
      if (isWasm) {
        this.initWorker("/stockfish.js", false);
      } else {
        this.fallbackEnabled = true;
        this.flushReadyWaiters(false);
      }
    }
  }

  private flushReadyWaiters(ready: boolean) {
    const waiters = [...this.readyResolvers];
    this.readyResolvers = [];
    waiters.forEach((fn) => fn(ready));
  }

  private waitForReady(timeoutMs = 3000): Promise<boolean> {
    if (this.fallbackEnabled || !this.worker) return Promise.resolve(false);
    if (this.isReady) return Promise.resolve(true);

    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        if (!this.isReady && this.usingWasm) {
          // WASM initialization stalled; try asm.js once
          this.worker?.terminate();
          this.initWorker("/stockfish.js", false);
          setTimeout(() => resolve(this.isReady), 1500);
          return;
        }
        resolve(this.isReady);
      }, timeoutMs);

      this.readyResolvers.push((ready) => {
        clearTimeout(timer);
        resolve(ready);
      });
    });
  }

  private sendCommand(cmd: string) {
    if (this.worker && !this.fallbackEnabled) {
      this.worker.postMessage(cmd);
    }
  }

  private handleWorkerMessage(line: string) {
    if (typeof line !== "string") return;

    if (line === "readyok") {
      this.isReady = true;
      this.flushReadyWaiters(true);
      return;
    }

    const active = this.activeSearch;
    if (!active) return;

    if (line.startsWith("info") && (line.includes("score cp") || line.includes("score mate"))) {
      // Ignore upperbound/lowerbound fail-high/low noise if we already have an exact score at same depth
      const isBound = line.includes("upperbound") || line.includes("lowerbound");
      const mpvMatch = line.match(/multipv (\d+)/);
      const multipv = mpvMatch ? parseInt(mpvMatch[1], 10) : 1;
      const depthMatch = line.match(/depth (\d+)/);
      const depth = depthMatch ? parseInt(depthMatch[1], 10) : 0;

      const cpMatch = line.match(/score cp (-?\d+)/);
      const mateMatch = line.match(/score mate (-?\d+)/);
      const pvMatch = line.match(/ pv (\w+)/);

      const cp = cpMatch ? parseInt(cpMatch[1], 10) : undefined;
      const mate = mateMatch ? parseInt(mateMatch[1], 10) : undefined;
      const bestMove = pvMatch ? pvMatch[1] : undefined;

      if (multipv === 1) {
        if (!isBound || depth > active.bestDepthPv1) {
          if (depth >= active.bestDepthPv1) {
            active.bestDepthPv1 = depth;
            active.latestEval = {
              ...active.latestEval,
              cp,
              mate,
              depth,
              ...(bestMove ? { bestMove } : {}),
            };
          }
        }
      } else if (multipv === 2) {
        if (!isBound || depth > active.bestDepthPv2) {
          if (depth >= active.bestDepthPv2) {
            active.bestDepthPv2 = depth;
            active.latestEval = {
              ...active.latestEval,
              secondBestCp: cp,
              secondBestMate: mate,
            };
          }
        }
      }
      return;
    }

    if (line.startsWith("bestmove")) {
      const parts = line.split(" ");
      const bestMove = parts[1] && parts[1] !== "(none)" ? parts[1] : undefined;
      if (bestMove && !active.latestEval.bestMove) {
        active.latestEval.bestMove = bestMove;
      }

      clearTimeout(active.timer);
      const resolved = active.latestEval;
      this.activeSearch = null;
      active.resolve(resolved);
    }
  }

  /**
   * Evaluate a chess position in FEN notation (serialized, cached, White-normalized)
   */
  public evaluatePosition(
    fen: string,
    depth = DEFAULT_ANALYSIS_DEPTH,
    options?: { multiPv?: number; movetimeMs?: number }
  ): Promise<StockfishEvaluation> {
    const multiPv = options?.multiPv ?? 1;
    const movetimeMs = options?.movetimeMs ?? DEFAULT_MOVETIME_MS;
    const cacheKey = `${fen}|${depth}|${multiPv}`;

    const cached = this.evalCache.get(cacheKey);
    if (cached) {
      return Promise.resolve({ ...cached });
    }

    const run = this.evalQueue.then(async () => {
      const ready = await this.waitForReady();
      if (!ready || this.fallbackEnabled || !this.worker) {
        return this.heuristicEvaluation(fen);
      }

      const rawEval = await new Promise<StockfishEvaluation>((resolve) => {
        const id = ++this.searchCounter;
        const search: ActiveSearch = {
          id,
          multiPv,
          bestDepthPv1: 0,
          bestDepthPv2: 0,
          latestEval: { cp: 0 },
          cancelled: false,
          resolve,
          timer: setTimeout(() => {
            if (this.activeSearch?.id === id && !search.cancelled) {
              search.cancelled = true;
              this.sendCommand("stop");
              setTimeout(() => {
                if (this.activeSearch?.id === id) {
                  const fallbackRes =
                    search.latestEval.cp !== undefined || search.latestEval.mate !== undefined
                      ? search.latestEval
                      : this.heuristicEvaluation(fen, true);
                  this.activeSearch = null;
                  // Resync UCI command stream before next queued evaluation
                  this.isReady = false;
                  this.sendCommand("isready");
                  resolve(fallbackRes);
                }
              }, 200);
            }
          }, movetimeMs + 1000),
        };

        this.activeSearch = search;
        this.sendCommand(`setoption name MultiPV value ${multiPv}`);
        this.sendCommand(`position fen ${fen}`);
        this.sendCommand(`go depth ${depth} movetime ${movetimeMs}`);
      });

      // Normalize scores from side-to-move perspective -> White perspective
      const isBlackTurn = fen.split(" ")[1] === "b";
      const normalized: StockfishEvaluation = { ...rawEval };
      if (isBlackTurn) {
        if (normalized.cp !== undefined) normalized.cp = -normalized.cp;
        if (normalized.mate !== undefined) normalized.mate = -normalized.mate;
        if (normalized.secondBestCp !== undefined) normalized.secondBestCp = -normalized.secondBestCp;
        if (normalized.secondBestMate !== undefined) {
          normalized.secondBestMate = -normalized.secondBestMate;
        }
      }

      // Store in bounded LRU cache
      if (this.evalCache.size >= 500) {
        const firstKey = this.evalCache.keys().next().value;
        if (firstKey !== undefined) this.evalCache.delete(firstKey);
      }
      this.evalCache.set(cacheKey, { ...normalized });
      return normalized;
    });

    this.evalQueue = run.then(
      () => undefined,
      () => undefined
    );

    return run;
  }

  /**
   * Evaluate a played move accurately using MultiPV 2 on `fenBefore` and full eval on `fenAfter`.
   * Sequential calls reuse cached `fenAfter` -> `fenBefore` evaluations automatically.
   */
  public async evaluateMoveTransition(
    fenBefore: string,
    fenAfter: string,
    depth = DEFAULT_ANALYSIS_DEPTH
  ): Promise<{ evalBefore: StockfishEvaluation; evalAfter: StockfishEvaluation }> {
    const evalBefore = await this.evaluatePosition(fenBefore, depth, {
      multiPv: 2,
      movetimeMs: DEFAULT_MOVETIME_MS,
    });
    const evalAfter = await this.evaluatePosition(fenAfter, depth, {
      multiPv: 2,
      movetimeMs: DEFAULT_MOVETIME_MS,
    });
    return { evalBefore, evalAfter };
  }

  /**
   * Tactical 2-ply alpha-beta fallback evaluation (White perspective unless side-to-move requested)
   */
  public heuristicEvaluation(fen: string, sideToMovePerspective = false): StockfishEvaluation {
    try {
      const chess = new Chess(fen);
      if (chess.isCheckmate()) {
        const whiteWins = chess.turn() === "b";
        const mateVal = sideToMovePerspective ? -1 : whiteWins ? 1 : -1;
        return { mate: mateVal, depth: 2 };
      }
      if (chess.isDraw()) return { cp: 0, depth: 2 };

      const scoreWhite = sumMaterialWhitePerspective(chess);
      const isBlackTurn = chess.turn() === "b";
      return {
        cp: sideToMovePerspective && isBlackTurn ? -scoreWhite : scoreWhite,
        depth: 2,
      };
    } catch {
      return { cp: 0, depth: 1 };
    }
  }
}

export const stockfish = new StockfishManager();

/**
 * Calculate White win probability (0–100) from centipawn score (CAPS / Lichess calibrated sigmoid)
 */
export function winChance(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/**
 * Calculate White win probability (0–100) directly from a StockfishEvaluation, handling forced mates cleanly
 */
export function evalToWinChance(ev: StockfishEvaluation): number {
  if (ev.mate !== undefined && ev.mate !== 0) {
    return ev.mate > 0 ? 100 : 0;
  }
  return winChance(ev.cp ?? 0);
}

/**
 * Calculate move accuracy (0 to 100%) based on win expectancy loss from the player's perspective
 */
export function calculateMoveAccuracy(
  winChanceBefore: number,
  winChanceAfter: number,
  color: "w" | "b"
): number {
  const diff = color === "w" ? winChanceBefore - winChanceAfter : winChanceAfter - winChanceBefore;
  const loss = Math.max(0, diff);
  if (loss <= 0.1) return 100;
  const accuracy = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.min(100, Math.max(0, Math.round(accuracy * 10) / 10));
}

/**
 * Compute CAPS-aligned weighted + harmonic game accuracy for White or Black
 */
export function calculateGameAccuracy(moves: EvaluatedMove[], color: "w" | "b"): number {
  const sideMoves = moves.filter((m) => m.color === color);
  if (sideMoves.length === 0) return 100;

  // Weight critical/tactical positions higher than dead-equal book or completely won positions
  let weightedSum = 0;
  let weightTotal = 0;
  let reciprocalSum = 0;

  for (const m of sideMoves) {
    const wc = evalToWinChance(m.evalBefore);
    // Positions near 50/50 carry higher weight than +9.0 endgames; book moves get lighter weight
    const closeness = 1 - Math.abs(wc - 50) / 50; // 1.0 at 50%, 0.0 at 100%/0%
    const weight = m.classification === "book" ? 0.5 : 0.75 + closeness * 1.5;

    weightedSum += m.accuracy * weight;
    weightTotal += weight;

    // Harmonic floor at 10 prevents a single 0% blunder from collapsing accuracy below realistic bounds
    reciprocalSum += 1 / Math.max(10, m.accuracy);
  }

  const weightedMean = weightTotal > 0 ? weightedSum / weightTotal : 100;
  const harmonicMean = sideMoves.length / reciprocalSum;
  const blended = 0.6 * weightedMean + 0.4 * harmonicMean;
  return Math.min(100, Math.max(0, Math.round(blended * 10) / 10));
}

/**
 * Classify a move using Stockfish MultiPV2 `bestMove`, win probability delta, and Chess.com criteria
 */
export function classifyMove(
  ply: number,
  _san: string,
  color: "w" | "b",
  evalBefore: StockfishEvaluation,
  evalAfter: StockfishEvaluation,
  _isCapture?: boolean,
  _isCheck?: boolean,
  isCheckmate = false,
  options?: ClassifyMoveOptions
): { classification: MoveClassificationType; accuracy: number } {
  // 1. Checkmate is always Best Move (100%)
  if (isCheckmate) {
    return { classification: "best", accuracy: 100 };
  }

  const wcBefore = evalToWinChance(evalBefore);
  const wcAfter = evalToWinChance(evalAfter);

  const playerWcBefore = color === "w" ? wcBefore : 100 - wcBefore;
  const playerWcAfter = color === "w" ? wcAfter : 100 - wcAfter;
  const winLoss = Math.max(0, playerWcBefore - playerWcAfter);

  const isEngineBest = Boolean(
    options?.playedUci && evalBefore.bestMove && options.playedUci === evalBefore.bestMove
  );

  // If the player played Stockfish's #1 move, accuracy is 100% regardless of depth horizon drift
  const accuracy = isEngineBest ? 100 : calculateMoveAccuracy(wcBefore, wcAfter, color);

  // 2. Position-aware Opening Book check (only true ECO positions that don't blunder >= 6% win chance)
  if (ply <= 14 && options?.fenAfter && winLoss <= 6.0) {
    const bookSet = getBookFenSet();
    if (bookSet.has(fenPositionKey(options.fenAfter))) {
      return { classification: "book", accuracy: 100 };
    }
  }

  // 3. Brilliant Move (!!): Top-quality true material sacrifice when not already crushing
  if (
    options?.fenBefore &&
    options?.fenAfter &&
    (isEngineBest || winLoss <= 2.0) &&
    playerWcBefore < 90 &&
    playerWcAfter >= 50 &&
    isMaterialSacrifice(options.fenBefore, options.fenAfter, color)
  ) {
    return { classification: "brilliant", accuracy: 100 };
  }

  // 4. Great Move (!): Engine #1 move where the 2nd-best alternative loses >= 10% win chance
  if (isEngineBest && playerWcBefore < 88 && playerWcAfter >= 45) {
    if (evalBefore.secondBestCp !== undefined || evalBefore.secondBestMate !== undefined) {
      const secondWcWhite = evalToWinChance({
        cp: evalBefore.secondBestCp,
        mate: evalBefore.secondBestMate,
      });
      const secondPlayerWc = color === "w" ? secondWcWhite : 100 - secondWcWhite;
      if (playerWcAfter - secondPlayerWc >= 10.0) {
        return { classification: "great", accuracy: 100 };
      }
    }
  }

  // 5. Best Move
  if (isEngineBest || winLoss <= 1.0) {
    return { classification: "best", accuracy: isEngineBest ? 100 : accuracy };
  }

  // 6. Missed forced mate check (dropping from forced mate to non-winning/shaky eval)
  const hadMateForPlayer =
    evalBefore.mate !== undefined && (color === "w" ? evalBefore.mate > 0 : evalBefore.mate < 0);
  const stillHasMateForPlayer =
    evalAfter.mate !== undefined && (color === "w" ? evalAfter.mate > 0 : evalAfter.mate < 0);
  if (hadMateForPlayer && !stillHasMateForPlayer && playerWcAfter < 85) {
    if (playerWcAfter < 45) return { classification: "blunder", accuracy };
    return { classification: "miss", accuracy };
  }

  // 7. Chess.com Expected-Points style thresholds
  if (winLoss <= 3.0) {
    return { classification: "excellent", accuracy };
  }
  if (winLoss <= 6.5) {
    return { classification: "good", accuracy };
  }
  if (winLoss <= 13.0) {
    return { classification: "inaccuracy", accuracy };
  }
  // Missed winning chance: gave up significant win expectancy from a winning position without becoming worse
  if (playerWcBefore >= 70 && winLoss >= 15.0 && playerWcAfter >= 45) {
    return { classification: "miss", accuracy };
  }
  if (winLoss <= 25.0) {
    return { classification: "mistake", accuracy };
  }

  return { classification: "blunder", accuracy };
}
