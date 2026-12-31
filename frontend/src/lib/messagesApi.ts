import { apiFetch } from "./api";
import type { ChessPieceId } from "../components/chessPieces";
import type { FriendPresenceStatus } from "./friendsApi";

export type ConversationFilter = "all" | "unread" | "archived" | "everything";
export type DirectMessageKind = "text" | "challenge" | "system";

export interface ConversationPeer {
  userId: string;
  displayName: string;
  handle: string;
  avatarPiece: ChessPieceId | string;
  blitzRating: number;
  bestRating: number;
  presence: FriendPresenceStatus;
}

export interface DirectMessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderHandle: string;
  senderAvatarPiece: ChessPieceId | string;
  kind: DirectMessageKind;
  body: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ConversationLastMessage {
  id: string;
  senderId: string;
  kind: DirectMessageKind;
  body: string;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  kind: "direct" | "club";
  title: string | null;
  peer: ConversationPeer | null;
  isArchived: boolean;
  isMuted: boolean;
  unreadCount: number;
  lastMessage: ConversationLastMessage | null;
  lastMessageAt: string | null;
  createdAt: string;
}

export interface ConversationsCounts {
  all: number;
  unread: number;
  archived: number;
}

export interface ConversationsResponse {
  conversations: ConversationSummary[];
  counts: ConversationsCounts;
}

export interface ConversationMessagesResponse {
  conversation: ConversationSummary;
  messages: DirectMessageItem[];
}

export async function fetchConversations(
  filter: ConversationFilter = "all",
  q = ""
): Promise<ConversationsResponse> {
  const params = new URLSearchParams();
  params.set("filter", filter);
  if (q.trim()) params.set("q", q.trim());

  const res = await apiFetch(`/api/v1/messages/conversations?${params.toString()}`);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load conversations");
  }
  return {
    conversations: (data.conversations ?? []) as ConversationSummary[],
    counts: (data.counts ?? { all: 0, unread: 0, archived: 0 }) as ConversationsCounts,
  };
}

export async function startDirectConversationApi(payload: {
  recipientUserId?: string;
  recipientHandle?: string;
}): Promise<ConversationSummary> {
  const res = await apiFetch("/api/v1/messages/conversations/direct", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.conversation) {
    throw new Error(data?.message || "Failed to open conversation");
  }
  return data.conversation as ConversationSummary;
}

export async function fetchConversationMessages(
  conversationId: string,
  limit = 100
): Promise<ConversationMessagesResponse> {
  const res = await apiFetch(
    `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/messages?limit=${limit}`
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load messages");
  }
  return {
    conversation: data.conversation as ConversationSummary,
    messages: (data.messages ?? []) as DirectMessageItem[],
  };
}

export async function sendDirectMessageApi(
  conversationId: string,
  payload: {
    body: string;
    kind?: "text" | "challenge";
    metadata?: Record<string, unknown>;
  }
): Promise<DirectMessageItem> {
  const res = await apiFetch(
    `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.message) {
    throw new Error(data?.message || "Failed to send message");
  }
  return data.message as DirectMessageItem;
}

export async function markConversationReadApi(
  conversationId: string
): Promise<void> {
  const res = await apiFetch(
    `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/read`,
    { method: "POST" }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to mark conversation read");
  }
}

export async function updateConversationStateApi(
  conversationId: string,
  patch: {
    isArchived?: boolean;
    isMuted?: boolean;
    markUnread?: boolean;
  }
): Promise<ConversationSummary> {
  const res = await apiFetch(
    `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.conversation) {
    throw new Error(data?.message || "Failed to update conversation");
  }
  return data.conversation as ConversationSummary;
}
