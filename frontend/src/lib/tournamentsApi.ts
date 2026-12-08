import { apiFetch } from "./api";
import type { StoredUser } from "./auth";

export type TournamentFormat =
  | "Swiss System"
  | "Arena"
  | "Single Elimination"
  | "Round Robin";

export type TournamentTimeClass = "bullet" | "blitz" | "rapid" | "classical";
export type TournamentStatus = "upcoming" | "live" | "completed" | "cancelled";

export const TOURNAMENT_FORMATS: TournamentFormat[] = [
  "Swiss System",
  "Arena",
  "Single Elimination",
  "Round Robin",
];

export const TOURNAMENT_TIME_CONTROLS = [
  "1+0",
  "1+1",
  "3+0",
  "3+2",
  "5+0",
  "5+3",
  "10+0",
  "10+5",
  "15+10",
  "30+0",
  "30+15",
] as const;

export const TOURNAMENT_STATUSES: TournamentStatus[] = [
  "upcoming",
  "live",
  "completed",
  "cancelled",
];

export interface TournamentItem {
  id: string;
  name: string;
  format: TournamentFormat;
  timeControl: string;
  timeClass: TournamentTimeClass;
  startsAt: string;
  entryFee: number;
  prizePool: number;
  maxPlayers: number;
  registeredPlayers: number;
  status: TournamentStatus;
  createdByAdminId: string | null;
  createdAt: string;
  updatedAt: string;
  isRegistered?: boolean;
}

export interface CreateTournamentPayload {
  name: string;
  format: TournamentFormat;
  timeControl: string;
  startsAt: string;
  entryFee: number;
  maxPlayers: number;
  prizePool?: number;
  status?: TournamentStatus;
}

export interface UpdateTournamentPayload {
  name?: string;
  format?: TournamentFormat;
  timeControl?: string;
  startsAt?: string;
  entryFee?: number;
  prizePool?: number;
  maxPlayers?: number;
  status?: TournamentStatus;
}

export function formatInr(amount: number): string {
  return `₹${new Intl.NumberFormat("en-IN").format(Math.max(0, Math.round(amount)))}`;
}

export function formatTimeClassLabel(timeClass: TournamentTimeClass): string {
  switch (timeClass) {
    case "bullet":
      return "Bullet";
    case "blitz":
      return "Blitz";
    case "rapid":
      return "Rapid";
    case "classical":
      return "Classical";
  }
}

export function deriveClientTimeClass(timeControl: string): TournamentTimeClass {
  const match = timeControl.trim().match(/^(\d{1,3})\+(\d{1,3})$/);
  if (!match) return "blitz";
  const minutes = Number(match[1]);
  const increment = Number(match[2]);
  const estimatedSeconds = minutes * 60 + increment * 40;
  if (estimatedSeconds < 180) return "bullet";
  if (estimatedSeconds < 600) return "blitz";
  if (estimatedSeconds < 1800) return "rapid";
  return "classical";
}

export async function loginTournamentAdmin(
  email: string,
  password: string
): Promise<{ token: string; user: StoredUser; message?: string }> {
  const res = await apiFetch("/api/auth/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.token || !data?.user) {
    throw new Error(data?.message || "Invalid tournament admin credentials. Access denied.");
  }

  return { token: data.token, user: data.user, message: data.message };
}

export async function fetchAdminTournaments(): Promise<TournamentItem[]> {
  const res = await apiFetch("/api/v1/admin/tournaments");
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load tournaments");
  }
  return (data.tournaments ?? []) as TournamentItem[];
}

export async function createAdminTournament(
  payload: CreateTournamentPayload
): Promise<{ tournament: TournamentItem; message: string }> {
  const res = await apiFetch("/api/v1/admin/tournaments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.tournament) {
    throw new Error(data?.message || "Failed to publish tournament");
  }
  return {
    tournament: data.tournament as TournamentItem,
    message: data.message || "Tournament published successfully",
  };
}

export async function updateAdminTournament(
  id: string,
  payload: UpdateTournamentPayload
): Promise<{ tournament: TournamentItem; message: string }> {
  const res = await apiFetch(`/api/v1/admin/tournaments/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.tournament) {
    throw new Error(data?.message || "Failed to update tournament");
  }
  return {
    tournament: data.tournament as TournamentItem,
    message: data.message || "Tournament updated",
  };
}

export async function deleteAdminTournament(id: string): Promise<string> {
  const res = await apiFetch(`/api/v1/admin/tournaments/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to delete tournament");
  }
  return data.message || "Tournament deleted";
}

export async function fetchPublicTournaments(): Promise<TournamentItem[]> {
  const res = await apiFetch("/api/v1/tournaments");
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Failed to load tournaments");
  }
  return (data.tournaments ?? []) as TournamentItem[];
}

export async function registerForTournament(
  id: string
): Promise<{ tournament: TournamentItem; message: string }> {
  const res = await apiFetch(`/api/v1/tournaments/${encodeURIComponent(id)}/register`, {
    method: "POST",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success || !data?.tournament) {
    throw new Error(data?.message || "Failed to register for tournament");
  }
  return {
    tournament: data.tournament as TournamentItem,
    message: data.message || "Successfully registered!",
  };
}
