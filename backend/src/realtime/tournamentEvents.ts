import type { TournamentRecord } from "../services/tournamentService.js";

export type TournamentUpdateAction =
  | "created"
  | "updated"
  | "deleted"
  | "registered"
  | "withdrawn"
  | "rules_updated";

export interface TournamentUpdateEvent {
  action: TournamentUpdateAction;
  tournamentId: string;
  tournament?: TournamentRecord;
  registeredPlayers?: number;
  serverNowEpochMs: number;
}

type TournamentUpdateListener = (event: TournamentUpdateEvent) => void;

const listeners = new Set<TournamentUpdateListener>();

export function subscribeTournamentUpdates(
  listener: TournamentUpdateListener
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishTournamentUpdate(
  input: Omit<TournamentUpdateEvent, "serverNowEpochMs">
): void {
  const event: TournamentUpdateEvent = {
    ...input,
    serverNowEpochMs: Date.now(),
  };

  for (const listener of listeners) {
    try {
      listener(event);
    } catch (err) {
      console.error("[tournament-events] Listener error:", err);
    }
  }
}
