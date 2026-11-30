import { io, type Socket } from "socket.io-client";
import { apiFetch } from "./api";
import { getAuthToken } from "./auth";
import type { TimeClass } from "./gamesApi";

export interface PvpGameSnapshot {
  gameId: string;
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

function getSocketBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (import.meta.env.DEV) return "http://localhost:5000";
  return typeof window !== "undefined" ? window.location.origin : "";
}

export function createPvpSocket(): Socket {
  const token = getAuthToken();
  return io(getSocketBaseUrl(), {
    auth: { token: token || "" },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 500,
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
  preferredColor: "w" | "b" | "random";
}): Promise<{ gameId: string; invitePath: string }> {
  const res = await apiFetch("/api/v1/pvp/challenge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data?.success || !data.challenge) {
    throw new Error(data?.message || "Failed to create challenge");
  }
  return data.challenge as { gameId: string; invitePath: string };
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
