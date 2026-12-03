import { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  completeGameSchema,
  historyQuerySchema,
  saveAnalysisSchema,
} from "../schemas/gameSchema.js";
import {
  exportUserHistoryPgn,
  GameServiceError,
  getGameDetail,
  getGamePgn,
  getUserDashboardStats,
  getUserGameHistory,
  saveCompletedGame,
  saveGameAnalysis,
} from "../services/gameService.js";

function handleControllerError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof GameServiceError) {
    res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
    return;
  }
  console.error(fallbackMessage, error);
  res.status(500).json({
    success: false,
    message: fallbackMessage,
  });
}

export const completeBotOrLocalGame = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = completeGameSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid game submission payload",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const game = await saveCompletedGame(userId, parsed.data);
    res.status(201).json({
      success: true,
      game,
    });
  } catch (error) {
    handleControllerError(res, error, "Failed to save completed game");
  }
};

export const listUserGameHistory = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = historyQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid history query parameters",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const history = await getUserGameHistory(userId, parsed.data);
    res.status(200).json({
      success: true,
      ...history,
    });
  } catch (error) {
    handleControllerError(res, error, "Failed to load game history");
  }
};

export const fetchUserGameStats = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const stats = await getUserDashboardStats(userId);
    res.status(200).json({
      success: true,
      stats,
    });
  } catch (error) {
    handleControllerError(res, error, "Failed to load player stats");
  }
};

export const downloadHistoryPgn = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = historyQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid export filter parameters",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const pgnText = await exportUserHistoryPgn(userId, parsed.data);
    const filename = parsed.data.month
      ? `chesscoin_games_${parsed.data.month}.pgn`
      : "chesscoin_games.pgn";

    res.setHeader("Content-Type", "application/x-chess-pgn; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(200).send(pgnText);
  } catch (error) {
    handleControllerError(res, error, "Failed to export PGN history");
  }
};

export const fetchGameDetail = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const gameId = String(req.params.id || "");
    const game = await getGameDetail(gameId, req.auth?.userId);
    res.status(200).json({
      success: true,
      game,
    });
  } catch (error) {
    handleControllerError(res, error, "Failed to fetch game details");
  }
};

export const downloadGamePgn = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const gameId = String(req.params.id || "");
    const pgnText = await getGamePgn(gameId, req.auth?.userId);
    res.setHeader("Content-Type", "application/x-chess-pgn; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="chesscoin_${gameId}.pgn"`);
    res.status(200).send(pgnText);
  } catch (error) {
    handleControllerError(res, error, "Failed to export game PGN");
  }
};

export const updateGameAnalysis = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = saveAnalysisSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid analysis payload",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const gameId = String(req.params.id || "");
    const game = await saveGameAnalysis(gameId, userId, parsed.data);
    res.status(200).json({
      success: true,
      game,
    });
  } catch (error) {
    handleControllerError(res, error, "Failed to save game analysis");
  }
};
