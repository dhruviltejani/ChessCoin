import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Chess, type Square } from "chess.js";
import { Chessboard, defaultPieces } from "react-chessboard";
import {
  ArrowUpDown,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Database,
  Eye,
  Loader2,
  Menu,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import Sidebar from "../components/Sidebar/Sidebar";
import { useCurrentPlayer } from "../hooks/useAuth";
import { useMoveNavigationKeys } from "../hooks/useMoveNavigationKeys";
import { useOutsideClick } from "../hooks/useOutsideClick";
import {
  backfillExplorerIndex,
  fetchExplorerPosition,
  fetchPlayerArchivesList,
  fetchPlayerMonthlyArchive,
} from "../lib/explorerApi";
import { queryKeys } from "../lib/queryClient";

interface ExplorerMoveEntry {
  san: string;
  from: Square;
  to: Square;
}

interface ExplorerLineState {
  fens: string[];
  moves: ExplorerMoveEntry[];
  index: number;
}

export const ExplorerPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { player, token: authToken } = useCurrentPlayer(location.state);
  const { cleanHandle, handle, user } = player;

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [line, setLine] = useState<ExplorerLineState>(() => ({
    fens: [new Chess().fen()],
    moves: [],
    index: 0,
  }));
  const lineRef = useRef<ExplorerLineState>(line);
  useEffect(() => {
    lineRef.current = line;
  }, [line]);
  const [boardOrientation, setBoardOrientation] = useState<"white" | "black">("white");
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [legalMoves, setLegalMoves] = useState<Square[]>([]);

  const workspaceRef = useRef<HTMLDivElement>(null);
  const boardFrameRef = useRef<HTMLDivElement>(null);
  const clearSelection = useCallback(() => {
    setSelectedSquare(null);
    setLegalMoves([]);
  }, []);
  useOutsideClick(boardFrameRef, Boolean(selectedSquare), clearSelection);
  const [boardLayout, setBoardLayout] = useState<{ size: number; isDesktop: boolean }>(() => {
    if (typeof window !== "undefined") {
      const h = window.innerHeight;
      const w = window.innerWidth;
      const isDesktop = w >= 1024;
      const maxH = Math.max(260, h - (isDesktop ? 168 : 196));
      const maxW = Math.max(260, isDesktop ? w - 680 : w - 40);
      return {
        size: Math.floor(Math.min(maxH, maxW, isDesktop ? 820 : 560)),
        isDesktop,
      };
    }
    return { size: 600, isDesktop: true };
  });

  useEffect(() => {
    const calculateSize = () => {
      const el = workspaceRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const isDesktop = window.innerWidth >= 1024;
      const availableH = isDesktop ? rect.height : window.innerHeight;
      const maxH = Math.max(260, availableH - (isDesktop ? 112 : 196));
      const maxW = Math.max(260, rect.width - (isDesktop ? 420 : 40));
      const cap = isDesktop ? 820 : 560;
      const size = Math.floor(Math.min(maxH, maxW, cap));

      setBoardLayout((prev) =>
        prev.size !== size || prev.isDesktop !== isDesktop ? { size, isDesktop } : prev
      );
    };

    calculateSize();
    const observer = new ResizeObserver(calculateSize);
    if (workspaceRef.current) {
      observer.observe(workspaceRef.current);
    }
    window.addEventListener("resize", calculateSize);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", calculateSize);
    };
  }, []);

  const currentFen = line.fens[line.index] ?? line.fens[0];
  const viewedMove = line.index > 0 ? line.moves[line.index - 1] ?? null : null;
  const canGoBack = line.index > 0;
  const canGoForward = line.index < line.fens.length - 1;
  const boardChess = useMemo(() => new Chess(currentFen), [currentFen]);

  const showLegalMovesForSquare = useCallback(
    (sq: Square): boolean => {
      const piece = boardChess.get(sq);
      if (piece && piece.color === boardChess.turn()) {
        setSelectedSquare(sq);
        setLegalMoves(
          boardChess
            .moves({ square: sq, verbose: true })
            .map((m) => m.to as Square)
        );
        return true;
      }
      return false;
    },
    [boardChess]
  );

  // Explorer stats & archives cached via React Query
  const [backfillError, setBackfillError] = useState<string | null>(null);
  const [selectedArchiveOverride, setSelectedArchiveOverride] = useState<string>("");

  const explorerQuery = useQuery({
    queryKey: queryKeys.explorerPosition(currentFen),
    queryFn: () => fetchExplorerPosition(currentFen),
    staleTime: 2 * 60_000,
  });

  const explorerStats = explorerQuery.data ?? null;
  const isLoadingStats = explorerQuery.isPending;
  const explorerQueryError = explorerQuery.isError
    ? explorerQuery.error instanceof Error
      ? explorerQuery.error.message
      : "Failed to load position stats"
    : null;
  const explorerError = backfillError || explorerQueryError;

  const archivesQuery = useQuery({
    queryKey: queryKeys.playerArchives(cleanHandle),
    queryFn: () => fetchPlayerArchivesList(cleanHandle),
    enabled: Boolean(cleanHandle),
  });

  const archiveUrls = useMemo(
    () => archivesQuery.data ?? [],
    [archivesQuery.data]
  );

  const selectedArchive = useMemo(() => {
    if (selectedArchiveOverride && archiveUrls.includes(selectedArchiveOverride)) {
      return selectedArchiveOverride;
    }
    return archiveUrls.length > 0 ? archiveUrls[archiveUrls.length - 1] : "";
  }, [archiveUrls, selectedArchiveOverride]);

  const archiveMatch = selectedArchive.match(/\/games\/(\d{4})\/(\d{2})$/);
  const archiveYear = archiveMatch?.[1] ?? "";
  const archiveMonth = archiveMatch?.[2] ?? "";

  const monthlyGamesQuery = useQuery({
    queryKey: queryKeys.playerMonthlyArchive(cleanHandle, archiveYear, archiveMonth),
    queryFn: () => fetchPlayerMonthlyArchive(cleanHandle, archiveYear, archiveMonth),
    enabled: Boolean(cleanHandle && archiveYear && archiveMonth),
  });

  const monthlyGames = useMemo(
    () => monthlyGamesQuery.data ?? [],
    [monthlyGamesQuery.data]
  );
  const isLoadingMonthlyGames =
    (Boolean(cleanHandle) && archivesQuery.isPending) ||
    (Boolean(cleanHandle && archiveYear && archiveMonth) && monthlyGamesQuery.isPending);
  const archiveError = monthlyGamesQuery.isError
    ? monthlyGamesQuery.error instanceof Error
      ? monthlyGamesQuery.error.message
      : "Failed to load monthly archive"
    : null;

  const backfillMutation = useMutation({
    mutationFn: backfillExplorerIndex,
    onMutate: () => {
      setBackfillError(null);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["explorerPosition"] });
      if (cleanHandle) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.playerArchives(cleanHandle),
        });
        void queryClient.invalidateQueries({
          queryKey: ["playerMonthlyArchive", cleanHandle],
        });
      }
    },
    onError: (err) => {
      setBackfillError(err instanceof Error ? err.message : "Backfill failed");
    },
  });

  const isBackfilling = backfillMutation.isPending;

  const commitLine = useCallback((next: ExplorerLineState) => {
    lineRef.current = next;
    setLine(next);
  }, []);

  const applyMove = useCallback(
    (move: string | { from: Square; to: Square; promotion?: "q" | "r" | "b" | "n" }) => {
      const current = lineRef.current;
      const fen = current.fens[current.index] ?? current.fens[0];
      const nextChess = new Chess(fen);
      try {
        const executed = nextChess.move(move);
        if (!executed) return false;
        const nextMove: ExplorerMoveEntry = {
          san: executed.san,
          from: executed.from as Square,
          to: executed.to as Square,
        };
        const existingNext = current.moves[current.index];
        const nextLine: ExplorerLineState =
          existingNext &&
          existingNext.san === nextMove.san &&
          existingNext.from === nextMove.from &&
          existingNext.to === nextMove.to
            ? { ...current, index: current.index + 1 }
            : {
                fens: [...current.fens.slice(0, current.index + 1), executed.after],
                moves: [...current.moves.slice(0, current.index), nextMove],
                index: current.index + 1,
              };
        commitLine(nextLine);
        clearSelection();
        return true;
      } catch {
        return false;
      }
    },
    [commitLine, clearSelection]
  );

  const handleJumpToIndex = useCallback(
    (targetIndex: number) => {
      const current = lineRef.current;
      const clamped = Math.max(0, Math.min(current.fens.length - 1, targetIndex));
      if (clamped === current.index) return;
      commitLine({ ...current, index: clamped });
      clearSelection();
    },
    [commitLine, clearSelection]
  );

  const handleStepBack = useCallback(() => {
    if (lineRef.current.index <= 0) return;
    handleJumpToIndex(lineRef.current.index - 1);
  }, [handleJumpToIndex]);

  const handleStepForward = useCallback(() => {
    const current = lineRef.current;
    if (current.index >= current.fens.length - 1) return;
    handleJumpToIndex(current.index + 1);
  }, [handleJumpToIndex]);

  const handleResetBoard = useCallback(() => {
    commitLine({ fens: [new Chess().fen()], moves: [], index: 0 });
    clearSelection();
  }, [commitLine, clearSelection]);

  useMoveNavigationKeys({
    onPrevMove: handleStepBack,
    onNextMove: handleStepForward,
  });

  const handleBackfill = () => {
    if (!authToken || backfillMutation.isPending) return;
    backfillMutation.mutate();
  };

  const customSquareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (viewedMove) {
      styles[viewedMove.from] = {
        backgroundColor: "rgba(6, 182, 212, 0.22)",
      };
      styles[viewedMove.to] = {
        backgroundColor: "rgba(6, 182, 212, 0.32)",
      };
    }
    if (selectedSquare) {
      styles[selectedSquare] = {
        backgroundColor: "rgba(6, 182, 212, 0.45)",
        boxShadow: "inset 0 0 0 2px #00bcd4",
      };
    }
    legalMoves.forEach((sq) => {
      const hasPiece = boardChess.get(sq);
      styles[sq] = {
        background: hasPiece
          ? "radial-gradient(circle, transparent 62%, rgba(6, 182, 212, 0.9) 64%, rgba(6, 182, 212, 0.9) 76%, transparent 78%)"
          : "radial-gradient(circle, rgba(6, 182, 212, 0.8) 25%, transparent 27%)",
        cursor: "pointer",
      };
    });
    return styles;
  }, [viewedMove, selectedSquare, legalMoves, boardChess]);

  const handleSidebarItemClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "explorer") return;
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  return (
    <div className="flex h-screen w-full bg-[#07090e] text-white overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-200 font-sans">
      <div className="hidden md:flex shrink-0">
        <Sidebar activeItem="explorer" onItemClick={handleSidebarItemClick} user={user} />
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
        <div className="relative h-full">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Close Sidebar"
            className="absolute top-4 right-3 text-zinc-400 hover:text-white z-50 p-1.5 rounded-lg bg-zinc-800/80 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          <Sidebar
            activeItem="explorer"
            onItemClick={(id) => {
              handleSidebarItemClick(id);
              setMobileSidebarOpen(false);
            }}
            user={user}
          />
        </div>
      </div>

      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-y-auto lg:overflow-hidden">
        <header className="flex items-center justify-between px-4 sm:px-6 py-2.5 border-b border-zinc-800/80 bg-[#080b11] sticky top-0 z-30 shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open Sidebar"
              className="md:hidden p-2 rounded-xl border border-zinc-800 bg-[#121622] text-zinc-300 cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <BookOpen className="h-4 w-4 text-cyan-400" />
            <h1 className="text-sm sm:text-base font-bold tracking-wider uppercase">
              Opening Explorer & Monthly Archives
            </h1>
          </div>

          {authToken && (
            <button
              type="button"
              onClick={() => handleBackfill()}
              disabled={isBackfilling}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-800 bg-[#121622] hover:border-cyan-500/40 text-xs font-semibold text-zinc-300 hover:text-white cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-cyan-400 ${isBackfilling ? "animate-spin" : ""}`} />
              <span>Sync Completed Games</span>
            </button>
          )}
        </header>

        <div
          ref={workspaceRef}
          className="flex-1 min-h-0 p-4 sm:p-5 lg:px-6 lg:py-4 max-w-[1760px] w-full flex flex-col lg:flex-row gap-6 items-start"
        >
          {/* LEFT: Interactive Exploration Board */}
          <div
            className="shrink-0 space-y-2 mx-auto lg:mx-0"
            style={{ width: boardLayout.size + 18 }}
          >
            <div className="w-full rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-2 shadow-2xl relative">
              <div className="pointer-events-none absolute -left-8 top-1/2 -translate-y-1/2 w-40 h-40 bg-cyan-500/10 blur-[80px]" />

              <div
                ref={boardFrameRef}
                style={{ width: boardLayout.size, height: boardLayout.size }}
                className="rounded-xl overflow-hidden shadow-2xl border border-zinc-700/60 relative"
              >
                <Chessboard
                  options={{
                    position: currentFen,
                    boardOrientation,
                    onPieceDrop: ({ sourceSquare, targetSquare }) => {
                      if (!targetSquare) {
                        clearSelection();
                        return false;
                      }
                      const ok = applyMove({
                        from: sourceSquare as Square,
                        to: targetSquare as Square,
                        promotion: "q",
                      });
                      if (!ok) {
                        if (sourceSquare === targetSquare) {
                          showLegalMovesForSquare(sourceSquare as Square);
                        } else {
                          clearSelection();
                        }
                      }
                      return ok;
                    },
                    onPieceDrag: ({ square }) => {
                      if (square) showLegalMovesForSquare(square as Square);
                    },
                    onPieceDragCancel: clearSelection,
                    onSquareClick: ({ square }) => {
                      const sq = square as Square;
                      if (selectedSquare) {
                        if (selectedSquare === sq) {
                          clearSelection();
                          return;
                        }
                        if (
                          applyMove({
                            from: selectedSquare,
                            to: sq,
                            promotion: "q",
                          })
                        ) {
                          return;
                        }
                        if (showLegalMovesForSquare(sq)) {
                          return;
                        }
                        clearSelection();
                        return;
                      }
                      showLegalMovesForSquare(sq);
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
                    animationDurationInMs: 180,
                    showNotation: true,
                    darkSquareNotationStyle: { color: "#cdd9e5", fontWeight: 700, fontSize: "10px" },
                    lightSquareNotationStyle: { color: "#476685", fontWeight: 700, fontSize: "10px" },
                  }}
                />
              </div>
            </div>

            <div className="rounded-xl bg-[#0c101a]/95 border border-zinc-800/80 px-3 py-2 flex items-center justify-between gap-2 shadow-md">
              <div className="text-xs font-mono text-zinc-400 flex items-center gap-1 min-w-0 flex-1 overflow-x-auto">
                {line.moves.length > 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleJumpToIndex(0)}
                      className={`px-1.5 py-0.5 rounded transition shrink-0 cursor-pointer ${
                        line.index === 0
                          ? "bg-cyan-500/20 text-cyan-300 font-bold"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      Start
                    </button>
                    {line.moves.map((mv, idx) => {
                      const targetIdx = idx + 1;
                      const isCurrent = line.index === targetIdx;
                      const isFuture = targetIdx > line.index;
                      return (
                        <button
                          key={`${idx}-${mv.san}`}
                          type="button"
                          onClick={() => handleJumpToIndex(targetIdx)}
                          className={`px-1 py-0.5 rounded transition shrink-0 cursor-pointer ${
                            isCurrent
                              ? "bg-cyan-500/20 text-cyan-300 font-bold"
                              : isFuture
                              ? "text-zinc-500 hover:text-zinc-300"
                              : "text-zinc-300 hover:text-white"
                          }`}
                        >
                          {idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}.${mv.san}` : mv.san}
                        </button>
                      );
                    })}
                  </>
                ) : (
                  <span>Starting Position</span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setBoardOrientation((prev) => (prev === "white" ? "black" : "white"))}
                  title="Flip Board"
                  aria-label="Flip Board"
                  className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white cursor-pointer"
                >
                  <ArrowUpDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleStepBack}
                  disabled={!canGoBack}
                  title="Previous Move (Left Arrow)"
                  aria-label="Previous Move"
                  className="px-2 sm:px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-300 hover:text-white disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Back</span>
                </button>
                <button
                  type="button"
                  onClick={handleStepForward}
                  disabled={!canGoForward}
                  title="Next Move (Right Arrow)"
                  aria-label="Next Move"
                  className="px-2 sm:px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-300 hover:text-white disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <span className="hidden sm:inline">Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleResetBoard}
                  disabled={line.moves.length === 0}
                  title="Reset Board"
                  aria-label="Reset Board"
                  className="px-2 sm:px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-300 hover:text-white disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span className="hidden sm:inline">Reset</span>
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT: Opening Move Stats + Monthly Archives */}
          <div
            className="flex-1 min-w-0 w-full flex flex-col gap-4 min-h-0"
            style={{ height: boardLayout.isDesktop ? boardLayout.size + 72 : undefined }}
          >
            {/* Opening Explorer Panel */}
            <section className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-4 sm:p-5 shadow-xl flex flex-col gap-3.5 min-h-0 lg:max-h-[52%]">
              <div className="flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-cyan-400" />
                  <h2 className="text-xs sm:text-sm font-bold tracking-wider uppercase text-white">
                    Position Database
                  </h2>
                </div>
                {explorerStats && (
                  <span className="text-xs font-mono text-zinc-400">
                    {explorerStats.totalGames.toLocaleString()} games from here
                  </span>
                )}
              </div>

              {explorerError ? (
                <p className="text-xs text-rose-400">{explorerError}</p>
              ) : isLoadingStats ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                  <span>Querying opening read model...</span>
                </div>
              ) : !explorerStats || explorerStats.moves.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-400 space-y-2">
                  <p>No recorded games reach this position yet.</p>
                  {authToken && (
                    <p className="text-zinc-500">
                      Play games or click &ldquo;Sync Completed Games&rdquo; to populate the opening tree.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
                  {explorerStats.moves.map((mv) => (
                    <button
                      key={mv.uci}
                      type="button"
                      onClick={() => applyMove(mv.san)}
                      className="w-full text-left rounded-xl border border-zinc-800/80 bg-[#111726]/70 hover:border-cyan-500/40 hover:bg-[#151d30] p-2.5 transition cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono font-bold text-white text-sm">
                            {mv.san}
                          </span>
                          <span className="text-[11px] text-zinc-400">
                            {mv.totalGames} game{mv.totalGames === 1 ? "" : "s"}
                          </span>
                          {mv.avgRating !== null && (
                            <span className="text-[10px] font-mono text-zinc-500">
                              Avg {mv.avgRating}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono space-x-2">
                          <span className="text-emerald-400">{mv.whiteWinPct}% W</span>
                          <span className="text-zinc-400">{mv.drawPct}% D</span>
                          <span className="text-rose-400">{mv.blackWinPct}% B</span>
                        </div>
                      </div>

                      {/* Win / Draw / Loss Bar */}
                      <div className="h-2 w-full rounded-full overflow-hidden flex bg-zinc-900">
                        <div
                          style={{ width: `${mv.whiteWinPct}%` }}
                          className="bg-emerald-400 h-full"
                        />
                        <div
                          style={{ width: `${mv.drawPct}%` }}
                          className="bg-zinc-500 h-full"
                        />
                        <div
                          style={{ width: `${mv.blackWinPct}%` }}
                          className="bg-rose-500 h-full"
                        />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Monthly Archive Explorer (Chess.com PubAPI style) */}
            <section className="rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 p-4 sm:p-5 shadow-xl flex-1 flex flex-col gap-3.5 min-h-[220px] lg:min-h-0">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-cyan-400" />
                  <h2 className="text-xs sm:text-sm font-bold tracking-wider uppercase text-white">
                    Monthly Archives ({handle})
                  </h2>
                </div>

                {archiveUrls.length > 0 && (
                  <select
                    value={selectedArchive}
                    onChange={(e) => setSelectedArchiveOverride(e.target.value)}
                    aria-label="Select archive month"
                    className="bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-1 text-xs font-mono text-zinc-300 outline-none focus:border-cyan-500/40"
                  >
                    {archiveUrls.map((url) => {
                      const label = url.split("/").slice(-2).join("/");
                      return (
                        <option key={url} value={url}>
                          {label}
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>

              {archiveError ? (
                <p className="text-xs text-rose-400">{archiveError}</p>
              ) : isLoadingMonthlyGames ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                  <span>Loading monthly archive...</span>
                </div>
              ) : archiveUrls.length === 0 ? (
                <p className="text-xs text-zinc-400">
                  No monthly archive buckets found for {handle} yet.
                </p>
              ) : (
                <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
                  {monthlyGames.map((g) => (
                    <div
                      key={g.uuid}
                      onClick={() => navigate(`/games/${g.uuid}`, { state: location.state })}
                      className="rounded-xl border border-zinc-800/80 bg-[#111726]/60 hover:border-cyan-500/40 p-3 flex items-center justify-between gap-3 cursor-pointer transition text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {g.white.username} vs {g.black.username}
                        </div>
                        <div className="text-[11px] text-zinc-400 font-mono truncate">
                          TCN: {g.tcn.slice(0, 18)}
                          {g.tcn.length > 18 ? "…" : ""} • {g.time_control}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 font-bold shrink-0">
                        <Eye className="h-3 w-3" />
                        <span>Replay</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ExplorerPage;
