import { useCallback, useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import {
  createPvpSocket,
  fetchLivePvpGame,
  type GamePresenceSnapshot,
  type MoveAckResponse,
  type OpponentPresenceEvent,
  type PvpGameSnapshot,
  type QueueJoinedPayload,
} from "../lib/pvpApi";

export type SocketConnectionStatus =
  | "guest"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline";

interface SharedSocketPoolEntry {
  token: string;
  socket: Socket;
  refCount: number;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

let sharedEntry: SharedSocketPoolEntry | null = null;

function acquireSharedSocket(token: string): Socket {
  if (sharedEntry && sharedEntry.token === token) {
    if (sharedEntry.cleanupTimer) {
      clearTimeout(sharedEntry.cleanupTimer);
      sharedEntry.cleanupTimer = null;
    }
    sharedEntry.refCount += 1;
    if (!sharedEntry.socket.connected) {
      sharedEntry.socket.connect();
    }
    return sharedEntry.socket;
  }

  if (sharedEntry) {
    if (sharedEntry.cleanupTimer) clearTimeout(sharedEntry.cleanupTimer);
    sharedEntry.socket.disconnect();
    sharedEntry = null;
  }

  const socket = createPvpSocket(token);
  sharedEntry = {
    token,
    socket,
    refCount: 1,
    cleanupTimer: null,
  };
  return socket;
}

function releaseSharedSocket(socket: Socket): void {
  if (!sharedEntry || sharedEntry.socket !== socket) {
    socket.disconnect();
    return;
  }

  sharedEntry.refCount = Math.max(0, sharedEntry.refCount - 1);
  if (sharedEntry.refCount === 0) {
    const target = sharedEntry;
    target.cleanupTimer = setTimeout(() => {
      if (sharedEntry === target && target.refCount === 0) {
        target.socket.disconnect();
        sharedEntry = null;
      }
    }, 500);
  }
}

export interface UsePvpSocketOptions {
  authToken: string | null;
  gameId?: string;
  onSnapshot: (snapshot: PvpGameSnapshot, source: "snapshot" | "move" | "draw" | "finished") => void;
  onMatchFound: (snapshot: PvpGameSnapshot) => void;
  onActiveGame: (snapshot: PvpGameSnapshot) => void;
  onActiveGameCleared: (gameId: string) => void;
  onQueueJoined: (payload: QueueJoinedPayload) => void;
  onQueueLeft: () => void;
  onPresenceUpdate: (presence: GamePresenceSnapshot) => void;
  onOpponentNotice: (message: string | null) => void;
  onMoveRejected: (reason: string, snapshot?: PvpGameSnapshot) => void;
  onSocketError: (message: string, isConnectionError?: boolean) => void;
}

interface AckPayload {
  ok?: boolean;
  error?: string;
  snapshot?: PvpGameSnapshot;
}

export function usePvpSocket(options: UsePvpSocketOptions) {
  const { authToken, gameId } = options;

  const [connectionStatus, setConnectionStatus] = useState<SocketConnectionStatus>(() =>
    authToken ? "connecting" : "guest"
  );
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState<number>(0);
  const [isSubmittingMove, setIsSubmittingMove] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const optionsRef = useRef(options);
  const activeGameIdRef = useRef<string | undefined>(gameId);
  const latestSequenceRef = useRef<number>(0);
  const bestRttRef = useRef<number>(Infinity);
  const hasConnectedBeforeRef = useRef(false);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  const updateSyncedSequence = useCallback((seq: number) => {
    latestSequenceRef.current = seq;
  }, []);

  const calibrateClock = useCallback((socket: Socket) => {
    if (!socket.connected) return;
    const clientSentMs = Date.now();
    socket
      .timeout(3000)
      .emit(
        "ping_clock",
        { clientSentMs },
        (err: Error | null, res?: { clientSentMs?: number; serverNowEpochMs?: number }) => {
          if (err || typeof res?.serverNowEpochMs !== "number") return;
          const nowMs = Date.now();
          const measuredRtt = Math.max(0, nowMs - clientSentMs);
          setRttMs(measuredRtt);

          // Prefer lowest-RTT samples so occasional jitter spikes don't skew clocks
          if (measuredRtt <= bestRttRef.current * 1.25 + 10) {
            bestRttRef.current = Math.min(bestRttRef.current, measuredRtt);
            const estimatedOffset = res.serverNowEpochMs + measuredRtt / 2 - nowMs;
            setServerClockOffsetMs(estimatedOffset);
          }
        }
      );
  }, []);

  const syncCurrentGame = useCallback(
    (targetGameId: string, useReconnect = true) => {
      const socket = socketRef.current;
      if (socket?.connected) {
        const eventName = useReconnect ? "reconnect_game" : "join_game";
        socket.emit(
          eventName,
          {
            gameId: targetGameId,
            lastSequence: latestSequenceRef.current,
          },
          (ack?: {
            ok?: boolean;
            snapshot?: PvpGameSnapshot;
            presence?: GamePresenceSnapshot;
          }) => {
            if (ack?.ok && ack.snapshot) {
              latestSequenceRef.current = Math.max(
                latestSequenceRef.current,
                ack.snapshot.sequenceNo
              );
              optionsRef.current.onSnapshot(ack.snapshot, "snapshot");
            }
            if (ack?.ok && ack.presence) {
              optionsRef.current.onPresenceUpdate(ack.presence);
            }
          }
        );
        return;
      }

      void fetchLivePvpGame(targetGameId)
        .then((snap) => {
          optionsRef.current.onSnapshot(snap, "snapshot");
        })
        .catch(() => undefined);
    },
    []
  );

  // Attach shared Socket.IO connection & listeners when authToken is available
  useEffect(() => {
    if (!authToken) {
      socketRef.current = null;
      const t = setTimeout(() => setConnectionStatus("guest"), 0);
      return () => clearTimeout(t);
    }

    const socket = acquireSharedSocket(authToken);
    socketRef.current = socket;

    const handleConnect = () => {
      const isReconnect = hasConnectedBeforeRef.current;
      hasConnectedBeforeRef.current = true;
      setConnectionStatus("connected");
      calibrateClock(socket);

      const curGameId = activeGameIdRef.current;
      if (curGameId) {
        syncCurrentGame(curGameId, isReconnect);
      }
    };

    const handleDisconnect = () => {
      setIsSubmittingMove(false);
      setConnectionStatus(socket.active ? "reconnecting" : "offline");
    };

    const handleReconnectAttempt = () => {
      setConnectionStatus("reconnecting");
    };

    const handleConnectError = (err: Error) => {
      setIsSubmittingMove(false);
      setConnectionStatus(socket.active ? "reconnecting" : "offline");
      optionsRef.current.onSocketError(err.message || "WebSocket connection failed", true);
    };

    const handleQueueJoined = (payload: QueueJoinedPayload) => {
      optionsRef.current.onQueueJoined(payload);
    };

    const handleQueueLeft = () => {
      optionsRef.current.onQueueLeft();
    };

    const handleMatchFound = (snap: PvpGameSnapshot) => {
      latestSequenceRef.current = snap.sequenceNo;
      optionsRef.current.onMatchFound(snap);
    };

    const handleActiveGame = (snap: PvpGameSnapshot) => {
      optionsRef.current.onActiveGame(snap);
    };

    const handleActiveGameCleared = (payload: { gameId?: string }) => {
      if (payload?.gameId) {
        optionsRef.current.onActiveGameCleared(payload.gameId);
      }
    };

    const handleGameSnapshot = (snap: PvpGameSnapshot) => {
      if (activeGameIdRef.current && snap.gameId !== activeGameIdRef.current) return;
      latestSequenceRef.current = Math.max(latestSequenceRef.current, snap.sequenceNo);
      optionsRef.current.onSnapshot(snap, "snapshot");
    };

    const handleMoveAccepted = (snap: PvpGameSnapshot) => {
      if (activeGameIdRef.current && snap.gameId !== activeGameIdRef.current) return;
      const expectedNext = latestSequenceRef.current + 1;
      if (snap.sequenceNo > expectedNext && activeGameIdRef.current) {
        // Sequence gap detected: request authoritative snapshot immediately
        syncCurrentGame(activeGameIdRef.current, true);
        return;
      }
      latestSequenceRef.current = Math.max(latestSequenceRef.current, snap.sequenceNo);
      optionsRef.current.onSnapshot(snap, "move");
    };

    const handleDrawOffer = (snap: PvpGameSnapshot) => {
      if (activeGameIdRef.current && snap.gameId !== activeGameIdRef.current) return;
      optionsRef.current.onSnapshot(snap, "draw");
    };

    const handleGameFinished = (snap: PvpGameSnapshot) => {
      if (activeGameIdRef.current && snap.gameId !== activeGameIdRef.current) return;
      latestSequenceRef.current = Math.max(latestSequenceRef.current, snap.sequenceNo);
      optionsRef.current.onSnapshot(snap, "finished");
      optionsRef.current.onOpponentNotice(null);
    };

    const handleGamePresence = (presence: GamePresenceSnapshot) => {
      if (activeGameIdRef.current && presence.gameId !== activeGameIdRef.current) return;
      optionsRef.current.onPresenceUpdate(presence);
    };

    const handleOpponentDisconnected = (payload: OpponentPresenceEvent) => {
      if (activeGameIdRef.current && payload.gameId !== activeGameIdRef.current) return;
      optionsRef.current.onPresenceUpdate(payload.presence);
      optionsRef.current.onOpponentNotice(
        "Opponent disconnected — waiting for reconnection. Clock continues."
      );
    };

    const handleOpponentReconnected = (payload: OpponentPresenceEvent) => {
      if (activeGameIdRef.current && payload.gameId !== activeGameIdRef.current) return;
      optionsRef.current.onPresenceUpdate(payload.presence);
      optionsRef.current.onOpponentNotice("Opponent reconnected.");
      setTimeout(() => {
        optionsRef.current.onOpponentNotice(null);
      }, 3000);
    };

    const handleMoveRejected = (payload: { reason?: string; snapshot?: PvpGameSnapshot }) => {
      setIsSubmittingMove(false);
      optionsRef.current.onMoveRejected(payload?.reason || "Move rejected", payload?.snapshot);
    };

    const handleError = (payload: { message?: string }) => {
      if (payload?.message) {
        optionsRef.current.onSocketError(payload.message, false);
      }
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.io.on("reconnect_attempt", handleReconnectAttempt);
    socket.on("connect_error", handleConnectError);
    socket.on("queue_joined", handleQueueJoined);
    socket.on("queue_left", handleQueueLeft);
    socket.on("match_found", handleMatchFound);
    socket.on("active_game", handleActiveGame);
    socket.on("active_game_cleared", handleActiveGameCleared);
    socket.on("game_snapshot", handleGameSnapshot);
    socket.on("move_accepted", handleMoveAccepted);
    socket.on("draw_offer", handleDrawOffer);
    socket.on("game_finished", handleGameFinished);
    socket.on("game_presence", handleGamePresence);
    socket.on("opponent_disconnected", handleOpponentDisconnected);
    socket.on("opponent_reconnected", handleOpponentReconnected);
    socket.on("move_rejected", handleMoveRejected);
    socket.on("error", handleError);

    if (socket.connected) {
      queueMicrotask(handleConnect);
    }

    const heartbeatTimer = setInterval(() => {
      calibrateClock(socket);
    }, 25_000);

    const handleVisibilityOrOnline = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      if (!socket.connected) {
        socket.connect();
        return;
      }
      calibrateClock(socket);
      if (activeGameIdRef.current) {
        syncCurrentGame(activeGameIdRef.current, true);
      }
    };

    window.addEventListener("online", handleVisibilityOrOnline);
    document.addEventListener("visibilitychange", handleVisibilityOrOnline);

    return () => {
      clearInterval(heartbeatTimer);
      window.removeEventListener("online", handleVisibilityOrOnline);
      document.removeEventListener("visibilitychange", handleVisibilityOrOnline);

      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.io.off("reconnect_attempt", handleReconnectAttempt);
      socket.off("connect_error", handleConnectError);
      socket.off("queue_joined", handleQueueJoined);
      socket.off("queue_left", handleQueueLeft);
      socket.off("match_found", handleMatchFound);
      socket.off("active_game", handleActiveGame);
      socket.off("active_game_cleared", handleActiveGameCleared);
      socket.off("game_snapshot", handleGameSnapshot);
      socket.off("move_accepted", handleMoveAccepted);
      socket.off("draw_offer", handleDrawOffer);
      socket.off("game_finished", handleGameFinished);
      socket.off("game_presence", handleGamePresence);
      socket.off("opponent_disconnected", handleOpponentDisconnected);
      socket.off("opponent_reconnected", handleOpponentReconnected);
      socket.off("move_rejected", handleMoveRejected);
      socket.off("error", handleError);

      releaseSharedSocket(socket);
      socketRef.current = null;
    };
  }, [authToken, calibrateClock, syncCurrentGame]);

  // Join / leave game room cleanly when route gameId changes without tearing down WebSocket
  useEffect(() => {
    activeGameIdRef.current = gameId;
    latestSequenceRef.current = 0;

    const socket = socketRef.current;
    if (gameId && socket?.connected) {
      syncCurrentGame(gameId, false);
    }

    return () => {
      if (gameId && socket?.connected) {
        socket.emit("leave_game", { gameId });
      }
    };
  }, [gameId, syncCurrentGame]);

  const joinQueue = useCallback(
    (timeControl: string, rated: boolean, mode: "pvp" | "league" = "pvp") => {
      const socket = socketRef.current;
      if (!socket?.connected) {
        optionsRef.current.onSocketError("Connecting to live server; please try again.", true);
        return;
      }
      socket.emit("join_queue", { timeControl, rated, mode }, (ack?: AckPayload) => {
        if (ack && !ack.ok && ack.error) {
          optionsRef.current.onSocketError(ack.error, true);
        }
      });
    },
    []
  );

  const leaveQueue = useCallback(() => {
    socketRef.current?.emit("leave_queue");
  }, []);

  const sendMove = useCallback(
    (payload: {
      gameId: string;
      from: string;
      to: string;
      promotion?: "q" | "r" | "b" | "n";
      expectedSequence: number;
    }): boolean => {
      const socket = socketRef.current;
      if (!socket?.connected || isSubmittingMove) return false;

      const clientEventId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${payload.expectedSequence}_${payload.from}_${payload.to}_${Date.now()}`;

      setIsSubmittingMove(true);
      socket
        .timeout(4500)
        .emit(
          "make_move",
          {
            ...payload,
            clientEventId,
            clientTimestamp: Date.now(),
          },
          (err: Error | null, ack?: MoveAckResponse) => {
            setIsSubmittingMove(false);
            if (err) {
              // Network ack timeout: resynchronize authoritative state from server
              syncCurrentGame(payload.gameId, true);
              optionsRef.current.onSocketError("Move confirmation timed out; resyncing board.");
              return;
            }
            if (!ack?.ok) {
              optionsRef.current.onMoveRejected(
                ack?.reason || "Move rejected by server",
                ack?.snapshot
              );
              return;
            }
            if (ack.snapshot) {
              latestSequenceRef.current = Math.max(
                latestSequenceRef.current,
                ack.snapshot.sequenceNo
              );
              optionsRef.current.onSnapshot(ack.snapshot, ack.finished ? "finished" : "move");
            }
          }
        );

      return true;
    },
    [isSubmittingMove, syncCurrentGame]
  );

  const offerDraw = useCallback((targetGameId: string) => {
    socketRef.current?.emit("offer_draw", { gameId: targetGameId });
  }, []);

  const respondDraw = useCallback((targetGameId: string, accept: boolean) => {
    socketRef.current?.emit("respond_draw", { gameId: targetGameId, accept });
  }, []);

  const resign = useCallback((targetGameId: string) => {
    socketRef.current?.emit("resign", { gameId: targetGameId });
  }, []);

  return {
    connectionStatus,
    isConnected: connectionStatus === "connected",
    rttMs,
    serverClockOffsetMs,
    isSubmittingMove,
    updateSyncedSequence,
    syncCurrentGame,
    joinQueue,
    leaveQueue,
    sendMove,
    offerDraw,
    respondDraw,
    resign,
  };
}
