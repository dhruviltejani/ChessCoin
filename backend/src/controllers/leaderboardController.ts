import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  getGlobalLeaderboard,
  leaderboardQuerySchema,
} from "../services/leaderboardService.js";

export const fetchLeaderboard = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const parsed = leaderboardQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid leaderboard query parameters",
    });
    return;
  }

  try {
    const data = await getGlobalLeaderboard({
      category: parsed.data.category,
      search: parsed.data.search,
      page: parsed.data.page,
      limit: parsed.data.limit,
      viewerUserId: req.auth?.userId,
    });

    res.status(200).json({
      success: true,
      ...data,
    });
  } catch (error) {
    console.error("Failed to fetch global leaderboard:", error);
    res.status(500).json({
      success: false,
      message: "Failed to load global leaderboard",
    });
  }
};
