import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  getConversationMessagesController,
  listConversationsController,
  markConversationReadController,
  sendDirectMessageController,
  startDirectConversationController,
  updateConversationStateController,
} from "../controllers/messagesController.js";

const router = Router();

router.get("/conversations", requireAuth, listConversationsController);
router.post("/conversations/direct", requireAuth, startDirectConversationController);
router.get(
  "/conversations/:conversationId/messages",
  requireAuth,
  getConversationMessagesController
);
router.post(
  "/conversations/:conversationId/messages",
  requireAuth,
  sendDirectMessageController
);
router.post(
  "/conversations/:conversationId/read",
  requireAuth,
  markConversationReadController
);
router.patch(
  "/conversations/:conversationId",
  requireAuth,
  updateConversationStateController
);

export default router;
