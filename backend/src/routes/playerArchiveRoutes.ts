import { Router } from "express";
import { optionalAuth, requireAuth } from "../middleware/authMiddleware.js";
import {
  fetchMyFullProfile,
  fetchPlayerArchivesList,
  fetchPlayerMonthGames,
  fetchPlayerMonthGamesPgn,
  fetchPlayerProfile,
  fetchPublicFullProfile,
  patchMyProfile,
} from "../controllers/playerArchiveController.js";

const router = Router();

// Authenticated player's rich profile & update routes (must be before /:handle)
router.get("/me/profile", requireAuth, fetchMyFullProfile);
router.patch("/me/profile", requireAuth, patchMyProfile);

// Chess.com Published Data API-style endpoints & full public profile
router.get("/:handle/profile", optionalAuth, fetchPublicFullProfile);
router.get("/:handle", fetchPlayerProfile);
router.get("/:handle/games/archives", fetchPlayerArchivesList);
router.get("/:handle/games/:year/:month", fetchPlayerMonthGames);
router.get("/:handle/games/:year/:month/pgn", fetchPlayerMonthGamesPgn);

export default router;
