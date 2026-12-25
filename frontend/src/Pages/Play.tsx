import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  BadgeCheck,
  BarChart2,
  Check,
  Copy,
  History,
  Hourglass,
  Link2,
  Loader2,
  MailCheck,
  Menu,
  Play as PlayIcon,
  Timer,
  UserPlus,
  X,
  Zap,
} from "lucide-react";
import Sidebar from "../components/Sidebar/Sidebar";
import { useCurrentPlayer } from "../hooks/useAuth";
import {
  fetchGameHistory,
  type TimeClass,
} from "../lib/gamesApi";
import {
  createChallengeGame,
  fetchActivePvpGame,
  fetchMyRatings,
  joinMatchmakingRest,
  leaveMatchmakingRest,
  type PvPGameMode,
  type PvpGameSnapshot,
} from "../lib/pvpApi";
import { fetchMyLeague } from "../lib/leaguesApi";
import { usePvpSocket } from "../hooks/usePvpSocket";
import { queryKeys } from "../lib/queryClient";

interface TimeControlPreset {
  tc: string;
  main: string;
  suffix?: string;
  pipeRight?: string;
  shortLabel: string;
  ctaLabel: string;
}

interface TimeControlModeConfig {
  id: TimeClass;
  title: string;
  subtitleTag: string;
  description: string;
  Icon: React.ComponentType<{ className?: string }>;
  fillIconWhenInactive?: boolean;
  accentTextClass: string;
  chipActiveClass: string;
  inactiveCtaTextClass: string;
  statIconClass: string;
  presets: [TimeControlPreset, TimeControlPreset, TimeControlPreset];
}

const TIME_CONTROL_MODES: TimeControlModeConfig[] = [
  {
    id: "bullet",
    title: "Bullet",
    subtitleTag: "HYPER-SPEED",
    description:
      "Ultra-fast instinctual play. Every millisecond commands supreme accuracy.",
    Icon: Zap,
    accentTextClass: "text-cyan-400",
    chipActiveClass: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
    inactiveCtaTextClass: "text-cyan-400",
    statIconClass: "text-cyan-400",
    presets: [
      { tc: "60+0", main: "1", suffix: "MIN", shortLabel: "1 min", ctaLabel: "Start Quick Bullet" },
      { tc: "60+1", main: "1", pipeRight: "1", shortLabel: "1|1", ctaLabel: "Start Bullet (1|1)" },
      { tc: "120+1", main: "2", pipeRight: "1", shortLabel: "2|1", ctaLabel: "Start Bullet (2|1)" },
    ],
  },
  {
    id: "blitz",
    title: "Blitz",
    subtitleTag: "TACTICAL FIRE",
    description:
      "The heart of competitive online chess. Dynamic stakes, rapid calculations.",
    Icon: Zap,
    fillIconWhenInactive: true,
    accentTextClass: "text-cyan-400",
    chipActiveClass: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
    inactiveCtaTextClass: "text-cyan-400",
    statIconClass: "text-cyan-400",
    presets: [
      { tc: "180+0", main: "3", suffix: "MIN", shortLabel: "3 min", ctaLabel: "Start Blitz (3 min)" },
      { tc: "180+2", main: "3", pipeRight: "2", shortLabel: "3|2", ctaLabel: "Start Blitz (3|2)" },
      { tc: "300+0", main: "5", pipeRight: "0", shortLabel: "5|0", ctaLabel: "Start Blitz (5|0)" },
    ],
  },
  {
    id: "rapid",
    title: "Rapid",
    subtitleTag: "STRATEGIC CALM",
    description:
      "Deep middle-game positional maneuvering with sufficient clock safety.",
    Icon: Timer,
    accentTextClass: "text-emerald-400",
    chipActiveClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
    inactiveCtaTextClass: "text-emerald-400",
    statIconClass: "text-emerald-400",
    presets: [
      { tc: "600+0", main: "10", suffix: "MIN", shortLabel: "10 min", ctaLabel: "Start Rapid Match" },
      { tc: "900+10", main: "15", pipeRight: "10", shortLabel: "15|10", ctaLabel: "Start Rapid (15|10)" },
      { tc: "600+5", main: "10", pipeRight: "5", shortLabel: "10|5", ctaLabel: "Start Rapid (10|5)" },
    ],
  },
  {
    id: "classical",
    title: "Classical",
    subtitleTag: "GRANDMASTER",
    description:
      "Uncompromising analytical depth, full tournament standard rules and pacing.",
    Icon: Hourglass,
    accentTextClass: "text-amber-400",
    chipActiveClass: "border-amber-500/40 bg-amber-500/10 text-amber-400",
    inactiveCtaTextClass: "text-amber-400",
    statIconClass: "text-amber-400",
    presets: [
      { tc: "1800+0", main: "30", suffix: "MIN", shortLabel: "30 min", ctaLabel: "Start Classical Match" },
      { tc: "3600+0", main: "60", pipeRight: "0", shortLabel: "60|0", ctaLabel: "Start Classical (60|0)" },
      { tc: "2700+45", main: "45", pipeRight: "45", shortLabel: "45|45", ctaLabel: "Start Classical (45|45)" },
    ],
  },
];

interface OnlineFriendPreview {
  id: string;
  name: string;
  status: string;
  statusColorClass: string;
  dotColorClass: string;
  avatarBgClass: string;
  initials: string;
}

const ONLINE_FRIENDS_PREVIEW: OnlineFriendPreview[] = [
  {
    id: "magnus",
    name: "MagnusFan99",
    status: "Ready in Lobby",
    statusColorClass: "text-emerald-400",
    dotColorClass: "bg-emerald-400",
    avatarBgClass: "from-sky-500/35 via-cyan-700/30 to-slate-900 text-cyan-200",
    initials: "MF",
  },
  {
    id: "tal",
    name: "TalTactics",
    status: "In Lobby • Blitz",
    statusColorClass: "text-emerald-400",
    dotColorClass: "bg-emerald-400",
    avatarBgClass: "from-amber-500/35 via-orange-700/30 to-slate-900 text-amber-200",
    initials: "TT",
  },
  {
    id: "sofia",
    name: "SofiaGambit",
    status: "Away • 1790 Elo",
    statusColorClass: "text-amber-400",
    dotColorClass: "bg-amber-400",
    avatarBgClass: "from-emerald-500/35 via-teal-700/30 to-slate-900 text-emerald-200",
    initials: "SG",
  },
];

interface SampleActivityItem {
  id: string;
  initials: string;
  avatarClass: string;
  opponentName: string;
  opponentRating: number;
  timeClass: TimeClass;
  modeLabel: string;
  movesCount: number;
  detailLabel: string;
  eloDelta: number;
  outcome: "win" | "loss" | "draw";
}

const SAMPLE_ACTIVITY_ITEMS: SampleActivityItem[] = [
  {
    id: "sample-1",
    initials: "VK",
    avatarClass: "bg-cyan-500/15 border-cyan-500/25 text-cyan-300",
    opponentName: "V_KramnikFan",
    opponentRating: 2140,
    timeClass: "blitz",
    modeLabel: "Blitz (3 min)",
    movesCount: 28,
    detailLabel: "Caro-Kann",
    eloDelta: 14,
    outcome: "win",
  },
  {
    id: "sample-2",
    initials: "AK",
    avatarClass: "bg-amber-500/15 border-amber-500/25 text-amber-300",
    opponentName: "Anatoly_77",
    opponentRating: 2215,
    timeClass: "bullet",
    modeLabel: "Bullet (1|1)",
    movesCount: 42,
    detailLabel: "Sicilian Defense",
    eloDelta: -8,
    outcome: "loss",
  },
  {
    id: "sample-3",
    initials: "SL",
    avatarClass: "bg-sky-500/15 border-sky-500/25 text-sky-300",
    opponentName: "Silver_Knight",
    opponentRating: 2090,
    timeClass: "rapid",
    modeLabel: "Rapid (10 min)",
    movesCount: 36,
    detailLabel: "Queen's Gambit",
    eloDelta: 11,
    outcome: "win",
  },
  {
    id: "sample-4",
    initials: "EL",
    avatarClass: "bg-emerald-500/15 border-emerald-500/25 text-emerald-300",
    opponentName: "Elena_Petrova",
    opponentRating: 2175,
    timeClass: "blitz",
    modeLabel: "Blitz (3|2)",
    movesCount: 54,
    detailLabel: "King's Indian",
    eloDelta: 18,
    outcome: "win",
  },
  {
    id: "sample-5",
    initials: "MX",
    avatarClass: "bg-rose-500/15 border-rose-500/25 text-rose-300",
    opponentName: "Maximus_Rex",
    opponentRating: 2198,
    timeClass: "bullet",
    modeLabel: "Bullet (1 min)",
    movesCount: 19,
    detailLabel: "French Defense",
    eloDelta: -12,
    outcome: "loss",
  },
];

const FALLBACK_STATS: Record<TimeClass, { rating: number; delta: number | null }> = {
  bullet: { rating: 1428, delta: 32 },
  blitz: { rating: 1542, delta: 14 },
  rapid: { rating: 1618, delta: null },
  classical: { rating: 1684, delta: -6 },
};

const AVATAR_TONES = [
  "bg-cyan-500/15 border-cyan-500/25 text-cyan-300",
  "bg-amber-500/15 border-amber-500/25 text-amber-300",
  "bg-sky-500/15 border-sky-500/25 text-sky-300",
  "bg-emerald-500/15 border-emerald-500/25 text-emerald-300",
  "bg-rose-500/15 border-rose-500/25 text-rose-300",
];

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return "OP";
  const parts = cleaned.split(/[\s_.-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function formatActivityTimeControl(timeClass: TimeClass, tc: string): string {
  const title = timeClass.charAt(0).toUpperCase() + timeClass.slice(1);
  const [baseRaw, incRaw] = tc.split("+");
  const baseSec = Number(baseRaw);
  const incSec = Number(incRaw ?? "0");
  if (!Number.isFinite(baseSec) || baseSec <= 0) return `${title} (${tc})`;
  const mins = Math.round(baseSec / 60);
  if (incSec === 0) return `${title} (${mins} min)`;
  return `${title} (${mins}|${incSec})`;
}

function formatTerminationLabel(termination: string, mode: string): string {
  const map: Record<string, string> = {
    checkmate: "Checkmate",
    resignation: "Resignation",
    time_forfeit: "Time Out",
    stalemate: "Stalemate",
    threefold_repetition: "Repetition",
    insufficient_material: "Insufficient Material",
    fifty_move_rule: "50-Move Rule",
    agreement: "Draw Agreement",
    abandoned: "Abandoned",
  };
  return map[termination] || (mode === "bot" ? "Bot Match" : "Completed");
}

function renderTimeClassMiniIcon(timeClass: TimeClass) {
  if (timeClass === "rapid") {
    return <Timer className="h-3.5 w-3.5 text-emerald-400 shrink-0" />;
  }
  if (timeClass === "classical") {
    return <Hourglass className="h-3.5 w-3.5 text-amber-400 shrink-0" />;
  }
  return <Zap className="h-3.5 w-3.5 text-cyan-400 shrink-0 fill-cyan-400/30" />;
}

const DEFAULT_SELECTED_PRESETS: Record<TimeClass, string> = {
  bullet: "60+0",
  blitz: "180+0",
  rapid: "600+0",
  classical: "1800+0",
};

function isTimeClass(value: string | null | undefined): value is TimeClass {
  return value === "bullet" || value === "blitz" || value === "rapid" || value === "classical";
}

function inferTimeClassFromTc(tc: string): TimeClass | null {
  const match = /^(\d+)\+(\d+)$/.exec(tc);
  if (!match) return null;
  const baseSec = Number(match[1]);
  const incSec = Number(match[2]);
  if (!Number.isFinite(baseSec) || !Number.isFinite(incSec)) return null;
  const estimated = baseSec + 40 * incSec;
  if (estimated < 180) return "bullet";
  if (estimated < 600) return "blitz";
  if (estimated < 1800) return "rapid";
  return "classical";
}

function resolveTimeSelectionFromSearch(search: string): {
  mode: TimeClass;
  presetByMode: Partial<Record<TimeClass, string>>;
} | null {
  const params = new URLSearchParams(search);
  const rawMode = params.get("mode")?.trim().toLowerCase();
  const rawTc = params.get("tc")?.trim().replace(/\s+/g, "+");

  if (!rawMode && !rawTc) return null;

  if (rawTc) {
    for (const modeConfig of TIME_CONTROL_MODES) {
      const matchedPreset = modeConfig.presets.find((p) => p.tc === rawTc);
      if (matchedPreset) {
        return {
          mode: isTimeClass(rawMode) ? rawMode : modeConfig.id,
          presetByMode: { [modeConfig.id]: matchedPreset.tc },
        };
      }
    }
    const inferredMode = isTimeClass(rawMode) ? rawMode : inferTimeClassFromTc(rawTc);
    if (inferredMode) {
      return {
        mode: inferredMode,
        presetByMode: {},
      };
    }
  }

  if (isTimeClass(rawMode)) {
    return {
      mode: rawMode,
      presetByMode: {},
    };
  }

  return null;
}

export const PlayPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const { player, token: authToken } = useCurrentPlayer(location.state);
  const { userId, displayName, avatarUrl, user } = player;

  // Mode and preset selection state (reads URL query params, defaults to Blitz 3 MIN)
  const urlSelection = useMemo(
    () => resolveTimeSelectionFromSearch(location.search),
    [location.search]
  );

  const locationStateObj =
    location.state && typeof location.state === "object"
      ? (location.state as { leagueMatch?: boolean })
      : null;

  const urlQueueParam = useMemo(() => {
    const q = new URLSearchParams(location.search).get("queue")?.trim().toLowerCase();
    if (q === "league") return "league" as const;
    if (q === "pvp" || q === "standard") return "pvp" as const;
    return locationStateObj?.leagueMatch ? ("league" as const) : null;
  }, [location.search, locationStateObj?.leagueMatch]);

  const [manualQueueMode, setManualQueueMode] = useState<{
    searchKey: string;
    queueMode: PvPGameMode;
  } | null>(null);

  const queueMode: PvPGameMode =
    manualQueueMode !== null && manualQueueMode.searchKey === location.search
      ? manualQueueMode.queueMode
      : (urlQueueParam ?? "pvp");

  const [manualSelection, setManualSelection] = useState<{
    searchKey: string;
    mode: TimeClass;
    presets: Record<TimeClass, string>;
  } | null>(null);

  const hasManualOverrideForCurrentSearch =
    manualSelection !== null && manualSelection.searchKey === location.search;

  const activeMode: TimeClass = hasManualOverrideForCurrentSearch
    ? manualSelection.mode
    : (urlSelection?.mode ?? "blitz");

  const selectedPresets: Record<TimeClass, string> = useMemo(
    () =>
      hasManualOverrideForCurrentSearch
        ? manualSelection.presets
        : {
            ...DEFAULT_SELECTED_PRESETS,
            ...urlSelection?.presetByMode,
          },
    [hasManualOverrideForCurrentSearch, manualSelection, urlSelection]
  );

  // Live matchmaking & data state (ratings, active game, and recent history cached via React Query)
  const [searchingTc, setSearchingTc] = useState<string | null>(null);
  const [matchError, setMatchError] = useState<string | null>(null);

  const activeGameQueryKey = queryKeys.activePvpGame(userId || "anon");

  const ratingsQuery = useQuery({
    queryKey: queryKeys.myRatings(userId || "anon"),
    queryFn: fetchMyRatings,
    enabled: Boolean(authToken),
  });

  const activeGameQuery = useQuery({
    queryKey: activeGameQueryKey,
    queryFn: fetchActivePvpGame,
    enabled: Boolean(authToken),
    staleTime: 15_000,
  });

  const recentHistoryQuery = useQuery({
    queryKey: queryKeys.gameHistory(userId || "anon", { limit: 20 }),
    queryFn: () => fetchGameHistory({ limit: 20 }),
    enabled: Boolean(authToken),
  });

  const myLeagueQuery = useQuery({
    queryKey: queryKeys.myLeague(userId || "anon"),
    queryFn: fetchMyLeague,
    enabled: Boolean(authToken),
    staleTime: 15_000,
  });

  const ratings = ratingsQuery.data ?? null;
  const historyItems = useMemo(
    () => recentHistoryQuery.data?.items ?? [],
    [recentHistoryQuery.data]
  );
  const isLoadingHistory = Boolean(authToken) && recentHistoryQuery.isPending;
  const activeOngoingGame = authToken ? (activeGameQuery.data ?? null) : null;

  // Friend challenge state
  const [selectedFriendId, setSelectedFriendId] = useState<string>("magnus");
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const [showGuestChallengePrompt, setShowGuestChallengePrompt] = useState(false);
  const [challengeInvite, setChallengeInvite] = useState<{
    gameId: string;
    invitePath: string;
    timeControlLabel: string;
    friendName: string;
  } | null>(null);
  const [copiedChallenge, setCopiedChallenge] = useState(false);

  const activeModeConfig = useMemo(
    () => TIME_CONTROL_MODES.find((m) => m.id === activeMode) ?? TIME_CONTROL_MODES[1],
    [activeMode]
  );

  const activePreset = useMemo(() => {
    const tc = selectedPresets[activeMode];
    return activeModeConfig.presets.find((p) => p.tc === tc) ?? activeModeConfig.presets[0];
  }, [activeMode, activeModeConfig, selectedPresets]);

  const selectedFriend = useMemo(
    () =>
      ONLINE_FRIENDS_PREVIEW.find((f) => f.id === selectedFriendId) ?? ONLINE_FRIENDS_PREVIEW[0],
    [selectedFriendId]
  );

  const createChallengeMutation = useMutation({
    mutationFn: (vars: {
      timeControl: string;
      rated: boolean;
      mode: PvPGameMode;
      preferredColor: "w" | "b" | "random";
      timeControlLabel: string;
      friendName: string;
    }) =>
      createChallengeGame({
        timeControl: vars.timeControl,
        rated: vars.rated,
        mode: vars.mode,
        preferredColor: vars.preferredColor,
      }),
    onMutate: () => {
      setChallengeError(null);
    },
    onSuccess: (challenge, vars) => {
      setChallengeInvite({
        gameId: challenge.gameId,
        invitePath: challenge.invitePath,
        timeControlLabel: vars.timeControlLabel,
        friendName: vars.friendName,
      });
      setCopiedChallenge(false);
    },
    onError: (err) => {
      setChallengeError(err instanceof Error ? err.message : "Failed to create challenge link");
    },
  });
  const isCreatingChallenge = createChallengeMutation.isPending;

  const searchingTcRef = useRef<string | null>(null);
  const matchedNavigatingRef = useRef(false);

  useEffect(() => {
    searchingTcRef.current = searchingTc;
  }, [searchingTc]);

  const { isConnected, joinQueue, leaveQueue } = usePvpSocket({
    authToken,
    onSnapshot: () => undefined,
    onMatchFound: (snap) => {
      matchedNavigatingRef.current = true;
      setSearchingTc(null);
      setMatchError(null);
      queryClient.setQueryData(activeGameQueryKey, snap);
      queryClient.setQueryData(queryKeys.livePvpGame(snap.gameId), snap);
      navigate(`/pvp/${snap.gameId}`, { state: location.state });
    },
    onActiveGame: (snap) => {
      queryClient.setQueryData(activeGameQueryKey, snap);
    },
    onActiveGameCleared: (clearedId) => {
      queryClient.setQueryData<PvpGameSnapshot | null>(activeGameQueryKey, (prev) =>
        prev?.gameId === clearedId ? null : prev
      );
    },
    onQueueJoined: (payload) => {
      setSearchingTc(payload.timeControl);
      setMatchError(null);
    },
    onQueueLeft: () => {
      setSearchingTc(null);
    },
    onPresenceUpdate: () => undefined,
    onOpponentNotice: () => undefined,
    onMoveRejected: () => undefined,
    onSocketError: (message) => {
      if (searchingTcRef.current) {
        setMatchError(message);
        setSearchingTc(null);
      }
    },
  });

  // Clean up matchmaking queue if user navigates away before match starts
  useEffect(() => {
    return () => {
      if (searchingTcRef.current && !matchedNavigatingRef.current) {
        leaveQueue();
        void leaveMatchmakingRest().catch(() => undefined);
      }
    };
  }, [leaveQueue]);

  const handleSidebarItemClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "play") return;
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  const handleSelectMode = (modeId: TimeClass) => {
    setManualSelection({
      searchKey: location.search,
      mode: modeId,
      presets: selectedPresets,
    });
  };

  const handleSelectPreset = (modeId: TimeClass, tc: string) => {
    setManualSelection({
      searchKey: location.search,
      mode: modeId,
      presets: {
        ...selectedPresets,
        [modeId]: tc,
      },
    });
  };

  const handleCancelMatchmaking = async () => {
    setSearchingTc(null);
    leaveQueue();
    try {
      await leaveMatchmakingRest();
    } catch {
      // Ignore cleanup errors
    }
  };

  const handleStartMatch = async (mode: TimeControlModeConfig) => {
    handleSelectMode(mode.id);
    const chosenTc = selectedPresets[mode.id] ?? mode.presets[0].tc;
    setMatchError(null);

    // Toggle cancel if user clicks the currently searching card
    if (searchingTc === chosenTc) {
      await handleCancelMatchmaking();
      return;
    }

    // If unauthenticated, send to sign in before starting matchmaking
    if (!authToken) {
      navigate("/signin", {
        state: { from: `/play?mode=${mode.id}&tc=${encodeURIComponent(chosenTc)}` },
      });
      return;
    }

    if (activeOngoingGame) {
      navigate(`/pvp/${activeOngoingGame.gameId}`, { state: location.state });
      return;
    }

    if (searchingTc && searchingTc !== chosenTc) {
      await handleCancelMatchmaking();
    }

    if (isConnected) {
      setSearchingTc(chosenTc);
      joinQueue(chosenTc, true, queueMode);
      return;
    }

    // Fallback to REST matchmaking if WebSocket is still connecting
    try {
      setSearchingTc(chosenTc);
      const res = await joinMatchmakingRest({
        timeControl: chosenTc,
        rated: true,
        mode: queueMode,
      });
      if (res.status === "matched" || res.status === "already_in_game") {
        matchedNavigatingRef.current = true;
        setSearchingTc(null);
        queryClient.setQueryData(activeGameQueryKey, res.game);
        queryClient.setQueryData(queryKeys.livePvpGame(res.game.gameId), res.game);
        navigate(`/pvp/${res.game.gameId}`, { state: location.state });
      }
    } catch (err) {
      setSearchingTc(null);
      setMatchError(err instanceof Error ? err.message : "Unable to start matchmaking");
    }
  };

  const handleChallengeFriend = async () => {
    setChallengeError(null);
    if (!authToken) {
      setShowGuestChallengePrompt((prev) => !prev);
      return;
    }

    if (createChallengeMutation.isPending) return;
    await createChallengeMutation
      .mutateAsync({
        timeControl: activePreset.tc,
        rated: true,
        mode: queueMode,
        preferredColor: "random",
        timeControlLabel: `${activeModeConfig.title} (${activePreset.shortLabel})`,
        friendName: selectedFriend.name,
      })
      .catch(() => undefined);
  };

  const handleCopyInviteUrl = () => {
    if (!challengeInvite || typeof window === "undefined") return;
    const url = `${window.location.origin}${challengeInvite.invitePath}`;
    void navigator.clipboard?.writeText(url);
    setCopiedChallenge(true);
    setTimeout(() => setCopiedChallenge(false), 2000);
  };

  // Compute YOUR STATS rows (real ratings + latest rated delta when signed in, design fallback when guest)
  const statRows = useMemo(() => {
    return TIME_CONTROL_MODES.map((mode) => {
      if (!authToken || !ratings) {
        const fb = FALLBACK_STATS[mode.id];
        return {
          mode,
          rating: fb.rating,
          delta: fb.delta,
        };
      }

      const classRating = ratings[mode.id].rating;
      const latestRatedMatch = historyItems.find(
        (item) => item.timeClass === mode.id && item.rated && item.ratingDelta !== 0
      );
      return {
        mode,
        rating: classRating,
        delta: latestRatedMatch ? latestRatedMatch.ratingDelta : null,
      };
    });
  }, [authToken, ratings, historyItems]);

  const recentMatches = useMemo(() => historyItems.slice(0, 5), [historyItems]);

  return (
    <div className="flex h-screen w-full bg-[#090b0f] text-white overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-200 font-sans">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex shrink-0">
        <Sidebar activeItem="play" onItemClick={handleSidebarItemClick} user={user} />
      </div>

      {/* Mobile Drawer Backdrop */}
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm md:hidden animate-in fade-in duration-200"
        />
      )}

      {/* Mobile Drawer */}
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
            activeItem="play"
            onItemClick={(id) => {
              handleSidebarItemClick(id);
              setMobileSidebarOpen(false);
            }}
            user={user}
          />
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto relative">
        {/* Top Atmospheric Teal Aura */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_60%_50%_at_30%_0%,rgba(0,188,212,0.12),transparent_75%)]"
        />

        {/* Mobile Header */}
        <header className="flex md:hidden items-center justify-between px-4 py-3 border-b border-white/[0.06] bg-[#080b11] sticky top-0 z-30">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open Sidebar"
            className="p-2 rounded-xl border border-zinc-800 bg-[#121622] text-zinc-300 hover:text-white cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-bold text-white tracking-wider text-base">
            CHESS<span className="text-cyan-400">COIN</span>
          </span>
          <div className="w-8 h-8 rounded-full bg-[#00bcd4] flex items-center justify-center text-zinc-950 font-bold text-xs overflow-hidden">
            {avatarUrl ? (
              <img src={avatarUrl} alt={displayName} className="w-full h-full object-cover" />
            ) : (
              displayName.charAt(0).toUpperCase()
            )}
          </div>
        </header>

        <div className="p-4 sm:p-6 lg:px-8 lg:py-7 max-w-[1680px] w-full space-y-6 relative z-10">
          {/* Page Header + Queue Mode Switcher */}
          <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-1.5">
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white uppercase">
                PLAY
              </h1>
              <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl leading-relaxed">
                {queueMode === "league"
                  ? "League Match Queue — Earn League Rating (LR) & weekly leaderboard LP. Standard Chess ELO is not affected."
                  : "Standard PvP Queue — Compete for official Bullet, Blitz, Rapid, and Classical Chess ELO."}
              </p>
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#12141a] p-1 self-start lg:self-auto">
              <button
                type="button"
                onClick={() => {
                  if (searchingTc) void handleCancelMatchmaking();
                  setManualQueueMode({ searchKey: location.search, queueMode: "pvp" });
                }}
                className={`rounded-lg px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                  queueMode === "pvp"
                    ? "bg-[#22d3ee] text-[#051821] shadow-sm"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Standard PvP (Chess ELO)
              </button>
              <button
                type="button"
                onClick={() => {
                  if (searchingTc) void handleCancelMatchmaking();
                  setManualQueueMode({ searchKey: location.search, queueMode: "league" });
                }}
                className={`rounded-lg px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                  queueMode === "league"
                    ? "bg-amber-400 text-[#1a1204] shadow-sm"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                League Match (LR &amp; LP)
              </button>
            </div>
          </header>

          {/* Optional Active Match / Queue / Error Banner */}
          {activeOngoingGame && (
            <div className="rounded-2xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-white">Active PvP Match in Progress</p>
                <p className="text-xs text-cyan-200">
                  {activeOngoingGame.white.name} vs {activeOngoingGame.black.name} ({activeOngoingGame.timeControl})
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  navigate(`/pvp/${activeOngoingGame.gameId}`, { state: location.state })
                }
                className="px-4 py-2 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 text-xs font-bold cursor-pointer self-start sm:self-auto"
              >
                Rejoin Match
              </button>
            </div>
          )}

          {matchError && (
            <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-rose-200">
              <span>{matchError}</span>
              <button
                type="button"
                onClick={() => setMatchError(null)}
                className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold text-white cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Main 8 + 4 Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* LEFT COLUMN: 2x2 Time Control Cards + Recent Quick Match Activity */}
            <div className="xl:col-span-8 space-y-6">
              {/* 2x2 Time Control Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {TIME_CONTROL_MODES.map((mode) => {
                  const isCardSelected = activeMode === mode.id;
                  const currentTc = selectedPresets[mode.id] ?? mode.presets[0].tc;
                  const currentPreset =
                    mode.presets.find((p) => p.tc === currentTc) ?? mode.presets[0];
                  const isSearchingThisCard = searchingTc === currentPreset.tc;
                  const ModeIcon = mode.Icon;

                  return (
                    <div
                      key={mode.id}
                      onClick={() => handleSelectMode(mode.id)}
                      className={`rounded-2xl p-5 flex flex-col justify-between transition-all duration-200 cursor-pointer relative overflow-hidden ${
                        isCardSelected
                          ? "bg-gradient-to-b from-[#132830] via-[#131820] to-[#12141a] border border-[#22d3ee]/45 shadow-[0_0_32px_-12px_rgba(34,211,238,0.3)]"
                          : "bg-[#12141a] border border-white/[0.07] hover:border-white/[0.14] hover:bg-[#151820]"
                      }`}
                    >
                      <div>
                        {/* Mode Icon Box */}
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                            isCardSelected
                              ? "bg-[#22d3ee] text-[#051821] shadow-[0_0_20px_rgba(34,211,238,0.35)]"
                              : "bg-[#191d27] border border-white/[0.06]"
                          }`}
                        >
                          <ModeIcon
                            className={`h-5 w-5 ${
                              isCardSelected
                                ? mode.id === "blitz" || mode.id === "bullet"
                                  ? "text-[#051821] fill-[#051821]"
                                  : "text-[#051821] stroke-[2.3]"
                                : `${mode.accentTextClass} ${
                                    mode.fillIconWhenInactive ? "fill-current" : ""
                                  }`
                            }`}
                          />
                        </div>

                        {/* Title + Inline Tag */}
                        <div className="mt-4 flex items-baseline gap-2.5 flex-wrap">
                          <h2 className="text-xl font-bold text-white tracking-tight">
                            {mode.title}
                          </h2>
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider ${
                              isCardSelected ? "text-cyan-400" : "text-zinc-500"
                            }`}
                          >
                            {mode.subtitleTag}
                          </span>
                        </div>

                        {/* Description */}
                        <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed min-h-[2.25rem]">
                          {mode.description}
                        </p>

                        {/* 3 Preset Chips */}
                        <div className="mt-4 grid grid-cols-3 gap-2.5">
                          {mode.presets.map((preset) => {
                            const isChipSelected = currentTc === preset.tc;
                            return (
                              <button
                                key={preset.tc}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSelectPreset(mode.id, preset.tc);
                                }}
                                className={`rounded-lg py-1.5 px-2 text-xs font-semibold border transition flex items-center justify-center cursor-pointer ${
                                  isChipSelected
                                    ? isCardSelected
                                      ? "bg-[#22d3ee] border-[#22d3ee] text-[#051821] font-bold shadow-sm"
                                      : mode.chipActiveClass
                                    : "bg-[#0d0f14] border-white/[0.06] text-zinc-300 hover:border-white/[0.15] hover:text-white"
                                }`}
                              >
                                {preset.suffix ? (
                                  <span className="inline-flex items-baseline gap-1">
                                    <span className="font-bold">{preset.main}</span>
                                    <span className="text-[10px] tracking-wider uppercase opacity-80">
                                      {preset.suffix}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center">
                                    <span className="font-bold">{preset.main}</span>
                                    <span className="opacity-40 mx-1">|</span>
                                    <span>{preset.pipeRight}</span>
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Start Match CTA Button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleStartMatch(mode);
                        }}
                        className={`mt-4 w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer ${
                          isSearchingThisCard
                            ? "bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200"
                            : isCardSelected
                            ? "bg-[#22d3ee] hover:bg-[#38e1f8] text-[#051821] shadow-[0_4px_24px_rgba(34,211,238,0.35)]"
                            : `bg-[#1c1f28] hover:bg-[#242834] border border-white/[0.06] ${mode.inactiveCtaTextClass}`
                        }`}
                      >
                        {isSearchingThisCard ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Searching {currentPreset.shortLabel}... (Cancel)</span>
                          </>
                        ) : (
                          <>
                            <PlayIcon
                              className={`h-3.5 w-3.5 ${
                                isCardSelected ? "fill-[#051821]" : ""
                              }`}
                            />
                            <span>{currentPreset.ctaLabel}</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Recent Quick Match Activity */}
              <section className="rounded-2xl bg-[#12141a] border border-white/[0.07] p-5">
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2.5">
                    <History className="h-4 w-4 text-cyan-400" />
                    <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">
                      Recent Quick Match Activity
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      navigate("/dashboard", {
                        state: { ...(location.state || {}), scrollToHistory: true },
                      })
                    }
                    className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer transition shrink-0"
                  >
                    <span>View All Past Games</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {authToken && isLoadingHistory ? (
                  <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                    <span>Loading recent matches...</span>
                  </div>
                ) : authToken && recentMatches.length === 0 ? (
                  <div className="py-8 text-center space-y-3 border-t border-white/[0.05]">
                    <p className="text-xs text-zinc-400">
                      No completed games yet. Select a time control above or challenge a ChessCoin bot to record your first game.
                    </p>
                    <button
                      type="button"
                      onClick={() => navigate("/bots", { state: location.state })}
                      className="px-4 py-2 rounded-xl bg-[#1c1f28] hover:bg-[#252a36] border border-white/[0.08] text-xs font-semibold text-cyan-300 cursor-pointer transition"
                    >
                      Browse Chess Bots
                    </button>
                  </div>
                ) : authToken ? (
                  <div className="divide-y divide-white/[0.05]">
                    {recentMatches.map((item, idx) => {
                      const initials = getInitials(item.opponentName);
                      const toneClass = AVATAR_TONES[idx % AVATAR_TONES.length];
                      const movesCount = Math.max(1, Math.ceil(item.plyCount / 2));
                      const outcomeLabel = item.outcome.toUpperCase();
                      const outcomeClass =
                        item.outcome === "win"
                          ? "bg-emerald-500/15 border-emerald-500/25 text-emerald-400"
                          : item.outcome === "loss"
                          ? "bg-rose-500/15 border-rose-500/25 text-rose-400"
                          : "bg-zinc-700/30 border-zinc-600/40 text-zinc-300";

                      return (
                        <div
                          key={item.gameId}
                          onClick={() =>
                            navigate(`/games/${item.gameId}`, { state: location.state })
                          }
                          className="py-3.5 first:pt-2 last:pb-1 flex items-center justify-between gap-3 hover:bg-white/[0.02] -mx-2 px-2 rounded-xl transition cursor-pointer group"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-full border flex items-center justify-center text-xs font-bold shrink-0 ${toneClass}`}
                            >
                              {initials}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-baseline gap-2">
                                <span className="text-sm font-semibold text-white truncate">
                                  {item.opponentName}
                                </span>
                                {item.opponentRating !== null && (
                                  <span className="text-xs font-mono text-zinc-500">
                                    {item.opponentRating}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 text-xs text-zinc-400 mt-0.5 truncate">
                                {renderTimeClassMiniIcon(item.timeClass)}
                                <span className="truncate">
                                  {formatActivityTimeControl(item.timeClass, item.timeControl)} •{" "}
                                  {movesCount} moves •{" "}
                                  {formatTerminationLabel(item.termination, item.mode)}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            {item.rated ? (
                              <span
                                className={`text-xs font-mono font-bold ${
                                  item.ratingDelta >= 0 ? "text-emerald-400" : "text-rose-400"
                                }`}
                              >
                                {item.ratingDelta >= 0
                                  ? `+${item.ratingDelta} ELO`
                                  : `${item.ratingDelta} ELO`}
                              </span>
                            ) : (
                              <span className="text-[11px] font-mono font-semibold text-zinc-500 uppercase">
                                UNRATED
                              </span>
                            )}

                            <span
                              className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${outcomeClass}`}
                            >
                              {outcomeLabel}
                            </span>

                            <button
                              type="button"
                              aria-label={`Analyze game vs ${item.opponentName}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/games/${item.gameId}`, { state: location.state });
                              }}
                              className="w-7 h-7 rounded-md bg-[#181b23] border border-white/[0.08] text-zinc-400 group-hover:text-cyan-300 group-hover:border-cyan-500/40 flex items-center justify-center transition cursor-pointer"
                            >
                              <BarChart2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.05]">
                    {SAMPLE_ACTIVITY_ITEMS.map((item) => {
                      const outcomeClass =
                        item.outcome === "win"
                          ? "bg-emerald-500/15 border-emerald-500/25 text-emerald-400"
                          : item.outcome === "loss"
                          ? "bg-rose-500/15 border-rose-500/25 text-rose-400"
                          : "bg-zinc-700/30 border-zinc-600/40 text-zinc-300";

                      return (
                        <div
                          key={item.id}
                          onClick={() => navigate("/signin")}
                          className="py-3.5 first:pt-2 last:pb-1 flex items-center justify-between gap-3 hover:bg-white/[0.02] -mx-2 px-2 rounded-xl transition cursor-pointer group"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-full border flex items-center justify-center text-xs font-bold shrink-0 ${item.avatarClass}`}
                            >
                              {item.initials}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-baseline gap-2">
                                <span className="text-sm font-semibold text-white truncate">
                                  {item.opponentName}
                                </span>
                                <span className="text-xs font-mono text-zinc-500">
                                  {item.opponentRating}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 text-xs text-zinc-400 mt-0.5 truncate">
                                {renderTimeClassMiniIcon(item.timeClass)}
                                <span className="truncate">
                                  {item.modeLabel} • {item.movesCount} moves • {item.detailLabel}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <span
                              className={`text-xs font-mono font-bold ${
                                item.eloDelta >= 0 ? "text-emerald-400" : "text-rose-400"
                              }`}
                            >
                              {item.eloDelta >= 0 ? `+${item.eloDelta} ELO` : `${item.eloDelta} ELO`}
                            </span>

                            <span
                              className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${outcomeClass}`}
                            >
                              {item.outcome.toUpperCase()}
                            </span>

                            <button
                              type="button"
                              aria-label={`View sample analysis for ${item.opponentName}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate("/signin");
                              }}
                              className="w-7 h-7 rounded-md bg-[#181b23] border border-white/[0.08] text-zinc-400 group-hover:text-cyan-300 group-hover:border-cyan-500/40 flex items-center justify-center transition cursor-pointer"
                            >
                              <BarChart2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* RIGHT COLUMN: Play with Friend + YOUR STATS */}
            <div className="xl:col-span-4 space-y-6">
              {/* Top Card: Play with Friend */}
              <div className="rounded-2xl bg-[#12141a] border border-white/[0.07] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserPlus className="h-4 w-4 text-cyan-400" />
                    <h2 className="text-sm sm:text-base font-bold text-white">
                      Play with Friend
                    </h2>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 border border-emerald-500/25 text-emerald-400">
                    7 Online
                  </span>
                </div>

                <p className="text-xs text-zinc-400 leading-relaxed">
                  Send an instant direct challenge link or invite a mutual friend from your active roster.
                </p>

                {/* Active Friends Avatar Strip */}
                <div className="flex items-center gap-3.5 pt-1">
                  <div className="flex items-center -space-x-2">
                    {ONLINE_FRIENDS_PREVIEW.map((friend) => {
                      const isActive = friend.id === selectedFriend.id;
                      return (
                        <button
                          key={friend.id}
                          type="button"
                          onClick={() => setSelectedFriendId(friend.id)}
                          title={`${friend.name} (${friend.status})`}
                          className={`relative w-9 h-9 rounded-full bg-gradient-to-br ${friend.avatarBgClass} flex items-center justify-center text-[11px] font-bold transition cursor-pointer ${
                            isActive
                              ? "ring-2 ring-cyan-400 z-10 scale-105"
                              : "ring-2 ring-[#12141a] hover:z-10 hover:ring-zinc-600"
                          }`}
                        >
                          <span>{friend.initials}</span>
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#12141a] ${friend.dotColorClass}`}
                          />
                        </button>
                      );
                    })}
                    <div className="w-9 h-9 rounded-full bg-[#1a1e28] border border-white/[0.08] ring-2 ring-[#12141a] flex items-center justify-center text-[11px] font-bold text-zinc-300">
                      +4
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">
                      {selectedFriend.name}
                    </div>
                    <div className={`text-[11px] font-medium truncate ${selectedFriend.statusColorClass}`}>
                      {selectedFriend.status}
                    </div>
                  </div>
                </div>

                {/* Challenge Friend Button */}
                <button
                  type="button"
                  disabled={isCreatingChallenge}
                  onClick={() => void handleChallengeFriend()}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#1c1f28] hover:bg-[#242834] border border-white/[0.08] text-xs sm:text-sm font-semibold text-white flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
                >
                  {isCreatingChallenge ? (
                    <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                  ) : (
                    <MailCheck className="h-4 w-4 text-zinc-300" />
                  )}
                  <span>
                    {isCreatingChallenge ? "Creating Invite..." : "Challenge Friend"}
                  </span>
                </button>

                {challengeError && (
                  <p className="text-xs text-rose-400">{challengeError}</p>
                )}

                {showGuestChallengePrompt && !authToken && (
                  <div className="rounded-xl bg-[#161920] border border-white/[0.07] p-3 space-y-2.5">
                    <p className="text-xs text-zinc-300">
                      Sign in to generate a live PvP invite link for {activeModeConfig.title} ({activePreset.shortLabel}).
                    </p>
                    <button
                      type="button"
                      onClick={() => navigate("/signin")}
                      className="w-full py-1.5 px-3 rounded-lg bg-[#22d3ee] text-[#051821] text-xs font-bold cursor-pointer"
                    >
                      Sign In
                    </button>
                  </div>
                )}

                {challengeInvite && (
                  <div className="rounded-xl bg-[#161920] border border-cyan-500/35 p-3 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-cyan-300 flex items-center gap-1.5">
                        <Link2 className="h-3.5 w-3.5" />
                        <span>{challengeInvite.timeControlLabel} Invite</span>
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        For {challengeInvite.friendName}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 rounded-lg bg-[#0d0f14] border border-white/[0.07] px-2.5 py-1.5 text-[11px] font-mono text-zinc-300">
                      <span className="truncate flex-1">
                        {typeof window !== "undefined"
                          ? `${window.location.origin}${challengeInvite.invitePath}`
                          : challengeInvite.invitePath}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyInviteUrl}
                        className="text-cyan-400 hover:text-cyan-300 font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedChallenge ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        navigate(challengeInvite.invitePath, { state: location.state })
                      }
                      className="w-full py-2 rounded-lg bg-[#22d3ee] hover:bg-[#38e1f8] text-[#051821] text-xs font-bold cursor-pointer transition"
                    >
                      Enter Match Room
                    </button>
                  </div>
                )}
              </div>

              {/* Bottom Card: YOUR STATS */}
              <div className="rounded-2xl bg-[#12141a] border border-white/[0.07] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    YOUR STATS
                  </h2>
                  <BadgeCheck className="h-4 w-4 text-cyan-400" />
                </div>

                {authToken && myLeagueQuery.data && (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 block">
                        {myLeagueQuery.data.currentTier?.name ?? "League Calibration"}
                      </span>
                      <span className="text-[11px] text-zinc-300">
                        Separate League Rating
                      </span>
                    </div>
                    <span className="text-sm font-extrabold font-mono text-amber-300 tabular-nums">
                      {myLeagueQuery.data.calibration.leagueRating.toLocaleString()} LR
                    </span>
                  </div>
                )}

                <div className="space-y-2.5">
                  {statRows.map(({ mode, rating, delta }) => {
                    const isSelected = activeMode === mode.id;
                    const StatIcon = mode.Icon;

                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => handleSelectMode(mode.id)}
                        className={`w-full rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 transition cursor-pointer text-left border ${
                          isSelected
                            ? "bg-[#12262e] border-[#00bcd4]/50 shadow-[0_0_16px_rgba(0,188,212,0.12)]"
                            : "bg-[#161920] border-white/[0.05] hover:border-white/[0.12] hover:bg-[#1a1d25]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <StatIcon
                            className={`h-4 w-4 shrink-0 ${
                              isSelected
                                ? "text-cyan-400 fill-cyan-400/20"
                                : `${mode.statIconClass} ${
                                    mode.fillIconWhenInactive ? "fill-current" : ""
                                  }`
                            }`}
                          />
                          <span
                            className={`text-sm font-semibold truncate ${
                              isSelected ? "text-cyan-300" : "text-zinc-200"
                            }`}
                          >
                            {mode.title}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0 font-mono">
                          <span
                            className={`text-sm font-bold ${
                              isSelected ? "text-cyan-300" : "text-white"
                            }`}
                          >
                            {rating.toLocaleString()}
                          </span>
                          {delta !== null && delta > 0 ? (
                            <span className="text-[11px] font-bold text-emerald-400 w-9 text-right">
                              ▲ +{delta}
                            </span>
                          ) : delta !== null && delta < 0 ? (
                            <span className="text-[11px] font-bold text-rose-400 w-9 text-right">
                              ▼ {delta}
                            </span>
                          ) : (
                            <span className="text-[11px] font-bold text-zinc-500 w-9 text-right">
                              -
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PlayPage;
