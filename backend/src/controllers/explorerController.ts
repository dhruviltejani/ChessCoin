import { Request, Response } from "express";
import {
  getOpeningExplorerPosition,
  rebuildOpeningExplorerIndex,
} from "../services/explorerService.js";
import {
  backfillUnindexedGames,
  listRecentBackgroundJobs,
} from "../services/jobQueueService.js";

export const queryExplorerPosition = async (req: Request, res: Response): Promise<void> => {
  try {
    const fen = typeof req.query.fen === "string" ? req.query.fen : undefined;
    const stats = await getOpeningExplorerPosition(fen);
    res.status(200).json({
      success: true,
      ...stats,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to query explorer position",
    });
  }
};

export const triggerExplorerBackfill = async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await backfillUnindexedGames();
    res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error("Failed to backfill explorer:", error);
    res.status(500).json({
      success: false,
      message: "Failed to backfill opening explorer index",
    });
  }
};

export const triggerExplorerRebuild = async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await rebuildOpeningExplorerIndex();
    res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error("Failed to rebuild explorer:", error);
    res.status(500).json({
      success: false,
      message: "Failed to rebuild opening explorer index",
    });
  }
};

export const getBackgroundJobsStatus = async (_req: Request, res: Response): Promise<void> => {
  try {
    const jobs = await listRecentBackgroundJobs();
    res.status(200).json({
      success: true,
      jobs,
    });
  } catch (error) {
    console.error("Failed to list background jobs:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch background jobs",
    });
  }
};
