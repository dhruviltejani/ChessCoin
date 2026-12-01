import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Chess, type Square } from "chess.js";
import { Chessboard, defaultPieces } from "react-chessboard";
import { CheckCircle2, Eye, Flag, Loader2, RotateCcw, X } from "lucide-react";
import EvalBar from "./EvalBar";
import PlayerCard from "./PlayerCard";
import BoardControls from "./BoardControls";
import PlayerAccuracyCard from "./PlayerAccuracyCard";
import NotationLedger from "./NotationLedger";
import MoveClassificationCard from "./MoveClassificationCard";
import {
  stockfish,
  classifyMove,
  calculateGameAccuracy,
  type StockfishEvaluation,
  type EvaluatedMove,
} from "../../services/stockfishService";
import { chessSound } from "../../services/chessSoundService";
import { getChessBotById, type ChessBot } from "../../data/chessBots";
import { chessBotEngine } from "../../services/chessBotEngine";
import { getAuthToken } from "../../lib/auth";
import { fetchMyRatings } from "../../lib/pvpApi";
import { usePlayBoardLayout } from "../../hooks/usePlayBoardLayout";
import { useOutsideClick } from "../../hooks/useOutsideClick";
import {
  saveCompletedGame,
  saveGameAnalysisApi,
  type CompleteGamePayload,
  type GameDetailResponse,
} from "../../lib/gamesApi";
import { rebuildReplayStateFromGame } from "../../lib/tcnReplay";

const BASE_PLAY_CLOCK_MS = 600_000;

interface ChessGameViewProps {
  isFocusMode?: boolean;
  onToggleFocusMode?: () => void;
  initialBotId?: string | null;
  initialPlayerColor?: "w" | "b";
  playerName?: string;
  replayGame?: GameDetailResponse | null;
}

export const ChessGameView: React.FC<ChessGameViewProps> = ({
  isFocusMode: externalFocusMode,
  onToggleFocusMode: externalToggleFocusMode,
  initialBotId = null,
  initialPlayerColor = "w",
  playerName = "Dhruvil",
  replayGame = null,
}) => {
  const navigate = useNavigate();
  const isReplayMode = Boolean(replayGame);
  const initialReplayState = useMemo(
    () => (replayGame ? rebuildReplayStateFromGame(replayGame) : null),
    [replayGame]
  );

  // 0. Bot & Player Color State
  const [selectedBot, setSelectedBot] = useState<ChessBot | null>(() =>
    getChessBotById(replayGame?.botId ?? initialBotId)
  );
  const [playerColor, setPlayerColor] = useState<"w" | "b">(() => {
    if (replayGame) {
      return replayGame.black.name === playerName && replayGame.white.name !== playerName
        ? "b"
        : "w";
    }
    return initialPlayerColor;
  });
  const [playerRapidRating, setPlayerRapidRating] = useState<number>(1200);
  const [clocks, setClocks] = useState<{ w: number; b: number }>({
    w: BASE_PLAY_CLOCK_MS,
    b: BASE_PLAY_CLOCK_MS,
  });
  const clocksRef = useRef<{ w: number; b: number }>({
    w: BASE_PLAY_CLOCK_MS,
    b: BASE_PLAY_CLOCK_MS,
  });
  const [confirmResign, setConfirmResign] = useState<boolean>(false);
  const gameGenerationRef = useRef<number>(0);

  // Persistence & per-ply timing tracking for live games
  const startedAtRef = useRef<string>("");
  const clientGameKeyRef = useRef<string>("");
  const lastMoveAtRef = useRef<number>(0);
  const moveTimestampsMsRef = useRef<number[]>([]);
  const savedClientKeysRef = useRef<Set<string>>(new Set());
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "guest" | "error">("idle");
  const [savedGameId, setSavedGameId] = useState<string | null>(replayGame?.id ?? null);
  const savedGameIdRef = useRef<string | null>(replayGame?.id ?? null);
  const queuedAnalysisKeysRef = useRef<Set<string>>(new Set());
  const [showGameOverModal, setShowGameOverModal] = useState<boolean>(false);

  useEffect(() => {
    if (!startedAtRef.current) {
      startedAtRef.current = new Date().toISOString();
    }
    if (!clientGameKeyRef.current) {
      clientGameKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    }
    if (lastMoveAtRef.current === 0) {
      lastMoveAtRef.current = Date.now();
    }
  }, []);

  // 1. Core chess.js game state instance
  const [game, setGame] = useState<Chess>(
    () => initialReplayState?.finalGame ?? new Chess()
  );
  const [boardOrientation, setBoardOrientation] = useState<"white" | "black">(() => {
    if (replayGame) {
      return replayGame.black.name === playerName && replayGame.white.name !== playerName
        ? "black"
        : "white";
    }
    return initialBotId && initialPlayerColor === "b" ? "black" : "white";
  });

  // Focus Mode state
  const [internalFocusMode, setInternalFocusMode] = useState(false);
  const isFocusMode = externalFocusMode !== undefined ? externalFocusMode : internalFocusMode;
  const toggleFocusMode = useCallback(() => {
    if (externalToggleFocusMode) {
      externalToggleFocusMode();
    } else {
      setInternalFocusMode((prev) => !prev);
    }
  }, [externalToggleFocusMode]);

  // Analysis Toggle (Stockfish functions: EvalBar, Accuracy, Move Classification)
  const [isAnalysisOn, setIsAnalysisOn] = useState<boolean>(() => Boolean(replayGame));

  // 2. Move history and review navigation state
  const [moveHistory, setMoveHistory] = useState<EvaluatedMove[]>(
    () => initialReplayState?.moves ?? []
  );
  const [currentMoveIndex, setCurrentMoveIndex] = useState<number>(
    () => (initialReplayState ? initialReplayState.moves.length - 1 : -1)
  );
  const [historyFens, setHistoryFens] = useState<string[]>(
    () => initialReplayState?.fens ?? [new Chess().fen()]
  );
  const hasDeepCachedAnalysis = Boolean(
    replayGame?.analysis &&
      (replayGame.analysis.engineDepth ?? 0) >= 12 &&
      (replayGame.analysis.moveEvaluations?.length ?? 0) > 0
  );
  const replayAnalyzedRef = useRef<boolean>(hasDeepCachedAnalysis);
  const currentMoveIndexRef = useRef<number>(currentMoveIndex);
  useEffect(() => {
    currentMoveIndexRef.current = currentMoveIndex;
  }, [currentMoveIndex]);

  // 3. Stockfish Engine Evaluations (0 = equal 50%)
  const [currentEval, setCurrentEval] = useState<StockfishEvaluation>(() => {
    if (initialReplayState && initialReplayState.moves.length > 0) {
      return initialReplayState.moves[initialReplayState.moves.length - 1].evalAfter;
    }
    return { cp: 0 };
  });
  const [whiteAccuracy, setWhiteAccuracy] = useState<number>(
    () => replayGame?.white.accuracy ?? replayGame?.analysis?.whiteAccuracy ?? 100
  );
  const [blackAccuracy, setBlackAccuracy] = useState<number>(
    () => replayGame?.black.accuracy ?? replayGame?.analysis?.blackAccuracy ?? 100
  );

  // 4. Square selections, legal move dots, and pending pawn promotion
  const boardFrameRef = useRef<HTMLDivElement>(null);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [legalMoves, setLegalMoves] = useState<Square[]>([]);

  const clearSelection = useCallback(() => {
    setSelectedSquare(null);
    setLegalMoves([]);
  }, []);

  useOutsideClick(boardFrameRef, Boolean(selectedSquare), clearSelection);
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | null>(() =>
    initialReplayState?.lastMove
      ? {
          from: initialReplayState.lastMove.from as Square,
          to: initialReplayState.lastMove.to as Square,
        }
      : null
  );
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: Square;
    to: Square;
    color: "w" | "b";
  } | null>(null);

  // 5. Game Over state
  const [isGameOver, setIsGameOver] = useState<boolean>(isReplayMode);
  const [gameResult, setGameResult] = useState<string>(() =>
    replayGame ? `${replayGame.result} (${replayGame.termination})` : "In Progress"
  );

  // 6. Captured pieces
  const [capturedByWhite, setCapturedByWhite] = useState<string[]>(
    () => initialReplayState?.capturedByWhite ?? []
  );
  const [capturedByBlack, setCapturedByBlack] = useState<string[]>(
    () => initialReplayState?.capturedByBlack ?? []
  );

  // 7. Auto replay state
  const [isPlayingReplay, setIsPlayingReplay] = useState<boolean>(false);
  const replayTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Determine current active turn
  const isViewingCurrent = currentMoveIndex === moveHistory.length - 1;
  const currentTurn = game.turn(); // 'w' | 'b'
  const liveTurn: "w" | "b" = moveHistory.length % 2 === 0 ? "w" : "b";
  const botColor: "w" | "b" = playerColor === "w" ? "b" : "w";
  const isBotThinking =
    !isReplayMode && Boolean(selectedBot) && !isGameOver && isViewingCurrent && currentTurn === botColor;

  const moveHistoryRef = useRef<EvaluatedMove[]>(moveHistory);
  useEffect(() => {
    moveHistoryRef.current = moveHistory;
  }, [moveHistory]);

  const lastTickPerfRef = useRef<number>(0);

  // Fetch signed-in player's rapid rating for live play bars
  useEffect(() => {
    if (isReplayMode || !getAuthToken()) return;
    let cancelled = false;
    fetchMyRatings()
      .then((ratings) => {
        if (!cancelled && ratings?.rapid?.rating) {
          setPlayerRapidRating(ratings.rapid.rating);
        }
      })
      .catch(() => {
        // Keep default 1200 when offline
      });
    return () => {
      cancelled = true;
    };
  }, [isReplayMode]);

  useEffect(() => {
    if (!confirmResign) return;
    const timer = setTimeout(() => setConfirmResign(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmResign]);

  // Persist finished live bot/local game to backend PostgreSQL + TCN archive
  const persistFinishedGame = useCallback(
    (params: {
      moves: EvaluatedMove[];
      termination: CompleteGamePayload["termination"];
      resignedBy?: "w" | "b";
      whiteAcc?: number;
      blackAcc?: number;
    }) => {
      if (isReplayMode) return;
      const clientKey = clientGameKeyRef.current;
      if (savedClientKeysRef.current.has(clientKey)) return;

      if (!getAuthToken()) {
        setSaveStatus("guest");
        return;
      }

      savedClientKeysRef.current.add(clientKey);
      setSaveStatus("saving");

      const payload: CompleteGamePayload = {
        clientGameKey: clientKey,
        mode: selectedBot ? "bot" : "local",
        botId: selectedBot?.id ?? null,
        playerColor,
        timeControl: "600+0",
        timeClass: "rapid",
        moves: params.moves.map((m) => {
          const promoMatch = m.san.match(/=([QRBN])/i);
          const promo = promoMatch?.[1]?.toLowerCase() as "q" | "r" | "b" | "n" | undefined;
          return {
            from: m.from,
            to: m.to,
            ...(promo ? { promotion: promo } : {}),
          };
        }),
        moveTimestampsMs: [...moveTimestampsMsRef.current],
        termination: params.termination,
        resignedBy: params.resignedBy,
        whiteAccuracy: isAnalysisOn ? (params.whiteAcc ?? whiteAccuracy) : null,
        blackAccuracy: isAnalysisOn ? (params.blackAcc ?? blackAccuracy) : null,
        engineDepth: isAnalysisOn ? 13 : undefined,
        moveEvaluations: isAnalysisOn && params.moves.length > 0 ? params.moves : undefined,
        startedAt: startedAtRef.current,
      };

      saveCompletedGame(payload)
        .then((saved) => {
          savedGameIdRef.current = saved.id;
          setSavedGameId(saved.id);
          setSaveStatus("saved");
        })
        .catch((err) => {
          console.error("Failed to save game to history:", err);
          savedClientKeysRef.current.delete(clientKey);
          setSaveStatus("error");
        });
    },
    [isReplayMode, selectedBot, playerColor, isAnalysisOn, whiteAccuracy, blackAccuracy]
  );

  const persistFinishedGameRef = useRef(persistFinishedGame);
  useEffect(() => {
    persistFinishedGameRef.current = persistFinishedGame;
  }, [persistFinishedGame]);

  // Smooth rapid clock countdown during live play after the opening move
  useEffect(() => {
    if (isReplayMode || isGameOver || moveHistory.length === 0) return;

    lastTickPerfRef.current = performance.now();
    const interval = setInterval(() => {
      const now = performance.now();
      const delta = Math.max(0, now - lastTickPerfRef.current);
      lastTickPerfRef.current = now;

      const nextRemaining = Math.max(0, clocksRef.current[liveTurn] - delta);
      if (nextRemaining === clocksRef.current[liveTurn]) return;

      clocksRef.current = { ...clocksRef.current, [liveTurn]: nextRemaining };
      setClocks(clocksRef.current);

      if (nextRemaining === 0) {
        clearInterval(interval);
        gameGenerationRef.current += 1;
        setPendingPromotion(null);
        setIsGameOver(true);
        setShowGameOverModal(true);
        setGameResult(liveTurn === "w" ? "0-1 (Time Out)" : "1-0 (Time Out)");
        persistFinishedGameRef.current({
          moves: moveHistoryRef.current,
          termination: "resignation",
          resignedBy: liveTurn,
        });
      }
    }, 100);

    return () => clearInterval(interval);
  }, [isReplayMode, isGameOver, moveHistory.length, liveTurn]);

  // Reset helper
  const resetBoardForMatch = useCallback(
    (nextBot: ChessBot | null, nextPlayerColor: "w" | "b") => {
      gameGenerationRef.current += 1;
      startedAtRef.current = new Date().toISOString();
      clientGameKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}_${Math.random().toString(36).slice(2)}`;
      lastMoveAtRef.current = Date.now();
      moveTimestampsMsRef.current = [];
      setSaveStatus("idle");
      savedGameIdRef.current = null;
      queuedAnalysisKeysRef.current.clear();
      setSavedGameId(null);
      setShowGameOverModal(false);
      setConfirmResign(false);

      const initialClocks = { w: BASE_PLAY_CLOCK_MS, b: BASE_PLAY_CLOCK_MS };
      clocksRef.current = initialClocks;
      setClocks(initialClocks);
      lastTickPerfRef.current = performance.now();

      const newG = new Chess();
      setGame(newG);
      setMoveHistory([]);
      setHistoryFens([newG.fen()]);
      setCurrentMoveIndex(-1);
      setIsGameOver(false);
      setGameResult("In Progress");
      setCurrentEval({ cp: 0 });
      setWhiteAccuracy(100);
      setBlackAccuracy(100);
      setCapturedByWhite([]);
      setCapturedByBlack([]);
      setSelectedSquare(null);
      setLegalMoves([]);
      setLastMove(null);
      setPendingPromotion(null);
      setIsPlayingReplay(false);
      if (replayTimerRef.current) clearInterval(replayTimerRef.current);

      setSelectedBot(nextBot);
      setPlayerColor(nextPlayerColor);
      setBoardOrientation(nextBot && nextPlayerColor === "b" ? "black" : "white");
    },
    []
  );

  // Escape key exits focus mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isFocusMode) {
        toggleFocusMode();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFocusMode, toggleFocusMode]);

  // Handle Resign
  const handleResign = () => {
    if (isGameOver || isReplayMode) return;
    gameGenerationRef.current += 1;
    setPendingPromotion(null);
    setConfirmResign(false);
    setIsGameOver(true);
    setShowGameOverModal(true);

    if (selectedBot) {
      if (playerColor === "w") {
        setGameResult(`0-1 (${playerName} resigned)`);
      } else {
        setGameResult(`1-0 (${playerName} resigned)`);
      }
      persistFinishedGame({
        moves: moveHistory,
        termination: "resignation",
        resignedBy: playerColor,
      });
      return;
    }

    const currentSide = liveTurn;
    if (currentSide === "w") {
      setGameResult("0-1 (White resigned)");
    } else {
      setGameResult("1-0 (Black resigned)");
    }
    persistFinishedGame({
      moves: moveHistory,
      termination: "resignation",
      resignedBy: currentSide,
    });
  };

  // Reset Game / Play Again
  const handlePlayAgain = () => {
    resetBoardForMatch(selectedBot, playerColor);
  };

  // Helper to show legal moves when piece is clicked or dragged
  const showLegalMovesForSquare = useCallback(
    (sq: Square) => {
      if (isGameOver || !isViewingCurrent) return;
      if (selectedBot && (game.turn() !== playerColor || isBotThinking)) return;
      const piece = game.get(sq);
      if (piece && piece.color === game.turn()) {
        setSelectedSquare(sq);
        const moves = game.moves({ square: sq, verbose: true });
        setLegalMoves(moves.map((m) => m.to as Square));
      }
    },
    [game, isGameOver, isViewingCurrent, selectedBot, playerColor, isBotThinking]
  );

  // Helper to rebuild a Chess instance preserving full move history & repetition counts
  const rebuildGameFromHistory = useCallback(
    (moves: EvaluatedMove[], upToIndex: number): Chess => {
      const rebuilt = new Chess(replayGame?.initialFen);
      for (let i = 0; i <= upToIndex; i++) {
        const mv = moves[i];
        if (mv) {
          rebuilt.move(mv.san);
        }
      }
      return rebuilt;
    },
    [replayGame?.initialFen]
  );

  // Count how many times the currently viewed board position has appeared (FIDE 4-field key)
  const currentRepetitionCount = useMemo(() => {
    const activeFenIndex = currentMoveIndex + 1;
    const currentFen = historyFens[activeFenIndex];
    if (!currentFen) return 1;
    const targetKey = currentFen.split(" ").slice(0, 4).join(" ");
    let count = 0;
    for (let i = 0; i <= activeFenIndex && i < historyFens.length; i++) {
      if (historyFens[i].split(" ").slice(0, 4).join(" ") === targetKey) {
        count++;
      }
    }
    return count;
  }, [historyFens, currentMoveIndex]);

  const scheduleLiveMoveAnalysis = useCallback(
    (
      moveIdx: number,
      mv: EvaluatedMove,
      fenBefore: string,
      activeGen: number,
      isCapture: boolean,
      isCheck: boolean,
      isCheckmate: boolean
    ) => {
      const key = `${activeGen}:${mv.ply}`;
      if (queuedAnalysisKeysRef.current.has(key)) return;
      queuedAnalysisKeysRef.current.add(key);

      const promoMatch = mv.san.match(/=([QRBN])/i);
      const playedUci = `${mv.from}${mv.to}${promoMatch?.[1]?.toLowerCase() ?? ""}`;

      void stockfish
        .evaluateMoveTransition(fenBefore, mv.fen, 13)
        .then(({ evalBefore, evalAfter }) => {
          if (gameGenerationRef.current !== activeGen) return;

          const accurateClassification = classifyMove(
            mv.ply,
            mv.san,
            mv.color,
            evalBefore,
            evalAfter,
            isCapture,
            isCheck,
            isCheckmate,
            {
              fenBefore,
              fenAfter: mv.fen,
              playedUci,
            }
          );

          setMoveHistory((prevHistory) => {
            if (!prevHistory[moveIdx]) return prevHistory;
            const updated = [...prevHistory];
            updated[moveIdx] = {
              ...updated[moveIdx],
              evalBefore,
              evalAfter,
              classification: accurateClassification.classification,
              accuracy: accurateClassification.accuracy,
            };

            const nextWhiteAcc = calculateGameAccuracy(updated, "w");
            const nextBlackAcc = calculateGameAccuracy(updated, "b");
            setWhiteAccuracy(nextWhiteAcc);
            setBlackAccuracy(nextBlackAcc);

            if (currentMoveIndexRef.current === moveIdx) {
              setCurrentEval(evalAfter);
            }

            const persistedId = savedGameIdRef.current;
            const allAnalyzed = updated.every((m) => (m.evalAfter.depth ?? 0) >= 10);
            if (persistedId && allAnalyzed && getAuthToken()) {
              saveGameAnalysisApi(persistedId, {
                engineDepth: 13,
                whiteAccuracy: nextWhiteAcc,
                blackAccuracy: nextBlackAcc,
                moveEvaluations: updated,
              }).catch(() => {
                // Ignore background analysis sync error
              });
            }

            return updated;
          });
        })
        .catch(() => {
          queuedAnalysisKeysRef.current.delete(key);
        });
    },
    []
  );

  // When Analysis is toggled ON mid-game or post-game, evaluate any unanalyzed moves
  useEffect(() => {
    if (isReplayMode || !isAnalysisOn || moveHistory.length === 0) return;
    const activeGen = gameGenerationRef.current;
    moveHistory.forEach((mv, idx) => {
      const fenBefore = historyFens[idx];
      if (!fenBefore) return;
      if ((mv.evalAfter.depth ?? 0) >= 12) return;
      const isCapture = mv.san.includes("x");
      const isCheck = mv.san.includes("+") || mv.san.includes("#");
      const isCheckmate = mv.san.includes("#");
      scheduleLiveMoveAnalysis(idx, mv, fenBefore, activeGen, isCapture, isCheck, isCheckmate);
    });
  }, [isAnalysisOn, isReplayMode, moveHistory, historyFens, scheduleLiveMoveAnalysis]);

  // Execute a chess move (INSTANT 0ms RESPONSIVENESS like Chess.com, with background Stockfish eval)
  const makeMove = useCallback(
    (moveObj: { from: Square; to: Square; promotion?: string }) => {
      // Don't allow moves if reviewing historical moves
      if (currentMoveIndex < moveHistory.length - 1 || isGameOver) {
        return false;
      }

      const prevEval = { ...currentEval };

      // Clone full game history so threefold repetition, 50-move rule, and PGN remain intact
      const newGame = rebuildGameFromHistory(moveHistory, moveHistory.length - 1);
      const fenBefore = newGame.fen();
      try {
        const result = newGame.move(moveObj);
        if (!result) return false;

        const newFen = newGame.fen();
        const color = result.color; // 'w' | 'b'
        const isCapture = Boolean(result.captured);
        const isCheck = newGame.inCheck();
        const isCheckmate = newGame.isCheckmate();
        const isThreefoldRepetition = newGame.isThreefoldRepetition();
        const isDraw = newGame.isDraw();
        const playedUci = `${moveObj.from}${moveObj.to}${result.promotion || ""}`;

        // 1. Play sound immediately
        if (isDraw && !isCheckmate) {
          chessSound.playDraw();
        } else if (isCheck) {
          chessSound.playCheck();
        } else if (isCapture) {
          chessSound.playCapture();
        } else {
          chessSound.playMove();
        }

        // 2. Track captured pieces
        if (result.captured) {
          const pieceSymbol = result.captured.toUpperCase();
          if (color === "w") {
            setCapturedByWhite((prev) => [...prev, pieceSymbol]);
          } else {
            setCapturedByBlack((prev) => [...prev, pieceSymbol]);
          }
        }

        // 3. Update active board state SYNCHRONOUSLY (0ms latency!)
        setGame(newGame);
        setLastMove({ from: moveObj.from, to: moveObj.to });
        setSelectedSquare(null);
        setLegalMoves([]);

        // Temporary initial classification before deep Stockfish evaluation resolves
        const initialClassification = classifyMove(
          moveHistory.length + 1,
          result.san,
          color,
          prevEval,
          prevEval,
          isCapture,
          isCheck,
          isCheckmate,
          { fenBefore, fenAfter: newFen, playedUci }
        );

        const newEvaluatedMove: EvaluatedMove = {
          moveNumber: Math.floor(moveHistory.length / 2) + 1,
          ply: moveHistory.length + 1,
          san: result.san,
          from: moveObj.from,
          to: moveObj.to,
          color,
          fen: newFen,
          evalBefore: prevEval,
          evalAfter: prevEval,
          classification: initialClassification.classification,
          accuracy: initialClassification.accuracy,
        };

        const now = Date.now();
        moveTimestampsMsRef.current.push(Math.max(0, now - lastMoveAtRef.current));
        lastMoveAtRef.current = now;
        lastTickPerfRef.current = performance.now();

        const updatedHistory = [...moveHistory, newEvaluatedMove];
        const moveIdx = updatedHistory.length - 1;
        setMoveHistory(updatedHistory);
        setCurrentMoveIndex(moveIdx);
        setHistoryFens((prev) => [...prev, newFen]);

        // 4. Game Over check
        if (isCheckmate) {
          setIsGameOver(true);
          setShowGameOverModal(true);
          setGameResult(color === "w" ? "1-0 (Checkmate)" : "0-1 (Checkmate)");
          persistFinishedGame({
            moves: updatedHistory,
            termination: "checkmate",
          });
        } else if (isDraw) {
          setIsGameOver(true);
          setShowGameOverModal(true);
          const drawTermination: CompleteGamePayload["termination"] = isThreefoldRepetition
            ? "threefold_repetition"
            : newGame.isStalemate()
            ? "stalemate"
            : newGame.isInsufficientMaterial()
            ? "insufficient_material"
            : newGame.isDrawByFiftyMoves()
            ? "fifty_move_rule"
            : "agreement";
          const drawReason = isThreefoldRepetition
            ? "Draw by Repetition"
            : newGame.isStalemate()
            ? "Stalemate"
            : newGame.isInsufficientMaterial()
            ? "Insufficient Material"
            : newGame.isDrawByFiftyMoves()
            ? "50-Move Rule"
            : "Draw";
          setGameResult(`1/2-1/2 (${drawReason})`);
          persistFinishedGame({
            moves: updatedHistory,
            termination: drawTermination,
          });
        }

        // 5. Deep Stockfish WASM evaluation when Analysis is ON
        if (isAnalysisOn) {
          scheduleLiveMoveAnalysis(
            moveIdx,
            newEvaluatedMove,
            fenBefore,
            gameGenerationRef.current,
            isCapture,
            isCheck,
            isCheckmate
          );
        }

        return true;
      } catch (err) {
        console.error("Illegal move attempt:", err);
        return false;
      }
    },
    [
      currentEval,
      currentMoveIndex,
      isGameOver,
      isAnalysisOn,
      moveHistory,
      rebuildGameFromHistory,
      persistFinishedGame,
      scheduleLiveMoveAnalysis,
    ]
  );

  // Trigger Bot Move automatically when it's the bot's turn
  useEffect(() => {
    if (isReplayMode || !selectedBot || isGameOver || !isViewingCurrent) return;
    if (game.turn() !== botColor) return;

    let cancelled = false;
    const activeGen = gameGenerationRef.current;
    const fen = game.fen();
    const sanHistory = moveHistory.map((m) => m.san);
    const [minDelay, maxDelay] = selectedBot.engine.thinkTimeMs;
    const delayMs = minDelay + Math.random() * (maxDelay - minDelay);

    const delayPromise = new Promise<void>((resolve) => {
      setTimeout(resolve, delayMs);
    });

    Promise.all([chessBotEngine.chooseMove(fen, selectedBot, sanHistory), delayPromise])
      .then(([botMove]) => {
        if (cancelled || gameGenerationRef.current !== activeGen) return;
        if (botMove) {
          makeMove(botMove);
        }
      })
      .catch(() => {
        // Ignore cancelled bot errors
      });

    return () => {
      cancelled = true;
    };
  }, [isReplayMode, selectedBot, isGameOver, isViewingCurrent, game, botColor, moveHistory, makeMove]);

  // Run full-game Stockfish depth-13 analysis during replay if not deeply cached yet
  useEffect(() => {
    if (!isReplayMode || !replayGame || !isAnalysisOn || replayAnalyzedRef.current) return;
    const sourceMoves = initialReplayState?.moves;
    if (!sourceMoves || sourceMoves.length === 0) return;

    let cancelled = false;
    replayAnalyzedRef.current = true;

    const analyzeReplay = async () => {
      const updated = sourceMoves.map((m) => ({ ...m }));
      let fenBefore = replayGame.initialFen || new Chess().fen();

      for (let i = 0; i < updated.length; i++) {
        if (cancelled) return;
        const mv = updated[i];
        const { evalBefore, evalAfter } = await stockfish.evaluateMoveTransition(
          fenBefore,
          mv.fen,
          13
        );
        if (cancelled) return;

        const isCapture = mv.san.includes("x");
        const isCheck = mv.san.includes("+") || mv.san.includes("#");
        const isCheckmate = mv.san.includes("#");
        const promoMatch = mv.san.match(/=([QRBN])/i);
        const playedUci = `${mv.from}${mv.to}${promoMatch?.[1]?.toLowerCase() ?? ""}`;

        const classified = classifyMove(
          mv.ply,
          mv.san,
          mv.color,
          evalBefore,
          evalAfter,
          isCapture,
          isCheck,
          isCheckmate,
          { fenBefore, fenAfter: mv.fen, playedUci }
        );

        updated[i] = {
          ...mv,
          evalBefore,
          evalAfter,
          classification: classified.classification,
          accuracy: classified.accuracy,
        };
        fenBefore = mv.fen;

        // Progressive UI update so user sees live eval/classification progress
        setMoveHistory([...updated]);
        setWhiteAccuracy(calculateGameAccuracy(updated, "w"));
        setBlackAccuracy(calculateGameAccuracy(updated, "b"));
        if (currentMoveIndexRef.current === i) {
          setCurrentEval(evalAfter);
        }
      }

      if (cancelled) return;

      const nextWhiteAcc = calculateGameAccuracy(updated, "w");
      const nextBlackAcc = calculateGameAccuracy(updated, "b");

      setMoveHistory(updated);
      setWhiteAccuracy(nextWhiteAcc);
      setBlackAccuracy(nextBlackAcc);
      if (updated[currentMoveIndexRef.current]) {
        setCurrentEval(updated[currentMoveIndexRef.current].evalAfter);
      } else if (updated.length > 0) {
        setCurrentEval(updated[updated.length - 1].evalAfter);
      }

      if (getAuthToken()) {
        saveGameAnalysisApi(replayGame.id, {
          engineDepth: 13,
          whiteAccuracy: nextWhiteAcc,
          blackAccuracy: nextBlackAcc,
          moveEvaluations: updated,
        }).catch(() => {
          // Ignore cache write failures for public/shared replays
        });
      }
    };

    void analyzeReplay();

    return () => {
      cancelled = true;
    };
  }, [isReplayMode, replayGame, isAnalysisOn, initialReplayState]);

  // Check if moving from -> to is a legal pawn promotion
  const isPromotionMove = useCallback(
    (from: Square, to: Square): boolean => {
      const moves = game.moves({ square: from, verbose: true });
      return moves.some((m) => m.to === to && Boolean(m.promotion));
    },
    [game]
  );

  // Handle Drag & Drop move
  const onPieceDrop = useCallback(
    ({
      sourceSquare,
      targetSquare,
    }: {
      piece: { pieceType: string };
      sourceSquare: string;
      targetSquare: string | null;
    }): boolean => {
      if (pendingPromotion) return false;
      if (selectedBot && (game.turn() !== playerColor || isBotThinking)) {
        return false;
      }

      if (!targetSquare) {
        clearSelection();
        return false;
      }

      const fromSq = sourceSquare as Square;
      const toSq = targetSquare as Square;

      if (isPromotionMove(fromSq, toSq)) {
        setPendingPromotion({ from: fromSq, to: toSq, color: game.turn() });
        clearSelection();
        return false;
      }

      const moveSuccessful = makeMove({
        from: fromSq,
        to: toSq,
      });

      if (!moveSuccessful) {
        if (fromSq === toSq) {
          showLegalMovesForSquare(fromSq);
        } else {
          clearSelection();
        }
        return false;
      }

      return true;
    },
    [
      pendingPromotion,
      makeMove,
      clearSelection,
      showLegalMovesForSquare,
      isPromotionMove,
      selectedBot,
      game,
      playerColor,
      isBotThinking,
    ]
  );

  // Handle Square Clicks (Instant Click-to-move)
  const onSquareClick = useCallback(
    ({ square }: { square: string }) => {
      if (
        isGameOver ||
        !isViewingCurrent ||
        pendingPromotion ||
        (selectedBot && (game.turn() !== playerColor || isBotThinking))
      ) {
        clearSelection();
        return;
      }

      const sq = square as Square;
      const piece = game.get(sq);

      if (selectedSquare) {
        if (selectedSquare === sq) {
          clearSelection();
          return;
        }

        const moves = game.moves({ square: selectedSquare, verbose: true });
        const isValid = moves.some((m) => m.to === sq);

        if (isValid) {
          if (isPromotionMove(selectedSquare, sq)) {
            setPendingPromotion({ from: selectedSquare, to: sq, color: game.turn() });
            clearSelection();
            return;
          }

          makeMove({
            from: selectedSquare,
            to: sq,
          });
          return;
        }

        if (piece && piece.color === game.turn()) {
          showLegalMovesForSquare(sq);
          return;
        }

        clearSelection();
        return;
      }

      if (piece && piece.color === game.turn()) {
        showLegalMovesForSquare(sq);
      }
    },
    [
      game,
      isGameOver,
      isViewingCurrent,
      pendingPromotion,
      makeMove,
      isPromotionMove,
      selectedSquare,
      clearSelection,
      showLegalMovesForSquare,
      selectedBot,
      playerColor,
      isBotThinking,
    ]
  );

  // Complete a pending pawn promotion choice
  const handleSelectPromotion = useCallback(
    (piece: "q" | "n" | "r" | "b") => {
      if (!pendingPromotion) return;
      const { from, to } = pendingPromotion;
      setPendingPromotion(null);
      makeMove({ from, to, promotion: piece });
    },
    [pendingPromotion, makeMove]
  );

  // Keyboard shortcuts while promotion picker is open (Q/N/R/B or Escape to cancel)
  useEffect(() => {
    if (!pendingPromotion) return;
    const handleKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "escape") {
        setPendingPromotion(null);
      } else if (k === "q" || k === "n" || k === "r" || k === "b") {
        handleSelectPromotion(k);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [pendingPromotion, handleSelectPromotion]);

  // History Navigation
  const navigateToMove = (idx: number) => {
    setPendingPromotion(null);
    setCurrentMoveIndex(idx);
    if (idx === -1 || (idx >= 0 && moveHistory[idx])) {
      setGame(rebuildGameFromHistory(moveHistory, idx));
      if (idx >= 0 && moveHistory[idx]) {
        setLastMove({
          from: moveHistory[idx].from as Square,
          to: moveHistory[idx].to as Square,
        });
        setCurrentEval(moveHistory[idx].evalAfter);
      } else {
        setLastMove(null);
        setCurrentEval({ cp: 0 });
      }
    }
    setSelectedSquare(null);
    setLegalMoves([]);
  };

  const handleFirstMove = () => navigateToMove(-1);
  const handlePrevMove = () => {
    if (currentMoveIndex > -1) {
      navigateToMove(currentMoveIndex - 1);
    }
  };
  const handleNextMove = () => {
    if (currentMoveIndex < moveHistory.length - 1) {
      navigateToMove(currentMoveIndex + 1);
    }
  };
  const handleLastMove = () => navigateToMove(moveHistory.length - 1);

  // Auto Replay feature
  const handleTogglePlay = () => {
    if (isPlayingReplay) {
      setIsPlayingReplay(false);
      if (replayTimerRef.current) clearInterval(replayTimerRef.current);
    } else {
      setIsPlayingReplay(true);
      if (currentMoveIndex >= moveHistory.length - 1) {
        navigateToMove(-1);
      }
    }
  };

  useEffect(() => {
    if (!isPlayingReplay) return;

    replayTimerRef.current = setInterval(() => {
      setCurrentMoveIndex((prev) => {
        if (prev >= moveHistory.length - 1) {
          setIsPlayingReplay(false);
          if (replayTimerRef.current) clearInterval(replayTimerRef.current);
          return prev;
        }
        const next = prev + 1;
        if (moveHistory[next]) {
          setGame(rebuildGameFromHistory(moveHistory, next));
          setLastMove({
            from: moveHistory[next].from as Square,
            to: moveHistory[next].to as Square,
          });
          setCurrentEval(moveHistory[next].evalAfter);
        }
        return next;
      });
    }, 1000);

    return () => {
      if (replayTimerRef.current) clearInterval(replayTimerRef.current);
    };
  }, [isPlayingReplay, moveHistory, rebuildGameFromHistory]);

  // Flip board orientation
  const handleFlipBoard = () => {
    setBoardOrientation((prev) => (prev === "white" ? "black" : "white"));
  };

  // Export PGN
  const handleExportPgn = () => {
    const fullGame = rebuildGameFromHistory(moveHistory, moveHistory.length - 1);
    const pgn = replayGame?.pgn?.trim() ? replayGame.pgn : fullGame.pgn();
    const blob = new Blob([pgn || "*"], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = replayGame ? `chesscoin_${replayGame.id}.pgn` : `chess_game_${Date.now()}.pgn`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Share Game link
  const handleShare = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      alert("Game link copied to clipboard!");
    }
  };

  // Custom square styles (highlights & legal move dots)
  const customSquareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};

    if (selectedSquare) {
      styles[selectedSquare] = {
        backgroundColor: "rgba(6, 182, 212, 0.45)",
        boxShadow: "inset 0 0 0 2px #00bcd4",
      };
    }

    if (lastMove) {
      styles[lastMove.from] = {
        backgroundColor: "rgba(6, 182, 212, 0.22)",
      };
      styles[lastMove.to] = {
        backgroundColor: "rgba(6, 182, 212, 0.32)",
      };
    }

    legalMoves.forEach((sq) => {
      const hasPiece = game.get(sq);
      styles[sq] = {
        background: hasPiece
          ? "radial-gradient(circle, transparent 62%, rgba(6, 182, 212, 0.9) 64%, rgba(6, 182, 212, 0.9) 76%, transparent 78%)"
          : "radial-gradient(circle, rgba(6, 182, 212, 0.8) 25%, transparent 27%)",
        cursor: "pointer",
      };
    });

    return styles;
  }, [selectedSquare, lastMove, legalMoves, game]);

  // Dynamic Board Sizing
  const viewContainerRef = useRef<HTMLDivElement>(null);
  const playLayout = usePlayBoardLayout(viewContainerRef, isReplayMode);
  const [replayBoardSize, setReplayBoardSize] = useState<number>(() => {
    if (typeof window !== "undefined") {
      const h = window.innerHeight;
      const w = window.innerWidth;
      return Math.max(280, Math.min(h - 160, w - 300, 560));
    }
    return 480;
  });

  useEffect(() => {
    if (!isReplayMode) return;
    const calculateSize = () => {
      if (!viewContainerRef.current) return;
      const rect = viewContainerRef.current.getBoundingClientRect();
      const availableHeight = rect.height || window.innerHeight;
      const availableWidth = rect.width || window.innerWidth - 240;

      const verticalOverhead = 148;
      const maxH = Math.max(260, availableHeight - verticalOverhead);

      let horizontalOverhead = 24;
      if (isAnalysisOn && !isFocusMode) {
        horizontalOverhead = 392;
      } else if (isAnalysisOn && isFocusMode) {
        horizontalOverhead = 66;
      }

      const maxW = Math.max(260, availableWidth - horizontalOverhead);
      let size = Math.floor(Math.min(maxH, maxW));

      const maxCap = isAnalysisOn
        ? isFocusMode
          ? 620
          : 520
        : isFocusMode
        ? 740
        : 640;

      size = Math.min(size, maxCap);
      setReplayBoardSize((prev) => (prev !== size ? size : prev));
    };

    calculateSize();

    const observer = new ResizeObserver(() => {
      calculateSize();
    });

    if (viewContainerRef.current) {
      observer.observe(viewContainerRef.current);
    }
    window.addEventListener("resize", calculateSize);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", calculateSize);
    };
  }, [isReplayMode, isAnalysisOn, isFocusMode]);

  const effectiveBoardSize = isReplayMode ? replayBoardSize : playLayout.boardSize;
  const totalBoardColumnWidth = isReplayMode
    ? isAnalysisOn
      ? effectiveBoardSize + 56
      : effectiveBoardSize + 16
    : effectiveBoardSize + 18;

  // Memoized options passed to react-chessboard
  const chessboardOptions = useMemo(
    () => ({
      position: game.fen(),
      boardOrientation,
      onPieceDrop,
      onSquareClick,
      onPieceDrag: ({ square }: { square?: string | null }) => {
        if (square) showLegalMovesForSquare(square as Square);
      },
      onPieceDragCancel: clearSelection,
      canDragPiece: ({ piece }: { piece: { pieceType: string } }) => {
        if (isGameOver || !isViewingCurrent || Boolean(pendingPromotion)) return false;
        if (selectedBot && (game.turn() !== playerColor || isBotThinking)) return false;
        return piece.pieceType.startsWith(game.turn());
      },
      pieces: defaultPieces,
      boardStyle: {
        width: "100%",
        height: "100%",
        borderRadius: "0.75rem",
        boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.5)",
      },
      draggingPieceStyle: {
        transform: "scale(1.15)",
        cursor: "grabbing",
        transition: "none",
        willChange: "transform",
        zIndex: 100,
      },
      draggingPieceGhostStyle: {
        opacity: 0.35,
      },
      lightSquareStyle: { backgroundColor: "#cdd9e5" },
      darkSquareStyle: { backgroundColor: "#476685" },
      squareStyles: customSquareStyles,
      animationDurationInMs: 220,
      showNotation: true,
      darkSquareNotationStyle: { color: "#cdd9e5", fontWeight: 700, fontSize: "10px" },
      lightSquareNotationStyle: { color: "#476685", fontWeight: 700, fontSize: "10px" },
    }),
    [
      game,
      boardOrientation,
      onPieceDrop,
      onSquareClick,
      showLegalMovesForSquare,
      clearSelection,
      isGameOver,
      isViewingCurrent,
      pendingPromotion,
      selectedBot,
      playerColor,
      isBotThinking,
      customSquareStyles,
    ]
  );

  // Determine top & bottom player cards dynamically based on board orientation
  const topColor: "w" | "b" = boardOrientation === "white" ? "b" : "w";
  const bottomColor: "w" | "b" = boardOrientation === "white" ? "w" : "b";

  const renderPlayerCardProps = (color: "w" | "b") => {
    const side: "White" | "Black" = color === "w" ? "White" : "Black";
    const capturedPieces = color === "w" ? capturedByWhite : capturedByBlack;

    if (isReplayMode && replayGame) {
      const sideMeta = color === "w" ? replayGame.white : replayGame.black;
      const isBotSide = Boolean(selectedBot) && sideMeta.name === selectedBot?.name;
      if (isBotSide && selectedBot) {
        return {
          side,
          bot: selectedBot,
          rating: sideMeta.rating ?? selectedBot.rating,
          capturedPieces,
          isActiveTurn: false,
        };
      }
      return {
        side,
        playerName: sideMeta.name,
        rating: sideMeta.rating ?? undefined,
        capturedPieces,
        isActiveTurn: false,
      };
    }

    const isActiveTurn = liveTurn === color && !isGameOver;
    const clockMs = clocks[color];

    if (!selectedBot) {
      return {
        side,
        playerName: side,
        clockMs,
        isActiveTurn,
      };
    }

    const isBotSide = color === botColor;
    if (isBotSide) {
      return {
        side,
        playerName: selectedBot.name,
        rating: selectedBot.rating,
        clockMs,
        isActiveTurn,
      };
    }

    return {
      side,
      playerName,
      rating: playerRapidRating,
      clockMs,
      isActiveTurn,
    };
  };

  const whiteDisplayName = isReplayMode && replayGame
    ? replayGame.white.name
    : selectedBot
    ? playerColor === "w"
      ? playerName
      : selectedBot.name
    : "White";
  const blackDisplayName = isReplayMode && replayGame
    ? replayGame.black.name
    : selectedBot
    ? playerColor === "b"
      ? playerName
      : selectedBot.name
    : "Black";

  return (
    <div
      ref={viewContainerRef}
      className={
        isReplayMode
          ? `flex flex-col lg:flex-row items-center justify-center w-full h-full max-h-screen overflow-hidden select-none transition-all duration-300 ${
              isAnalysisOn && !isFocusMode ? "gap-4 xl:gap-6" : "gap-0"
            }`
          : "flex flex-col lg:flex-row items-center justify-center w-full h-full gap-5 xl:gap-7 select-none"
      }
    >
      {/* MAIN CHESSBOARD COLUMN */}
      <div
        className={`flex flex-col justify-center items-center shrink-0 transition-all duration-200 ${
          isReplayMode ? "space-y-1" : "space-y-2"
        }`}
        style={{ width: totalBoardColumnWidth }}
      >
        {/* 1. Top Player Card */}
        <div className="w-full">
          <PlayerCard minimal={!isReplayMode} {...renderPlayerCardProps(topColor)} />
        </div>

        {/* 2. Chessboard Container with optional Vertical Evaluation Bar */}
        <div className="w-full rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-2 shadow-2xl flex items-center justify-center gap-2 sm:gap-2.5 relative">
          <div className="pointer-events-none absolute -left-10 top-1/2 -translate-y-1/2 w-48 h-48 bg-cyan-500/10 blur-[80px]" />

          {isReplayMode && isAnalysisOn && (
            <div
              style={{ height: effectiveBoardSize }}
              className="shrink-0 flex items-stretch pl-1 sm:pl-1.5 animate-in fade-in duration-200"
            >
              <EvalBar
                scoreCp={currentEval.cp}
                mate={currentEval.mate}
                gameResult={gameResult}
                isGameOver={isGameOver}
              />
            </div>
          )}

          {/* Main Chessboard Frame */}
          <div
            ref={boardFrameRef}
            style={{ width: effectiveBoardSize, height: effectiveBoardSize }}
            className="rounded-xl overflow-hidden shadow-2xl border border-zinc-700/60 relative shrink-0"
          >
            <Chessboard options={chessboardOptions} />

            {/* Pawn Promotion Selector Overlay */}
            {pendingPromotion && (() => {
              const fileIdx = "abcdefgh".indexOf(pendingPromotion.to[0]);
              const colIdx = boardOrientation === "white" ? fileIdx : 7 - fileIdx;
              const isAtTop =
                (boardOrientation === "white" && pendingPromotion.color === "w") ||
                (boardOrientation === "black" && pendingPromotion.color === "b");
              const options: { key: "q" | "n" | "r" | "b"; label: string; pieceKey: keyof typeof defaultPieces }[] = [
                { key: "q", label: "Queen", pieceKey: `${pendingPromotion.color}Q` as keyof typeof defaultPieces },
                { key: "n", label: "Knight", pieceKey: `${pendingPromotion.color}N` as keyof typeof defaultPieces },
                { key: "r", label: "Rook", pieceKey: `${pendingPromotion.color}R` as keyof typeof defaultPieces },
                { key: "b", label: "Bishop", pieceKey: `${pendingPromotion.color}B` as keyof typeof defaultPieces },
              ];
              const orderedOptions = isAtTop ? options : [...options].reverse();

              return (
                <div
                  className="absolute inset-0 bg-black/50 backdrop-blur-[1px] z-30 animate-in fade-in duration-150"
                  onClick={() => setPendingPromotion(null)}
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      left: `${colIdx * 12.5}%`,
                      width: "12.5%",
                      top: isAtTop ? 0 : undefined,
                      bottom: !isAtTop ? 0 : undefined,
                    }}
                    className="absolute flex flex-col bg-[#0c101a]/95 border border-cyan-400/70 rounded-xl shadow-2xl shadow-cyan-500/20 overflow-hidden"
                  >
                    {!isAtTop && (
                      <button
                        type="button"
                        onClick={() => setPendingPromotion(null)}
                        title="Cancel promotion (Esc)"
                        aria-label="Cancel promotion"
                        className="w-full py-1 bg-zinc-900/90 hover:bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center border-b border-zinc-800 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {orderedOptions.map(({ key, label, pieceKey }) => {
                      const PieceSvg = defaultPieces[pieceKey];
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleSelectPromotion(key)}
                          title={`Promote to ${label} (${key.toUpperCase()})`}
                          aria-label={`Promote to ${label}`}
                          className="aspect-square w-full p-1.5 flex items-center justify-center hover:bg-cyan-500/25 active:scale-95 transition cursor-pointer relative group"
                        >
                          <PieceSvg />
                        </button>
                      );
                    })}

                    {isAtTop && (
                      <button
                        type="button"
                        onClick={() => setPendingPromotion(null)}
                        title="Cancel promotion (Esc)"
                        aria-label="Cancel promotion"
                        className="w-full py-1 bg-zinc-900/90 hover:bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center border-t border-zinc-800 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Game Over Overlay */}
            {isGameOver && !isReplayMode && showGameOverModal && (
              <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-4 text-center z-20 animate-in fade-in duration-300">
                <button
                  type="button"
                  onClick={() => setShowGameOverModal(false)}
                  aria-label="Inspect Board"
                  title="Inspect Board"
                  className="absolute top-3 right-3 p-1.5 rounded-lg bg-zinc-900/90 border border-zinc-700/80 text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
                <div className="w-12 h-12 rounded-xl bg-cyan-500/20 border border-cyan-400 flex items-center justify-center text-cyan-300 text-xl font-bold mb-2 shadow-lg shadow-cyan-500/20">
                  {gameResult.startsWith("1/2-1/2") ? "½" : "♚"}
                </div>
                <h3 className="text-lg font-extrabold text-white tracking-wide">
                  {gameResult.startsWith("1/2-1/2") ? "Draw" : "Game Over"}
                </h3>
                <p className="text-cyan-300 text-xs font-semibold mt-0.5">
                  Result: {gameResult}
                </p>
                {saveStatus !== "idle" && (
                  <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium">
                    {saveStatus === "saving" && (
                      <span className="inline-flex items-center gap-1 text-zinc-400">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Saving game to history...
                      </span>
                    )}
                    {saveStatus === "saved" && (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Saved to your history
                      </span>
                    )}
                    {saveStatus === "guest" && (
                      <span className="text-zinc-400">Sign in to save game history</span>
                    )}
                    {saveStatus === "error" && (
                      <span className="text-rose-400">Could not save game history</span>
                    )}
                  </div>
                )}
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handlePlayAgain}
                    className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold shadow-lg shadow-cyan-500/25 active:scale-95 transition cursor-pointer"
                  >
                    Play Again
                  </button>
                  {savedGameId && (
                    <button
                      type="button"
                      onClick={() => navigate(`/games/${savedGameId}`)}
                      className="px-3.5 py-2 rounded-xl border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-xs font-bold flex items-center gap-1.5 active:scale-95 transition cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Review Game</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 3. Bottom Player Card */}
        <div className="w-full">
          <PlayerCard minimal={!isReplayMode} {...renderPlayerCardProps(bottomColor)} />
        </div>

        {/* 4. Controls Toolbar (Replay / Analysis mode only) */}
        {isReplayMode && (
          <div className="w-full">
            <BoardControls
              canGoBack={currentMoveIndex > -1}
              canGoForward={currentMoveIndex < moveHistory.length - 1}
              isPlaying={isPlayingReplay}
              isGameOver={isGameOver}
              isFocusMode={isFocusMode}
              isAnalysisOn={isAnalysisOn}
              repetitionCount={currentRepetitionCount}
              activeBotName={selectedBot ? selectedBot.name : null}
              onOpenBotSelector={undefined}
              onToggleAnalysis={() => setIsAnalysisOn((prev) => !prev)}
              onToggleFocusMode={toggleFocusMode}
              onFirstMove={handleFirstMove}
              onPrevMove={handlePrevMove}
              onTogglePlay={handleTogglePlay}
              onNextMove={handleNextMove}
              onLastMove={handleLastMove}
              onFlipBoard={handleFlipBoard}
              onExportPgn={handleExportPgn}
              onShare={handleShare}
              onResign={handleResign}
            />
          </div>
        )}
      </div>

      {/* RIGHT COLUMN: Clean Moves section in play mode, or full analysis panels in replay mode */}
      {!isReplayMode ? (
        <div
          style={{ height: playLayout.rightColumnHeight }}
          className="w-full lg:w-[290px] xl:w-[330px] shrink-0 flex flex-col gap-3 min-h-[260px] lg:min-h-0"
        >
          <NotationLedger
            title="MOVES"
            showClassifications={false}
            showResultInHeader={isGameOver}
            emptyMessage="No moves yet"
            className="flex-1 min-h-0 max-h-[280px] lg:max-h-none"
            moves={moveHistory}
            currentMoveIndex={currentMoveIndex}
            onSelectMove={navigateToMove}
            result={gameResult === "In Progress" ? "*" : gameResult}
          />

          {!isViewingCurrent && (
            <button
              type="button"
              onClick={handleLastMove}
              className="w-full py-2 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-xs font-bold text-cyan-200 cursor-pointer shrink-0 transition"
            >
              Return to Current Position
            </button>
          )}

          {!isGameOver ? (
            <button
              type="button"
              onClick={() => {
                if (confirmResign) {
                  handleResign();
                } else {
                  setConfirmResign(true);
                }
              }}
              className={`w-full py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition ${
                confirmResign
                  ? "bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse"
                  : "border-zinc-800 bg-[#0c101a] hover:bg-zinc-900 text-zinc-300 hover:text-rose-400 hover:border-rose-500/30"
              }`}
            >
              <Flag className="h-3.5 w-3.5" />
              <span>{confirmResign ? "Click again to Confirm Resign" : "Resign"}</span>
            </button>
          ) : (
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handlePlayAgain}
                className="flex-1 py-2.5 px-3 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Play Again</span>
              </button>
              {savedGameId && (
                <button
                  type="button"
                  onClick={() => navigate(`/games/${savedGameId}`)}
                  className="flex-1 py-2.5 px-3 rounded-xl border border-zinc-800 bg-[#0c101a] hover:bg-zinc-900 text-xs font-semibold text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <Eye className="h-3.5 w-3.5 text-cyan-400" />
                  <span>Analyze</span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        isAnalysisOn &&
        !isFocusMode && (
          <div className="flex flex-col space-y-2 w-full lg:w-[300px] xl:w-[330px] shrink-0 animate-in fade-in duration-200">
            <PlayerAccuracyCard
              whiteAccuracy={whiteAccuracy}
              blackAccuracy={blackAccuracy}
              whiteName={whiteDisplayName}
              blackName={blackDisplayName}
            />

            <NotationLedger
              moves={moveHistory}
              currentMoveIndex={currentMoveIndex}
              onSelectMove={navigateToMove}
              result={gameResult === "In Progress" ? "1-0" : gameResult}
            />

            <MoveClassificationCard
              moves={moveHistory}
              whiteName={whiteDisplayName}
              blackName={blackDisplayName}
            />
          </div>
        )
      )}
    </div>
  );
};

export default ChessGameView;
