import { Router } from "express";
import { optionalAuth, requireAuth } from "../middleware/authMiddleware.js";
import {
  completeBotOrLocalGame,
  downloadGamePgn,
  downloadHistoryPgn,
  fetchGameDetail,
  fetchUserGameStats,
  listUserGameHistory,
  updateGameAnalysis,
} from "../controllers/gameController.js";

const router = Router();

router.post("/complete", requireAuth, completeBotOrLocalGame);
router.get("/history", requireAuth, listUserGameHistory);
router.get("/history/pgn", requireAuth, downloadHistoryPgn);
router.get("/stats", requireAuth, fetchUserGameStats);
router.get("/:id", optionalAuth, fetchGameDetail);
router.get("/:id/pgn", optionalAuth, downloadGamePgn);
router.put("/:id/analysis", requireAuth, updateGameAnalysis);

export default router;
