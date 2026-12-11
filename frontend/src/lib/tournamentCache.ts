import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "./queryClient";
import type { TournamentItem } from "./tournamentsApi";

export type TournamentChangeAction =
  | "created"
  | "updated"
  | "deleted"
  | "registered"
  | "withdrawn"
  | "rules_updated";

export interface TournamentChangeEvent {
  action: TournamentChangeAction;
  tournamentId: string;
  tournament?: TournamentItem;
  registeredPlayers?: number;
  serverNowEpochMs?: number;
}

interface BroadcastEnvelope extends TournamentChangeEvent {
  senderTabId: string;
  sentAtMs: number;
}

/**
 * Shared React Query options for tournament lists: render cached data immediately
 * (`gcTime` keeps it warm) while revalidating silently on mount and tab focus.
 */
export const TOURNAMENT_QUERY_OPTIONS = {
  staleTime: 0,
  refetchOnWindowFocus: true,
} as const;

const TOURNAMENTS_CHANNEL_NAME = "chesscoin:tournaments";
const TOURNAMENTS_STORAGE_KEY = "chesscoin:tournaments_sync";

const CLIENT_TAB_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const PUBLIC_STATUS_RANK: Record<TournamentItem["status"], number> = {
  live: 0,
  upcoming: 1,
  completed: 2,
  cancelled: 3,
};

/**
 * Sort tournaments matching backend `listAdminTournaments` (`starts_at ASC, created_at DESC`).
 */
export function sortAdminTournaments(list: TournamentItem[]): TournamentItem[] {
  return [...list].sort((a, b) => {
    const startDiff = new Date(a.startsAt).valueOf() - new Date(b.startsAt).valueOf();
    if (startDiff !== 0) return startDiff;
    return new Date(b.createdAt).valueOf() - new Date(a.createdAt).valueOf();
  });
}

/**
 * Filter non-cancelled tournaments and sort matching backend `listPublicTournaments`.
 */
export function sortPublicTournaments(list: TournamentItem[]): TournamentItem[] {
  return list
    .filter((item) => item.status !== "cancelled")
    .sort((a, b) => {
      const rankDiff = PUBLIC_STATUS_RANK[a.status] - PUBLIC_STATUS_RANK[b.status];
      if (rankDiff !== 0) return rankDiff;
      const aStart = new Date(a.startsAt).valueOf();
      const bStart = new Date(b.startsAt).valueOf();
      return a.status === "completed" ? bStart - aStart : aStart - bStart;
    });
}

function mergeTournamentIntoList(
  prev: TournamentItem[] | undefined,
  incoming: TournamentItem,
  options: {
    isPublic: boolean;
    initializeIfMissing?: boolean;
    preserveIsRegistered?: boolean;
  }
): TournamentItem[] | undefined {
  if (!prev) {
    if (!options.initializeIfMissing) return undefined;
    if (options.isPublic && incoming.status === "cancelled") return undefined;
    return [incoming];
  }

  const existing = prev.find((item) => item.id === incoming.id);
  const merged: TournamentItem =
    options.preserveIsRegistered && existing && existing.isRegistered !== undefined
      ? { ...incoming, isRegistered: existing.isRegistered }
      : incoming;

  const withoutTarget = prev.filter((item) => item.id !== merged.id);
  if (options.isPublic && merged.status === "cancelled") {
    return withoutTarget;
  }

  const next = [...withoutTarget, merged];
  return options.isPublic ? sortPublicTournaments(next) : sortAdminTournaments(next);
}

/**
 * Synchronously update both admin (`adminTournaments`) and public (`tournaments`)
 * React Query caches from a tournament mutation or real-time broadcast event.
 */
export function applyTournamentChangeToCaches(
  queryClient: QueryClient,
  event: TournamentChangeEvent,
  options?: {
    initializeAdminIfMissing?: boolean;
    preserveIsRegistered?: boolean;
  }
): void {
  const preserveIsRegistered = options?.preserveIsRegistered ?? true;

  if (event.action === "deleted") {
    queryClient.setQueryData<TournamentItem[]>(
      queryKeys.adminTournaments(),
      (prev) => (prev ? prev.filter((item) => item.id !== event.tournamentId) : undefined)
    );
    queryClient.setQueriesData<TournamentItem[]>(
      { queryKey: ["tournaments"] },
      (prev) => (prev ? prev.filter((item) => item.id !== event.tournamentId) : undefined)
    );
    return;
  }

  if (event.tournament) {
    const updated = event.tournament;
    queryClient.setQueryData<TournamentItem[]>(
      queryKeys.adminTournaments(),
      (prev) =>
        mergeTournamentIntoList(prev, updated, {
          isPublic: false,
          initializeIfMissing: options?.initializeAdminIfMissing,
          preserveIsRegistered: true,
        })
    );
    queryClient.setQueriesData<TournamentItem[]>(
      { queryKey: ["tournaments"] },
      (prev) =>
        mergeTournamentIntoList(prev, updated, {
          isPublic: true,
          initializeIfMissing: false,
          preserveIsRegistered,
        })
    );
    return;
  }

  if (typeof event.registeredPlayers === "number") {
    const nextCount = event.registeredPlayers;
    const patchCount = (prev: TournamentItem[] | undefined) =>
      prev
        ? prev.map((item) =>
            item.id === event.tournamentId
              ? { ...item, registeredPlayers: nextCount }
              : item
          )
        : undefined;

    queryClient.setQueryData<TournamentItem[]>(queryKeys.adminTournaments(), patchCount);
    queryClient.setQueriesData<TournamentItem[]>({ queryKey: ["tournaments"] }, patchCount);
  }
}

/**
 * Invalidate public and/or admin tournament caches for authoritative reconciliation.
 */
export function invalidateTournamentCaches(
  queryClient: QueryClient,
  targets: { admin?: boolean; public?: boolean } = { admin: true, public: true }
): void {
  if (targets.admin) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.adminTournaments() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.globalRefundRule() });
  }
  if (targets.public) {
    void queryClient.invalidateQueries({ queryKey: ["tournaments"] });
    void queryClient.invalidateQueries({ queryKey: ["tournamentRefundPreview"] });
  }
}

/**
 * Broadcast a tournament update across open same-browser tabs immediately.
 */
export function broadcastTournamentChange(event: TournamentChangeEvent): void {
  if (typeof window === "undefined") return;

  const envelope: BroadcastEnvelope = {
    ...event,
    senderTabId: CLIENT_TAB_ID,
    sentAtMs: Date.now(),
  };

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(TOURNAMENTS_CHANNEL_NAME);
      channel.postMessage(envelope);
      channel.close();
      return;
    } catch {
      // Fall back to storage event below
    }
  }

  try {
    window.localStorage.setItem(TOURNAMENTS_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Subscribe to cross-tab tournament updates (filtering out same-tab echoes).
 */
export function subscribeCrossTabTournamentChanges(
  handler: (event: TournamentChangeEvent) => void
): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const handleEnvelope = (raw: unknown) => {
    if (!raw || typeof raw !== "object") return;
    const envelope = raw as Partial<BroadcastEnvelope>;
    if (
      envelope.senderTabId === CLIENT_TAB_ID ||
      !envelope.action ||
      !envelope.tournamentId
    ) {
      return;
    }
    handler({
      action: envelope.action,
      tournamentId: envelope.tournamentId,
      tournament: envelope.tournament,
      registeredPlayers: envelope.registeredPlayers,
      serverNowEpochMs: envelope.serverNowEpochMs,
    });
  };

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(TOURNAMENTS_CHANNEL_NAME);
      channel.onmessage = (msg: MessageEvent<unknown>) => {
        handleEnvelope(msg.data);
      };
    } catch {
      channel = null;
    }
  }

  const handleStorage = (storageEvent: StorageEvent) => {
    if (storageEvent.key !== TOURNAMENTS_STORAGE_KEY || !storageEvent.newValue) {
      return;
    }
    try {
      handleEnvelope(JSON.parse(storageEvent.newValue));
    } catch {
      // Ignore malformed payloads
    }
  };

  window.addEventListener("storage", handleStorage);

  return () => {
    window.removeEventListener("storage", handleStorage);
    channel?.close();
  };
}
