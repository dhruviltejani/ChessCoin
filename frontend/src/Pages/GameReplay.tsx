import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Copy, Loader2, Menu, X } from "lucide-react";
import Sidebar from "../components/Sidebar/Sidebar";
import ChessGameView from "../components/chess/ChessGameView";
import { useCurrentPlayer } from "../hooks/useAuth";
import {
  copyGamePgn,
  fetchGameDetail,
  type GameDetailResponse,
} from "../lib/gamesApi";
import { copyTextToClipboard, formatTerminationReason } from "../lib/pgn";

export const GameReplayPage = () => {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [gameDetail, setGameDetail] = useState<GameDetailResponse | null>(null);
  const [loadedGameId, setLoadedGameId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pgnCopied, setPgnCopied] = useState(false);
  const [pgnCopyError, setPgnCopyError] = useState<string | null>(null);

  const { player } = useCurrentPlayer(location.state);
  const { displayName, user } = player;

  const isLoading = Boolean(id) && loadedGameId !== id;
  const effectiveError = !id ? "Missing game ID" : error;

  useEffect(() => {
    if (!id) return;

    let cancelled = false;

    fetchGameDetail(id)
      .then((detail) => {
        if (!cancelled) {
          setError(null);
          setGameDetail(detail);
          setLoadedGameId(id);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setGameDetail(null);
          setError(err instanceof Error ? err.message : "Failed to load game replay");
          setLoadedGameId(id);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleCopyGamePgn = async () => {
    if (!gameDetail) return;
    setPgnCopyError(null);
    try {
      if (gameDetail.pgn && gameDetail.pgn.trim()) {
        await copyTextToClipboard(gameDetail.pgn);
      } else {
        await copyGamePgn(gameDetail.id);
      }
      setPgnCopied(true);
      setTimeout(() => setPgnCopied(false), 2000);
    } catch (err) {
      setPgnCopyError(err instanceof Error ? err.message : "Failed to copy PGN");
      setTimeout(() => setPgnCopyError(null), 3000);
    }
  };

  const handleSidebarItemClick = (item: string) => {
    const target = item.toLowerCase();
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  return (
    <div className="flex h-screen w-full bg-[#07090e] text-white overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-200 font-sans">
      {!isFocusMode && (
        <div className="hidden md:flex shrink-0 animate-in fade-in duration-200">
          <Sidebar
            activeItem="home"
            onItemClick={handleSidebarItemClick}
            user={user}
          />
        </div>
      )}

      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm md:hidden animate-in fade-in duration-200"
        />
      )}

      <div
        className={`fixed inset-y-0 left-0 z-50 transform md:hidden transition-transform duration-300 ease-in-out ${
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
            activeItem="home"
            onItemClick={(item) => {
              handleSidebarItemClick(item);
              setMobileSidebarOpen(false);
            }}
            user={user}
          />
        </div>
      </div>

      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-y-auto lg:overflow-hidden">
        {/* Top Replay Header */}
        <header className="flex items-center justify-between px-4 py-2 border-b border-zinc-800/80 bg-[#080b11] shrink-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open Sidebar"
              className="md:hidden p-2 rounded-xl border border-zinc-800 bg-[#121622] text-zinc-300 hover:text-white cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate("/dashboard", { state: location.state })}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-zinc-800 bg-[#121622] text-xs font-semibold text-zinc-300 hover:text-white hover:border-zinc-700 transition cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back</span>
            </button>
            {gameDetail && (
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="truncate text-xs sm:text-sm font-semibold text-zinc-200 min-w-0">
                  {gameDetail.white.name}
                  <span className="text-zinc-500 mx-1.5">vs</span>
                  {gameDetail.black.name}
                </span>
                <span className="inline-flex items-center shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-bold leading-none bg-cyan-500/20 border border-cyan-400/50 text-cyan-200">
                  {gameDetail.result}
                  {gameDetail.termination
                    ? ` • ${formatTerminationReason(gameDetail.termination)}`
                    : ""}
                </span>
              </div>
            )}
          </div>

          {gameDetail && (
            <div className="flex items-center gap-2 shrink-0">
              {pgnCopyError && (
                <span className="text-[11px] text-rose-400 font-medium hidden md:inline">
                  {pgnCopyError}
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleCopyGamePgn()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer shrink-0 ${
                  pgnCopied
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "border-zinc-800 bg-[#121622] text-zinc-300 hover:text-white hover:border-cyan-500/40"
                }`}
              >
                {pgnCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="hidden sm:inline">Copied PGN</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-cyan-400" />
                    <span className="hidden sm:inline">Copy PGN</span>
                  </>
                )}
              </button>
            </div>
          )}
        </header>

        <div className="flex-1 min-h-0 flex items-start lg:items-center justify-center p-3 sm:p-4 lg:py-4 lg:px-6 w-full">
          {isLoading ? (
            <div className="flex flex-col items-center gap-3 text-zinc-400">
              <Loader2 className="h-7 w-7 animate-spin text-cyan-400" />
              <span className="text-sm font-medium">Loading game archive...</span>
            </div>
          ) : effectiveError || !gameDetail ? (
            <div className="max-w-md rounded-2xl bg-[#0c101a] border border-zinc-800 p-6 text-center space-y-3">
              <p className="text-sm font-semibold text-rose-400">
                {effectiveError || "Game not found"}
              </p>
              <button
                type="button"
                onClick={() => navigate("/dashboard", { state: location.state })}
                className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold cursor-pointer"
              >
                Return to Dashboard
              </button>
            </div>
          ) : (
            <ChessGameView
              key={gameDetail.id}
              isFocusMode={isFocusMode}
              onToggleFocusMode={() => setIsFocusMode((prev) => !prev)}
              replayGame={gameDetail}
              playerName={displayName}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default GameReplayPage;
