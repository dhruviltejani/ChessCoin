import { apiFetch } from "./api";
import type { ChessPieceId } from "../components/chessPieces";

export type FriendPresenceStatus = "online" | "in_game" | "offline";
export type PlayerRelationshipStatus =
  | "none"
  | "pending_sent"
  | "pending_received"
  | "accepted";

export interface FriendSummary {
  friendshipId: string;
  userId: string;
  displayName: string;
  handle: string;
  avatarPiece: ChessPieceId | string;
  bestRating: number;
  connectedAt: string;
  presence: FriendPresenceStatus;
}

export interface IncomingFriendRequest {
  friendshipId: string;
  userId: string;
  displayName: string;
  handle: string;
  avatarPiece: ChessPieceId | string;
  bestRating: number;
  createdAt: string;
}

export interface PlayerDirectoryEntry {
  userId: string;
  displayName: string;
  handle: string;
  avatarPiece: ChessPieceId | string;
  bestRating: number;
  relationshipStatus: PlayerRelationshipStatus;
  friendshipId: string | null;
}

export interface FriendsOverviewResponse {
  friends: FriendSummary[];
  incomingRequests: IncomingFriendRequest[];
  directory: PlayerDirectoryEntry[];
}

export async function fetchFriendsOverview(): Promise<FriendsOverviewResponse> {
  const res = await apiFetch("/api/v1/friends/overview");
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load friends");
  }
  return {
    friends: (data.friends ?? []) as FriendSummary[],
    incomingRequests: (data.incomingRequests ?? []) as IncomingFriendRequest[],
    directory: (data.directory ?? []) as PlayerDirectoryEntry[],
  };
}

export async function searchPlayersDirectoryApi(
  query: string,
  limit = 12
): Promise<PlayerDirectoryEntry[]> {
  const params = new URLSearchParams();
  if (query.trim()) params.set("q", query.trim());
  params.set("limit", String(limit));

  const res = await apiFetch(`/api/v1/friends/search?${params.toString()}`);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to search players");
  }
  return (data.players ?? []) as PlayerDirectoryEntry[];
}

export async function sendFriendRequestApi(handle: string): Promise<{
  friendshipId: string;
  status: string;
  targetHandle: string;
}> {
  const res = await apiFetch("/api/v1/friends/request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ handle }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to send friend request");
  }
  return {
    friendshipId: String(data.friendshipId),
    status: String(data.status),
    targetHandle: String(data.targetHandle),
  };
}

export async function respondToFriendRequestApi(
  friendshipId: string,
  action: "accept" | "decline"
): Promise<{ friendshipId: string; status: "accepted" | "declined" }> {
  const res = await apiFetch(
    `/api/v1/friends/${encodeURIComponent(friendshipId)}/respond`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to respond to friend request");
  }
  return {
    friendshipId: String(data.friendshipId),
    status: data.status as "accepted" | "declined",
  };
}
