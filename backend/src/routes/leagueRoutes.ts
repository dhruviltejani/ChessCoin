import { Router } from "express";
import { optionalAuth, requireAuth } from "../middleware/authMiddleware.js";
import {
  getLeagueDivisions,
  getMyLeague,
  getTierStandings,
} from "../controllers/leagueController.js";

const router = Router();

router.get("/me", requireAuth, getMyLeague);
router.get("/divisions", optionalAuth, getLeagueDivisions);
router.get("/tiers/:tierId/standings", optionalAuth, getTierStandings);

export default router;
