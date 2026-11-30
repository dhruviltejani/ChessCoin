import { Request, Response } from "express";
import {
  ArchiveServiceError,
  getPlayerArchiveUrls,
  getPlayerMonthlyGames,
  getPlayerMonthlyGamesPgn,
  getPublicPlayerProfile,
} from "../services/playerArchiveService.js";

function handleArchiveError(res: Response, error: unknown, fallback: string) {
  if (error instanceof ArchiveServiceError) {
    res.status(error.statusCode).json({
      success: false,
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

export const fetchPlayerProfile = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = await getPublicPlayerProfile(String(req.params.handle || ""));
    res.status(200).json({ success: true, ...data });
  } catch (error) {
    handleArchiveError(res, error, "Failed to load player profile");
  }
};

export const fetchPlayerArchivesList = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = await getPlayerArchiveUrls(String(req.params.handle || ""));
    res.status(200).json({ success: true, ...data });
  } catch (error) {
    handleArchiveError(res, error, "Failed to load player archives");
  }
};

export const fetchPlayerMonthGames = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = await getPlayerMonthlyGames(
      String(req.params.handle || ""),
      String(req.params.year || ""),
      String(req.params.month || "")
    );
    res.status(200).json({ success: true, ...data });
  } catch (error) {
    handleArchiveError(res, error, "Failed to load monthly game archive");
  }
};

export const fetchPlayerMonthGamesPgn = async (req: Request, res: Response): Promise<void> => {
  try {
    const handle = String(req.params.handle || "");
    const year = String(req.params.year || "");
    const month = String(req.params.month || "");
    const pgn = await getPlayerMonthlyGamesPgn(handle, year, month);

    res.setHeader("Content-Type", "application/x-chess-pgn; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${handle.replace(/[^a-zA-Z0-9_]/g, "")}_${year}_${month}.pgn"`
    );
    res.status(200).send(pgn);
  } catch (error) {
    handleArchiveError(res, error, "Failed to export monthly PGN archive");
  }
};
