import { Router } from "express";
import { optionalAuth, requireAuth } from "../middleware/authMiddleware.js";
import {
  acceptOpenChallenge,
  cancelMatchmakingRest,
  createOpenChallenge,
  enqueueMatchmakingRest,
  fetchLivePvpGame,
  getMyActivePvpGame,
  getMyRatings,
} from "../controllers/pvpController.js";

const router = Router();

router.get("/ratings", requireAuth, getMyRatings);
router.get("/active", requireAuth, getMyActivePvpGame);
router.post("/queue", requireAuth, enqueueMatchmakingRest);
router.delete("/queue", requireAuth, cancelMatchmakingRest);
router.post("/challenge", requireAuth, createOpenChallenge);
router.post("/games/:id/join", requireAuth, acceptOpenChallenge);
router.get("/games/:id", optionalAuth, fetchLivePvpGame);

export default router;
