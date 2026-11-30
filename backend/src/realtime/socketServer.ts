import type http from "http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { verifyAuthToken } from "../services/tokenService.js";
import {
  drawResponseSchema,
  gameActionSchema,
  joinQueueSchema,
  makeMoveEventSchema,
  reconnectSchema,
} from "../schemas/pvpSchema.js";
import {
  checkAndFinalizeTimeout,
  getPvpGameSnapshot,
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

interface AuthedSocket extends Socket {
  data: {
    userId: string;
    handle: string;
    email: string;
  };
}

let ioInstance: SocketIOServer | null = null;
let deadlineTimer: ReturnType<typeof setInterval> | null = null;

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

export function broadcastGameSnapshot(gameId: string, snapshot: PvpGameSnapshot): void {
  ioInstance?.to(`game:${gameId}`).emit("game_snapshot", snapshot);
}

export function broadcastGameFinished(gameId: string, snapshot: PvpGameSnapshot): void {
  ioInstance?.to(`game:${gameId}`).emit("game_finished", snapshot);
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
      return next();
    } catch {
      return next(new Error("Invalid or expired authentication token"));
    }
  });

  io.on("connection", (rawSocket) => {
    const socket = rawSocket as AuthedSocket;
    const { userId } = socket.data;

    // Personal room for matchmaking alerts
    void socket.join(`user:${userId}`);

    socket.on("join_queue", async (rawPayload: unknown) => {
      const parsed = joinQueueSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        socket.emit("error", { message: "Invalid matchmaking parameters" });
        return;
      }

      try {
        const result = await joinMatchmaking(userId, parsed.data);
        if (result.status === "queued") {
          socket.emit("queue_joined", {
            ticketId: result.ticket.ticketId,
            timeControl: result.ticket.timeControl,
            timeClass: result.ticket.timeClass,
            rated: result.ticket.rated,
          });
          return;
        }

        if (result.status === "already_in_game") {
          socket.emit("match_found", result.game);
          return;
        }

        // Matched: notify both players simultaneously
        if (result.game.white.userId) {
          io.to(`user:${result.game.white.userId}`).emit("match_found", result.game);
        }
        if (result.game.black.userId) {
          io.to(`user:${result.game.black.userId}`).emit("match_found", result.game);
        }
      } catch (err) {
        socket.emit("error", {
          message: err instanceof Error ? err.message : "Failed to join matchmaking queue",
        });
      }
    });

    socket.on("leave_queue", async () => {
      await leaveMatchmaking(userId);
      socket.emit("queue_left", { success: true });
    });

    const handleJoinOrReconnect = async (rawPayload: unknown) => {
      const parsed = reconnectSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit("error", { message: "Invalid gameId" });
        return;
      }

      try {
        const snapshot = await getPvpGameSnapshot(parsed.data.gameId);
        await socket.join(`game:${snapshot.gameId}`);
        socket.emit("game_snapshot", snapshot);
      } catch (err) {
        socket.emit("error", {
          message: err instanceof Error ? err.message : "Failed to join game room",
        });
      }
    };

    socket.on("join_game", handleJoinOrReconnect);
    socket.on("reconnect_game", handleJoinOrReconnect);

    socket.on("make_move", async (rawPayload: unknown) => {
      const parsed = makeMoveEventSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit("move_rejected", { reason: "Malformed move payload" });
        return;
      }

      try {
        const result = await processPvpMove(userId, parsed.data);
        if (!result.accepted) {
          socket.emit("move_rejected", {
            reason: result.reason,
            snapshot: result.snapshot,
          });
          if (result.snapshot?.status === "completed") {
            io.to(`game:${parsed.data.gameId}`).emit("game_finished", result.snapshot);
          }
          return;
        }

        if (result.duplicate) {
          socket.emit("game_snapshot", result.snapshot);
          return;
        }

        io.to(`game:${parsed.data.gameId}`).emit("move_accepted", result.snapshot);
        if (result.finished) {
          io.to(`game:${parsed.data.gameId}`).emit("game_finished", result.snapshot);
        }
      } catch (err) {
        socket.emit("move_rejected", {
          reason: err instanceof Error ? err.message : "Move processing failed",
        });
      }
    });

    socket.on("offer_draw", async (rawPayload: unknown) => {
      const parsed = gameActionSchema.safeParse(rawPayload);
      if (!parsed.success) return;

      try {
        const snapshot = await offerPvpDraw(userId, parsed.data.gameId);
        io.to(`game:${parsed.data.gameId}`).emit("draw_offer", snapshot);
      } catch (err) {
        socket.emit("error", {
          message: err instanceof PvpServiceError ? err.message : "Failed to offer draw",
        });
      }
    });

    socket.on("respond_draw", async (rawPayload: unknown) => {
      const parsed = drawResponseSchema.safeParse(rawPayload);
      if (!parsed.success) return;

      try {
        const res = await respondPvpDraw(userId, parsed.data.gameId, parsed.data.accept);
        io.to(`game:${parsed.data.gameId}`).emit("game_snapshot", res.snapshot);
        if (res.finished) {
          io.to(`game:${parsed.data.gameId}`).emit("game_finished", res.snapshot);
        }
      } catch (err) {
        socket.emit("error", {
          message: err instanceof PvpServiceError ? err.message : "Failed to respond to draw",
        });
      }
    });

    socket.on("resign", async (rawPayload: unknown) => {
      const parsed = gameActionSchema.safeParse(rawPayload);
      if (!parsed.success) return;

      try {
        const snapshot = await resignPvpGame(userId, parsed.data.gameId);
        io.to(`game:${parsed.data.gameId}`).emit("game_finished", snapshot);
      } catch (err) {
        socket.emit("error", {
          message: err instanceof PvpServiceError ? err.message : "Failed to resign game",
        });
      }
    });

    socket.on("ping_clock", () => {
      socket.emit("pong_clock", { serverNowEpochMs: Date.now() });
    });

    socket.on("disconnect", () => {
      void leaveMatchmaking(userId);
    });
  });

  // Authoritative server clock timeout sweep (every 500ms)
  if (deadlineTimer) clearInterval(deadlineTimer);
  deadlineTimer = setInterval(() => {
    void (async () => {
      try {
        const expiredIds = await liveStateStore.getExpiredGameIds(Date.now());
        for (const gameId of expiredIds) {
          const finishedSnapshot = await checkAndFinalizeTimeout(gameId);
          if (finishedSnapshot) {
            io.to(`game:${gameId}`).emit("game_finished", finishedSnapshot);
          } else {
            await liveStateStore.removeDeadline(gameId);
          }
        }
      } catch (err) {
        console.error("[clock-sweep] Error checking timeouts:", err);
      }
    })();
  }, 500);

  ioInstance = io;
  return io;
}

export async function stopSocketServer(): Promise<void> {
  if (deadlineTimer) {
    clearInterval(deadlineTimer);
    deadlineTimer = null;
  }
  if (ioInstance) {
    await ioInstance.close();
    ioInstance = null;
  }
}
