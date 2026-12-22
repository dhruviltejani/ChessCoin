import { spawn, type ChildProcessWithoutNullStreams } from "child_process";
import { createRequire } from "module";
import { Chess, DEFAULT_POSITION } from "chess.js";
import {
  calculateGameAccuracy,
  classifyMove,
  winningChances,
  type EvaluatedMove,
  type StockfishEvaluation,
} from "../utils/accuracyUtils.js";

const require = createRequire(import.meta.url);
const stockfishPkg = require("stockfish") as {
  findEngine: (flavor?: string) => string;
};

interface PvEntry {
  depth: number;
  nodes?: number;
  cp?: number;
  mate?: number;
  wdl?: [number, number, number];
  pv: string[];
  isBound: boolean;
}

interface SearchOutcome {
  evalWhite: StockfishEvaluation;
  depth: number;
}

const DEFAULT_ANALYSIS_NODES = Math.max(
  10_000,
  Number(process.env.STOCKFISH_ANALYSIS_NODES || 60_000)
);
const DEFAULT_THREADS = Math.min(4, Math.max(1, Number(process.env.STOCKFISH_THREADS || 1)));
const CHILD_MAX_OLD_SPACE_MB = Math.min(
  256,
  Math.max(32, Number(process.env.STOCKFISH_NODE_MAX_OLD_SPACE_MB || 64))
);
const SEARCH_TIMEOUT_MS = 12_000;
const MAX_PV_MOVES = 8;

const DISABLED_FLAG_VALUES = new Set(["false", "0", "no", "off", "none", "disabled"]);

export function isBackendStockfishEnabled(): boolean {
  const enabledEnv = process.env.STOCKFISH_ENABLED?.trim().toLowerCase();
  if (enabledEnv && DISABLED_FLAG_VALUES.has(enabledEnv)) {
    return false;
  }
  const flavorEnv = process.env.STOCKFISH_FLAVOR?.trim().toLowerCase();
  if (flavorEnv && DISABLED_FLAG_VALUES.has(flavorEnv)) {
    return false;
  }
  return true;
}

function resolveHashMb(flavor: string): number {
  const configured = Number(process.env.STOCKFISH_HASH_MB);
  if (Number.isFinite(configured) && configured > 0) {
    return Math.min(128, Math.max(4, Math.floor(configured)));
  }
  // Keep default Hash compact (16 MB) so Render Free Tier (512 MB) never hits OOM
  return flavor === "single" || flavor === "full" ? 32 : 16;
}

function isIrreversibleSan(san: string): boolean {
  if (san.startsWith("O-O")) return true;
  if (san.includes("x")) return true;
  return /^[a-h]/.test(san);
}

function parseInfoLine(line: string): { multipv: number; entry: PvEntry } | null {
  if (!line.startsWith("info ") || (!line.includes("score cp") && !line.includes("score mate"))) {
    return null;
  }

  const isBound = line.includes("upperbound") || line.includes("lowerbound");
  const depthMatch = line.match(/\bdepth (\d+)/);
  const nodesMatch = line.match(/\bnodes (\d+)/);
  const mpvMatch = line.match(/\bmultipv (\d+)/);
  const cpMatch = line.match(/\bscore cp (-?\d+)/);
  const mateMatch = line.match(/\bscore mate (-?\d+)/);
  const wdlMatch = line.match(/\bwdl (\d+) (\d+) (\d+)/);
  const pvIdx = line.indexOf(" pv ");

  const depth = depthMatch ? parseInt(depthMatch[1], 10) : 0;
  const nodes = nodesMatch ? parseInt(nodesMatch[1], 10) : undefined;
  const multipv = mpvMatch ? parseInt(mpvMatch[1], 10) : 1;
  const cp = cpMatch ? parseInt(cpMatch[1], 10) : undefined;
  const mate = mateMatch ? parseInt(mateMatch[1], 10) : undefined;

  // Match lichess-org/lila protocol.ts: skip ambiguous mate 0 UCI lines
  if (mate === 0) return null;

  // Ignore upperbound/lowerbound on primary PV (protocol.ts / fishnet)
  if (isBound && multipv === 1) return null;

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

  return {
    multipv,
    entry: { depth, nodes, cp, mate, wdl, pv, isBound },
  };
}

function scoreStrengthForSideToMove(entry: PvEntry): number {
  if (entry.mate !== undefined && entry.mate !== 0) {
    return entry.mate > 0 ? 2 - Math.min(10, Math.abs(entry.mate)) * 0.01 : -2 + Math.min(10, Math.abs(entry.mate)) * 0.01;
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

class BackendStockfishProcess {
  private child: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuffer = "";
  private lineListeners = new Set<(line: string) => void>();
  private currentMultiPv = 1;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  private getFlavorCandidates(): string[] {
    const preferred = process.env.STOCKFISH_FLAVOR?.trim().toLowerCase();
    // Default to lite-single (~126 MB RSS vs ~485 MB for full single-threaded NNUE)
    if (!preferred) {
      return ["lite-single"];
    }
    if (preferred === "lite-single" || preferred === "single-lite") {
      return ["lite-single"];
    }
    return [preferred, "lite-single"];
  }

  public async ensureReady(): Promise<void> {
    if (this.initialized && this.child && !this.child.killed) {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      const candidates = this.getFlavorCandidates();
      let lastError: unknown = null;

      for (const flavor of candidates) {
        try {
          await this.spawnFlavor(flavor);
          this.initialized = true;
          return;
        } catch (err) {
          lastError = err;
          this.kill();
        }
      }

      throw lastError instanceof Error
        ? lastError
        : new Error("Failed to initialize any Stockfish 19 flavor");
    })();

    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private async spawnFlavor(flavor: string): Promise<void> {
    const enginePath = stockfishPkg.findEngine(flavor);
    const child = spawn(
      process.execPath,
      [`--max-old-space-size=${CHILD_MAX_OLD_SPACE_MB}`, enginePath],
      {
        stdio: ["pipe", "pipe", "pipe"],
      }
    );
    this.child = child;
    this.stdoutBuffer = "";
    this.currentMultiPv = 1;

    child.stderr.on("data", () => undefined);
    child.stdout.on("data", (chunk: Buffer) => {
      this.stdoutBuffer += chunk.toString("utf-8");
      let newlineIdx = this.stdoutBuffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const line = this.stdoutBuffer.slice(0, newlineIdx).trim();
        this.stdoutBuffer = this.stdoutBuffer.slice(newlineIdx + 1);
        if (line) {
          for (const listener of [...this.lineListeners]) {
            listener(line);
          }
        }
        newlineIdx = this.stdoutBuffer.indexOf("\n");
      }
    });

    child.on("exit", () => {
      if (this.child === child) {
        this.initialized = false;
        this.child = null;
      }
    });

    const exitPromise = new Promise<never>((_, reject) => {
      child.once("error", (err) => reject(err));
      child.once("exit", (code) => {
        reject(new Error(`Stockfish (${flavor}) exited prematurely with code ${code}`));
      });
    });

    const readyPromise = this.waitForLine((line) => line === "readyok", 10_000);

    this.send("uci");
    const isMultiThread = flavor === "full" || flavor === "lite";
    if (isMultiThread && DEFAULT_THREADS > 1) {
      this.send(`setoption name Threads value ${DEFAULT_THREADS}`);
    }
    const hashMb = resolveHashMb(flavor);
    this.send(`setoption name Hash value ${hashMb}`);
    this.send("setoption name UCI_AnalyseMode value true");
    this.send("setoption name UCI_ShowWDL value true");
    this.send("setoption name Skill Level value 20");
    this.send("isready");

    await Promise.race([readyPromise, exitPromise]);
  }

  private send(cmd: string): void {
    if (this.child && !this.child.killed && this.child.stdin.writable) {
      this.child.stdin.write(`${cmd}\n`);
    }
  }

  private waitForLine(predicate: (line: string) => boolean, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.lineListeners.delete(handler);
        reject(new Error("Timed out waiting for Stockfish response"));
      }, timeoutMs);

      const handler = (line: string) => {
        if (predicate(line)) {
          clearTimeout(timer);
          this.lineListeners.delete(handler);
          resolve(line);
        }
      };

      this.lineListeners.add(handler);
    });
  }

  public async newGame(): Promise<void> {
    await this.ensureReady();
    this.send("ucinewgame");
    this.send("isready");
    await this.waitForLine((line) => line === "readyok", 5_000);
  }

  public async evaluatePosition(params: {
    positionCmd: string;
    isBlackTurn: boolean;
    nodes: number;
    multiPv: number;
  }): Promise<SearchOutcome> {
    await this.ensureReady();

    if (this.currentMultiPv !== params.multiPv) {
      this.send(`setoption name MultiPV value ${params.multiPv}`);
      this.currentMultiPv = params.multiPv;
    }

    return new Promise<SearchOutcome>((resolve) => {
      const pv1ByDepth = new Map<number, PvEntry>();
      const pv2ByDepth = new Map<number, PvEntry>();
      let fallbackBestMove: string | undefined;
      let settled = false;

      const activeChild = this.child;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.lineListeners.delete(onLine);
        activeChild?.off("exit", finish);

        const pv1Depths = [...pv1ByDepth.keys()].sort((a, b) => b - a);
        const bestDepth = pv1Depths[0] ?? 0;
        let pv1 = bestDepth > 0 ? pv1ByDepth.get(bestDepth) : undefined;
        let pv2 =
          bestDepth > 0
            ? (pv2ByDepth.get(bestDepth) ?? pv2ByDepth.get(bestDepth - 1))
            : undefined;

        // If pv1 and pv2 are at the exact same depth and pv2 scores higher, sort them (lila ceval)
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
          depth: pv1?.depth ?? (bestDepth || 1),
          nodes: pv1?.nodes,
          bestMove: pv1?.pv[0] ?? fallbackBestMove,
          ...(pv1?.pv && pv1.pv.length > 0 ? { pv: pv1.pv } : {}),
          ...(pv2 ? { secondBestCp: pv2.cp, secondBestMate: pv2.mate } : {}),
        };

        const evalWhite = normalizeEvalToWhite(merged, params.isBlackTurn);
        resolve({
          evalWhite,
          depth: evalWhite.depth ?? 1,
        });
      };

      const onLine = (line: string) => {
        const parsed = parseInfoLine(line);
        if (parsed) {
          const { multipv, entry } = parsed;
          if (multipv === 1) {
            pv1ByDepth.set(entry.depth, entry);
          } else if (multipv === 2) {
            const existing = pv2ByDepth.get(entry.depth);
            if (!existing || existing.isBound || !entry.isBound) {
              pv2ByDepth.set(entry.depth, entry);
            }
          }
          return;
        }

        if (line.startsWith("bestmove")) {
          const parts = line.split(/\s+/);
          if (parts[1] && parts[1] !== "(none)") {
            fallbackBestMove = parts[1];
          }
          finish();
        }
      };

      const timer = setTimeout(() => {
        this.send("stop");
        setTimeout(finish, 250);
      }, SEARCH_TIMEOUT_MS);

      this.lineListeners.add(onLine);
      activeChild?.once("exit", finish);
      this.send(params.positionCmd);
      this.send(`go nodes ${params.nodes}`);
    });
  }

  public kill(): void {
    this.initialized = false;
    this.lineListeners.clear();
    if (this.child && !this.child.killed) {
      try {
        this.send("quit");
      } catch {
        // Ignore pipe write errors on shutdown
      }
      this.child.kill("SIGKILL");
    }
    this.child = null;
  }
}

let sharedEngine: BackendStockfishProcess | null = null;
let jobQueue: Promise<void> = Promise.resolve();
let pendingJobCount = 0;

function getOrCreateEngine(): BackendStockfishProcess {
  if (!sharedEngine) {
    sharedEngine = new BackendStockfishProcess();
  }
  return sharedEngine;
}

export async function closeStockfishAnalyzer(): Promise<void> {
  if (sharedEngine) {
    sharedEngine.kill();
    sharedEngine = null;
  }
}

export interface DecodedReplayMove {
  from: string;
  to: string;
  promotion?: string;
}

export interface FullGameAnalysisResult {
  engineDepth: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  moveEvaluations: EvaluatedMove[];
}

/**
 * Analyze a completed game sequentially with Stockfish 19 NNUE + UCI_AnalyseMode + WDL,
 * tracking irreversible-move base FENs so threefold repetitions are detected without bloated move lists.
 */
export async function analyzeGameWithStockfish(params: {
  initialFen?: string;
  decodedMoves: DecodedReplayMove[];
  nodesPerPosition?: number;
}): Promise<FullGameAnalysisResult | null> {
  if (!isBackendStockfishEnabled()) return null;

  const { decodedMoves } = params;
  if (decodedMoves.length === 0) return null;

  const initialFen = params.initialFen?.trim() || DEFAULT_POSITION;
  const chess = new Chess(initialFen);

  const steps: Array<{
    moveNumber: number;
    ply: number;
    san: string;
    from: string;
    to: string;
    color: "w" | "b";
    uci: string;
    fenBefore: string;
    fenAfter: string;
    isCapture: boolean;
    isCheck: boolean;
    isCheckmate: boolean;
    isDrawAfter: boolean;
    turnAfter: "w" | "b";
    positionCmdAfter: string;
  }> = [];

  let irreversibleBaseFen = initialFen;
  let reversibleUcis: string[] = [];

  const initialPositionCmd =
    initialFen === DEFAULT_POSITION ? "position startpos" : `position fen ${initialFen}`;

  for (let i = 0; i < decodedMoves.length; i++) {
    const raw = decodedMoves[i];
    const fenBefore = chess.fen();
    const executed = chess.move({
      from: raw.from,
      to: raw.to,
      ...(raw.promotion ? { promotion: raw.promotion } : {}),
    });
    if (!executed) break;

    const uci = `${executed.from}${executed.to}${executed.promotion || ""}`;
    if (isIrreversibleSan(executed.san)) {
      irreversibleBaseFen = executed.after;
      reversibleUcis = [];
    } else {
      reversibleUcis.push(uci);
    }

    const baseCmd =
      irreversibleBaseFen === DEFAULT_POSITION
        ? "position startpos"
        : `position fen ${irreversibleBaseFen}`;
    const positionCmdAfter =
      reversibleUcis.length > 0 ? `${baseCmd} moves ${reversibleUcis.join(" ")}` : baseCmd;

    steps.push({
      moveNumber: Math.floor(i / 2) + 1,
      ply: i + 1,
      san: executed.san,
      from: executed.from,
      to: executed.to,
      color: executed.color,
      uci,
      fenBefore,
      fenAfter: executed.after,
      isCapture: Boolean(executed.captured),
      isCheck: chess.inCheck(),
      isCheckmate: chess.isCheckmate(),
      isDrawAfter: !chess.isCheckmate() && chess.isDraw(),
      turnAfter: chess.turn(),
      positionCmdAfter,
    });
  }

  if (steps.length === 0) return null;

  const adaptiveNodes =
    params.nodesPerPosition ??
    (steps.length > 120
      ? Math.min(40_000, DEFAULT_ANALYSIS_NODES)
      : steps.length > 80
        ? Math.min(50_000, DEFAULT_ANALYSIS_NODES)
        : DEFAULT_ANALYSIS_NODES);

  pendingJobCount += 1;

  const task = jobQueue.then(async (): Promise<FullGameAnalysisResult> => {
    const engine = getOrCreateEngine();
    await engine.newGame();

    const positionEvals: StockfishEvaluation[] = new Array(steps.length + 1);
    const reachedDepths: number[] = [];

    for (let idx = 0; idx <= steps.length; idx++) {
      if (idx > 0) {
        const prevStep = steps[idx - 1];
        if (prevStep.isCheckmate) {
          const whiteWon = prevStep.turnAfter === "b";
          positionEvals[idx] = {
            mate: 0,
            wdl: whiteWon ? [1000, 0, 0] : [0, 0, 1000],
            depth: 18,
          };
          continue;
        }
        if (prevStep.isDrawAfter) {
          positionEvals[idx] = {
            cp: 0,
            wdl: [0, 1000, 0],
            depth: 18,
          };
          continue;
        }
      }

      const fenAtIdx = idx === 0 ? steps[0].fenBefore : steps[idx - 1].fenAfter;
      const isBlackTurn = fenAtIdx.split(" ")[1] === "b";
      const positionCmd = idx === 0 ? initialPositionCmd : steps[idx - 1].positionCmdAfter;

      const multiPv = idx < steps.length ? 2 : 1;
      const { evalWhite, depth } = await engine.evaluatePosition({
        positionCmd,
        isBlackTurn,
        nodes: adaptiveNodes,
        multiPv,
      });

      positionEvals[idx] = evalWhite;
      reachedDepths.push(depth);
    }

    const moveEvaluations: EvaluatedMove[] = steps.map((step, idx) => {
      const evalBefore = positionEvals[idx];
      const evalAfter = positionEvals[idx + 1];

      const classified = classifyMove(
        step.ply,
        step.san,
        step.color,
        evalBefore,
        evalAfter,
        step.isCapture,
        step.isCheck,
        step.isCheckmate,
        {
          fenBefore: step.fenBefore,
          fenAfter: step.fenAfter,
          playedUci: step.uci,
        }
      );

      return {
        moveNumber: step.moveNumber,
        ply: step.ply,
        san: step.san,
        from: step.from,
        to: step.to,
        color: step.color,
        fen: step.fenAfter,
        evalBefore,
        evalAfter,
        classification: classified.classification,
        accuracy: classified.accuracy,
      };
    });

    const whiteAccuracy = calculateGameAccuracy(moveEvaluations, "w");
    const blackAccuracy = calculateGameAccuracy(moveEvaluations, "b");
    const avgDepth =
      reachedDepths.length > 0
        ? Math.round(reachedDepths.reduce((a, b) => a + b, 0) / reachedDepths.length)
        : 12;

    return {
      engineDepth: Math.max(1, Math.min(99, avgDepth)),
      whiteAccuracy,
      blackAccuracy,
      moveEvaluations,
    };
  });

  jobQueue = task.then(
    () => undefined,
    () => undefined
  );

  try {
    return await task;
  } finally {
    pendingJobCount = Math.max(0, pendingJobCount - 1);
    if (pendingJobCount === 0) {
      await closeStockfishAnalyzer();
    }
  }
}
