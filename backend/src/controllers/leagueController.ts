import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  LeagueServiceError,
  getLeagueDivisionsOverview,
  getLeagueTierStandings,
  getPlayerLeagueOverview,
} from "../services/leagueService.js";

function handleLeagueError(res: Response, error: unknown, fallback: string) {
  if (error instanceof LeagueServiceError) {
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

export const getMyLeague = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    const overview = await getPlayerLeagueOverview(userId);
    res.status(200).json({ success: true, ...overview });
  } catch (error) {
    handleLeagueError(res, error, "Failed to load player league status");
  }
};

export const getLeagueDivisions = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const data = await getLeagueDivisionsOverview(req.auth?.userId);
    res.status(200).json({ success: true, ...data });
  } catch (error) {
    handleLeagueError(res, error, "Failed to load league divisions");
  }
};

export const getTierStandings = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const tierId = String(req.params.tierId || "").trim().toLowerCase();
    const data = await getLeagueTierStandings(tierId, req.auth?.userId);
    res.status(200).json({ success: true, ...data });
  } catch (error) {
    handleLeagueError(res, error, "Failed to load tier standings");
  }
};
