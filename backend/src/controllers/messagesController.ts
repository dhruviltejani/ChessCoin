import { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  getConversationMessages,
  listConversationsQuerySchema,
  listUserConversations,
  markConversationRead,
  MessagesServiceError,
  sendDirectMessage,
  sendMessageSchema,
  startDirectConversationSchema,
  startOrGetDirectConversation,
  updateConversationState,
  updateConversationStateSchema,
} from "../services/messagesService.js";

function handleMessagesError(
  res: Response,
  error: unknown,
  fallback: string
): void {
  if (error instanceof MessagesServiceError) {
    res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({
    success: false,
    message: fallback,
  });
}

export const listConversationsController = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = listConversationsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid conversation query parameters",
      });
      return;
    }

    const data = await listUserConversations(userId, parsed.data);
    res.status(200).json({ success: true, ...data });
  } catch (error) {
    handleMessagesError(res, error, "Failed to load conversations");
  }
};

export const startDirectConversationController = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = startDirectConversationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.errors[0]?.message || "Invalid recipient details",
      });
      return;
    }

    const conversation = await startOrGetDirectConversation(userId, parsed.data);
    res.status(200).json({ success: true, conversation });
  } catch (error) {
    handleMessagesError(res, error, "Failed to start conversation");
  }
};

export const getConversationMessagesController = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const limit = Number(req.query.limit || 100);
    const data = await getConversationMessages(
      userId,
      String(req.params.conversationId || ""),
      Number.isFinite(limit) ? limit : 100
    );
    res.status(200).json({ success: true, ...data });
  } catch (error) {
    handleMessagesError(res, error, "Failed to load messages");
  }
};

export const sendDirectMessageController = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.errors[0]?.message || "Invalid message payload",
      });
      return;
    }

    const message = await sendDirectMessage(
      userId,
      String(req.params.conversationId || ""),
      parsed.data
    );
    res.status(201).json({ success: true, message });
  } catch (error) {
    handleMessagesError(res, error, "Failed to send message");
  }
};

export const markConversationReadController = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    await markConversationRead(userId, String(req.params.conversationId || ""));
    res.status(200).json({ success: true });
  } catch (error) {
    handleMessagesError(res, error, "Failed to mark conversation as read");
  }
};

export const updateConversationStateController = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = updateConversationStateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.errors[0]?.message || "Invalid conversation update",
      });
      return;
    }

    const conversation = await updateConversationState(
      userId,
      String(req.params.conversationId || ""),
      parsed.data
    );
    res.status(200).json({ success: true, conversation });
  } catch (error) {
    handleMessagesError(res, error, "Failed to update conversation");
  }
};
