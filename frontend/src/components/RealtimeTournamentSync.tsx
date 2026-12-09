import React, { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { useAuth } from "../hooks/useAuth";
import { getSocketBaseUrl } from "../lib/pvpApi";
import {
  applyTournamentChangeToCaches,
  invalidateTournamentCaches,
  subscribeCrossTabTournamentChanges,
  type TournamentChangeEvent,
} from "../lib/tournamentCache";

/**
 * Global listener that keeps public and admin tournament caches synchronized in real time
 * across Socket.IO `/tournaments` broadcasts and same-browser cross-tab updates.
 */
export const RealtimeTournamentSync: React.FC = () => {
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const hasConnectedOnceRef = useRef(false);

  useEffect(() => {
    const handleEvent = (event: TournamentChangeEvent, refetchPublic: boolean) => {
      applyTournamentChangeToCaches(queryClient, event, {
        preserveIsRegistered: true,
      });
      invalidateTournamentCaches(queryClient, {
        admin: true,
        public: refetchPublic,
      });
    };

    const unsubscribeCrossTab = subscribeCrossTabTournamentChanges((event) => {
      handleEvent(event, true);
    });

    if (!isAuthenticated) {
      hasConnectedOnceRef.current = false;
      return unsubscribeCrossTab;
    }

    const baseUrl = getSocketBaseUrl();
    const namespaceUrl = baseUrl ? `${baseUrl}/tournaments` : "/tournaments";
    const socket = io(namespaceUrl, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    const handleConnect = () => {
      if (hasConnectedOnceRef.current) {
        invalidateTournamentCaches(queryClient, { admin: true, public: true });
      }
      hasConnectedOnceRef.current = true;
    };

    const handleTournamentsUpdated = (payload: unknown) => {
      if (!payload || typeof payload !== "object") return;
      const event = payload as Partial<TournamentChangeEvent>;
      if (!event.action || !event.tournamentId) return;
      handleEvent(
        {
          action: event.action,
          tournamentId: event.tournamentId,
          tournament: event.tournament,
          registeredPlayers: event.registeredPlayers,
          serverNowEpochMs: event.serverNowEpochMs,
        },
        true
      );
    };

    socket.on("connect", handleConnect);
    socket.on("tournaments_updated", handleTournamentsUpdated);

    return () => {
      unsubscribeCrossTab();
      socket.off("connect", handleConnect);
      socket.off("tournaments_updated", handleTournamentsUpdated);
      socket.disconnect();
    };
  }, [isAuthenticated, queryClient]);

  return null;
};

export default RealtimeTournamentSync;
