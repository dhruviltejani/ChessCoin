import { Chess } from "chess.js";
import { ECO_BOOK_MAX_PLY, isEcoBookPosition } from "../data/ecoBook";

// Stockfish 19 NNUE Engine & Lichess-Aligned Game Analysis Service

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
  mate?: number; // Moves to checkmate from White's perspective (+ = White mates, 0 = terminal mate)
  bestMove?: string; // UCI long algebraic notation, e.g. "e2e4"
  pv?: string[]; // Principal variation UCI moves
  depth?: number;
  nodes?: number;
  wdl?: [number, number, number]; // White win / draw / Black win per-mille [0..1000]
  secondBestCp?: number;
  secondBestMate?: number;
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

const CP_CEILING = 1000;
const MAX_PV_MOVES = 8;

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
 */
function isMaterialSacrifice(fenBefore: string, fenAfter: string, color: "w" | "b"): boolean {
  try {
    const before = new Chess(fenBefore);
    const after = new Chess(fenAfter);
    const sign = color === "w" ? 1 : -1;
    const matBefore = sumMaterialWhitePerspective(before) * sign;
    const matAfter = sumMaterialWhitePerspective(after) * sign;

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

    if (maxCaptureValue < 300) return false;
    const netAfterRecapture = matAfter - maxCaptureValue;
    return netAfterRecapture <= matBefore - 150;
  } catch {
    return false;
  }
}

interface PvEntry {
  depth: number;
  nodes?: number;
  cp?: number;
  mate?: number;
  wdl?: [number, number, number];
  pv: string[];
  isBound: boolean;
}

export type EngineLoadStatus = "idle" | "downloading" | "ready" | "fallback";

export interface EngineLoadState {
  status: EngineLoadStatus;
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  speedText?: string;
  etaText?: string;
}

interface SearchOutcome {
  eval: StockfishEvaluation;
  fromEngine: boolean;
}

interface ActiveSearch {
  id: number;
  multiPv: number;
  pv1ByDepth: Map<number, PvEntry>;
  pv2ByDepth: Map<number, PvEntry>;
  fallbackBestMove?: string;
  cancelled: boolean;
  resolve: (outcome: SearchOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_ANALYSIS_NODES = 120_000;
const DEFAULT_SEARCH_TIMEOUT_MS = 10_000;
const WASM_INIT_TIMEOUT_MS = 45_000;
const ASM_INIT_TIMEOUT_MS = 20_000;
const LITE_WASM_BYTES = 1_845_971;
const ASM_JS_BYTES = 3_155_627;
const STANDARD_START_FEN = new Chess().fen();

function isIrreversibleSan(san: string): boolean {
  if (san.startsWith("O-O")) return true;
  if (san.includes("x")) return true;
  return /^[a-h]/.test(san);
}

function scoreStrengthForSideToMove(entry: PvEntry): number {
  if (entry.mate !== undefined && entry.mate !== 0) {
    return entry.mate > 0
      ? 2 - Math.min(10, Math.abs(entry.mate)) * 0.01
      : -2 + Math.min(10, Math.abs(entry.mate)) * 0.01;
  }
  return winningChances(entry.cp ?? 0);
}

function normalizeEvalToWhite(
  raw: StockfishEvaluation,
  isBlackTurn: boolean
): StockfishEvaluation {
  const normalized: StockfishEvaluation = { ...raw };
  if (!isBlackTurn) return normalized;

  if (normalized.cp !== undefined) normalized.cp = -normalized.cp;
  if (normalized.mate !== undefined && normalized.mate !== 0) {
    normalized.mate = -normalized.mate;
  }
  if (normalized.wdl) {
    normalized.wdl = [normalized.wdl[2], normalized.wdl[1], normalized.wdl[0]];
  }
  if (normalized.secondBestCp !== undefined) {
    normalized.secondBestCp = -normalized.secondBestCp;
  }
  if (normalized.secondBestMate !== undefined && normalized.secondBestMate !== 0) {
    normalized.secondBestMate = -normalized.secondBestMate;
  }
  return normalized;
}

class StockfishManager {
  private worker: Worker | null = null;
  public isReady = false;
  private fallbackEnabled = false;
  private evalQueue: Promise<void> = Promise.resolve();
  private activeSearch: ActiveSearch | null = null;
  private searchCounter = 0;
  private currentMultiPv = 1;
  private readyResolvers: ((ready: boolean) => void)[] = [];
  private evalCache = new Map<string, StockfishEvaluation>();
  private initPromise: Promise<boolean> | null = null;
  private activeProgressPort: MessagePort | null = null;
  private loadState: EngineLoadState = {
    status: "idle",
    percent: 0,
    loadedBytes: 0,
    totalBytes: 0,
  };
  private loadListeners = new Set<(state: EngineLoadState) => void>();

  constructor() {
    // Lazy initialization: Stockfish WASM is downloaded and booted on first analysis request.
  }

  public getEngineLoadState(): EngineLoadState {
    return this.loadState;
  }

  public subscribeEngineLoad(listener: (state: EngineLoadState) => void): () => void {
    this.loadListeners.add(listener);
    listener(this.loadState);
    return () => {
      this.loadListeners.delete(listener);
    };
  }

  private setLoadState(next: EngineLoadState): void {
    this.loadState = next;
    for (const listener of [...this.loadListeners]) {
      listener(next);
    }
  }

  private closeProgressPort(): void {
    if (this.activeProgressPort) {
      try {
        this.activeProgressPort.onmessage = null;
        this.activeProgressPort.close();
      } catch {
        // Ignore port cleanup errors
      }
      this.activeProgressPort = null;
    }
  }

  public ensureInitialized(): Promise<boolean> {
    if (this.fallbackEnabled) return Promise.resolve(false);
    if (this.isReady && this.worker) return Promise.resolve(true);
    if (this.initPromise) return this.initPromise;

    const pending = this.initWorkerWithProgress("/stockfish-19-lite-single.js", true).finally(() => {
      if (this.initPromise === pending) {
        this.initPromise = null;
      }
    });
    this.initPromise = pending;
    return pending;
  }

  private initWorkerWithProgress(scriptPath: string, isWasm: boolean): Promise<boolean> {
    if (typeof window === "undefined") {
      this.fallbackEnabled = true;
      this.setLoadState({
        status: "fallback",
        percent: 100,
        loadedBytes: 0,
        totalBytes: 0,
      });
      return Promise.resolve(false);
    }

    this.closeProgressPort();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const expectedBytes = isWasm ? LITE_WASM_BYTES : ASM_JS_BYTES;

      this.isReady = false;
      this.currentMultiPv = 1;
      this.setLoadState({
        status: "downloading",
        percent: 0,
        loadedBytes: 0,
        totalBytes: expectedBytes,
      });

      const finish = (ready: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        this.closeProgressPort();
        this.flushReadyWaiters(ready);
        resolve(ready);
      };

      const fallbackOrFail = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        this.closeProgressPort();
        if (this.worker === worker) {
          this.worker.terminate();
          this.worker = null;
        } else {
          worker.terminate();
        }
        if (isWasm) {
          console.warn("Stockfish 19 WASM worker failed or timed out, falling back to asm.js worker.");
          void this.initWorkerWithProgress("/stockfish-19-asm.js", false).then(resolve);
        } else {
          console.warn("Stockfish worker error, using tactical fallback evaluator.");
          this.fallbackEnabled = true;
          this.setLoadState({
            status: "fallback",
            percent: 100,
            loadedBytes: 0,
            totalBytes: 0,
          });
          this.flushReadyWaiters(false);
          resolve(false);
        }
      };

      let worker: Worker;
      try {
        worker = new Worker(scriptPath);
      } catch {
        if (isWasm) {
          void this.initWorkerWithProgress("/stockfish-19-asm.js", false).then(resolve);
        } else {
          this.fallbackEnabled = true;
          this.setLoadState({
            status: "fallback",
            percent: 100,
            loadedBytes: 0,
            totalBytes: 0,
          });
          this.flushReadyWaiters(false);
          resolve(false);
        }
        return;
      }

      this.worker = worker;

      if (isWasm && typeof MessageChannel !== "undefined") {
        try {
          const channel = new MessageChannel();
          this.activeProgressPort = channel.port1;
          channel.port1.onmessage = (ev: MessageEvent) => {
            if (settled || this.isReady) return;
            const data = ev.data as {
              percent?: number;
              loaded?: number;
              total?: number;
              speedText?: string;
              etaText?: string;
            } | null;
            if (!data) return;
            const rawPercent = typeof data.percent === "number" ? data.percent : 0;
            const totalBytes = typeof data.total === "number" && data.total > 0 ? data.total : expectedBytes;
            const loadedBytes = typeof data.loaded === "number" ? data.loaded : 0;
            this.setLoadState({
              status: "downloading",
              percent: Math.min(99, Math.max(0, Math.round(rawPercent * 100))),
              loadedBytes,
              totalBytes,
              speedText: data.speedText,
              etaText: data.etaText,
            });
          };
          worker.postMessage({ progressPort: channel.port2 }, [channel.port2]);
        } catch {
          this.closeProgressPort();
        }
      }

      const timeoutMs = isWasm ? WASM_INIT_TIMEOUT_MS : ASM_INIT_TIMEOUT_MS;
      const timeoutId = setTimeout(() => {
        if (!this.isReady) {
          fallbackOrFail();
        }
      }, timeoutMs);

      worker.onmessage = (e) => {
        if (!settled && e.data === "readyok") {
          this.isReady = true;
          this.setLoadState({
            status: "ready",
            percent: 100,
            loadedBytes: expectedBytes,
            totalBytes: expectedBytes,
          });
          finish(true);
          return;
        }
        this.handleWorkerMessage(e.data);
      };

      worker.onerror = () => {
        fallbackOrFail();
      };

      this.sendCommand("uci");
      this.sendCommand("setoption name Hash value 32");
      this.sendCommand("setoption name UCI_AnalyseMode value true");
      this.sendCommand("setoption name UCI_ShowWDL value true");
      this.sendCommand("setoption name Skill Level value 20");
      this.sendCommand("isready");
      this.sendCommand("ucinewgame");
    });
  }

  private flushReadyWaiters(ready: boolean) {
    const waiters = [...this.readyResolvers];
    this.readyResolvers = [];
    waiters.forEach((fn) => fn(ready));
  }

  private waitForReady(timeoutMs = 5000): Promise<boolean> {
    if (this.fallbackEnabled) return Promise.resolve(false);
    if (this.isReady && this.worker) return Promise.resolve(true);
    if (!this.worker || this.initPromise) return this.ensureInitialized();

    return new Promise<boolean>((resolve) => {
      const onReady = (ready: boolean) => {
        clearTimeout(timer);
        resolve(ready);
      };
      const timer = setTimeout(() => {
        this.readyResolvers = this.readyResolvers.filter((fn) => fn !== onReady);
        resolve(this.isReady);
      }, timeoutMs);

      this.readyResolvers.push(onReady);
    });
  }

  private sendCommand(cmd: string) {
    if (this.worker && !this.fallbackEnabled) {
      this.worker.postMessage(cmd);
    }
  }

  private finalizeActiveSearch(active: ActiveSearch, fromEngine: boolean) {
    clearTimeout(active.timer);
    if (this.activeSearch?.id === active.id) {
      this.activeSearch = null;
    }

    const pv1Depths = [...active.pv1ByDepth.keys()].sort((a, b) => b - a);
    const bestDepth = pv1Depths[0] ?? 0;
    let pv1 = bestDepth > 0 ? active.pv1ByDepth.get(bestDepth) : undefined;
    let pv2 =
      bestDepth > 0
        ? (active.pv2ByDepth.get(bestDepth) ?? active.pv2ByDepth.get(bestDepth - 1))
        : undefined;

    if (
      pv1 &&
      pv2 &&
      pv1.depth === pv2.depth &&
      !pv2.isBound &&
      scoreStrengthForSideToMove(pv2) > scoreStrengthForSideToMove(pv1)
    ) {
      const tmp = pv1;
      pv1 = pv2;
      pv2 = tmp;
    }

    const merged: StockfishEvaluation = {
      cp: pv1?.cp,
      mate: pv1?.mate,
      wdl: pv1?.wdl,
      depth: pv1?.depth ?? (bestDepth > 0 ? bestDepth : undefined),
      nodes: pv1?.nodes,
      bestMove: pv1?.pv[0] ?? active.fallbackBestMove,
      ...(pv1?.pv && pv1.pv.length > 0 ? { pv: pv1.pv } : {}),
      ...(pv2 ? { secondBestCp: pv2.cp, secondBestMate: pv2.mate } : {}),
    };

    active.resolve({ eval: merged, fromEngine });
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

    if (line.startsWith("info ") && (line.includes("score cp") || line.includes("score mate"))) {
      const isBound = line.includes("upperbound") || line.includes("lowerbound");
      const mpvMatch = line.match(/\bmultipv (\d+)/);
      const multipv = mpvMatch ? parseInt(mpvMatch[1], 10) : 1;
      const depthMatch = line.match(/\bdepth (\d+)/);
      const depth = depthMatch ? parseInt(depthMatch[1], 10) : 0;
      const nodesMatch = line.match(/\bnodes (\d+)/);
      const nodes = nodesMatch ? parseInt(nodesMatch[1], 10) : undefined;

      const cpMatch = line.match(/\bscore cp (-?\d+)/);
      const mateMatch = line.match(/\bscore mate (-?\d+)/);
      const wdlMatch = line.match(/\bwdl (\d+) (\d+) (\d+)/);
      const pvIdx = line.indexOf(" pv ");

      const cp = cpMatch ? parseInt(cpMatch[1], 10) : undefined;
      const mate = mateMatch ? parseInt(mateMatch[1], 10) : undefined;

      if (mate === 0) return;
      if (isBound && multipv === 1) return;

      const wdl: [number, number, number] | undefined = wdlMatch
        ? [parseInt(wdlMatch[1], 10), parseInt(wdlMatch[2], 10), parseInt(wdlMatch[3], 10)]
        : undefined;
      const pv =
        pvIdx !== -1
          ? line
              .slice(pvIdx + 4)
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, MAX_PV_MOVES)
          : [];

      const entry: PvEntry = { depth, nodes, cp, mate, wdl, pv, isBound };

      if (multipv === 1) {
        active.pv1ByDepth.set(depth, entry);
      } else if (multipv === 2) {
        const existing = active.pv2ByDepth.get(depth);
        if (!existing || existing.isBound || !isBound) {
          active.pv2ByDepth.set(depth, entry);
        }
      }
      return;
    }

    if (line.startsWith("bestmove")) {
      const parts = line.split(/\s+/);
      if (parts[1] && parts[1] !== "(none)") {
        active.fallbackBestMove = parts[1];
      }
      this.finalizeActiveSearch(active, !active.cancelled);
    }
  }

  private getTerminalEvaluation(fen: string): StockfishEvaluation | null {
    try {
      const chess = new Chess(fen);
      if (chess.isCheckmate()) {
        const whiteWon = chess.turn() === "b";
        return {
          mate: 0,
          wdl: whiteWon ? [1000, 0, 0] : [0, 0, 1000],
          depth: 18,
        };
      }
      if (chess.isDraw()) {
        return {
          cp: 0,
          wdl: [0, 1000, 0],
          depth: 18,
        };
      }
    } catch {
      return null;
    }
    return null;
  }

  public clearCache(): void {
    this.evalCache.clear();
  }

  /**
   * Evaluate a chess position in FEN notation (serialized, node-budgeted, White-normalized).
   */
  public evaluatePosition(
    fen: string,
    depthOrNodes = DEFAULT_ANALYSIS_NODES,
    options?: {
      multiPv?: number;
      movetimeMs?: number;
      nodes?: number;
      positionCmd?: string;
      historyKey?: string;
      resetNewGame?: boolean;
      bypassCache?: boolean;
    }
  ): Promise<StockfishEvaluation> {
    const terminal = this.getTerminalEvaluation(fen);
    if (terminal) {
      return Promise.resolve(terminal);
    }

    const multiPv = options?.multiPv ?? 1;
    const nodes =
      options?.nodes ??
      (depthOrNodes > 100 ? depthOrNodes : DEFAULT_ANALYSIS_NODES);
    const cacheKey = `${options?.historyKey ?? fen}|n${nodes}|pv${multiPv}`;

    if (!options?.bypassCache) {
      const cached = this.evalCache.get(cacheKey);
      if (cached) {
        return Promise.resolve({ ...cached });
      }
    }

    const run = this.evalQueue.then(async () => {
      const ready = await this.waitForReady();
      if (!ready || this.fallbackEnabled || !this.worker) {
        return this.heuristicEvaluation(fen);
      }

      if (options?.resetNewGame) {
        this.sendCommand("ucinewgame");
      }

      if (this.currentMultiPv !== multiPv) {
        this.sendCommand(`setoption name MultiPV value ${multiPv}`);
        this.currentMultiPv = multiPv;
      }

      const outcome = await new Promise<SearchOutcome>((resolve) => {
        const id = ++this.searchCounter;
        const timeoutMs = options?.movetimeMs
          ? options.movetimeMs + 1500
          : DEFAULT_SEARCH_TIMEOUT_MS;

        const search: ActiveSearch = {
          id,
          multiPv,
          pv1ByDepth: new Map(),
          pv2ByDepth: new Map(),
          cancelled: false,
          resolve,
          timer: setTimeout(() => {
            if (this.activeSearch?.id === id && !search.cancelled) {
              search.cancelled = true;
              this.sendCommand("stop");
              setTimeout(() => {
                if (this.activeSearch?.id === id) {
                  if (search.pv1ByDepth.size > 0) {
                    this.finalizeActiveSearch(search, false);
                  } else {
                    clearTimeout(search.timer);
                    this.activeSearch = null;
                    this.isReady = false;
                    this.sendCommand("isready");
                    resolve({ eval: this.heuristicEvaluation(fen, true), fromEngine: false });
                  }
                }
              }, 250);
            }
          }, timeoutMs),
        };

        this.activeSearch = search;
        this.sendCommand(options?.positionCmd ?? `position fen ${fen}`);
        if (options?.movetimeMs) {
          this.sendCommand(`go movetime ${options.movetimeMs}`);
        } else {
          this.sendCommand(`go nodes ${nodes}`);
        }
      });

      const isBlackTurn = fen.split(" ")[1] === "b";
      const normalized = normalizeEvalToWhite(outcome.eval, isBlackTurn);

      if (outcome.fromEngine && (normalized.cp !== undefined || normalized.mate !== undefined)) {
        if (this.evalCache.size >= 800) {
          const firstKey = this.evalCache.keys().next().value;
          if (firstKey !== undefined) this.evalCache.delete(firstKey);
        }
        this.evalCache.set(cacheKey, { ...normalized });
      }

      return normalized;
    });

    this.evalQueue = run.then(
      () => undefined,
      () => undefined
    );

    return run;
  }

  /**
   * Evaluate a single played move transition (used for live incremental updates).
   */
  public async evaluateMoveTransition(
    fenBefore: string,
    fenAfter: string,
    depthOrNodes = DEFAULT_ANALYSIS_NODES
  ): Promise<{ evalBefore: StockfishEvaluation; evalAfter: StockfishEvaluation }> {
    const evalBefore = await this.evaluatePosition(fenBefore, depthOrNodes, {
      multiPv: 2,
    });
    const evalAfter = await this.evaluatePosition(fenAfter, depthOrNodes, {
      multiPv: 2,
    });
    return { evalBefore, evalAfter };
  }

  /**
   * Analyze a full replay game sequentially using irreversible-move FEN bases
   * and evaluating each unique position once (evalAfter[i] === evalBefore[i + 1]).
   */
  public async analyzeGameSequence(params: {
    initialFen?: string;
    moves: EvaluatedMove[];
    historyFens: string[];
    nodesPerPosition?: number;
    bypassCache?: boolean;
    isCancelled?: () => boolean;
    onProgress?: (progress: {
      completed: number;
      total: number;
      moves: EvaluatedMove[];
      currentEval: StockfishEvaluation;
      whiteAccuracy: number;
      blackAccuracy: number;
    }) => void;
  }): Promise<{
    engineDepth: number;
    whiteAccuracy: number;
    blackAccuracy: number;
    moves: EvaluatedMove[];
  }> {
    const { moves, historyFens, isCancelled, onProgress } = params;
    const total = moves.length;
    if (total === 0) {
      return { engineDepth: 12, whiteAccuracy: 100, blackAccuracy: 100, moves: [] };
    }

    await this.ensureInitialized();
    if (isCancelled?.()) {
      return { engineDepth: 12, whiteAccuracy: 100, blackAccuracy: 100, moves };
    }

    const initialFen = params.initialFen?.trim() || STANDARD_START_FEN;
    const isStandardStart =
      initialFen === STANDARD_START_FEN ||
      initialFen.split(" ").slice(0, 4).join(" ") ===
        STANDARD_START_FEN.split(" ").slice(0, 4).join(" ");

    const adaptiveNodes =
      params.nodesPerPosition ??
      (total > 120 ? 60_000 : total > 80 ? 90_000 : DEFAULT_ANALYSIS_NODES);

    const uciMoves = moves.map((mv) => {
      const promoMatch = mv.san.match(/=([QRBN])/i);
      return `${mv.from}${mv.to}${promoMatch?.[1]?.toLowerCase() ?? ""}`;
    });

    // Build minimal irreversible-move position commands (lila sanIrreversible pattern)
    let irreversibleBaseFen = initialFen;
    let reversibleUcis: string[] = [];
    const positionCmds: string[] = new Array(total + 1);
    const historyKeys: string[] = new Array(total + 1);

    positionCmds[0] = isStandardStart ? "position startpos" : `position fen ${initialFen}`;
    historyKeys[0] = `${initialFen}|0`;

    for (let i = 0; i < total; i++) {
      if (isIrreversibleSan(moves[i].san)) {
        irreversibleBaseFen = moves[i].fen;
        reversibleUcis = [];
      } else {
        reversibleUcis.push(uciMoves[i]);
      }

      const baseCmd = `position fen ${irreversibleBaseFen}`;
      positionCmds[i + 1] =
        reversibleUcis.length > 0 ? `${baseCmd} moves ${reversibleUcis.join(" ")}` : baseCmd;
      historyKeys[i + 1] = `${irreversibleBaseFen}|${reversibleUcis.join(" ")}`;
    }

    const positionEvals: StockfishEvaluation[] = new Array(total + 1);
    const reachedDepths: number[] = [];
    const updated = moves.map((m) => ({ ...m }));

    for (let idx = 0; idx <= total; idx++) {
      if (isCancelled?.()) break;

      const fenAtIdx = idx === 0 ? historyFens[0] || initialFen : moves[idx - 1].fen;
      const ev = await this.evaluatePosition(fenAtIdx, adaptiveNodes, {
        multiPv: idx < total ? 2 : 1,
        nodes: adaptiveNodes,
        positionCmd: positionCmds[idx],
        historyKey: historyKeys[idx],
        resetNewGame: idx === 0,
        bypassCache: params.bypassCache,
      });

      if (isCancelled?.()) break;

      positionEvals[idx] = ev;
      if (ev.depth && ev.depth > 0) {
        reachedDepths.push(ev.depth);
      }

      if (idx > 0) {
        const moveIdx = idx - 1;
        const mv = updated[moveIdx];
        const fenBefore = historyFens[moveIdx] || initialFen;
        const evalBefore = positionEvals[moveIdx];
        const evalAfter = positionEvals[idx];
        const isCapture = mv.san.includes("x");
        const isCheck = mv.san.includes("+") || mv.san.includes("#");
        const isCheckmate = mv.san.includes("#");

        const classified = classifyMove(
          mv.ply,
          mv.san,
          mv.color,
          evalBefore,
          evalAfter,
          isCapture,
          isCheck,
          isCheckmate,
          {
            fenBefore,
            fenAfter: mv.fen,
            playedUci: uciMoves[moveIdx],
          }
        );

        updated[moveIdx] = {
          ...mv,
          evalBefore,
          evalAfter,
          classification: classified.classification,
          accuracy: classified.accuracy,
        };

        if (onProgress) {
          const analyzedSlice = updated.slice(0, idx);
          onProgress({
            completed: idx,
            total,
            moves: [...updated],
            currentEval: evalAfter,
            whiteAccuracy: calculateGameAccuracy(analyzedSlice, "w"),
            blackAccuracy: calculateGameAccuracy(analyzedSlice, "b"),
          });
        }
      }
    }

    const whiteAccuracy = calculateGameAccuracy(updated, "w");
    const blackAccuracy = calculateGameAccuracy(updated, "b");
    const avgDepth =
      reachedDepths.length > 0
        ? Math.round(reachedDepths.reduce((a, b) => a + b, 0) / reachedDepths.length)
        : 12;

    return {
      engineDepth: Math.max(1, Math.min(99, avgDepth)),
      whiteAccuracy,
      blackAccuracy,
      moves: updated,
    };
  }

  /**
   * Tactical fallback evaluation when WebAssembly/JS Stockfish cannot initialize.
   */
  public heuristicEvaluation(fen: string, sideToMovePerspective = false): StockfishEvaluation {
    try {
      const chess = new Chess(fen);
      if (chess.isCheckmate()) {
        const whiteWins = chess.turn() === "b";
        const mateVal = sideToMovePerspective ? -1 : whiteWins ? 1 : -1;
        return { mate: mateVal, depth: 2 };
      }
      if (chess.isDraw()) return { cp: 0, wdl: [0, 1000, 0], depth: 2 };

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
 * Lichess scalachess WinPercent.winningChances in [-1, +1] (PR #11148), clamped at Cp.CEILING = 1000.
 */
export function winningChances(cp: number): number {
  const ceiled = Math.max(-CP_CEILING, Math.min(CP_CEILING, cp));
  const raw = 2 / (1 + Math.exp(-0.00368208 * ceiled)) - 1;
  return Math.max(-1, Math.min(1, raw));
}

/**
 * Lichess scalachess WinPercent.fromCentiPawns in [0, 100].
 */
export function winChance(cp: number): number {
  return 50 + 50 * winningChances(cp);
}

/**
 * Convert a StockfishEvaluation into White WinPercent [0, 100], matching scalachess WinPercent.fromScore.
 */
export function evalToWinChance(ev: StockfishEvaluation): number {
  if (ev.mate !== undefined) {
    if (ev.mate !== 0) {
      return winChance(ev.mate > 0 ? CP_CEILING : -CP_CEILING);
    }
    if (ev.wdl) {
      if (ev.wdl[0] > ev.wdl[2]) return winChance(CP_CEILING);
      if (ev.wdl[2] > ev.wdl[0]) return winChance(-CP_CEILING);
      return 50;
    }
  }
  if (ev.cp !== undefined) {
    return winChance(ev.cp);
  }
  if (ev.wdl) {
    return (ev.wdl[0] + 0.5 * ev.wdl[1]) / 10;
  }
  return 50;
}

function evalToRawCp(ev: StockfishEvaluation): number {
  if (ev.mate !== undefined) {
    if (ev.mate > 0) return 2000;
    if (ev.mate < 0) return -2000;
    if (ev.wdl) return ev.wdl[0] >= ev.wdl[2] ? 2000 : -2000;
  }
  return Math.max(-2000, Math.min(2000, ev.cp ?? 0));
}

/**
 * Lichess AccuracyPercent.fromWinPercents (0-100%) with uncertainty bonus (+1).
 */
export function calculateMoveAccuracy(
  winChanceBefore: number,
  winChanceAfter: number,
  color: "w" | "b"
): number {
  const before = color === "w" ? winChanceBefore : 100 - winChanceBefore;
  const after = color === "w" ? winChanceAfter : 100 - winChanceAfter;
  if (after >= before) return 100;
  const winDiff = before - after;
  const raw =
    103.1668100711649 * Math.exp(-0.04354415386753951 * winDiff) -
    3.166924740191411 +
    1;
  return Math.min(100, Math.max(0, Math.round(raw * 10) / 10));
}

function populationStdDev(values: number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, x) => sum + (x - mean) * (x - mean), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Exact lichess-org/lila AccuracyPercent.gameAccuracy:
 * 50/50 blend of sliding-window volatility-weighted mean and harmonic mean (floor 1).
 */
export function calculateGameAccuracy(moves: EvaluatedMove[], color: "w" | "b"): number {
  if (moves.length === 0) return 100;

  const allWinPercents = [
    evalToWinChance(moves[0].evalBefore),
    ...moves.map((m) => evalToWinChance(m.evalAfter)),
  ];

  const windowSize = Math.max(2, Math.min(8, Math.floor(moves.length / 10)));
  const padCount = Math.max(0, Math.min(windowSize, allWinPercents.length) - 2);
  const firstWindow = allWinPercents.slice(0, windowSize);
  const windows: number[][] = Array.from({ length: padCount }, () => firstWindow);

  for (let k = 0; k <= allWinPercents.length - windowSize; k++) {
    windows.push(allWinPercents.slice(k, k + windowSize));
  }

  let weightedSum = 0;
  let weightTotal = 0;
  let reciprocalSum = 0;
  let sideCount = 0;

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (m.color !== color) continue;

    const winWindow = windows[i] ?? firstWindow;
    const weight = Math.max(0.5, Math.min(12, populationStdDev(winWindow)));

    weightedSum += m.accuracy * weight;
    weightTotal += weight;
    reciprocalSum += 1 / Math.max(1, m.accuracy);
    sideCount += 1;
  }

  if (sideCount === 0) return 100;

  const weightedMean = weightTotal > 0 ? weightedSum / weightTotal : 100;
  const harmonicMean = sideCount / reciprocalSum;
  const blended = (weightedMean + harmonicMean) / 2;
  return Math.min(100, Math.max(0, Math.round(blended * 10) / 10));
}

/**
 * Classify a move using MultiPV-2 engine evaluations, Lichess Advice.scala CpAdvice/MateAdvice rules,
 * and the 7,982-position ECO opening book.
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
  if (isCheckmate) {
    return { classification: "best", accuracy: 100 };
  }

  const wcBefore = evalToWinChance(evalBefore);
  const wcAfter = evalToWinChance(evalAfter);

  const playerWcBefore = color === "w" ? wcBefore : 100 - wcBefore;
  const playerWcAfter = color === "w" ? wcAfter : 100 - wcAfter;
  const winLoss = Math.max(0, playerWcBefore - playerWcAfter);

  const sign = color === "w" ? 1 : -1;
  const prevPovCp = evalToRawCp(evalBefore) * sign;
  const nextPovCp = evalToRawCp(evalAfter) * sign;
  const cpLoss = Math.max(0, prevPovCp - nextPovCp);

  const isEngineBest = Boolean(
    options?.playedUci && evalBefore.bestMove && options.playedUci === evalBefore.bestMove
  );

  const accuracy = isEngineBest ? 100 : calculateMoveAccuracy(wcBefore, wcAfter, color);

  const hadMateForPlayer =
    evalBefore.mate !== undefined &&
    evalBefore.mate !== 0 &&
    (color === "w" ? evalBefore.mate > 0 : evalBefore.mate < 0);
  const hadMateAgainstPlayer =
    evalBefore.mate !== undefined &&
    evalBefore.mate !== 0 &&
    (color === "w" ? evalBefore.mate < 0 : evalBefore.mate > 0);
  const stillHasMateForPlayer =
    evalAfter.mate !== undefined &&
    evalAfter.mate !== 0 &&
    (color === "w" ? evalAfter.mate > 0 : evalAfter.mate < 0);
  const walkedIntoMate =
    evalAfter.mate !== undefined &&
    evalAfter.mate !== 0 &&
    (color === "w" ? evalAfter.mate < 0 : evalAfter.mate > 0);

  // Full Lichess ECO opening book check (blocks dubious lines / opening blunders)
  if (ply <= ECO_BOOK_MAX_PLY && options?.fenAfter && winLoss < 5.0 && !walkedIntoMate) {
    if (isEcoBookPosition(options.fenAfter)) {
      return { classification: "book", accuracy: 100 };
    }
  }

  // Brilliant Move (!!): Top-quality true piece sacrifice when not already completely winning
  if (
    options?.fenBefore &&
    options?.fenAfter &&
    (isEngineBest || winLoss <= 1.0) &&
    playerWcBefore < 88 &&
    playerWcAfter >= 50 &&
    isMaterialSacrifice(options.fenBefore, options.fenAfter, color)
  ) {
    return { classification: "brilliant", accuracy: 100 };
  }

  // Great Move (!): Engine #1 move where 2nd-best move drops >= 10% win chance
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

  // Lichess MateAdvice: MateDelayed -> never penalize
  if (hadMateForPlayer && stillHasMateForPlayer) {
    return {
      classification: isEngineBest ? "best" : "excellent",
      accuracy: isEngineBest ? 100 : Math.max(95, accuracy),
    };
  }

  // Lichess MateAdvice: MateCreated
  if (!hadMateAgainstPlayer && walkedIntoMate) {
    if (evalBefore.cp !== undefined && prevPovCp < -999) {
      return { classification: "inaccuracy", accuracy };
    }
    if (evalBefore.cp !== undefined && prevPovCp < -700) {
      return { classification: "mistake", accuracy };
    }
    return { classification: "blunder", accuracy };
  }

  // Lichess MateAdvice: MateLost
  if (hadMateForPlayer && !stillHasMateForPlayer) {
    if (evalAfter.cp !== undefined && nextPovCp > 999) {
      return { classification: "inaccuracy", accuracy };
    }
    if (evalAfter.cp !== undefined && nextPovCp > 700) {
      return { classification: "mistake", accuracy };
    }
    if (playerWcAfter >= 50) {
      return { classification: "miss", accuracy };
    }
    return { classification: "blunder", accuracy };
  }

  // Positive classifications (< 5% win-chance loss)
  if (isEngineBest || (winLoss <= 0.5 && cpLoss <= 20)) {
    return { classification: "best", accuracy: isEngineBest ? 100 : accuracy };
  }
  if (winLoss <= 2.0) {
    return { classification: "excellent", accuracy };
  }
  if (winLoss < 5.0) {
    return { classification: "good", accuracy };
  }

  // Lichess Advice.scala CpAdvice thresholds: 5% Inaccuracy, 10% Mistake, 15% Blunder
  if (winLoss < 10.0) {
    return { classification: "inaccuracy", accuracy };
  }
  if (winLoss < 15.0) {
    return { classification: "mistake", accuracy };
  }
  if (playerWcBefore >= 72 && playerWcAfter >= 50) {
    return { classification: "miss", accuracy };
  }
  return { classification: "blunder", accuracy };
}
