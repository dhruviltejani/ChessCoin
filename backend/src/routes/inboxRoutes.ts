import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  createFriendRequest,
  fetchFriendsList,
  fetchUserInbox,
  markAllInboxRead,
  markInboxItemRead,
  respondFriendRequestController,
} from "../controllers/inboxController.js";

const router = Router();

router.get("/", requireAuth, fetchUserInbox);
router.post("/read-all", requireAuth, markAllInboxRead);
router.post("/:id/read", requireAuth, markInboxItemRead);

router.get("/friends", requireAuth, fetchFriendsList);
router.post("/friends/request", requireAuth, createFriendRequest);
router.post("/friends/:friendshipId/respond", requireAuth, respondFriendRequestController);

export default router;
