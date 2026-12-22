import { io, type Socket } from "socket.io-client";
import { apiFetch, resolveBackendBaseUrl } from "./api";
import { getAuthToken } from "./auth";
import type { TimeClass } from "./gamesApi";

export type PvPGameMode = "pvp" | "league";

export interface PvpGameSnapshot {
  gameId: string;
  mode: PvPGameMode;
  status: "created" | "active" | "completed";
  rated: boolean;
  timeControl: string;
  timeClass: TimeClass;
  baseTimeMs: number;
  incrementMs: number;
  initialFen: string;
  fen: string;
  tcn: string;
  moveTimestampsMs: number[];
  white: {
    userId: string | null;
    name: string;
    rating: number;
    ratingDelta?: number;
  };
  black: {
    userId: string | null;
    name: string;
    rating: number;
    ratingDelta?: number;
  };
  whiteClockMs: number;
  blackClockMs: number;
  turn: "w" | "b";
  sequenceNo: number;
  drawOfferBy: "w" | "b" | null;
  result: string;
  termination: string | null;
  startedAt: string | null;
  endedAt: string | null;
  serverNowEpochMs: number;
}

export interface PlayerRatingsMap {
  bullet: { rating: number; gamesCount: number; winsCount: number; lossesCount: number; drawsCount: number; provisional: boolean };
  blitz: { rating: number; gamesCount: number; winsCount: number; lossesCount: number; drawsCount: number; provisional: boolean };
  rapid: { rating: number; gamesCount: number; winsCount: number; lossesCount: number; drawsCount: number; provisional: boolean };
  classical: { rating: number; gamesCount: number; winsCount: number; lossesCount: number; drawsCount: number; provisional: boolean };
}

export interface GamePresenceSnapshot {
  gameId: string;
  whiteOnline: boolean;
  blackOnline: boolean;
  whiteDeviceCount: number;
  blackDeviceCount: number;
  spectatorCount: number;
  updatedAtMs: number;
}

export interface OpponentPresenceEvent {
  gameId: string;
  role: "white" | "black";
  serverNowEpochMs: number;
  presence: GamePresenceSnapshot;
}

export interface QueueJoinedPayload {
  ticketId: string;
  mode?: PvPGameMode;
  timeControl: string;
  timeClass: TimeClass;
  rated: boolean;
}

export interface MoveAckResponse {
  ok: boolean;
  duplicate?: boolean;
  finished?: boolean;
  reason?: string;
  snapshot?: PvpGameSnapshot;
}

const DEVICE_STORAGE_KEY = "chesscoin_device_id";

export function getClientDeviceId(): string {
  if (typeof window === "undefined") return "server";
  try {
    const existing = window.sessionStorage.getItem(DEVICE_STORAGE_KEY);
    if (existing) return existing;
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(DEVICE_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `dev_${Date.now()}`;
  }
}

export function getSocketBaseUrl(): string {
  return resolveBackendBaseUrl(true);
}

export function createPvpSocket(tokenOverride?: string | null): Socket {
  const token = tokenOverride ?? getAuthToken();
  return io(getSocketBaseUrl(), {
    auth: {
      token: token || "",
      deviceId: getClientDeviceId(),
    },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
    randomizationFactor: 0.3,
    timeout: 10000,
  });
}

export async function fetchMyRatings(): Promise<PlayerRatingsMap> {
  const res = await apiFetch("/api/v1/pvp/ratings");
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load ratings");
  }
  return data.ratings as PlayerRatingsMap;
}

export async function fetchActivePvpGame(): Promise<PvpGameSnapshot | null> {
  const res = await apiFetch("/api/v1/pvp/active");
  const data = await res.json();
  if (!res.ok || !data?.success) {
    return null;
  }
  return (data.game as PvpGameSnapshot | null) ?? null;
}

export async function createChallengeGame(payload: {
  timeControl: string;
  rated: boolean;
  mode?: PvPGameMode;
  preferredColor: "w" | "b" | "random";
}): Promise<{ gameId: string; mode?: PvPGameMode; invitePath: string }> {
  const res = await apiFetch("/api/v1/pvp/challenge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data?.success || !data.challenge) {
    throw new Error(data?.message || "Failed to create challenge");
  }
  return data.challenge as { gameId: string; mode?: PvPGameMode; invitePath: string };
}

export async function joinChallengeGame(gameId: string): Promise<PvpGameSnapshot> {
  const res = await apiFetch(`/api/v1/pvp/games/${encodeURIComponent(gameId)}/join`, {
    method: "POST",
  });
  const data = await res.json();
  if (!res.ok || !data?.success || !data.game) {
    throw new Error(data?.message || "Failed to join challenge");
  }
  return data.game as PvpGameSnapshot;
}

export async function fetchLivePvpGame(gameId: string): Promise<PvpGameSnapshot> {
  const res = await apiFetch(`/api/v1/pvp/games/${encodeURIComponent(gameId)}`);
  const data = await res.json();
  if (!res.ok || !data?.success || !data.game) {
    throw new Error(data?.message || "Failed to load game");
  }
  return data.game as PvpGameSnapshot;
}

export async function joinMatchmakingRest(payload: {
  timeControl: string;
  rated: boolean;
  mode?: PvPGameMode;
}): Promise<
  | { status: "already_in_game"; game: PvpGameSnapshot }
  | { status: "matched"; game: PvpGameSnapshot }
  | { status: "queued"; ticket: QueueJoinedPayload }
> {
  const res = await apiFetch("/api/v1/pvp/queue", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to join matchmaking");
  }
  return data as
    | { status: "already_in_game"; game: PvpGameSnapshot }
    | { status: "matched"; game: PvpGameSnapshot }
    | { status: "queued"; ticket: QueueJoinedPayload };
}

export async function leaveMatchmakingRest(): Promise<void> {
  await apiFetch("/api/v1/pvp/queue", { method: "DELETE" });
}
