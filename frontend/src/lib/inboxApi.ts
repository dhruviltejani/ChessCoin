import { apiFetch } from "./api";

export type InboxCategory = "tournaments" | "leagues" | "friend_requests" | "system";
export type InboxFilterCategory = "all" | InboxCategory;

export type InboxKind =
  | "tournament_joined"
  | "tournament_withdrawn"
  | "tournament_cancelled"
  | "tournament_payout"
  | "league_update"
  | "league_calibrated"
  | "friend_request"
  | "friend_accepted"
  | "system_alert";

export interface InboxNotification {
  id: string;
  category: InboxCategory;
  kind: InboxKind;
  title: string;
  body: string;
  metadata: {
    tournamentId?: string;
    tournamentName?: string;
    timeControl?: string;
    startsAt?: string;
    tournamentStatus?: string;
    gameId?: string;
    leagueName?: string;
    cohortName?: string;
    rank?: number;
    lpDelta?: number;
    lpAfter?: number;
    lrAfter?: number;
    outcome?: string;
    opponentName?: string;
    friendshipId?: string;
    friendUserId?: string;
    friendName?: string;
    friendHandle?: string;
    friendElo?: number;
    actionState?: "pending" | "accepted" | "declined";
    prizeAmount?: number;
    actionLabel?: string;
    actionUrl?: string;
    [key: string]: unknown;
  };
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface InboxCounts {
  all: number;
  unread: number;
  tournaments: number;
  leagues: number;
  friend_requests: number;
  system: number;
}

export interface InboxResponse {
  items: InboxNotification[];
  counts: InboxCounts;
}

export async function fetchUserInbox(
  category: InboxFilterCategory = "all"
): Promise<InboxResponse> {
  const qs = category === "all" ? "" : `?category=${encodeURIComponent(category)}`;
  const res = await apiFetch(`/api/v1/inbox${qs}`);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load inbox");
  }
  return {
    items: (data.items ?? []) as InboxNotification[],
    counts: data.counts as InboxCounts,
  };
}

export async function markInboxItemReadApi(
  notificationId: string
): Promise<InboxNotification> {
  const res = await apiFetch(
    `/api/v1/inbox/${encodeURIComponent(notificationId)}/read`,
    { method: "POST" }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data.item) {
    throw new Error(data?.message || "Failed to mark notification as read");
  }
  return data.item as InboxNotification;
}

export async function markAllInboxReadApi(): Promise<{ updatedCount: number }> {
  const res = await apiFetch("/api/v1/inbox/read-all", { method: "POST" });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to mark all as read");
  }
  return { updatedCount: Number(data.updatedCount ?? 0) };
}

export async function respondFriendRequestApi(
  friendshipId: string,
  action: "accept" | "decline"
): Promise<{ friendshipId: string; status: "accepted" | "declined" }> {
  const res = await apiFetch(
    `/api/v1/inbox/friends/${encodeURIComponent(friendshipId)}/respond`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to update friend request");
  }
  return {
    friendshipId: String(data.friendshipId),
    status: data.status as "accepted" | "declined",
  };
}
