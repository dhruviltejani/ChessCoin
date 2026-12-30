import { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  getFriendsOverview,
  getUserInbox,
  inboxQuerySchema,
  InboxServiceError,
  listAcceptedFriends,
  markAllInboxNotificationsRead,
  markInboxNotificationRead,
  respondFriendRequestSchema,
  respondToFriendRequest,
  searchPlayersDirectory,
  sendFriendRequest,
  sendFriendRequestSchema,
} from "../services/inboxService.js";

function handleInboxError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof InboxServiceError) {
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

export const fetchUserInbox = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = inboxQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "Invalid inbox query parameters",
      });
      return;
    }

    const inbox = await getUserInbox(userId, parsed.data);
    res.status(200).json({ success: true, ...inbox });
  } catch (error) {
    handleInboxError(res, error, "Failed to load inbox");
  }
};

export const markInboxItemRead = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const item = await markInboxNotificationRead(userId, String(req.params.id || ""));
    res.status(200).json({ success: true, item });
  } catch (error) {
    handleInboxError(res, error, "Failed to mark notification as read");
  }
};

export const markAllInboxRead = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const result = await markAllInboxNotificationsRead(userId);
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    handleInboxError(res, error, "Failed to mark all notifications as read");
  }
};

export const createFriendRequest = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = sendFriendRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.errors[0]?.message || "Valid player handle is required",
      });
      return;
    }

    const result = await sendFriendRequest(userId, parsed.data.handle);
    res.status(201).json({ success: true, ...result });
  } catch (error) {
    handleInboxError(res, error, "Failed to send friend request");
  }
};

export const respondFriendRequestController = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const parsed = respondFriendRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: "action must be 'accept' or 'decline'",
      });
      return;
    }

    const result = await respondToFriendRequest(
      userId,
      String(req.params.friendshipId || ""),
      parsed.data.action
    );
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    handleInboxError(res, error, "Failed to respond to friend request");
  }
};

export const fetchFriendsList = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const friends = await listAcceptedFriends(userId);
    res.status(200).json({ success: true, friends });
  } catch (error) {
    handleInboxError(res, error, "Failed to load friends");
  }
};

export const fetchFriendsOverviewController = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const overview = await getFriendsOverview(userId);
    res.status(200).json({ success: true, ...overview });
  } catch (error) {
    handleInboxError(res, error, "Failed to load friends overview");
  }
};

export const searchFriendsDirectoryController = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    const q = typeof req.query.q === "string" ? req.query.q : "";
    const limitRaw = Number(req.query.limit ?? 12);
    const limit = Number.isFinite(limitRaw) ? limitRaw : 12;

    const players = await searchPlayersDirectory(userId, q, limit);
    res.status(200).json({ success: true, players });
  } catch (error) {
    handleInboxError(res, error, "Failed to search players directory");
  }
};
