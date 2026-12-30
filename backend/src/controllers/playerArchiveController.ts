import { Request, Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  ArchiveServiceError,
  getPlayerArchiveUrls,
  getPlayerMonthlyGames,
  getPlayerMonthlyGamesPgn,
  getPublicPlayerProfile,
} from "../services/playerArchiveService.js";
import {
  getFullPlayerProfileByHandle,
  getFullPlayerProfileByUserId,
  updateMyProfile,
  updateProfileSchema,
} from "../services/playerProfileService.js";

function handleArchiveError(res: Response, error: unknown, fallback: string) {
  if (error instanceof ArchiveServiceError) {
    res.status(error.statusCode).json({
      success: false,
      message: error.message,
      ...(error.statusCode === 409 ? { field: "handle" } : {}),
    });
    return;
  }
  if (
    error &&
    typeof error === "object" &&
    (error as { code?: string }).code === "23505"
  ) {
    res.status(409).json({
      success: false,
      message: "Player handle is already taken",
      field: "handle",
    });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({
    success: false,
    message: fallback,
  });
}

export const fetchMyFullProfile = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }
    const profile = await getFullPlayerProfileByUserId(userId);
    res.status(200).json({ success: true, profile });
  } catch (error) {
    handleArchiveError(res, error, "Failed to load your profile");
  }
};

export const patchMyProfile = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.errors[0]?.message || "Invalid profile details",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const updated = await updateMyProfile(userId, parsed.data);
    res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      ...updated,
    });
  } catch (error) {
    handleArchiveError(res, error, "Failed to update profile");
  }
};

export const fetchPublicFullProfile = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const profile = await getFullPlayerProfileByHandle(
      String(req.params.handle || ""),
      req.auth?.userId
    );
    res.status(200).json({ success: true, profile });
  } catch (error) {
    handleArchiveError(res, error, "Failed to load player profile");
  }
};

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
