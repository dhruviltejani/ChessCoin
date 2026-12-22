import { Redis } from "ioredis";
import crypto from "crypto";
import type { PvPGameMode, TimeClass } from "../schemas/pvpSchema.js";

export interface LiveGameState {
  gameId: string;
  mode: PvPGameMode;
  whiteUserId: string;
  blackUserId: string;
  whiteName: string;
  blackName: string;
  whiteRating: number;
  blackRating: number;
  rated: boolean;
  timeControl: string;
  timeClass: TimeClass;
  baseTimeMs: number;
  incrementMs: number;
  initialFen: string;
  fen: string;
  tcn: string;
  moveTimestampsMs: number[];
  whiteClockMs: number;
  blackClockMs: number;
  turn: "w" | "b";
  lastMoveEpochMs: number;
  sequenceNo: number;
  drawOfferBy: "w" | "b" | null;
  status: "active" | "completed";
  startedAtIso: string;
  processedEventIds: string[];
}

export interface MatchTicket {
  ticketId: string;
  mode: PvPGameMode;
  userId: string;
  displayName: string;
  handle: string;
  rating: number;
  timeControl: string;
  timeClass: TimeClass;
  baseTimeMs: number;
  incrementMs: number;
  rated: boolean;
  enqueuedAtMs: number;
}

export interface LiveStateStore {
  readonly mode: "redis" | "memory";
  getLiveGame(gameId: string): Promise<LiveGameState | null>;
  saveLiveGame(state: LiveGameState, ttlSeconds?: number): Promise<void>;
  deleteLiveGame(gameId: string): Promise<void>;
  withGameLock<T>(gameId: string, fn: () => Promise<T>): Promise<T>;
  setDeadline(gameId: string, deadlineEpochMs: number): Promise<void>;
  removeDeadline(gameId: string): Promise<void>;
  getExpiredGameIds(nowEpochMs: number): Promise<string[]>;
  getUserActiveGameId(userId: string): Promise<string | null>;
  setUserActiveGameId(userId: string, gameId: string, ttlSeconds?: number): Promise<void>;
  clearUserActiveGameId(userId: string): Promise<void>;
  enqueueMatchTicket(ticket: MatchTicket): Promise<void>;
  getMatchTicket(userId: string): Promise<MatchTicket | null>;
  findAndClaimOpponent(ticket: MatchTicket): Promise<MatchTicket | null>;
  cancelMatchTicket(userId: string): Promise<void>;
  close(): Promise<void>;
}

const DEFAULT_GAME_TTL_SECONDS = 60 * 60 * 6; // 6 hours
const MATCH_TICKET_TTL_MS = 1000 * 60 * 10; // 10 minutes

function isEloCompatible(ticketA: MatchTicket, ticketB: MatchTicket, nowMs: number): boolean {
  const maxWaitSec = Math.max(
    (nowMs - ticketA.enqueuedAtMs) / 1000,
    (nowMs - ticketB.enqueuedAtMs) / 1000
  );
  // League Rating (LR) has larger initial placement swings (+/-90 per game),
  // so allow +/-250 LR initially; standard PvP ELO starts at +/-150 Elo.
  if (ticketA.mode === "league" || ticketB.mode === "league") {
    if (maxWaitSec >= 8) return true;
    const tolerance = 250 + maxWaitSec * 50;
    return Math.abs(ticketA.rating - ticketB.rating) <= tolerance;
  }

  // Start at +/- 150 Elo, expand 25 Elo/sec, open to any rating after 12 seconds
  if (maxWaitSec >= 12) return true;
  const tolerance = 150 + maxWaitSec * 25;
  return Math.abs(ticketA.rating - ticketB.rating) <= tolerance;
}

class InMemoryLiveStateStore implements LiveStateStore {
  readonly mode = "memory" as const;
  private games = new Map<string, LiveGameState>();
  private locks = new Map<string, Promise<unknown>>();
  private deadlines = new Map<string, number>();
  private userActiveGame = new Map<string, string>();
  private ticketsByUser = new Map<string, MatchTicket>();
  private lastPruneMs = 0;

  private pruneStaleEntries(nowMs: number): void {
    if (nowMs - this.lastPruneMs < 60_000) return;
    this.lastPruneMs = nowMs;

    const maxGameAgeMs = DEFAULT_GAME_TTL_SECONDS * 1000;
    for (const [gameId, game] of this.games.entries()) {
      if (nowMs - game.lastMoveEpochMs > maxGameAgeMs) {
        this.games.delete(gameId);
        this.deadlines.delete(gameId);
        if (this.userActiveGame.get(game.whiteUserId) === gameId) {
          this.userActiveGame.delete(game.whiteUserId);
        }
        if (this.userActiveGame.get(game.blackUserId) === gameId) {
          this.userActiveGame.delete(game.blackUserId);
        }
      }
    }

    for (const [uid, ticket] of this.ticketsByUser.entries()) {
      if (nowMs - ticket.enqueuedAtMs > MATCH_TICKET_TTL_MS) {
        this.ticketsByUser.delete(uid);
      }
    }
  }

  async getLiveGame(gameId: string): Promise<LiveGameState | null> {
    const g = this.games.get(gameId);
    return g ? structuredClone(g) : null;
  }

  async saveLiveGame(state: LiveGameState): Promise<void> {
    this.games.set(state.gameId, structuredClone(state));
  }

  async deleteLiveGame(gameId: string): Promise<void> {
    this.games.delete(gameId);
    this.deadlines.delete(gameId);
  }

  async withGameLock<T>(gameId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(gameId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => current, () => current);
    this.locks.set(gameId, tail);

    await prev.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(gameId) === tail) {
        this.locks.delete(gameId);
      }
    }
  }

  async setDeadline(gameId: string, deadlineEpochMs: number): Promise<void> {
    this.deadlines.set(gameId, deadlineEpochMs);
  }

  async removeDeadline(gameId: string): Promise<void> {
    this.deadlines.delete(gameId);
  }

  async getExpiredGameIds(nowEpochMs: number): Promise<string[]> {
    this.pruneStaleEntries(nowEpochMs);
    const expired: string[] = [];
    for (const [gameId, deadline] of this.deadlines.entries()) {
      if (deadline <= nowEpochMs) {
        expired.push(gameId);
      }
    }
    return expired;
  }

  async getUserActiveGameId(userId: string): Promise<string | null> {
    return this.userActiveGame.get(userId) ?? null;
  }

  async setUserActiveGameId(userId: string, gameId: string): Promise<void> {
    this.userActiveGame.set(userId, gameId);
  }

  async clearUserActiveGameId(userId: string): Promise<void> {
    this.userActiveGame.delete(userId);
  }

  async enqueueMatchTicket(ticket: MatchTicket): Promise<void> {
    this.ticketsByUser.set(ticket.userId, ticket);
  }

  async getMatchTicket(userId: string): Promise<MatchTicket | null> {
    const ticket = this.ticketsByUser.get(userId);
    if (!ticket) return null;
    if (Date.now() - ticket.enqueuedAtMs > MATCH_TICKET_TTL_MS) {
      this.ticketsByUser.delete(userId);
      return null;
    }
    return structuredClone(ticket);
  }

  async findAndClaimOpponent(ticket: MatchTicket): Promise<MatchTicket | null> {
    const now = Date.now();
    let bestOpponent: MatchTicket | null = null;
    let bestDiff = Infinity;

    for (const [uid, candidate] of this.ticketsByUser.entries()) {
      if (now - candidate.enqueuedAtMs > MATCH_TICKET_TTL_MS) {
        this.ticketsByUser.delete(uid);
        continue;
      }
      if (uid === ticket.userId) continue;
      if (
        (candidate.mode ?? "pvp") !== (ticket.mode ?? "pvp") ||
        candidate.timeControl !== ticket.timeControl ||
        candidate.rated !== ticket.rated
      ) {
        continue;
      }
      if (!isEloCompatible(ticket, candidate, now)) {
        continue;
      }
      const diff = Math.abs(ticket.rating - candidate.rating);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestOpponent = candidate;
      }
    }

    if (bestOpponent) {
      this.ticketsByUser.delete(bestOpponent.userId);
      this.ticketsByUser.delete(ticket.userId);
      return bestOpponent;
    }

    return null;
  }

  async cancelMatchTicket(userId: string): Promise<void> {
    this.ticketsByUser.delete(userId);
  }

  async close(): Promise<void> {
    this.games.clear();
    this.deadlines.clear();
    this.userActiveGame.clear();
    this.ticketsByUser.clear();
  }
}

class RedisLiveStateStore implements LiveStateStore {
  readonly mode = "redis" as const;
  private redis: Redis;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
    });
    this.redis.on("error", (err: Error) => {
      console.error("[redis] Error:", err.message);
    });
  }

  private gameKey(gameId: string) {
    return `live:game:${gameId}`;
  }

  private lockKey(gameId: string) {
    return `lock:game:${gameId}`;
  }

  private activeUserKey(userId: string) {
    return `user:active_game:${userId}`;
  }

  private queueKey(mode: PvPGameMode, timeControl: string, rated: boolean) {
    return `match_queue:${mode}:${timeControl}:${rated ? "rated" : "casual"}`;
  }

  private userTicketKey(userId: string) {
    return `match_ticket:${userId}`;
  }

  private readonly deadlinesKey = "live:deadlines";

  async getLiveGame(gameId: string): Promise<LiveGameState | null> {
    const raw = await this.redis.get(this.gameKey(gameId));
    if (!raw) return null;
    return JSON.parse(raw) as LiveGameState;
  }

  async saveLiveGame(
    state: LiveGameState,
    ttlSeconds = DEFAULT_GAME_TTL_SECONDS
  ): Promise<void> {
    await this.redis.set(this.gameKey(state.gameId), JSON.stringify(state), "EX", ttlSeconds);
  }

  async deleteLiveGame(gameId: string): Promise<void> {
    await this.redis.del(this.gameKey(gameId));
    await this.redis.zrem(this.deadlinesKey, gameId);
  }

  async withGameLock<T>(gameId: string, fn: () => Promise<T>): Promise<T> {
    const key = this.lockKey(gameId);
    const token = crypto.randomUUID();
    const maxAttempts = 40;

    let acquired = false;
    for (let i = 0; i < maxAttempts; i++) {
      const ok = await this.redis.set(key, token, "PX", 4000, "NX");
      if (ok === "OK") {
        acquired = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }

    if (!acquired) {
      throw new Error(`Could not acquire lock for game ${gameId}`);
    }

    try {
      return await fn();
    } finally {
      const releaseLua =
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
      await this.redis.eval(releaseLua, 1, key, token);
    }
  }

  async setDeadline(gameId: string, deadlineEpochMs: number): Promise<void> {
    await this.redis.zadd(this.deadlinesKey, String(deadlineEpochMs), gameId);
  }

  async removeDeadline(gameId: string): Promise<void> {
    await this.redis.zrem(this.deadlinesKey, gameId);
  }

  async getExpiredGameIds(nowEpochMs: number): Promise<string[]> {
    return this.redis.zrangebyscore(this.deadlinesKey, "-inf", String(nowEpochMs));
  }

  async getUserActiveGameId(userId: string): Promise<string | null> {
    return this.redis.get(this.activeUserKey(userId));
  }

  async setUserActiveGameId(
    userId: string,
    gameId: string,
    ttlSeconds = DEFAULT_GAME_TTL_SECONDS
  ): Promise<void> {
    await this.redis.set(this.activeUserKey(userId), gameId, "EX", ttlSeconds);
  }

  async clearUserActiveGameId(userId: string): Promise<void> {
    await this.redis.del(this.activeUserKey(userId));
  }

  async enqueueMatchTicket(ticket: MatchTicket): Promise<void> {
    await this.cancelMatchTicket(ticket.userId);
    const qKey = this.queueKey(ticket.mode ?? "pvp", ticket.timeControl, ticket.rated);
    await this.redis.set(this.userTicketKey(ticket.userId), JSON.stringify(ticket), "EX", 600);
    await this.redis.zadd(qKey, String(ticket.rating), ticket.userId);
  }

  async getMatchTicket(userId: string): Promise<MatchTicket | null> {
    const raw = await this.redis.get(this.userTicketKey(userId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as MatchTicket;
    } catch {
      return null;
    }
  }

  async findAndClaimOpponent(ticket: MatchTicket): Promise<MatchTicket | null> {
    const qKey = this.queueKey(ticket.mode ?? "pvp", ticket.timeControl, ticket.rated);
    const candidateIds = await this.redis.zrange(qKey, 0, 50);
    const now = Date.now();

    for (const candidateId of candidateIds) {
      if (candidateId === ticket.userId) continue;
      const raw = await this.redis.get(this.userTicketKey(candidateId));
      if (!raw) {
        await this.redis.zrem(qKey, candidateId);
        continue;
      }

      const candidate = JSON.parse(raw) as MatchTicket;
      if (!isEloCompatible(ticket, candidate, now)) continue;

      // Atomically claim opponent by removing from queue
      const removed = await this.redis.zrem(qKey, candidateId);
      if (removed === 1) {
        await this.redis.del(this.userTicketKey(candidateId));
        await this.cancelMatchTicket(ticket.userId);
        return candidate;
      }
    }

    return null;
  }

  async cancelMatchTicket(userId: string): Promise<void> {
    const raw = await this.redis.get(this.userTicketKey(userId));
    if (raw) {
      const existing = JSON.parse(raw) as MatchTicket;
      await this.redis.zrem(
        this.queueKey(existing.mode ?? "pvp", existing.timeControl, existing.rated),
        userId
      );
      await this.redis.del(this.userTicketKey(userId));
    }
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}

function createLiveStateStore(): LiveStateStore {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (redisUrl) {
    console.log("[liveStore] Using Redis store for live PvP games & matchmaking.");
    return new RedisLiveStateStore(redisUrl);
  }

  console.log(
    "[liveStore] REDIS_URL not set; using in-memory live store (set REDIS_URL for Redis clustering)."
  );
  return new InMemoryLiveStateStore();
}

export const liveStateStore: LiveStateStore = createLiveStateStore();
