import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  createFriendRequest,
  fetchFriendsList,
  fetchFriendsOverviewController,
  respondFriendRequestController,
  searchFriendsDirectoryController,
} from "../controllers/inboxController.js";

const router = Router();

router.get("/", requireAuth, fetchFriendsList);
router.get("/overview", requireAuth, fetchFriendsOverviewController);
router.get("/search", requireAuth, searchFriendsDirectoryController);
router.post("/request", requireAuth, createFriendRequest);
router.post("/:friendshipId/respond", requireAuth, respondFriendRequestController);

export default router;
