import type http from "http";
import crypto from "crypto";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { z } from "zod";
import { verifyAuthToken } from "../services/tokenService.js";
import {
  markConversationRead,
  MessagesServiceError,
  sendDirectMessage,
} from "../services/messagesService.js";
import {
  drawResponseSchema,
  gameActionSchema,
  joinQueueSchema,
  makeMoveEventSchema,
  pingClockSchema,
  reconnectSchema,
} from "../schemas/pvpSchema.js";
import {
  checkAndFinalizeTimeout,
  getActiveUserGameSnapshot,
  getPvpGameSnapshot,
  getUserMatchTicket,
  joinMatchmaking,
  leaveMatchmaking,
  offerPvpDraw,
  processPvpMove,
  PvpServiceError,
  resignPvpGame,
  respondPvpDraw,
  type PvpGameSnapshot,
} from "../services/pvpService.js";
import { liveStateStore } from "../services/liveStateStore.js";
import { realtimePubSub, type RealtimeBroadcastMessage } from "./pubsub.js";
import { subscribeTournamentUpdates } from "./tournamentEvents.js";
import {
  presenceStore,
  type GamePlayerRole,
  type GamePresenceSnapshot,
} from "./presence.js";

interface AuthedSocket extends Socket {
  data: {
    userId: string;
    handle: string;
    email: string;
    deviceId: string;
    connectedAtMs: number;
  };
}

type AckCallback = (response: Record<string, unknown>) => void;

class SocketRateLimiter {
  private buckets = new Map<string, number[]>();
  private lastPruneMs = 0;

  allow(bucketKey: string, maxEvents: number, windowMs: number): boolean {
    const now = Date.now();
    if (now - this.lastPruneMs > 60_000 && this.buckets.size > 500) {
      this.lastPruneMs = now;
      for (const [key, timestamps] of this.buckets.entries()) {
        if (timestamps.length === 0 || now - timestamps[timestamps.length - 1] > 60_000) {
          this.buckets.delete(key);
        }
      }
    }

    const existing = this.buckets.get(bucketKey);
    if (!existing) {
      this.buckets.set(bucketKey, [now]);
      return true;
    }

    const cutoff = now - windowMs;
    const pruned = existing.filter((ts) => ts > cutoff);
    if (pruned.length >= maxEvents) {
      this.buckets.set(bucketKey, pruned);
      return false;
    }

    pruned.push(now);
    this.buckets.set(bucketKey, pruned);
    return true;
  }

  clearPrefix(prefix: string): void {
    for (const key of this.buckets.keys()) {
      if (key.startsWith(prefix)) {
        this.buckets.delete(key);
      }
    }
  }

  clearAll(): void {
    this.buckets.clear();
  }
}

const MATCHMAKING_DISCONNECT_GRACE_MS = 2500;
const CLOCK_SWEEP_INTERVAL_MS = 500;

const socketSendDirectMessageSchema = z.object({
  conversationId: z.string().uuid(),
  body: z.string().trim().min(1).max(2000),
  kind: z.enum(["text", "challenge"]).optional(),
  metadata: z.record(z.unknown()).optional(),
  clientTempId: z.string().max(100).optional(),
});

const socketMarkConversationReadSchema = z.object({
  conversationId: z.string().uuid(),
});

const socketDmTypingSchema = z.object({
  conversationId: z.string().uuid(),
  recipientUserId: z.string().uuid(),
  isTyping: z.boolean(),
});

let ioInstance: SocketIOServer | null = null;
let deadlineTimer: ReturnType<typeof setInterval> | null = null;
let unsubscribePubSub: (() => void) | null = null;
let unsubscribeTournamentEvents: (() => void) | null = null;
const pendingQueueCleanupTimers = new Map<string, ReturnType<typeof setTimeout>>();
const rateLimiter = new SocketRateLimiter();

function extractPayloadAndAck<T = unknown>(
  arg1: unknown,
  arg2?: unknown
): { payload: T; ack?: AckCallback } {
  if (typeof arg1 === "function") {
    return { payload: undefined as T, ack: arg1 as AckCallback };
  }
  return {
    payload: arg1 as T,
    ack: typeof arg2 === "function" ? (arg2 as AckCallback) : undefined,
  };
}

function sendAck(ack: AckCallback | undefined, body: Record<string, unknown>): void {
  if (!ack) return;
  try {
    ack(body);
  } catch {
    // Ignore ack delivery failures on disconnected sockets
  }
}

function sanitizeDeviceId(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return fallback;
  return trimmed;
}

function resolvePlayerRole(snapshot: PvpGameSnapshot, userId: string): GamePlayerRole {
  if (snapshot.white.userId === userId) return "white";
  if (snapshot.black.userId === userId) return "black";
  return "spectator";
}

function clearPendingQueueCleanup(userId: string): void {
  const existing = pendingQueueCleanupTimers.get(userId);
  if (existing) {
    clearTimeout(existing);
    pendingQueueCleanupTimers.delete(userId);
  }
}

function deliverPubSubMessage(io: SocketIOServer, msg: RealtimeBroadcastMessage): void {
  if (msg.targetType === "global") {
    io.emit(msg.event, msg.payload);
    io.of("/tournaments").emit(msg.event, msg.payload);
    return;
  }

  if (
    msg.excludeSocketId &&
    msg.originInstanceId === realtimePubSub.instanceId
  ) {
    io.to(msg.targetId).except(msg.excludeSocketId).emit(msg.event, msg.payload);
    return;
  }

  io.to(msg.targetId).emit(msg.event, msg.payload);
}

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

export async function broadcastToRoom(
  room: string,
  event: string,
  payload: unknown,
  excludeSocketId?: string
): Promise<void> {
  await realtimePubSub.publish({
    targetType: "room",
    targetId: room,
    event,
    payload,
    ...(excludeSocketId ? { excludeSocketId } : {}),
  });
}

export async function broadcastToUser(
  userId: string,
  event: string,
  payload: unknown,
  excludeSocketId?: string
): Promise<void> {
  await realtimePubSub.publish({
    targetType: "user",
    targetId: `user:${userId}`,
    event,
    payload,
    ...(excludeSocketId ? { excludeSocketId } : {}),
  });
}

export async function broadcastGameSnapshot(
  gameId: string,
  snapshot: PvpGameSnapshot
): Promise<void> {
  await broadcastToRoom(`game:${gameId}`, "game_snapshot", snapshot);
}

export async function broadcastGameFinished(
  gameId: string,
  snapshot: PvpGameSnapshot
): Promise<void> {
  await broadcastToRoom(`game:${gameId}`, "game_finished", snapshot);

  const clearedPayload = { gameId, serverNowEpochMs: Date.now() };
  const userNotifies: Promise<void>[] = [];
  if (snapshot.white.userId) {
    userNotifies.push(
      broadcastToUser(snapshot.white.userId, "active_game_cleared", clearedPayload)
    );
  }
  if (snapshot.black.userId) {
    userNotifies.push(
      broadcastToUser(snapshot.black.userId, "active_game_cleared", clearedPayload)
    );
  }
  await Promise.all(userNotifies);
}

export async function broadcastMatchFound(game: PvpGameSnapshot): Promise<void> {
  const deliveries: Promise<void>[] = [];
  if (game.white.userId) {
    deliveries.push(broadcastToUser(game.white.userId, "match_found", game));
  }
  if (game.black.userId) {
    deliveries.push(broadcastToUser(game.black.userId, "match_found", game));
  }
  await Promise.all(deliveries);
}

async function emitPresenceToRoom(
  gameId: string,
  presence: GamePresenceSnapshot
): Promise<void> {
  await broadcastToRoom(`game:${gameId}`, "game_presence", presence);
}

export function initSocketServer(
  httpServer: http.Server,
  corsOriginCheck: (
    origin: string | undefined,
    callback: (err: Error | null, allow?: boolean) => void
  ) => void
): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: corsOriginCheck,
      credentials: true,
    },
    transports: ["websocket", "polling"],
    pingInterval: 10_000,
    pingTimeout: 10_000,
    maxHttpBufferSize: 16 * 1024,
  });

  // Subscribe to cross-instance Pub/Sub channel before accepting connections
  void realtimePubSub
    .subscribe((msg) => {
      deliverPubSubMessage(io, msg);
    })
    .then((unsub) => {
      unsubscribePubSub = unsub;
    })
    .catch((err) => {
      console.error("[pubsub] Subscription setup failed:", err);
    });

  // Dedicated lightweight namespace for real-time tournament schedule/count updates
  const tournamentsNamespace = io.of("/tournaments");
  tournamentsNamespace.on("connection", (socket) => {
    socket.on("error", () => undefined);
  });

  if (unsubscribeTournamentEvents) {
    unsubscribeTournamentEvents();
  }
  unsubscribeTournamentEvents = subscribeTournamentUpdates((event) => {
    void realtimePubSub.publish({
      targetType: "global",
      targetId: "global",
      event: "tournaments_updated",
      payload: event,
    });
  });

  // Require valid JWT on WebSocket handshake
  io.use((socket, next) => {
    const authToken =
      typeof socket.handshake.auth?.token === "string"
        ? socket.handshake.auth.token
        : typeof socket.handshake.headers.authorization === "string"
          ? socket.handshake.headers.authorization.replace(/^Bearer\s+/i, "")
          : "";

    if (!authToken.trim()) {
      return next(new Error("Authentication token required"));
    }

    try {
      const verified = verifyAuthToken(authToken.trim());
      socket.data.userId = verified.userId;
      socket.data.handle = verified.handle;
      socket.data.email = verified.email;
      socket.data.deviceId = sanitizeDeviceId(socket.handshake.auth?.deviceId, socket.id);
      socket.data.connectedAtMs = Date.now();
      return next();
    } catch {
      return next(new Error("Invalid or expired authentication token"));
    }
  });

  io.on("connection", (rawSocket) => {
    const socket = rawSocket as AuthedSocket;
    const { userId, deviceId } = socket.data;

    clearPendingQueueCleanup(userId);
    void socket.join(`user:${userId}`);

    void presenceStore
      .registerConnection({
        socketId: socket.id,
        userId,
        deviceId,
        instanceId: realtimePubSub.instanceId,
      })
      .catch((err) => {
        console.error("[presence] Failed to register connection:", err);
      });

    // Multi-device bootstrap sync: inform newly connected device of active game or queue ticket
    void (async () => {
      try {
        const [activeGame, activeTicket] = await Promise.all([
          getActiveUserGameSnapshot(userId),
          getUserMatchTicket(userId),
        ]);
        if (!socket.connected) return;

        if (activeGame) {
          socket.emit("active_game", activeGame);
        } else if (activeTicket) {
          socket.emit("queue_joined", {
            ticketId: activeTicket.ticketId,
            mode: activeTicket.mode,
            timeControl: activeTicket.timeControl,
            timeClass: activeTicket.timeClass,
            rated: activeTicket.rated,
          });
        }
      } catch (err) {
        console.error("[socket] Bootstrap sync failed:", err);
      }
    })();

    socket.on("join_queue", async (arg1: unknown, arg2?: unknown) => {
      const { payload, ack } = extractPayloadAndAck(arg1, arg2);
      if (!rateLimiter.allow(`${socket.id}:action`, 15, 2000)) {
        const msg = "Rate limit exceeded; please slow down";
        socket.emit("error", { message: msg });
        sendAck(ack, { ok: false, error: msg });
        return;
      }

      const parsed = joinQueueSchema.safeParse(payload ?? {});
      if (!parsed.success) {
        const msg = "Invalid matchmaking parameters";
        socket.emit("error", { message: msg });
        sendAck(ack, { ok: false, error: msg });
        return;
      }

      clearPendingQueueCleanup(userId);
      void presenceStore.touchConnection(socket.id);

      try {
        const result = await joinMatchmaking(userId, parsed.data);
        if (result.status === "queued") {
          const queuePayload = {
            ticketId: result.ticket.ticketId,
            mode: result.ticket.mode,
            timeControl: result.ticket.timeControl,
            timeClass: result.ticket.timeClass,
            rated: result.ticket.rated,
          };
          await broadcastToUser(userId, "queue_joined", queuePayload);
          sendAck(ack, { ok: true, status: "queued", ticket: queuePayload });
          return;
        }

        if (result.status === "already_in_game") {
          socket.emit("match_found", result.game);
          sendAck(ack, { ok: true, status: "already_in_game", game: result.game });
          return;
        }

        // Matched: notify all connected devices of both players across all nodes
        await broadcastMatchFound(result.game);
        sendAck(ack, { ok: true, status: "matched", game: result.game });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to join matchmaking queue";
        socket.emit("error", { message: msg });
        sendAck(ack, { ok: false, error: msg });
      }
    });

    socket.on("leave_queue", async (arg1?: unknown, arg2?: unknown) => {
      const { ack } = extractPayloadAndAck(arg1, arg2);
      clearPendingQueueCleanup(userId);
      await leaveMatchmaking(userId);
      await broadcastToUser(userId, "queue_left", { success: true });
      sendAck(ack, { ok: true });
    });

    const handleJoinOrReconnect =
      (isReconnectEvent: boolean) => async (arg1: unknown, arg2?: unknown) => {
        const { payload, ack } = extractPayloadAndAck(arg1, arg2);
        if (!rateLimiter.allow(`${socket.id}:join`, 15, 3000)) {
          const msg = "Too many room join attempts; please wait";
          socket.emit("error", { message: msg });
          sendAck(ack, { ok: false, error: msg });
          return;
        }

        const parsed = reconnectSchema.safeParse(payload);
        if (!parsed.success) {
          const msg = "Invalid gameId";
          socket.emit("error", { message: msg });
          sendAck(ack, { ok: false, error: msg });
          return;
        }

        try {
          const snapshot = await getPvpGameSnapshot(parsed.data.gameId);
          const room = `game:${snapshot.gameId}`;
          await socket.join(room);

          const role = resolvePlayerRole(snapshot, userId);
          const { presence, isPlayerReconnect, changed } = await presenceStore.joinGameRoom({
            socketId: socket.id,
            userId,
            gameId: snapshot.gameId,
            role,
          });

          socket.emit("game_snapshot", snapshot);
          socket.emit("game_presence", presence);

          if (changed) {
            await broadcastToRoom(room, "game_presence", presence, socket.id);
          }

          if (
            (isReconnectEvent || isPlayerReconnect) &&
            (role === "white" || role === "black") &&
            snapshot.status === "active"
          ) {
            await broadcastToRoom(
              room,
              "opponent_reconnected",
              {
                gameId: snapshot.gameId,
                role,
                serverNowEpochMs: Date.now(),
                presence,
              },
              socket.id
            );
          }

          sendAck(ack, {
            ok: true,
            snapshot,
            presence,
            role,
            syncedFromSequence: parsed.data.lastSequence ?? null,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to join game room";
          socket.emit("error", { message: msg });
          sendAck(ack, { ok: false, error: msg });
        }
      };

    socket.on("join_game", handleJoinOrReconnect(false));
    socket.on("reconnect_game", handleJoinOrReconnect(true));

    socket.on("leave_game", async (arg1: unknown, arg2?: unknown) => {
      const { payload, ack } = extractPayloadAndAck(arg1, arg2);
      const parsed = gameActionSchema.safeParse(payload);
      if (!parsed.success) {
        sendAck(ack, { ok: false, error: "Invalid gameId" });
        return;
      }

      const room = `game:${parsed.data.gameId}`;
      await socket.leave(room);

      const left = await presenceStore.leaveGameRoom({
        socketId: socket.id,
        gameId: parsed.data.gameId,
      });
      if (left) {
        await emitPresenceToRoom(parsed.data.gameId, left.presence);
        if (left.playerWentOffline && (left.role === "white" || left.role === "black")) {
          await broadcastToRoom(room, "opponent_disconnected", {
            gameId: parsed.data.gameId,
            role: left.role,
            serverNowEpochMs: Date.now(),
            presence: left.presence,
          });
        }
      }

      sendAck(ack, { ok: true });
    });

    socket.on("make_move", async (arg1: unknown, arg2?: unknown) => {
      const { payload, ack } = extractPayloadAndAck(arg1, arg2);
      if (!rateLimiter.allow(`${socket.id}:move`, 20, 2000)) {
        const reason = "Move rate limit exceeded";
        socket.emit("move_rejected", { reason });
        sendAck(ack, { ok: false, reason });
        return;
      }

      const parsed = makeMoveEventSchema.safeParse(payload);
      if (!parsed.success) {
        const reason = "Malformed move payload";
        socket.emit("move_rejected", { reason });
        sendAck(ack, { ok: false, reason });
        return;
      }

      void presenceStore.touchConnection(socket.id);

      try {
        const result = await processPvpMove(userId, parsed.data);
        if (!result.accepted) {
          socket.emit("move_rejected", {
            reason: result.reason,
            snapshot: result.snapshot,
          });
          sendAck(ack, {
            ok: false,
            reason: result.reason,
            snapshot: result.snapshot,
          });
          if (result.snapshot?.status === "completed") {
            await broadcastGameFinished(parsed.data.gameId, result.snapshot);
          }
          return;
        }

        if (result.duplicate) {
          socket.emit("game_snapshot", result.snapshot);
          sendAck(ack, {
            ok: true,
            duplicate: true,
            finished: result.snapshot.status === "completed",
            snapshot: result.snapshot,
          });
          return;
        }

        const eventEnvelope = {
          ...result.snapshot,
          eventId: crypto.randomUUID(),
        };
        await broadcastToRoom(`game:${parsed.data.gameId}`, "move_accepted", eventEnvelope);

        sendAck(ack, {
          ok: true,
          duplicate: false,
          finished: result.finished,
          snapshot: result.snapshot,
        });

        if (result.finished) {
          await broadcastGameFinished(parsed.data.gameId, result.snapshot);
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : "Move processing failed";
        socket.emit("move_rejected", { reason });
        sendAck(ack, { ok: false, reason });
      }
    });

    socket.on("offer_draw", async (arg1: unknown, arg2?: unknown) => {
      const { payload, ack } = extractPayloadAndAck(arg1, arg2);
      if (!rateLimiter.allow(`${socket.id}:action`, 15, 2000)) {
        sendAck(ack, { ok: false, error: "Rate limit exceeded" });
        return;
      }
      const parsed = gameActionSchema.safeParse(payload);
      if (!parsed.success) {
        sendAck(ack, { ok: false, error: "Invalid gameId" });
        return;
      }

      void presenceStore.touchConnection(socket.id);

      try {
        const snapshot = await offerPvpDraw(userId, parsed.data.gameId);
        await broadcastToRoom(`game:${parsed.data.gameId}`, "draw_offer", snapshot);
        sendAck(ack, { ok: true, snapshot });
      } catch (err) {
        const msg = err instanceof PvpServiceError ? err.message : "Failed to offer draw";
        socket.emit("error", { message: msg });
        sendAck(ack, { ok: false, error: msg });
      }
    });

    socket.on("respond_draw", async (arg1: unknown, arg2?: unknown) => {
      const { payload, ack } = extractPayloadAndAck(arg1, arg2);
      if (!rateLimiter.allow(`${socket.id}:action`, 15, 2000)) {
        sendAck(ack, { ok: false, error: "Rate limit exceeded" });
        return;
      }
      const parsed = drawResponseSchema.safeParse(payload);
      if (!parsed.success) {
        sendAck(ack, { ok: false, error: "Invalid draw response payload" });
        return;
      }

      void presenceStore.touchConnection(socket.id);

      try {
        const res = await respondPvpDraw(userId, parsed.data.gameId, parsed.data.accept);
        await broadcastGameSnapshot(parsed.data.gameId, res.snapshot);
        sendAck(ack, { ok: true, finished: res.finished, snapshot: res.snapshot });
        if (res.finished) {
          await broadcastGameFinished(parsed.data.gameId, res.snapshot);
        }
      } catch (err) {
        const msg = err instanceof PvpServiceError ? err.message : "Failed to respond to draw";
        socket.emit("error", { message: msg });
        sendAck(ack, { ok: false, error: msg });
      }
    });

    socket.on("resign", async (arg1: unknown, arg2?: unknown) => {
      const { payload, ack } = extractPayloadAndAck(arg1, arg2);
      if (!rateLimiter.allow(`${socket.id}:action`, 15, 2000)) {
        sendAck(ack, { ok: false, error: "Rate limit exceeded" });
        return;
      }
      const parsed = gameActionSchema.safeParse(payload);
      if (!parsed.success) {
        sendAck(ack, { ok: false, error: "Invalid gameId" });
        return;
      }

      void presenceStore.touchConnection(socket.id);

      try {
        const snapshot = await resignPvpGame(userId, parsed.data.gameId);
        await broadcastGameFinished(parsed.data.gameId, snapshot);
        sendAck(ack, { ok: true, snapshot });
      } catch (err) {
        const msg = err instanceof PvpServiceError ? err.message : "Failed to resign game";
        socket.emit("error", { message: msg });
        sendAck(ack, { ok: false, error: msg });
      }
    });

    socket.on("ping_clock", (arg1?: unknown, arg2?: unknown) => {
      const { payload, ack } = extractPayloadAndAck(arg1, arg2);
      if (!rateLimiter.allow(`${socket.id}:ping`, 20, 5000)) {
        return;
      }

      const parsed = pingClockSchema.safeParse(payload);
      const clientSentMs = parsed.success ? parsed.data?.clientSentMs : undefined;
      const response = {
        serverNowEpochMs: Date.now(),
        ...(clientSentMs !== undefined ? { clientSentMs } : {}),
      };

      void presenceStore.touchConnection(socket.id);
      socket.emit("pong_clock", response);
      sendAck(ack, response);
    });

    socket.on("send_direct_message", async (arg1: unknown, arg2?: unknown) => {
      const { payload, ack } = extractPayloadAndAck(arg1, arg2);
      if (!rateLimiter.allow(`${socket.id}:dm_send`, 30, 5000)) {
        sendAck(ack, { ok: false, error: "Sending too fast; please slow down." });
        return;
      }

      const parsed = socketSendDirectMessageSchema.safeParse(payload);
      if (!parsed.success) {
        sendAck(ack, {
          ok: false,
          error: parsed.error.errors[0]?.message || "Invalid message payload.",
        });
        return;
      }

      void presenceStore.touchConnection(socket.id);

      try {
        const message = await sendDirectMessage(
          userId,
          parsed.data.conversationId,
          {
            body: parsed.data.body,
            kind: parsed.data.kind,
            metadata: parsed.data.metadata,
          },
          { excludeSocketId: socket.id }
        );
        sendAck(ack, {
          ok: true,
          message,
          clientTempId: parsed.data.clientTempId ?? null,
        });
      } catch (err) {
        const msg =
          err instanceof MessagesServiceError
            ? err.message
            : "Failed to send message.";
        sendAck(ack, { ok: false, error: msg });
      }
    });

    socket.on("mark_conversation_read", async (arg1: unknown, arg2?: unknown) => {
      const { payload, ack } = extractPayloadAndAck(arg1, arg2);
      const parsed = socketMarkConversationReadSchema.safeParse(payload);
      if (!parsed.success) {
        sendAck(ack, { ok: false, error: "Invalid conversationId." });
        return;
      }
      try {
        await markConversationRead(userId, parsed.data.conversationId, {
          excludeSocketId: socket.id,
        });
        sendAck(ack, { ok: true });
      } catch (err) {
        const msg =
          err instanceof MessagesServiceError
            ? err.message
            : "Failed to mark conversation read.";
        sendAck(ack, { ok: false, error: msg });
      }
    });

    socket.on("dm_typing", (arg1: unknown) => {
      if (!rateLimiter.allow(`${socket.id}:dm_typing`, 20, 5000)) return;
      const { payload } = extractPayloadAndAck(arg1);
      const parsed = socketDmTypingSchema.safeParse(payload);
      if (!parsed.success) return;
      void broadcastToUser(parsed.data.recipientUserId, "dm_typing", {
        conversationId: parsed.data.conversationId,
        senderUserId: userId,
        isTyping: parsed.data.isTyping,
      });
    });

    socket.on("disconnect", () => {
      rateLimiter.clearPrefix(`${socket.id}:`);

      void (async () => {
        try {
          const unregistered = await presenceStore.unregisterConnection(socket.id);
          if (!unregistered) return;

          for (const left of unregistered.leftGames) {
            await emitPresenceToRoom(left.gameId, left.presence);
            if (left.playerWentOffline && (left.role === "white" || left.role === "black")) {
              await broadcastToRoom(`game:${left.gameId}`, "opponent_disconnected", {
                gameId: left.gameId,
                role: left.role,
                serverNowEpochMs: Date.now(),
                presence: left.presence,
              });
            }
          }

          // Multi-device safety: only cancel matchmaking when the user's LAST device disconnects,
          // after a brief grace window so transient network switches or refreshes don't drop queue.
          if (unregistered.remainingUserSockets === 0) {
            clearPendingQueueCleanup(userId);
            const timer = setTimeout(() => {
              pendingQueueCleanupTimers.delete(userId);
              void (async () => {
                const summary = await presenceStore.getUserPresence(userId);
                if (summary.status === "offline") {
                  await leaveMatchmaking(userId);
                }
              })();
            }, MATCHMAKING_DISCONNECT_GRACE_MS);
            pendingQueueCleanupTimers.set(userId, timer);
          }
        } catch (err) {
          console.error("[socket] Disconnect cleanup error:", err);
        }
      })();
    });
  });

  // Authoritative server clock timeout sweep (every 500ms)
  if (deadlineTimer) clearInterval(deadlineTimer);
  let sweepInProgress = false;
  deadlineTimer = setInterval(() => {
    if (sweepInProgress) return;
    sweepInProgress = true;
    void (async () => {
      try {
        const expiredIds = await liveStateStore.getExpiredGameIds(Date.now());
        for (const gameId of expiredIds) {
          const finishedSnapshot = await checkAndFinalizeTimeout(gameId);
          if (finishedSnapshot) {
            await broadcastGameFinished(gameId, finishedSnapshot);
          }
        }
      } catch (err) {
        console.error("[clock-sweep] Error checking timeouts:", err);
      } finally {
        sweepInProgress = false;
      }
    })();
  }, CLOCK_SWEEP_INTERVAL_MS);

  ioInstance = io;
  return io;
}

export async function stopSocketServer(): Promise<void> {
  if (deadlineTimer) {
    clearInterval(deadlineTimer);
    deadlineTimer = null;
  }

  for (const timer of pendingQueueCleanupTimers.values()) {
    clearTimeout(timer);
  }
  pendingQueueCleanupTimers.clear();
  rateLimiter.clearAll();

  if (unsubscribePubSub) {
    unsubscribePubSub();
    unsubscribePubSub = null;
  }

  if (unsubscribeTournamentEvents) {
    unsubscribeTournamentEvents();
    unsubscribeTournamentEvents = null;
  }

  if (ioInstance) {
    await ioInstance.close();
    ioInstance = null;
  }
}

export async function shutdownRealtimeStores(): Promise<void> {
  await Promise.allSettled([presenceStore.close(), realtimePubSub.close()]);
}
