import { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import { createChallengeSchema, joinQueueSchema } from "../schemas/pvpSchema.js";
import {
  createChallengeGame,
  getActiveUserGameSnapshot,
  getAllPlayerRatings,
  getPvpGameSnapshot,
  joinChallengeGame,
  joinMatchmaking,
  leaveMatchmaking,
  PvpServiceError,
} from "../services/pvpService.js";
import {
  broadcastGameSnapshot,
  broadcastMatchFound,
  broadcastToUser,
} from "../realtime/socketServer.js";

function handlePvpError(res: Response, error: unknown, fallback: string) {
  if (error instanceof PvpServiceError) {
    res.status(error.statusCode).json({
      success: false,
      code: error.code,
      message: error.message,
    });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({
    success: false,
    message: fallback,
  });
}

export const getMyRatings = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    const ratings = await getAllPlayerRatings(userId);
    res.status(200).json({ success: true, ratings });
  } catch (error) {
    handlePvpError(res, error, "Failed to fetch player ratings");
  }
};

export const getMyActivePvpGame = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    const game = await getActiveUserGameSnapshot(userId);
    res.status(200).json({ success: true, game });
  } catch (error) {
    handlePvpError(res, error, "Failed to check active game");
  }
};

export const enqueueMatchmakingRest = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    const parsed = joinQueueSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid queue parameters" });
      return;
    }

    const result = await joinMatchmaking(userId, parsed.data);
    if (result.status === "matched") {
      void broadcastMatchFound(result.game);
    } else if (result.status === "queued") {
      void broadcastToUser(userId, "queue_joined", {
        ticketId: result.ticket.ticketId,
        mode: result.ticket.mode,
        timeControl: result.ticket.timeControl,
        timeClass: result.ticket.timeClass,
        rated: result.ticket.rated,
      });
    }
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    handlePvpError(res, error, "Failed to enter matchmaking");
  }
};

export const cancelMatchmakingRest = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    await leaveMatchmaking(userId);
    void broadcastToUser(userId, "queue_left", { success: true });
    res.status(200).json({ success: true });
  } catch (error) {
    handlePvpError(res, error, "Failed to leave matchmaking");
  }
};

export const createOpenChallenge = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    const parsed = createChallengeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid challenge options" });
      return;
    }

    const challenge = await createChallengeGame(userId, parsed.data);
    res.status(201).json({ success: true, challenge });
  } catch (error) {
    handlePvpError(res, error, "Failed to create challenge");
  }
};

export const acceptOpenChallenge = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    const gameId = String(req.params.id || "");
    const game = await joinChallengeGame(userId, gameId);
    await broadcastGameSnapshot(game.gameId, game);
    if (game.white.userId) {
      void broadcastToUser(game.white.userId, "active_game", game);
    }
    if (game.black.userId) {
      void broadcastToUser(game.black.userId, "active_game", game);
    }
    res.status(200).json({ success: true, game });
  } catch (error) {
    handlePvpError(res, error, "Failed to join challenge");
  }
};

export const fetchLivePvpGame = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const gameId = String(req.params.id || "");
    const game = await getPvpGameSnapshot(gameId);
    res.status(200).json({ success: true, game });
  } catch (error) {
    handlePvpError(res, error, "Failed to fetch live game");
  }
};
