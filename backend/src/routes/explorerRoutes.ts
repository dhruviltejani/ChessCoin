import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  getBackgroundJobsStatus,
  queryExplorerPosition,
  triggerExplorerBackfill,
  triggerExplorerRebuild,
} from "../controllers/explorerController.js";

const router = Router();

router.get("/position", queryExplorerPosition);
router.get("/jobs", requireAuth, getBackgroundJobsStatus);
router.post("/backfill", requireAuth, triggerExplorerBackfill);
router.post("/rebuild", requireAuth, triggerExplorerRebuild);

export default router;
