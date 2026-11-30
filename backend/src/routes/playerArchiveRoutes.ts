import { Router } from "express";
import {
  fetchPlayerArchivesList,
  fetchPlayerMonthGames,
  fetchPlayerMonthGamesPgn,
  fetchPlayerProfile,
} from "../controllers/playerArchiveController.js";

const router = Router();

// Chess.com Published Data API-style endpoints
router.get("/:handle", fetchPlayerProfile);
router.get("/:handle/games/archives", fetchPlayerArchivesList);
router.get("/:handle/games/:year/:month", fetchPlayerMonthGames);
router.get("/:handle/games/:year/:month/pgn", fetchPlayerMonthGamesPgn);

export default router;
