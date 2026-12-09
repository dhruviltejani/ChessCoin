import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Chess, type Square } from "chess.js";
import { Chessboard, defaultPieces } from "react-chessboard";
import { decodeTCN } from "chess-tcn";
import {
  ArrowLeft,
  Clock,
  Copy,
  Eye,
  Flag,
  Flame,
  Handshake,
  Hourglass,
  Link2,
  Loader2,
  Menu,
  RefreshCw,
  Swords,
  Users,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import Sidebar from "../components/Sidebar/Sidebar";
import PlayerCard from "../components/chess/PlayerCard";
import NotationLedger from "../components/chess/NotationLedger";
import GameOverModal from "../models/GameOverModal";
import { chessSound } from "../services/chessSoundService";
import type { EvaluatedMove } from "../services/stockfishService";
import { useCurrentPlayer } from "../hooks/useAuth";
import { usePlayBoardLayout } from "../hooks/usePlayBoardLayout";
import { useMoveNavigationKeys } from "../hooks/useMoveNavigationKeys";
import { useMovePlayback } from "../hooks/useMovePlayback";
import { useOutsideClick } from "../hooks/useOutsideClick";
import {
  createChallengeGame,
  fetchActivePvpGame,
  fetchLivePvpGame,
  fetchMyRatings,
  joinChallengeGame,
  type GamePresenceSnapshot,
  type PvpGameSnapshot,
} from "../lib/pvpApi";
import { usePvpSocket } from "../hooks/usePvpSocket";
import { buildClientPgn, copyTextToClipboard, type ClientGameResult } from "../lib/pgn";
import { queryKeys } from "../lib/queryClient";

const TIME_PRESETS = [
  { tc: "60+0", label: "1+0", category: "Bullet", timeClass: "bullet" as const, Icon: Flame },
  { tc: "180+0", label: "3+0", category: "Blitz", timeClass: "blitz" as const, Icon: Zap },
  { tc: "180+2", label: "3+2", category: "Blitz", timeClass: "blitz" as const, Icon: Zap },
  { tc: "600+0", label: "10+0", category: "Rapid", timeClass: "rapid" as const, Icon: Clock },
  { tc: "1800+0", label: "30+0", category: "Classical", timeClass: "classical" as const, Icon: Hourglass },
];

export const PvpPlayPage: React.FC = () => {
  const { gameId } = useParams<{ gameId?: string }>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { player, token: authToken } = useCurrentPlayer(location.state);
  const { userId, user } = player;

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);

  // Lobby state (ratings & active ongoing match cached via React Query)
  const initialTc = searchParams.get("tc") || "180+0";
  const [selectedTc, setSelectedTc] = useState(initialTc);
  const [rated, setRated] = useState(true);
  const [isSearchingQueue, setIsSearchingQueue] = useState(false);
  const [lobbyError, setLobbyError] = useState<string | null>(null);

  const activeGameQueryKey = queryKeys.activePvpGame(userId || "anon");

  const ratingsQuery = useQuery({
    queryKey: queryKeys.myRatings(userId || "anon"),
    queryFn: fetchMyRatings,
    enabled: Boolean(authToken) && !gameId,
  });

  const activeGameQuery = useQuery({
    queryKey: activeGameQueryKey,
    queryFn: fetchActivePvpGame,
    enabled: Boolean(authToken) && !gameId,
    staleTime: 15_000,
  });

  const ratings = ratingsQuery.data ?? null;
  const activeOngoingGame = authToken ? (activeGameQuery.data ?? null) : null;

  // Live Match state
  const [rawSnapshot, setRawSnapshot] = useState<PvpGameSnapshot | null>(null);
  const [gamePresence, setGamePresence] = useState<GamePresenceSnapshot | null>(null);
  const [opponentNotice, setOpponentNotice] = useState<string | null>(null);
  const [socketMatchError, setSocketMatchError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const liveGameQuery = useQuery({
    queryKey: queryKeys.livePvpGame(gameId ?? ""),
    queryFn: () => fetchLivePvpGame(gameId!),
    enabled: Boolean(gameId),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  const matchError =
    socketMatchError ||
    (gameId && liveGameQuery.isError
      ? liveGameQuery.error instanceof Error
        ? liveGameQuery.error.message
        : "Failed to load match"
      : null);
  const setMatchError = setSocketMatchError;

  const snapshot = gameId && rawSnapshot?.gameId === gameId ? rawSnapshot : null;
  const activePresence =
    gameId && gamePresence?.gameId === gameId ? gamePresence : null;

  // Interactive board state
  const [boardOrientation, setBoardOrientation] = useState<"white" | "black">("white");
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [legalMoves, setLegalMoves] = useState<Square[]>([]);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: Square;
    to: Square;
    color: "w" | "b";
  } | null>(null);
  const [reviewMoveIdx, setReviewMoveIdx] = useState<number | null>(null);
  const stopAutoPlayRef = useRef<() => void>(() => undefined);
  const [showGameOverModal, setShowGameOverModal] = useState(false);

  const isLiveMatchView = Boolean(gameId && snapshot && snapshot.status !== "created");
  const matchWorkspaceRef = useRef<HTMLDivElement>(null);
  const boardFrameRef = useRef<HTMLDivElement>(null);
  const boardLayout = usePlayBoardLayout(matchWorkspaceRef, isLiveMatchView);

  const clearSelection = useCallback(() => {
    setSelectedSquare(null);
    setLegalMoves([]);
  }, []);

  useOutsideClick(boardFrameRef, Boolean(selectedSquare), clearSelection);

  // Live clock display synced to monotonic performance.now() + calibrated server offset
  const [displayClocks, setDisplayClocks] = useState<{ white: number; black: number }>({
    white: 180_000,
    black: 180_000,
  });
  const snapshotRef = useRef<PvpGameSnapshot | null>(null);
  const snapshotPerfReceivedAtRef = useRef<number>(0);
  const snapshotTransitLatencyRef = useRef<number>(0);
  const serverClockOffsetRef = useRef<number>(0);
  const updateSyncedSequenceRef = useRef<(seq: number) => void>(() => undefined);

  const applyIncomingSnapshot = useCallback(
    (
      nextSnap: PvpGameSnapshot,
      source: "snapshot" | "move" | "draw" | "finished" = "snapshot"
    ) => {
      const prev = snapshotRef.current;
      const isSameGame = prev?.gameId === nextSnap.gameId;

      if (isSameGame) {
        if (prev.status === "completed" && nextSnap.status !== "completed") {
          return;
        }
        if (nextSnap.status === "active" && nextSnap.sequenceNo < prev.sequenceNo) {
          return;
        }
      }

      const prevSeq = isSameGame ? prev.sequenceNo : 0;
      const prevStatus = isSameGame ? prev.status : undefined;
      const isUnchangedState =
        isSameGame &&
        prev.sequenceNo === nextSnap.sequenceNo &&
        prev.status === nextSnap.status &&
        prev.drawOfferBy === nextSnap.drawOfferBy &&
        prev.fen === nextSnap.fen;

      const estimatedServerNow = Date.now() + serverClockOffsetRef.current;
      const transitLatencyMs =
        nextSnap.status === "active" && nextSnap.sequenceNo > 0
          ? Math.max(0, Math.min(2000, estimatedServerNow - nextSnap.serverNowEpochMs))
          : 0;

      snapshotRef.current = nextSnap;
      snapshotPerfReceivedAtRef.current = performance.now();
      snapshotTransitLatencyRef.current = transitLatencyMs;
      updateSyncedSequenceRef.current(nextSnap.sequenceNo);

      setRawSnapshot(nextSnap);
      queryClient.setQueryData(queryKeys.livePvpGame(nextSnap.gameId), nextSnap);
      setDisplayClocks({
        white:
          nextSnap.status === "active" && nextSnap.sequenceNo > 0 && nextSnap.turn === "w"
            ? Math.max(0, nextSnap.whiteClockMs - transitLatencyMs)
            : nextSnap.whiteClockMs,
        black:
          nextSnap.status === "active" && nextSnap.sequenceNo > 0 && nextSnap.turn === "b"
            ? Math.max(0, nextSnap.blackClockMs - transitLatencyMs)
            : nextSnap.blackClockMs,
      });

      if (!isUnchangedState) {
        setSelectedSquare(null);
        setLegalMoves([]);
        stopAutoPlayRef.current();
        setReviewMoveIdx(null);
      }

      if (nextSnap.black.userId && userId && nextSnap.black.userId === userId) {
        setBoardOrientation("black");
      } else if (nextSnap.white.userId && userId && nextSnap.white.userId === userId) {
        setBoardOrientation("white");
      }

      if (nextSnap.status === "completed" && prevStatus !== "completed") {
        setShowGameOverModal(true);
        chessSound.playDraw();
        void queryClient.invalidateQueries({ queryKey: ["myRatings"] });
        void queryClient.invalidateQueries({ queryKey: ["dashboardStats"] });
        void queryClient.invalidateQueries({ queryKey: ["gameHistory"] });
        void queryClient.invalidateQueries({ queryKey: ["explorerPosition"] });
        void queryClient.invalidateQueries({ queryKey: ["playerArchives"] });
        void queryClient.invalidateQueries({ queryKey: ["playerMonthlyArchive"] });
        void queryClient.invalidateQueries({ queryKey: queryKeys.gameDetail(nextSnap.gameId) });
      } else if (source === "move" && nextSnap.sequenceNo > prevSeq) {
        const chess = new Chess(nextSnap.fen);
        if (chess.inCheck()) {
          chessSound.playCheck();
        } else {
          chessSound.playMove();
        }
      }
    },
    [userId, queryClient]
  );

  const {
    connectionStatus,
    isConnected,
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
  } = usePvpSocket({
    authToken,
    gameId,
    onSnapshot: (snap, source) => {
      setMatchError(null);
      applyIncomingSnapshot(snap, source);
    },
    onMatchFound: (snap) => {
      setIsSearchingQueue(false);
      setShowGameOverModal(false);
      queryClient.setQueryData(activeGameQueryKey, snap);
      queryClient.setQueryData(queryKeys.livePvpGame(snap.gameId), snap);
      applyIncomingSnapshot(snap, "snapshot");
      navigate(`/pvp/${snap.gameId}`, { state: location.state });
    },
    onActiveGame: (snap) => {
      queryClient.setQueryData(activeGameQueryKey, snap);
      if (gameId && snap.gameId === gameId) {
        applyIncomingSnapshot(snap, "snapshot");
      }
    },
    onActiveGameCleared: (clearedGameId) => {
      queryClient.setQueryData<PvpGameSnapshot | null>(activeGameQueryKey, (prev) =>
        prev?.gameId === clearedGameId ? null : prev
      );
    },
    onQueueJoined: () => {
      setIsSearchingQueue(true);
      setLobbyError(null);
    },
    onQueueLeft: () => {
      setIsSearchingQueue(false);
    },
    onPresenceUpdate: (presence) => {
      setGamePresence(presence);
    },
    onOpponentNotice: (notice) => {
      setOpponentNotice(notice);
    },
    onMoveRejected: (reason, latestSnap) => {
      if (latestSnap) {
        applyIncomingSnapshot(latestSnap, "snapshot");
      }
      setMatchError(reason);
    },
    onSocketError: (message, isConnErr) => {
      if (isConnErr) {
        setLobbyError(message);
      } else {
        setMatchError(message);
      }
    },
  });

  useEffect(() => {
    serverClockOffsetRef.current = serverClockOffsetMs;
  }, [serverClockOffsetMs]);

  useEffect(() => {
    updateSyncedSequenceRef.current = updateSyncedSequence;
  }, [updateSyncedSequence]);

  // Sync initial or refetched REST game snapshot into live board state
  useEffect(() => {
    if (!gameId || !liveGameQuery.data) return;
    applyIncomingSnapshot(liveGameQuery.data, "snapshot");
  }, [gameId, liveGameQuery.data, applyIncomingSnapshot]);

  // Smooth local clock interpolation anchored to monotonic performance.now() + RTT latency offset
  useEffect(() => {
    if (!snapshot || snapshot.status !== "active" || snapshot.sequenceNo === 0) return;

    const interval = setInterval(() => {
      const snap = snapshotRef.current;
      if (!snap || snap.status !== "active" || snap.sequenceNo === 0) return;
      const elapsed =
        Math.max(0, performance.now() - snapshotPerfReceivedAtRef.current) +
        snapshotTransitLatencyRef.current;
      setDisplayClocks({
        white:
          snap.turn === "w" ? Math.max(0, snap.whiteClockMs - elapsed) : snap.whiteClockMs,
        black:
          snap.turn === "b" ? Math.max(0, snap.blackClockMs - elapsed) : snap.blackClockMs,
      });
    }, 100);

    return () => clearInterval(interval);
  }, [snapshot]);

  // Reconstruct move list + FEN history from authoritative TCN string
  const snapshotInitialFen = snapshot?.initialFen;
  const snapshotTcn = snapshot?.tcn;
  const reconstructed = useMemo(() => {
    const chess = new Chess(snapshotInitialFen);
    const fens: string[] = [chess.fen()];
    const moves: EvaluatedMove[] = [];

    const decoded = snapshotTcn ? decodeTCN(snapshotTcn) : [];
    for (let i = 0; i < decoded.length; i++) {
      const raw = decoded[i];
      if (!raw.from || !raw.to) continue;
      const executed = chess.move({
        from: raw.from,
        to: raw.to,
        ...(raw.promotion ? { promotion: raw.promotion } : {}),
      });
      if (!executed) break;

      moves.push({
        moveNumber: Math.floor(i / 2) + 1,
        ply: i + 1,
        san: executed.san,
        from: executed.from,
        to: executed.to,
        color: executed.color,
        fen: executed.after,
        evalBefore: { cp: 0 },
        evalAfter: { cp: 0 },
        classification: "good",
        accuracy: 100,
      });
      fens.push(executed.after);
    }

    const last = moves[moves.length - 1];
    return {
      moves,
      fens,
      lastMove: last ? { from: last.from as Square, to: last.to as Square } : null,
    };
  }, [snapshotInitialFen, snapshotTcn]);

  const activePlyIndex =
    reviewMoveIdx !== null ? reviewMoveIdx : reconstructed.moves.length - 1;
  const isViewingLatest =
    reviewMoveIdx === null || reviewMoveIdx === reconstructed.moves.length - 1;
  const displayedFen =
    reconstructed.fens[activePlyIndex + 1] || snapshot?.fen || new Chess().fen();
  const viewedMove =
    activePlyIndex >= 0 ? (reconstructed.moves[activePlyIndex] ?? null) : null;

  const navigateToPly = useCallback(
    (targetIdx: number) => {
      const totalMoves = reconstructed.moves.length;
      const clampedIdx = Math.max(-1, Math.min(totalMoves - 1, targetIdx));
      const nextReviewIdx = clampedIdx >= totalMoves - 1 ? null : clampedIdx;
      setReviewMoveIdx(nextReviewIdx);
      setPendingPromotion(null);
      clearSelection();
    },
    [reconstructed.moves.length, clearSelection]
  );

  const {
    canGoBack,
    canGoForward,
    canPlay,
    isPlaying: isAutoPlaying,
    handleFirstMove,
    handlePrevMove,
    handleTogglePlay,
    handleNextMove,
    handleLastMove,
    handleSelectMove,
    stopAutoPlay,
  } = useMovePlayback({
    totalMoves: reconstructed.moves.length,
    currentIndex: activePlyIndex,
    onNavigate: navigateToPly,
  });

  useEffect(() => {
    stopAutoPlayRef.current = stopAutoPlay;
  }, [stopAutoPlay]);

  useMoveNavigationKeys({
    enabled:
      isLiveMatchView &&
      !pendingPromotion &&
      !(snapshot?.status === "completed" && showGameOverModal),
    onPrevMove: handlePrevMove,
    onNextMove: handleNextMove,
  });

  const playerSide: "w" | "b" | null = useMemo(() => {
    if (!snapshot || !userId) return null;
    if (snapshot.white.userId === userId) return "w";
    if (snapshot.black.userId === userId) return "b";
    return null;
  }, [snapshot, userId]);

  const isMyTurn =
    Boolean(snapshot) &&
    snapshot?.status === "active" &&
    isViewingLatest &&
    !isSubmittingMove &&
    playerSide !== null &&
    snapshot.turn === playerSide;

  const liveChess = useMemo(() => new Chess(displayedFen), [displayedFen]);

  const sendMoveToServer = useCallback(
    (from: Square, to: Square, promotion?: "q" | "r" | "b" | "n") => {
      if (!snapshot || !isMyTurn) return false;
      setSocketMatchError(null);
      return sendMove({
        gameId: snapshot.gameId,
        expectedSequence: snapshot.sequenceNo,
        from,
        to,
        ...(promotion ? { promotion } : {}),
      });
    },
    [snapshot, isMyTurn, sendMove]
  );

  const showLegalMovesForSquare = useCallback(
    (sq: Square) => {
      if (!isMyTurn) return;
      const piece = liveChess.get(sq);
      if (piece && piece.color === liveChess.turn()) {
        setSelectedSquare(sq);
        const moves = liveChess.moves({ square: sq, verbose: true });
        setLegalMoves(moves.map((m) => m.to as Square));
      }
    },
    [isMyTurn, liveChess]
  );

  const isPromotionMove = useCallback(
    (from: Square, to: Square): boolean => {
      const moves = liveChess.moves({ square: from, verbose: true });
      return moves.some((m) => m.to === to && Boolean(m.promotion));
    },
    [liveChess]
  );

  const onPieceDrop = useCallback(
    ({
      sourceSquare,
      targetSquare,
    }: {
      piece: { pieceType: string };
      sourceSquare: string;
      targetSquare: string | null;
    }): boolean => {
      if (!isMyTurn || pendingPromotion) return false;
      if (!targetSquare) {
        clearSelection();
        return false;
      }
      const fromSq = sourceSquare as Square;
      const toSq = targetSquare as Square;

      const legal = liveChess
        .moves({ square: fromSq, verbose: true })
        .some((m) => m.to === toSq);
      if (!legal) {
        if (fromSq === toSq) {
          showLegalMovesForSquare(fromSq);
        } else {
          clearSelection();
        }
        return false;
      }

      if (isPromotionMove(fromSq, toSq)) {
        setPendingPromotion({ from: fromSq, to: toSq, color: liveChess.turn() });
        clearSelection();
        return false;
      }

      return sendMoveToServer(fromSq, toSq);
    },
    [
      isMyTurn,
      pendingPromotion,
      liveChess,
      isPromotionMove,
      sendMoveToServer,
      showLegalMovesForSquare,
      clearSelection,
    ]
  );

  const onSquareClick = useCallback(
    ({ square }: { square: string }) => {
      if (!isMyTurn || pendingPromotion) {
        clearSelection();
        return;
      }
      const sq = square as Square;
      const piece = liveChess.get(sq);

      if (selectedSquare) {
        if (selectedSquare === sq) {
          clearSelection();
          return;
        }
        const isLegalTarget = liveChess
          .moves({ square: selectedSquare, verbose: true })
          .some((m) => m.to === sq);

        if (isLegalTarget) {
          if (isPromotionMove(selectedSquare, sq)) {
            setPendingPromotion({ from: selectedSquare, to: sq, color: liveChess.turn() });
            clearSelection();
            return;
          }
          sendMoveToServer(selectedSquare, sq);
          return;
        }

        if (piece && piece.color === liveChess.turn()) {
          showLegalMovesForSquare(sq);
          return;
        }

        clearSelection();
        return;
      }

      if (piece && piece.color === liveChess.turn()) {
        showLegalMovesForSquare(sq);
      }
    },
    [
      isMyTurn,
      pendingPromotion,
      liveChess,
      selectedSquare,
      isPromotionMove,
      sendMoveToServer,
      showLegalMovesForSquare,
      clearSelection,
    ]
  );

  useEffect(() => {
    if (!confirmResign) return;
    const timer = setTimeout(() => setConfirmResign(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmResign]);

  const handleJoinQueue = () => {
    if (!authToken) {
      navigate("/signin");
      return;
    }
    setLobbyError(null);
    joinQueue(selectedTc, rated);
  };

  const handleLeaveQueue = () => {
    leaveQueue();
    setIsSearchingQueue(false);
  };

  const createChallengeMutation = useMutation({
    mutationFn: createChallengeGame,
    onMutate: () => {
      setLobbyError(null);
    },
    onSuccess: (challenge) => {
      setShowGameOverModal(false);
      navigate(challenge.invitePath, { state: location.state });
    },
    onError: (err) => {
      setLobbyError(err instanceof Error ? err.message : "Failed to create challenge");
    },
  });

  const acceptChallengeMutation = useMutation({
    mutationFn: joinChallengeGame,
    onMutate: () => {
      setMatchError(null);
    },
    onSuccess: (joined) => {
      queryClient.setQueryData(activeGameQueryKey, joined);
      applyIncomingSnapshot(joined, "snapshot");
      syncCurrentGame(joined.gameId, false);
    },
    onError: (err) => {
      setMatchError(err instanceof Error ? err.message : "Failed to accept challenge");
    },
  });

  const isCreatingChallenge = createChallengeMutation.isPending;
  const isJoiningChallenge = acceptChallengeMutation.isPending;

  const handleCreateChallenge = async () => {
    if (!authToken) {
      navigate("/signin");
      return;
    }
    if (createChallengeMutation.isPending) return;
    await createChallengeMutation
      .mutateAsync({
        timeControl: selectedTc,
        rated,
        preferredColor: "random",
      })
      .catch(() => undefined);
  };

  const handleAcceptChallenge = async () => {
    if (!gameId) return;
    if (!authToken) {
      navigate("/signin");
      return;
    }
    if (acceptChallengeMutation.isPending) return;
    await acceptChallengeMutation.mutateAsync(gameId).catch(() => undefined);
  };

  const customSquareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (viewedMove) {
      styles[viewedMove.from] = { backgroundColor: "rgba(6, 182, 212, 0.22)" };
      styles[viewedMove.to] = { backgroundColor: "rgba(6, 182, 212, 0.32)" };
    }
    if (selectedSquare) {
      styles[selectedSquare] = {
        backgroundColor: "rgba(6, 182, 212, 0.45)",
        boxShadow: "inset 0 0 0 2px #00bcd4",
      };
    }
    legalMoves.forEach((sq) => {
      const hasPiece = liveChess.get(sq);
      styles[sq] = {
        background: hasPiece
          ? "radial-gradient(circle, transparent 62%, rgba(6, 182, 212, 0.9) 64%, rgba(6, 182, 212, 0.9) 76%, transparent 78%)"
          : "radial-gradient(circle, rgba(6, 182, 212, 0.8) 25%, transparent 27%)",
        cursor: "pointer",
      };
    });
    return styles;
  }, [viewedMove, selectedSquare, legalMoves, liveChess]);

  const handleSidebarItemClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  const topColor: "w" | "b" = boardOrientation === "white" ? "b" : "w";
  const bottomColor: "w" | "b" = boardOrientation === "white" ? "w" : "b";

  const handleCopyPvpPgn = useCallback(async () => {
    if (!snapshot) return false;
    const pgn = buildClientPgn({
      initialFen: snapshot.initialFen,
      moves: reconstructed.moves,
      moveTimestampsMs: snapshot.moveTimestampsMs,
      mode: "pvp",
      rated: snapshot.rated,
      timeControl: snapshot.timeControl,
      whiteName: snapshot.white.name,
      blackName: snapshot.black.name,
      whiteRating: snapshot.white.rating,
      blackRating: snapshot.black.rating,
      result: (snapshot.result as ClientGameResult) || "*",
      termination: snapshot.termination,
      startedAt: snapshot.startedAt,
      endedAt: snapshot.endedAt,
    });
    await copyTextToClipboard(pgn);
    return true;
  }, [snapshot, reconstructed.moves]);

  return (
    <div className="flex h-screen w-full bg-[#07090e] text-white overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-200 font-sans">
      <div className="hidden md:flex shrink-0">
        <Sidebar activeItem="play" onItemClick={handleSidebarItemClick} user={user} />
      </div>

      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm md:hidden"
        />
      )}

      <div
        className={`fixed inset-y-0 left-0 z-50 transform md:hidden transition-transform duration-300 ${
          mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <Sidebar
          activeItem="play"
          onItemClick={(id) => {
            handleSidebarItemClick(id);
            setMobileSidebarOpen(false);
          }}
          user={user}
        />
      </div>

      <div
        className={`flex-1 flex flex-col min-w-0 h-screen ${
          isLiveMatchView ? "overflow-y-auto lg:overflow-hidden" : "overflow-y-auto"
        }`}
      >
        <header
          className={`${
            isLiveMatchView ? "flex md:hidden" : "flex"
          } items-center justify-between px-4 py-2.5 border-b border-zinc-800/80 bg-[#080b11] shrink-0`}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open Sidebar"
              className="md:hidden p-2 rounded-xl border border-zinc-800 bg-[#121622] text-zinc-300 cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate(gameId ? "/pvp" : "/dashboard", { state: location.state })}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-zinc-800 bg-[#121622] text-xs font-semibold text-zinc-300 hover:text-white cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{gameId ? "PvP Lobby" : "Dashboard"}</span>
            </button>
            <div className="flex items-center gap-2">
              <Swords className="h-4 w-4 text-cyan-400" />
              <span className="text-xs sm:text-sm font-bold tracking-wider uppercase">
                Live PvP Arena
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {activePresence && activePresence.spectatorCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 font-semibold">
                <Users className="h-3 w-3 text-cyan-400" />
                <span>{activePresence.spectatorCount}</span>
              </span>
            )}

            {isConnected ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-semibold">
                <Wifi className="h-3 w-3" />
                <span>
                  Live Connected
                  {rttMs !== null ? ` • ${rttMs}ms` : ""}
                </span>
              </span>
            ) : connectionStatus === "reconnecting" || connectionStatus === "connecting" ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 font-semibold">
                <RefreshCw className="h-3 w-3 animate-spin" />
                <span>
                  {connectionStatus === "reconnecting" ? "Reconnecting..." : "Connecting..."}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 font-semibold">
                <WifiOff className="h-3 w-3" />
                <span>{authToken ? "Offline" : "Guest"}</span>
              </span>
            )}
          </div>
        </header>

        {/* LOBBY VIEW (/pvp) */}
        {!gameId ? (
          <div className="flex-1 p-4 sm:p-5 lg:px-6 lg:py-6 max-w-[1280px] w-full space-y-6">
            {!authToken && (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-center justify-between gap-4">
                <p className="text-xs sm:text-sm text-amber-200">
                  Sign in to play rated real-time PvP matches and update your Elo ratings.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/signin")}
                  className="px-4 py-2 rounded-xl bg-[#00bcd4] text-zinc-950 text-xs font-bold cursor-pointer shrink-0"
                >
                  Sign In
                </button>
              </div>
            )}

            {activeOngoingGame && (
              <div className="rounded-2xl border border-cyan-500/40 bg-cyan-500/10 p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-white">Active Match in Progress</p>
                  <p className="text-xs text-cyan-200">
                    {activeOngoingGame.white.name} vs {activeOngoingGame.black.name} ({activeOngoingGame.timeControl})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/pvp/${activeOngoingGame.gameId}`, { state: location.state })}
                  className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold cursor-pointer"
                >
                  Rejoin Match
                </button>
              </div>
            )}

            <div className="rounded-3xl bg-[#0c101a]/95 border border-zinc-800/80 p-6 shadow-2xl space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl sm:text-2xl font-black text-white">
                    Play Real-Time Rated Chess
                  </h1>
                  <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                    Server-authoritative clocks, instant reconnect, and live Elo rating updates.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold cursor-pointer self-start">
                  <input
                    type="checkbox"
                    checked={rated}
                    onChange={(e) => setRated(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  <span>{rated ? "Rated Match" : "Casual Match"}</span>
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {TIME_PRESETS.map(({ tc, label, category, timeClass, Icon }) => {
                  const isSelected = selectedTc === tc;
                  const classRating = ratings?.[timeClass]?.rating;
                  return (
                    <button
                      key={tc}
                      type="button"
                      disabled={isSearchingQueue}
                      onClick={() => setSelectedTc(tc)}
                      className={`rounded-2xl p-3.5 text-left border transition cursor-pointer ${
                        isSelected
                          ? "bg-cyan-500/15 border-cyan-400 shadow-lg shadow-cyan-500/10"
                          : "bg-[#111726]/80 border-zinc-800 hover:border-zinc-700"
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold uppercase text-cyan-400">{category}</span>
                        <Icon className="h-3.5 w-3.5 text-cyan-400" />
                      </div>
                      <div className="text-2xl font-black text-white mt-1.5">{label}</div>
                      {classRating !== undefined && (
                        <div className="text-[11px] text-zinc-400 mt-1 font-mono">
                          Elo: {classRating}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {lobbyError && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                  {lobbyError}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                {isSearchingQueue ? (
                  <button
                    type="button"
                    onClick={handleLeaveQueue}
                    className="flex-1 py-3 px-5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Searching {selectedTc} opponent... (Cancel)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleJoinQueue}
                    className="flex-1 py-3 px-5 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/20 cursor-pointer"
                  >
                    <Swords className="h-4 w-4" />
                    <span>Find Match ({selectedTc})</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isCreatingChallenge || isSearchingQueue}
                  onClick={() => void handleCreateChallenge()}
                  className="py-3 px-5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isCreatingChallenge ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Link2 className="h-4 w-4 text-cyan-400" />
                  )}
                  <span>Create Challenge Link</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* LIVE MATCH ROOM (/pvp/:gameId) */
          <div
            ref={matchWorkspaceRef}
            className="flex-1 min-h-0 flex flex-col lg:flex-row items-center justify-center gap-5 xl:gap-7 p-3 sm:p-4 lg:py-4 lg:px-6"
          >
            {!snapshot ? (
              <div className="flex flex-col items-center gap-3 text-zinc-400">
                <Loader2 className="h-7 w-7 animate-spin text-cyan-400" />
                <span className="text-sm">{matchError || "Connecting to match..."}</span>
              </div>
            ) : snapshot.status === "created" ? (
              <div className="max-w-md w-full rounded-3xl bg-[#0c101a] border border-zinc-800 p-6 text-center space-y-4 shadow-2xl">
                <Link2 className="h-10 w-10 text-cyan-400 mx-auto" />
                <h2 className="text-lg font-extrabold text-white">Open Challenge ({snapshot.timeControl})</h2>
                <p className="text-xs text-zinc-400">
                  {snapshot.white.userId === userId || snapshot.black.userId === userId
                    ? "Share this invite link with an opponent (or open it in another account/tab) to begin."
                    : `${snapshot.white.userId ? snapshot.white.name : snapshot.black.name} invited you to a ${snapshot.rated ? "rated" : "casual"} match.`}
                </p>

                {matchError && (
                  <p className="text-xs text-rose-400">{matchError}</p>
                )}

                {snapshot.white.userId === userId || snapshot.black.userId === userId ? (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs text-zinc-300 font-mono">
                      <span className="truncate flex-1">{window.location.href}</span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(window.location.href);
                          setCopiedLink(true);
                          setTimeout(() => setCopiedLink(false), 2000);
                        }}
                        className="text-cyan-400 hover:text-cyan-300 font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>{copiedLink ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-zinc-500 animate-pulse">
                      Waiting for opponent to join...
                    </p>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isJoiningChallenge}
                    onClick={() => void handleAcceptChallenge()}
                    className="w-full py-2.5 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-bold text-sm cursor-pointer disabled:opacity-60"
                  >
                    {isJoiningChallenge ? "Joining Match..." : "Accept Challenge & Start"}
                  </button>
                )}
              </div>
            ) : (
              <>
                <div
                  className="flex flex-col items-center space-y-2 shrink-0"
                  style={{ width: boardLayout.boardSize + 18 }}
                >
                  <div className="w-full">
                    <PlayerCard
                      minimal
                      side={topColor === "w" ? "White" : "Black"}
                      playerName={topColor === "w" ? snapshot.white.name : snapshot.black.name}
                      rating={topColor === "w" ? snapshot.white.rating : snapshot.black.rating}
                      isActiveTurn={
                        snapshot.status === "active" && snapshot.turn === topColor
                      }
                      clockMs={topColor === "w" ? displayClocks.white : displayClocks.black}
                    />
                  </div>

                  {/* Board */}
                  <div className="w-full rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-2 shadow-2xl relative">
                    <div
                      ref={boardFrameRef}
                      style={{ width: boardLayout.boardSize, height: boardLayout.boardSize }}
                      className="rounded-xl overflow-hidden shadow-2xl border border-zinc-700/60 relative"
                    >
                      <Chessboard
                        options={{
                          position: displayedFen,
                          boardOrientation,
                          onPieceDrop,
                          onSquareClick,
                          onPieceDrag: ({ square }: { square?: string | null }) => {
                            if (square) showLegalMovesForSquare(square as Square);
                          },
                          onPieceDragCancel: clearSelection,
                          canDragPiece: ({ piece }) =>
                            isMyTurn && piece.pieceType.startsWith(liveChess.turn()),
                          pieces: defaultPieces,
                          boardStyle: {
                            width: "100%",
                            height: "100%",
                          },
                          lightSquareStyle: { backgroundColor: "#cdd9e5" },
                          darkSquareStyle: { backgroundColor: "#476685" },
                          squareStyles: customSquareStyles,
                          animationDurationInMs: 180,
                          showNotation: true,
                          darkSquareNotationStyle: { color: "#cdd9e5", fontWeight: 700, fontSize: "10px" },
                          lightSquareNotationStyle: { color: "#476685", fontWeight: 700, fontSize: "10px" },
                        }}
                      />

                      {/* Promotion Overlay */}
                      {pendingPromotion && (
                        <div
                          className="absolute inset-0 bg-black/60 z-30 flex items-center justify-center gap-2"
                          onClick={() => setPendingPromotion(null)}
                        >
                          {(["q", "r", "b", "n"] as const).map((p) => {
                            const key = `${pendingPromotion.color}${p.toUpperCase()}` as keyof typeof defaultPieces;
                            const PieceSvg = defaultPieces[key];
                            return (
                              <button
                                key={p}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const { from, to } = pendingPromotion;
                                  setPendingPromotion(null);
                                  sendMoveToServer(from, to, p);
                                }}
                                className="w-14 h-14 p-2 rounded-xl bg-[#0c101a] border border-cyan-400 hover:bg-cyan-500/20 cursor-pointer"
                              >
                                <PieceSvg />
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {snapshot.status === "completed" && (
                        <GameOverModal
                          isOpen={showGameOverModal}
                          resultScore={snapshot.result}
                          termination={snapshot.termination}
                          viewerColor={playerSide}
                          reviewLabel="Review Match"
                          newMatchLabel="New Match"
                          onReview={() => navigate(`/games/${snapshot.gameId}`)}
                          onNewMatch={() => navigate("/pvp", { state: location.state })}
                          onClose={() => setShowGameOverModal(false)}
                        />
                      )}
                    </div>
                  </div>

                  <div className="w-full">
                    <PlayerCard
                      minimal
                      side={bottomColor === "w" ? "White" : "Black"}
                      playerName={bottomColor === "w" ? snapshot.white.name : snapshot.black.name}
                      rating={bottomColor === "w" ? snapshot.white.rating : snapshot.black.rating}
                      isActiveTurn={
                        snapshot.status === "active" && snapshot.turn === bottomColor
                      }
                      clockMs={bottomColor === "w" ? displayClocks.white : displayClocks.black}
                    />
                  </div>
                </div>

                {/* Right Column: Moves Section */}
                <div
                  style={{ height: boardLayout.rightColumnHeight }}
                  className="w-full lg:w-[290px] xl:w-[330px] shrink-0 flex flex-col gap-3 min-h-[260px] lg:min-h-0"
                >
                  {matchError && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300 shrink-0">
                      {matchError}
                    </div>
                  )}

                  {opponentNotice && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200 font-medium text-center shrink-0">
                      {opponentNotice}
                    </div>
                  )}

                  {snapshot.status === "active" &&
                    snapshot.drawOfferBy &&
                    playerSide &&
                    snapshot.drawOfferBy !== playerSide && (
                      <div className="rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-2 flex items-center justify-between text-xs shrink-0">
                        <span className="text-amber-200 font-semibold">
                          Opponent offered a draw
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => respondDraw(snapshot.gameId, true)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500 text-zinc-950 font-bold cursor-pointer"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => respondDraw(snapshot.gameId, false)}
                            className="px-2.5 py-1 rounded-lg bg-zinc-800 text-zinc-300 font-bold cursor-pointer"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    )}

                  <NotationLedger
                    title="MOVES"
                    showClassifications={false}
                    showResultInHeader={snapshot.status === "completed"}
                    emptyMessage="No moves yet"
                    className="flex-1 min-h-0 max-h-[280px] lg:max-h-none"
                    moves={reconstructed.moves}
                    currentMoveIndex={activePlyIndex}
                    onSelectMove={handleSelectMove}
                    result={snapshot.result}
                    onCopyPgn={handleCopyPvpPgn}
                    playbackControls={{
                      canGoBack,
                      canGoForward,
                      canPlay,
                      isPlaying: isAutoPlaying,
                      onFirstMove: handleFirstMove,
                      onPrevMove: handlePrevMove,
                      onTogglePlay: handleTogglePlay,
                      onNextMove: handleNextMove,
                      onLastMove: handleLastMove,
                    }}
                  />

                  {snapshot.status === "active" && playerSide && (
                    <div className="grid grid-cols-2 gap-2.5 shrink-0">
                      <button
                        type="button"
                        disabled={snapshot.drawOfferBy === playerSide}
                        onClick={() => offerDraw(snapshot.gameId)}
                        className="py-2.5 px-3 rounded-xl border border-zinc-800 bg-[#0c101a] hover:bg-zinc-900 text-xs font-semibold text-zinc-300 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition"
                      >
                        <Handshake className="h-3.5 w-3.5 text-cyan-400" />
                        <span>
                          {snapshot.drawOfferBy === playerSide ? "Draw Offered" : "Offer Draw"}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (confirmResign) {
                            resign(snapshot.gameId);
                            setConfirmResign(false);
                          } else {
                            setConfirmResign(true);
                          }
                        }}
                        className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                          confirmResign
                            ? "bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse"
                            : "border-zinc-800 bg-[#0c101a] hover:bg-zinc-900 text-zinc-300 hover:text-rose-400 hover:border-rose-500/30"
                        }`}
                      >
                        <Flag className="h-3.5 w-3.5" />
                        <span>{confirmResign ? "Confirm?" : "Resign"}</span>
                      </button>
                    </div>
                  )}

                  {snapshot.status === "completed" && (
                    <div className="grid grid-cols-2 gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => navigate(`/games/${snapshot.gameId}`)}
                        className="py-2.5 px-3 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Analyze</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate("/play", { state: location.state })}
                        className="py-2.5 px-3 rounded-xl border border-zinc-800 bg-[#0c101a] hover:bg-zinc-900 text-xs font-semibold text-zinc-200 cursor-pointer transition"
                      >
                        New Match
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default PvpPlayPage;
