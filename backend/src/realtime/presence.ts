import { Redis } from "ioredis";

export type UserPresenceStatus = "online" | "in_game" | "offline";
export type GamePlayerRole = "white" | "black" | "spectator";

export interface SocketConnectionInput {
  socketId: string;
  userId: string;
  deviceId?: string;
  instanceId: string;
}

export interface GamePresenceSnapshot {
  gameId: string;
  whiteOnline: boolean;
  blackOnline: boolean;
  whiteDeviceCount: number;
  blackDeviceCount: number;
  spectatorCount: number;
  updatedAtMs: number;
}

export interface UserPresenceSummary {
  userId: string;
  status: UserPresenceStatus;
  activeDevices: number;
  activeGameId: string | null;
}

export interface JoinGamePresenceResult {
  presence: GamePresenceSnapshot;
  isPlayerReconnect: boolean;
  changed: boolean;
}

export interface LeaveGamePresenceResult {
  gameId: string;
  role: GamePlayerRole;
  presence: GamePresenceSnapshot;
  playerWentOffline: boolean;
}

export interface UnregisterConnectionResult {
  userId: string;
  remainingUserSockets: number;
  leftGames: LeaveGamePresenceResult[];
}

export interface PresenceStore {
  readonly mode: "redis" | "memory";
  registerConnection(input: SocketConnectionInput): Promise<{
    activeDevices: number;
    isFirstConnection: boolean;
  }>;
  touchConnection(socketId: string): Promise<void>;
  unregisterConnection(socketId: string): Promise<UnregisterConnectionResult | null>;
  joinGameRoom(input: {
    socketId: string;
    userId: string;
    gameId: string;
    role: GamePlayerRole;
  }): Promise<JoinGamePresenceResult>;
  leaveGameRoom(input: {
    socketId: string;
    gameId: string;
  }): Promise<LeaveGamePresenceResult | null>;
  getGamePresence(gameId: string): Promise<GamePresenceSnapshot>;
  getUserPresence(userId: string): Promise<UserPresenceSummary>;
  close(): Promise<void>;
}

interface UserSocketRecord {
  socketId: string;
  userId: string;
  deviceId: string;
  instanceId: string;
  activeGameId: string | null;
  connectedAtMs: number;
  lastSeenMs: number;
}

interface GameSocketRecord {
  socketId: string;
  userId: string;
  role: GamePlayerRole;
  lastSeenMs: number;
}

interface LocalSocketMeta {
  userId: string;
  deviceId: string;
  instanceId: string;
  connectedAtMs: number;
  gameRoles: Map<string, GamePlayerRole>;
}

const STALE_ENTRY_MS = 120_000;
const REDIS_USER_TTL_SEC = 180;
const REDIS_GAME_TTL_SEC = 6 * 60 * 60;

function computeGamePresence(
  gameId: string,
  entries: Iterable<GameSocketRecord>,
  nowMs = Date.now()
): GamePresenceSnapshot {
  let whiteDeviceCount = 0;
  let blackDeviceCount = 0;
  const spectatorUsers = new Set<string>();

  for (const entry of entries) {
    if (nowMs - entry.lastSeenMs > STALE_ENTRY_MS) continue;
    if (entry.role === "white") {
      whiteDeviceCount += 1;
    } else if (entry.role === "black") {
      blackDeviceCount += 1;
    } else {
      spectatorUsers.add(entry.userId);
    }
  }

  return {
    gameId,
    whiteOnline: whiteDeviceCount > 0,
    blackOnline: blackDeviceCount > 0,
    whiteDeviceCount,
    blackDeviceCount,
    spectatorCount: spectatorUsers.size,
    updatedAtMs: nowMs,
  };
}

function summarizeUserPresence(
  userId: string,
  entries: Iterable<UserSocketRecord>,
  nowMs = Date.now()
): UserPresenceSummary {
  const uniqueDevices = new Set<string>();
  let activeSockets = 0;
  let activeGameId: string | null = null;

  for (const entry of entries) {
    if (nowMs - entry.lastSeenMs > STALE_ENTRY_MS) continue;
    activeSockets += 1;
    uniqueDevices.add(entry.deviceId || entry.socketId);
    if (!activeGameId && entry.activeGameId) {
      activeGameId = entry.activeGameId;
    }
  }

  const status: UserPresenceStatus =
    activeSockets === 0 ? "offline" : activeGameId ? "in_game" : "online";

  return {
    userId,
    status,
    activeDevices: uniqueDevices.size,
    activeGameId,
  };
}

export class InMemoryPresenceStore implements PresenceStore {
  readonly mode = "memory" as const;
  private localSockets = new Map<string, LocalSocketMeta>();
  private userSockets = new Map<string, Map<string, UserSocketRecord>>();
  private gameSockets = new Map<string, Map<string, GameSocketRecord>>();
  private disconnectedRoles = new Map<string, { roles: Set<"white" | "black">; updatedAtMs: number }>();
  private lastPruneMs = 0;

  private pruneStaleEntries(nowMs = Date.now()): void {
    if (nowMs - this.lastPruneMs < 60_000) return;
    this.lastPruneMs = nowMs;

    for (const [uid, socketsMap] of this.userSockets.entries()) {
      for (const [sid, rec] of socketsMap.entries()) {
        if (nowMs - rec.lastSeenMs > STALE_ENTRY_MS) {
          socketsMap.delete(sid);
          this.localSockets.delete(sid);
        }
      }
      if (socketsMap.size === 0) {
        this.userSockets.delete(uid);
      }
    }

    for (const [gid, roomMap] of this.gameSockets.entries()) {
      for (const [sid, rec] of roomMap.entries()) {
        if (nowMs - rec.lastSeenMs > STALE_ENTRY_MS) {
          roomMap.delete(sid);
        }
      }
      if (roomMap.size === 0) {
        this.gameSockets.delete(gid);
      }
    }

    for (const [gid, entry] of this.disconnectedRoles.entries()) {
      if (nowMs - entry.updatedAtMs > REDIS_GAME_TTL_SEC * 1000) {
        this.disconnectedRoles.delete(gid);
      }
    }
  }

  async registerConnection(input: SocketConnectionInput) {
    const nowMs = Date.now();
    this.pruneStaleEntries(nowMs);
    const deviceId = input.deviceId?.trim() || input.socketId;
    const meta: LocalSocketMeta = {
      userId: input.userId,
      deviceId,
      instanceId: input.instanceId,
      connectedAtMs: nowMs,
      gameRoles: new Map(),
    };
    this.localSockets.set(input.socketId, meta);

    let socketsMap = this.userSockets.get(input.userId);
    if (!socketsMap) {
      socketsMap = new Map();
      this.userSockets.set(input.userId, socketsMap);
    }
    const wasEmpty = socketsMap.size === 0;
    socketsMap.set(input.socketId, {
      socketId: input.socketId,
      userId: input.userId,
      deviceId,
      instanceId: input.instanceId,
      activeGameId: null,
      connectedAtMs: nowMs,
      lastSeenMs: nowMs,
    });

    const summary = summarizeUserPresence(input.userId, socketsMap.values(), nowMs);
    return {
      activeDevices: summary.activeDevices,
      isFirstConnection: wasEmpty,
    };
  }

  async touchConnection(socketId: string): Promise<void> {
    const meta = this.localSockets.get(socketId);
    if (!meta) return;
    const nowMs = Date.now();

    const userRecord = this.userSockets.get(meta.userId)?.get(socketId);
    if (userRecord) {
      userRecord.lastSeenMs = nowMs;
    }

    for (const gameId of meta.gameRoles.keys()) {
      const gameRecord = this.gameSockets.get(gameId)?.get(socketId);
      if (gameRecord) {
        gameRecord.lastSeenMs = nowMs;
      }
    }
  }

  async joinGameRoom(input: {
    socketId: string;
    userId: string;
    gameId: string;
    role: GamePlayerRole;
  }): Promise<JoinGamePresenceResult> {
    const nowMs = Date.now();
    const meta = this.localSockets.get(input.socketId);
    const previousRole = meta?.gameRoles.get(input.gameId);

    let roomMap = this.gameSockets.get(input.gameId);
    if (!roomMap) {
      roomMap = new Map();
      this.gameSockets.set(input.gameId, roomMap);
    }

    const beforePresence = computeGamePresence(input.gameId, roomMap.values(), nowMs);
    const wasOfflineBeforeJoin =
      input.role === "white"
        ? !beforePresence.whiteOnline
        : input.role === "black"
          ? !beforePresence.blackOnline
          : false;

    roomMap.set(input.socketId, {
      socketId: input.socketId,
      userId: input.userId,
      role: input.role,
      lastSeenMs: nowMs,
    });

    if (meta) {
      meta.gameRoles.set(input.gameId, input.role);
    }

    const userRecord = this.userSockets.get(input.userId)?.get(input.socketId);
    if (userRecord && (input.role === "white" || input.role === "black")) {
      userRecord.activeGameId = input.gameId;
      userRecord.lastSeenMs = nowMs;
    }

    let isPlayerReconnect = false;
    if (input.role === "white" || input.role === "black") {
      const disconnectedEntry = this.disconnectedRoles.get(input.gameId);
      if (wasOfflineBeforeJoin && disconnectedEntry?.roles.has(input.role)) {
        isPlayerReconnect = true;
        disconnectedEntry.roles.delete(input.role);
        if (disconnectedEntry.roles.size === 0) {
          this.disconnectedRoles.delete(input.gameId);
        }
      }
    }

    const presence = computeGamePresence(input.gameId, roomMap.values(), nowMs);
    const changed =
      previousRole !== input.role ||
      beforePresence.whiteOnline !== presence.whiteOnline ||
      beforePresence.blackOnline !== presence.blackOnline ||
      beforePresence.spectatorCount !== presence.spectatorCount;

    return { presence, isPlayerReconnect, changed };
  }

  async leaveGameRoom(input: {
    socketId: string;
    gameId: string;
  }): Promise<LeaveGamePresenceResult | null> {
    const meta = this.localSockets.get(input.socketId);
    const roomMap = this.gameSockets.get(input.gameId);
    if (!roomMap) return null;

    const existing = roomMap.get(input.socketId);
    if (!existing) return null;

    roomMap.delete(input.socketId);
    meta?.gameRoles.delete(input.gameId);

    if (meta) {
      const userRecord = this.userSockets.get(meta.userId)?.get(input.socketId);
      if (userRecord && userRecord.activeGameId === input.gameId) {
        userRecord.activeGameId = null;
      }
    }

    const presence = computeGamePresence(input.gameId, roomMap.values());
    if (roomMap.size === 0) {
      this.gameSockets.delete(input.gameId);
    }

    let playerWentOffline = false;
    const nowMs = Date.now();
    if (existing.role === "white" && !presence.whiteOnline) {
      playerWentOffline = true;
      let entry = this.disconnectedRoles.get(input.gameId);
      if (!entry) {
        entry = { roles: new Set(), updatedAtMs: nowMs };
        this.disconnectedRoles.set(input.gameId, entry);
      }
      entry.roles.add("white");
      entry.updatedAtMs = nowMs;
    } else if (existing.role === "black" && !presence.blackOnline) {
      playerWentOffline = true;
      let entry = this.disconnectedRoles.get(input.gameId);
      if (!entry) {
        entry = { roles: new Set(), updatedAtMs: nowMs };
        this.disconnectedRoles.set(input.gameId, entry);
      }
      entry.roles.add("black");
      entry.updatedAtMs = nowMs;
    }

    return {
      gameId: input.gameId,
      role: existing.role,
      presence,
      playerWentOffline,
    };
  }

  async unregisterConnection(socketId: string): Promise<UnregisterConnectionResult | null> {
    const meta = this.localSockets.get(socketId);
    if (!meta) return null;

    const leftGames: LeaveGamePresenceResult[] = [];
    for (const gameId of [...meta.gameRoles.keys()]) {
      const left = await this.leaveGameRoom({ socketId, gameId });
      if (left) leftGames.push(left);
    }

    this.localSockets.delete(socketId);
    const socketsMap = this.userSockets.get(meta.userId);
    let remainingUserSockets = 0;
    if (socketsMap) {
      socketsMap.delete(socketId);
      remainingUserSockets = socketsMap.size;
      if (remainingUserSockets === 0) {
        this.userSockets.delete(meta.userId);
      }
    }

    return {
      userId: meta.userId,
      remainingUserSockets,
      leftGames,
    };
  }

  async getGamePresence(gameId: string): Promise<GamePresenceSnapshot> {
    const roomMap = this.gameSockets.get(gameId);
    if (!roomMap) {
      return computeGamePresence(gameId, []);
    }
    return computeGamePresence(gameId, roomMap.values());
  }

  async getUserPresence(userId: string): Promise<UserPresenceSummary> {
    const socketsMap = this.userSockets.get(userId);
    if (!socketsMap) {
      return summarizeUserPresence(userId, []);
    }
    return summarizeUserPresence(userId, socketsMap.values());
  }

  async close(): Promise<void> {
    this.localSockets.clear();
    this.userSockets.clear();
    this.gameSockets.clear();
    this.disconnectedRoles.clear();
  }
}

class RedisPresenceStore implements PresenceStore {
  readonly mode = "redis" as const;
  private redis: Redis;
  private localSockets = new Map<string, LocalSocketMeta>();

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
    });
    this.redis.on("error", (err: Error) => {
      console.error("[presence] Redis error:", err.message);
    });
  }

  private userKey(userId: string) {
    return `presence:user:${userId}`;
  }

  private gameKey(gameId: string) {
    return `presence:game:${gameId}`;
  }

  private disconnectedKey(gameId: string) {
    return `presence:game_disconnected:${gameId}`;
  }

  private async readUserEntries(userId: string): Promise<UserSocketRecord[]> {
    const rawMap = await this.redis.hgetall(this.userKey(userId));
    const nowMs = Date.now();
    const valid: UserSocketRecord[] = [];
    const staleIds: string[] = [];

    for (const [socketId, raw] of Object.entries(rawMap)) {
      try {
        const parsed = JSON.parse(raw) as UserSocketRecord;
        if (nowMs - parsed.lastSeenMs > STALE_ENTRY_MS) {
          staleIds.push(socketId);
        } else {
          valid.push(parsed);
        }
      } catch {
        staleIds.push(socketId);
      }
    }

    if (staleIds.length > 0) {
      void this.redis.hdel(this.userKey(userId), ...staleIds).catch(() => undefined);
    }
    return valid;
  }

  private async readGameEntries(gameId: string): Promise<GameSocketRecord[]> {
    const rawMap = await this.redis.hgetall(this.gameKey(gameId));
    const nowMs = Date.now();
    const valid: GameSocketRecord[] = [];
    const staleIds: string[] = [];

    for (const [socketId, raw] of Object.entries(rawMap)) {
      try {
        const parsed = JSON.parse(raw) as GameSocketRecord;
        if (nowMs - parsed.lastSeenMs > STALE_ENTRY_MS) {
          staleIds.push(socketId);
        } else {
          valid.push(parsed);
        }
      } catch {
        staleIds.push(socketId);
      }
    }

    if (staleIds.length > 0) {
      void this.redis.hdel(this.gameKey(gameId), ...staleIds).catch(() => undefined);
    }
    return valid;
  }

  async registerConnection(input: SocketConnectionInput) {
    const nowMs = Date.now();
    const deviceId = input.deviceId?.trim() || input.socketId;
    this.localSockets.set(input.socketId, {
      userId: input.userId,
      deviceId,
      instanceId: input.instanceId,
      connectedAtMs: nowMs,
      gameRoles: new Map(),
    });

    const existing = await this.readUserEntries(input.userId);
    const record: UserSocketRecord = {
      socketId: input.socketId,
      userId: input.userId,
      deviceId,
      instanceId: input.instanceId,
      activeGameId: null,
      connectedAtMs: nowMs,
      lastSeenMs: nowMs,
    };

    await this.redis.hset(this.userKey(input.userId), input.socketId, JSON.stringify(record));
    await this.redis.expire(this.userKey(input.userId), REDIS_USER_TTL_SEC);

    const summary = summarizeUserPresence(input.userId, [...existing, record], nowMs);
    return {
      activeDevices: summary.activeDevices,
      isFirstConnection: existing.length === 0,
    };
  }

  async touchConnection(socketId: string): Promise<void> {
    const meta = this.localSockets.get(socketId);
    if (!meta) return;
    const nowMs = Date.now();

    const rawUser = await this.redis.hget(this.userKey(meta.userId), socketId);
    if (rawUser) {
      try {
        const parsed = JSON.parse(rawUser) as UserSocketRecord;
        parsed.lastSeenMs = nowMs;
        await this.redis.hset(this.userKey(meta.userId), socketId, JSON.stringify(parsed));
        await this.redis.expire(this.userKey(meta.userId), REDIS_USER_TTL_SEC);
      } catch {
        // Ignore malformed entry
      }
    }

    for (const [gameId, role] of meta.gameRoles.entries()) {
      const gameRecord: GameSocketRecord = {
        socketId,
        userId: meta.userId,
        role,
        lastSeenMs: nowMs,
      };
      await this.redis.hset(this.gameKey(gameId), socketId, JSON.stringify(gameRecord));
      await this.redis.expire(this.gameKey(gameId), REDIS_GAME_TTL_SEC);
    }
  }

  async joinGameRoom(input: {
    socketId: string;
    userId: string;
    gameId: string;
    role: GamePlayerRole;
  }): Promise<JoinGamePresenceResult> {
    const nowMs = Date.now();
    const meta = this.localSockets.get(input.socketId);
    const previousRole = meta?.gameRoles.get(input.gameId);

    const beforeEntries = await this.readGameEntries(input.gameId);
    const beforePresence = computeGamePresence(input.gameId, beforeEntries, nowMs);
    const wasOfflineBeforeJoin =
      input.role === "white"
        ? !beforePresence.whiteOnline
        : input.role === "black"
          ? !beforePresence.blackOnline
          : false;

    const record: GameSocketRecord = {
      socketId: input.socketId,
      userId: input.userId,
      role: input.role,
      lastSeenMs: nowMs,
    };

    await this.redis.hset(this.gameKey(input.gameId), input.socketId, JSON.stringify(record));
    await this.redis.expire(this.gameKey(input.gameId), REDIS_GAME_TTL_SEC);

    if (meta) {
      meta.gameRoles.set(input.gameId, input.role);
    }

    if (input.role === "white" || input.role === "black") {
      const rawUser = await this.redis.hget(this.userKey(input.userId), input.socketId);
      if (rawUser) {
        try {
          const parsed = JSON.parse(rawUser) as UserSocketRecord;
          parsed.activeGameId = input.gameId;
          parsed.lastSeenMs = nowMs;
          await this.redis.hset(this.userKey(input.userId), input.socketId, JSON.stringify(parsed));
          await this.redis.expire(this.userKey(input.userId), REDIS_USER_TTL_SEC);
        } catch {
          // Ignore malformed entry
        }
      }
    }

    let isPlayerReconnect = false;
    if (input.role === "white" || input.role === "black") {
      if (wasOfflineBeforeJoin) {
        const removed = await this.redis.srem(this.disconnectedKey(input.gameId), input.role);
        if (removed > 0) {
          isPlayerReconnect = true;
        }
      }
    }

    const afterEntries = await this.readGameEntries(input.gameId);
    const presence = computeGamePresence(input.gameId, afterEntries, nowMs);
    const changed =
      previousRole !== input.role ||
      beforePresence.whiteOnline !== presence.whiteOnline ||
      beforePresence.blackOnline !== presence.blackOnline ||
      beforePresence.spectatorCount !== presence.spectatorCount;

    return { presence, isPlayerReconnect, changed };
  }

  async leaveGameRoom(input: {
    socketId: string;
    gameId: string;
  }): Promise<LeaveGamePresenceResult | null> {
    const meta = this.localSockets.get(input.socketId);
    const raw = await this.redis.hget(this.gameKey(input.gameId), input.socketId);
    if (!raw) {
      meta?.gameRoles.delete(input.gameId);
      return null;
    }

    let existing: GameSocketRecord;
    try {
      existing = JSON.parse(raw) as GameSocketRecord;
    } catch {
      await this.redis.hdel(this.gameKey(input.gameId), input.socketId);
      meta?.gameRoles.delete(input.gameId);
      return null;
    }
    await this.redis.hdel(this.gameKey(input.gameId), input.socketId);
    meta?.gameRoles.delete(input.gameId);

    if (meta) {
      const rawUser = await this.redis.hget(this.userKey(meta.userId), input.socketId);
      if (rawUser) {
        try {
          const parsed = JSON.parse(rawUser) as UserSocketRecord;
          if (parsed.activeGameId === input.gameId) {
            parsed.activeGameId = null;
            await this.redis.hset(this.userKey(meta.userId), input.socketId, JSON.stringify(parsed));
          }
        } catch {
          // Ignore malformed entry
        }
      }
    }

    const entries = await this.readGameEntries(input.gameId);
    const presence = computeGamePresence(input.gameId, entries);

    let playerWentOffline = false;
    if (existing.role === "white" && !presence.whiteOnline) {
      playerWentOffline = true;
      await this.redis.sadd(this.disconnectedKey(input.gameId), "white");
      await this.redis.expire(this.disconnectedKey(input.gameId), REDIS_GAME_TTL_SEC);
    } else if (existing.role === "black" && !presence.blackOnline) {
      playerWentOffline = true;
      await this.redis.sadd(this.disconnectedKey(input.gameId), "black");
      await this.redis.expire(this.disconnectedKey(input.gameId), REDIS_GAME_TTL_SEC);
    }

    return {
      gameId: input.gameId,
      role: existing.role,
      presence,
      playerWentOffline,
    };
  }

  async unregisterConnection(socketId: string): Promise<UnregisterConnectionResult | null> {
    const meta = this.localSockets.get(socketId);
    if (!meta) return null;

    const leftGames: LeaveGamePresenceResult[] = [];
    for (const gameId of [...meta.gameRoles.keys()]) {
      const left = await this.leaveGameRoom({ socketId, gameId });
      if (left) leftGames.push(left);
    }

    this.localSockets.delete(socketId);
    await this.redis.hdel(this.userKey(meta.userId), socketId);
    const remaining = await this.readUserEntries(meta.userId);

    return {
      userId: meta.userId,
      remainingUserSockets: remaining.length,
      leftGames,
    };
  }

  async getGamePresence(gameId: string): Promise<GamePresenceSnapshot> {
    const entries = await this.readGameEntries(gameId);
    return computeGamePresence(gameId, entries);
  }

  async getUserPresence(userId: string): Promise<UserPresenceSummary> {
    const entries = await this.readUserEntries(userId);
    return summarizeUserPresence(userId, entries);
  }

  async close(): Promise<void> {
    // Clean up sockets registered by this instance on graceful shutdown
    for (const socketId of [...this.localSockets.keys()]) {
      await this.unregisterConnection(socketId).catch(() => undefined);
    }
    this.localSockets.clear();
    await this.redis.quit();
  }
}

export function createPresenceStore(redisUrl = process.env.REDIS_URL?.trim()): PresenceStore {
  if (redisUrl) {
    console.log("[presence] Using Redis store for multi-device WebSocket presence.");
    return new RedisPresenceStore(redisUrl);
  }
  console.log("[presence] REDIS_URL not set; using in-memory presence store.");
  return new InMemoryPresenceStore();
}

export const presenceStore: PresenceStore = createPresenceStore();
