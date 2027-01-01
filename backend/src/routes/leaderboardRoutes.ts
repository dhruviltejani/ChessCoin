import { Router } from "express";
import { optionalAuth } from "../middleware/authMiddleware.js";
import { fetchLeaderboard } from "../controllers/leaderboardController.js";

const router = Router();

router.get("/", optionalAuth, fetchLeaderboard);

export default router;
