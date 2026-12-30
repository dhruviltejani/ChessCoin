import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  Loader2,
  Menu,
  MessageSquare,
  Search,
  Swords,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import Sidebar from "@/components/Sidebar/Sidebar";
import { getChessPiece } from "@/components/chessPieces";
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
} from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentPlayer } from "@/hooks/useAuth";
import {
  fetchFriendsOverview,
  respondToFriendRequestApi,
  searchPlayersDirectoryApi,
  sendFriendRequestApi,
  type FriendPresenceStatus,
  type FriendsOverviewResponse,
  type PlayerDirectoryEntry,
} from "@/lib/friendsApi";
import { createChallengeGame, createPvpSocket } from "@/lib/pvpApi";
import { queryKeys } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

function computeInitials(name: string): string {
  const parts = name
    .trim()
    .replace(/[^a-zA-Z0-9\s_]/g, " ")
    .split(/[\s_]+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (name.trim().slice(0, 2) || "P").toUpperCase();
}

function getPresenceMeta(presence: FriendPresenceStatus): {
  label: string;
  textClass: string;
  dotClass: string;
} {
  switch (presence) {
    case "online":
      return {
        label: "Online",
        textClass: "text-emerald-400",
        dotClass: "bg-emerald-400 ring-[#0d121d]",
      };
    case "in_game":
      return {
        label: "In-Game",
        textClass: "text-amber-400",
        dotClass: "bg-amber-400 ring-[#0d121d]",
      };
    case "offline":
    default:
      return {
        label: "Offline",
        textClass: "text-zinc-400",
        dotClass: "bg-zinc-500 ring-[#0d121d]",
      };
  }
}

export const FriendsPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { player, isAuthenticated } = useCurrentPlayer(location.state);
  const { userId, displayName, avatarUrl, user } = player;

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [friendFilter, setFriendFilter] = useState<"all" | "online">("all");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const overviewQuery = useQuery<FriendsOverviewResponse>({
    queryKey: queryKeys.friendsOverview(userId || "anon"),
    queryFn: fetchFriendsOverview,
    enabled: isAuthenticated,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

  const searchQuery = useQuery<PlayerDirectoryEntry[]>({
    queryKey: queryKeys.friendsSearch(userId || "anon", submittedQuery),
    queryFn: () => searchPlayersDirectoryApi(submittedQuery, 12),
    enabled: isAuthenticated && submittedQuery.trim().length > 0,
    staleTime: 15_000,
  });

  // Real-time Socket.IO listener for incoming/accepted friend requests
  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    const socket = createPvpSocket();
    const handleFriendsUpdated = () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.friendsOverview(userId),
      });
      if (submittedQuery.trim()) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.friendsSearch(userId, submittedQuery),
        });
      }
    };
    socket.on("friends_updated", handleFriendsUpdated);
    return () => {
      socket.off("friends_updated", handleFriendsUpdated);
      socket.disconnect();
    };
  }, [isAuthenticated, userId, submittedQuery, queryClient]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = setTimeout(() => {
      setSubmittedQuery(trimmed);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!feedbackBanner) return;
    const timer = setTimeout(() => setFeedbackBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [feedbackBanner]);

  const sendRequestMutation = useMutation({
    mutationFn: (vars: { handle: string; displayName: string; userId: string }) =>
      sendFriendRequestApi(vars.handle),
    onMutate: (vars) => {
      setBusyKey(`send:${vars.userId}`);
    },
    onSuccess: (res, vars) => {
      setFeedbackBanner({
        tone: "success",
        text: `Friend request sent to ${vars.displayName} (@${res.targetHandle}).`,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.friendsOverview(userId || "anon"),
      });
      if (submittedQuery.trim()) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.friendsSearch(userId || "anon", submittedQuery),
        });
      }
    },
    onError: (err) => {
      setFeedbackBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to send friend request",
      });
    },
    onSettled: () => {
      setBusyKey(null);
    },
  });

  const respondMutation = useMutation({
    mutationFn: (vars: {
      friendshipId: string;
      action: "accept" | "decline";
      displayName: string;
    }) => respondToFriendRequestApi(vars.friendshipId, vars.action),
    onMutate: (vars) => {
      setBusyKey(`req:${vars.friendshipId}`);
    },
    onSuccess: (res, vars) => {
      setFeedbackBanner({
        tone: "success",
        text:
          res.status === "accepted"
            ? `${vars.displayName} was added to your friends list.`
            : `Declined friend request from ${vars.displayName}.`,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.friendsOverview(userId || "anon"),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.inbox(userId || "anon", "all"),
      });
      if (submittedQuery.trim()) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.friendsSearch(userId || "anon", submittedQuery),
        });
      }
    },
    onError: (err) => {
      setFeedbackBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Could not respond to friend request",
      });
    },
    onSettled: () => {
      setBusyKey(null);
    },
  });

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedQuery(searchInput.trim());
  };

  const handleChallengeFriend = async (
    friendUserId: string,
    friendName: string
  ) => {
    setBusyKey(`challenge:${friendUserId}`);
    try {
      const challenge = await createChallengeGame({
        timeControl: "300+0",
        rated: false,
        mode: "pvp",
        preferredColor: "random",
      });
      navigate(`/pvp/${challenge.gameId}`, {
        state: {
          ...(location.state && typeof location.state === "object"
            ? location.state
            : {}),
          challengedFriendName: friendName,
        },
      });
    } catch {
      navigate("/play", { state: location.state });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSidebarItemClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "friends") return;
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  const directoryPlayers = useMemo(() => {
    if (submittedQuery.trim().length > 0) {
      return searchQuery.data ?? [];
    }
    return overviewQuery.data?.directory ?? [];
  }, [submittedQuery, searchQuery.data, overviewQuery.data?.directory]);

  const incomingRequests = overviewQuery.data?.incomingRequests ?? [];
  const allFriends = useMemo(
    () => overviewQuery.data?.friends ?? [],
    [overviewQuery.data?.friends]
  );

  const visibleFriends = useMemo(() => {
    if (friendFilter === "online") {
      return allFriends.filter(
        (f) => f.presence === "online" || f.presence === "in_game"
      );
    }
    return allFriends;
  }, [allFriends, friendFilter]);

  const onlineCount = useMemo(
    () =>
      allFriends.filter(
        (f) => f.presence === "online" || f.presence === "in_game"
      ).length,
    [allFriends]
  );

  const isDirectoryLoading =
    submittedQuery.trim().length > 0
      ? searchQuery.isPending
      : overviewQuery.isPending;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#07090e] font-sans text-white selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Desktop Sidebar */}
      <div className="hidden shrink-0 md:flex">
        <Sidebar
          activeItem="friends"
          onItemClick={handleSidebarItemClick}
          user={user}
        />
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
        className={`fixed inset-y-0 left-0 z-50 transform transition-transform duration-300 ease-in-out md:hidden ${
          mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="relative h-full">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Close Sidebar"
            className="absolute top-4 right-3 z-50 cursor-pointer rounded-lg bg-zinc-800/80 p-1.5 text-zinc-400 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
          <Sidebar
            activeItem="friends"
            onItemClick={(id) => {
              handleSidebarItemClick(id);
              setMobileSidebarOpen(false);
            }}
            user={user}
          />
        </div>
      </div>

      {/* Main Content Area */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-y-auto">
        {/* Ambient Background Glows */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
        >
          <div className="absolute -top-12 left-[20%] h-80 w-[440px] rounded-full bg-cyan-500/[0.08] blur-[110px]" />
          <div className="absolute -bottom-12 left-[55%] h-80 w-[480px] -translate-x-1/2 rounded-full bg-emerald-500/[0.07] blur-[120px]" />
        </div>

        {/* Mobile Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-800/80 bg-[#080b11] px-4 py-3 md:hidden">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open Sidebar"
            className="cursor-pointer rounded-xl border border-zinc-800 bg-[#121622] p-2 text-zinc-300 hover:text-white"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-base font-bold tracking-wider text-white">
            CHESS<span className="text-cyan-400">COIN</span>
          </span>
          <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-[#00bcd4] text-xs font-bold text-zinc-950">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                className="h-full w-full object-cover"
              />
            ) : (
              displayName.charAt(0).toUpperCase()
            )}
          </div>
        </header>

        <main className="relative z-10 w-full space-y-6 p-4 sm:p-6 lg:px-10 lg:py-8">
          {/* Page Header */}
          <header className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Friends
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400">
              Search players, manage friend requests, and challenge your chess network.
            </p>
          </header>

          {feedbackBanner && (
            <div
              className={cn(
                "flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium",
                feedbackBanner.tone === "error"
                  ? "border-rose-500/35 bg-rose-500/10 text-rose-300"
                  : "border-cyan-500/35 bg-cyan-500/10 text-cyan-300"
              )}
            >
              <span className="inline-flex items-center gap-2">
                {feedbackBanner.tone === "error" ? (
                  <AlertCircle className="h-4 w-4 text-rose-400" />
                ) : (
                  <Check className="h-4 w-4 text-cyan-400" />
                )}
                <span>{feedbackBanner.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setFeedbackBanner(null)}
                className="cursor-pointer text-zinc-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* 1. FIND PLAYERS CARD */}
          <Card variant="status" className="gap-4 py-5">
            <CardHeader className="flex flex-row items-center justify-between gap-3 px-5 sm:px-6">
              <CardTitle className="text-base sm:text-lg font-bold text-white">
                Find Players
              </CardTitle>
              <Badge
                variant="outline"
                className="h-6 rounded-full border-cyan-500/35 bg-cyan-500/10 px-3 text-[11px] font-semibold text-cyan-300"
              >
                Global Directory
              </Badge>
            </CardHeader>

            <CardContent className="space-y-4 px-5 sm:px-6">
              <form
                onSubmit={handleSearchSubmit}
                className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <Input
                    type="text"
                    value={searchInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSearchInput(val);
                      if (!val.trim()) {
                        setSubmittedQuery("");
                      }
                    }}
                    placeholder="Search by username or ELO..."
                    aria-label="Search players by username or ELO"
                    className="h-10 rounded-xl border-zinc-800/90 bg-[#070a11] pl-10 pr-9 text-sm text-white placeholder:text-zinc-500 focus-visible:border-cyan-400/50 focus-visible:ring-cyan-400/20 dark:bg-[#070a11]"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput("");
                        setSubmittedQuery("");
                      }}
                      aria-label="Clear search"
                      className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-zinc-500 hover:text-zinc-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <Button
                  type="submit"
                  variant="cyan"
                  className="h-10 rounded-xl px-5 text-xs sm:text-sm cursor-pointer"
                >
                  Search
                </Button>
              </form>

              {isDirectoryLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                  <span>Searching player directory...</span>
                </div>
              ) : searchQuery.isError ? (
                <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
                  {searchQuery.error instanceof Error
                    ? searchQuery.error.message
                    : "Failed to search players."}
                </div>
              ) : directoryPlayers.length === 0 ? (
                <div className="rounded-xl border border-zinc-800/80 bg-[#080b12] px-4 py-6 text-center text-xs text-zinc-400">
                  {submittedQuery.trim()
                    ? `No players found matching "${submittedQuery.trim()}". Try a handle, display name, or ELO like 1200.`
                    : "No other players registered in the global directory yet."}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                  {directoryPlayers.map((entry) => {
                    const pieceMeta = getChessPiece(entry.avatarPiece);
                    const PieceIcon = pieceMeta.icon;
                    const isBusySend = busyKey === `send:${entry.userId}`;
                    const isBusyAccept =
                      entry.friendshipId !== null &&
                      busyKey === `req:${entry.friendshipId}`;

                    return (
                      <Item
                        key={entry.userId}
                        variant="standing"
                        className="flex-nowrap justify-between gap-3 rounded-xl border-zinc-800/85 bg-[#101521]/95 px-4 py-3"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/players/${encodeURIComponent(entry.handle)}`, {
                              state: location.state,
                            })
                          }
                          className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer group"
                        >
                          <Avatar size="lg" className="shrink-0">
                            <AvatarFallback className="bg-[#182231] text-xs font-bold text-cyan-300">
                              {computeInitials(entry.displayName)}
                            </AvatarFallback>
                            <AvatarBadge className="size-4 bg-[#0c101a] text-cyan-300 ring-[#101521]">
                              <PieceIcon className="h-2.5 w-2.5" />
                            </AvatarBadge>
                          </Avatar>

                          <ItemContent className="min-w-0 gap-0.5">
                            <ItemTitle className="w-full truncate text-sm font-bold text-white group-hover:text-cyan-300 transition-colors">
                              <span className="truncate">{entry.displayName}</span>
                              <span className="text-xs font-normal text-zinc-400">
                                @{entry.handle}
                              </span>
                            </ItemTitle>
                            <ItemDescription className="text-xs font-semibold text-cyan-400 tabular-nums">
                              {entry.bestRating.toLocaleString("en-US")} ELO
                            </ItemDescription>
                          </ItemContent>
                        </button>

                        <ItemActions className="shrink-0">
                          {entry.relationshipStatus === "none" ? (
                            <Button
                              type="button"
                              variant="cyan"
                              size="sm"
                              disabled={isBusySend}
                              onClick={() =>
                                sendRequestMutation.mutate({
                                  handle: entry.handle,
                                  displayName: entry.displayName,
                                  userId: entry.userId,
                                })
                              }
                              className="h-8 rounded-lg px-3.5 text-xs cursor-pointer"
                            >
                              {isBusySend ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                "Send Friend Request"
                              )}
                            </Button>
                          ) : entry.relationshipStatus === "pending_sent" ? (
                            <Badge
                              variant="outline"
                              className="h-8 rounded-lg border-zinc-700/80 bg-zinc-800/70 px-3 text-xs font-medium text-zinc-300"
                            >
                              Request Sent
                            </Badge>
                          ) : entry.relationshipStatus === "pending_received" &&
                            entry.friendshipId ? (
                            <Button
                              type="button"
                              variant="cyan"
                              size="sm"
                              disabled={isBusyAccept}
                              onClick={() =>
                                respondMutation.mutate({
                                  friendshipId: entry.friendshipId!,
                                  action: "accept",
                                  displayName: entry.displayName,
                                })
                              }
                              className="h-8 rounded-lg px-3.5 text-xs cursor-pointer"
                            >
                              {isBusyAccept ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                "Accept"
                              )}
                            </Button>
                          ) : (
                            <Badge
                              variant="outline"
                              className="h-8 rounded-lg border-emerald-500/35 bg-emerald-500/12 px-3 text-xs font-semibold text-emerald-300"
                            >
                              Friends
                            </Badge>
                          )}
                        </ItemActions>
                      </Item>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* 2. FRIEND REQUESTS CARD */}
          <Card variant="status" className="gap-4 py-5">
            <CardHeader className="px-5 sm:px-6">
              <CardTitle className="flex items-center gap-2 text-base sm:text-lg font-bold text-white">
                <span>Friend Requests</span>
                <span className="text-cyan-400 tabular-nums">
                  ({incomingRequests.length})
                </span>
              </CardTitle>
            </CardHeader>

            <CardContent className="px-5 sm:px-6">
              {overviewQuery.isPending ? (
                <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                  <span>Loading incoming requests...</span>
                </div>
              ) : incomingRequests.length === 0 ? (
                <div className="flex items-center gap-2.5 rounded-xl border border-zinc-800/80 bg-[#080b12] px-4 py-5 text-xs text-zinc-400">
                  <UserPlus className="h-4 w-4 text-zinc-500 shrink-0" />
                  <span>No pending friend requests right now.</span>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                  {incomingRequests.map((req) => {
                    const isBusy = busyKey === `req:${req.friendshipId}`;
                    return (
                      <Item
                        key={req.friendshipId}
                        variant="standing"
                        className="flex-wrap sm:flex-nowrap justify-between gap-3 rounded-xl border-zinc-800/85 bg-[#101521]/95 px-4 py-3"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/players/${encodeURIComponent(req.handle)}`, {
                              state: location.state,
                            })
                          }
                          className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer group"
                        >
                          <Avatar size="lg" className="shrink-0">
                            <AvatarFallback className="bg-[#182231] text-xs font-bold text-amber-300">
                              {computeInitials(req.displayName)}
                            </AvatarFallback>
                          </Avatar>
                          <ItemContent className="min-w-0 gap-0.5">
                            <ItemTitle className="w-full truncate text-sm font-bold text-white group-hover:text-cyan-300 transition-colors">
                              <span className="truncate">{req.displayName}</span>
                              <span className="text-xs font-normal text-zinc-400">
                                @{req.handle}
                              </span>
                            </ItemTitle>
                            <ItemDescription className="text-xs font-medium text-zinc-400 tabular-nums">
                              {req.bestRating.toLocaleString("en-US")} ELO
                            </ItemDescription>
                          </ItemContent>
                        </button>

                        <ItemActions className="shrink-0">
                          <Button
                            type="button"
                            variant="cyan"
                            size="sm"
                            disabled={isBusy}
                            onClick={() =>
                              respondMutation.mutate({
                                friendshipId: req.friendshipId,
                                action: "accept",
                                displayName: req.displayName,
                              })
                            }
                            className="h-8 rounded-lg px-3.5 text-xs cursor-pointer"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              "Accept"
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="leagueOutline"
                            size="sm"
                            disabled={isBusy}
                            onClick={() =>
                              respondMutation.mutate({
                                friendshipId: req.friendshipId,
                                action: "decline",
                                displayName: req.displayName,
                              })
                            }
                            className="h-8 rounded-lg px-3.5 text-xs cursor-pointer"
                          >
                            Decline
                          </Button>
                        </ItemActions>
                      </Item>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* 3. MY FRIENDS CARD */}
          <Card variant="status" className="gap-4 py-5">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 px-5 sm:px-6">
              <CardTitle className="flex items-center gap-2 text-base sm:text-lg font-bold text-white">
                <span>My Friends</span>
                <span className="text-sm font-semibold text-zinc-400 tabular-nums">
                  ({allFriends.length})
                </span>
              </CardTitle>

              <Tabs
                value={friendFilter}
                onValueChange={(val) => setFriendFilter(val as "all" | "online")}
              >
                <TabsList className="group-data-horizontal/tabs:h-auto rounded-xl border border-zinc-800/80 bg-[#080b12] p-0.5">
                  <TabsTrigger
                    value="all"
                    className="h-7 rounded-lg px-3 text-xs font-semibold text-zinc-400 hover:text-white data-active:border-cyan-500/40 data-active:bg-[#22d3ee] data-active:text-zinc-950 dark:data-active:border-cyan-500/40 dark:data-active:bg-[#22d3ee] dark:data-active:text-zinc-950 cursor-pointer"
                  >
                    All
                  </TabsTrigger>
                  <TabsTrigger
                    value="online"
                    className="h-7 rounded-lg px-3 text-xs font-semibold text-zinc-400 hover:text-white data-active:border-cyan-500/40 data-active:bg-[#22d3ee] data-active:text-zinc-950 dark:data-active:border-cyan-500/40 dark:data-active:bg-[#22d3ee] dark:data-active:text-zinc-950 cursor-pointer"
                  >
                    Online{onlineCount > 0 ? ` (${onlineCount})` : ""}
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </CardHeader>

            <CardContent className="px-5 sm:px-6">
              {overviewQuery.isPending ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                  <span>Loading your friends network...</span>
                </div>
              ) : overviewQuery.isError ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
                  <span>
                    {overviewQuery.error instanceof Error
                      ? overviewQuery.error.message
                      : "Failed to load friends."}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void overviewQuery.refetch()}
                    className="border-rose-500/40 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25 cursor-pointer"
                  >
                    Retry
                  </Button>
                </div>
              ) : visibleFriends.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-zinc-800/80 bg-[#080b12] px-4 py-10 text-center">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-800 bg-[#101521] text-zinc-400">
                    <Users className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-semibold text-white">
                    {friendFilter === "online"
                      ? "No friends currently online"
                      : "Your friends list is empty"}
                  </p>
                  <p className="max-w-sm text-xs text-zinc-400">
                    {friendFilter === "online"
                      ? "Switch to All to see offline friends or send a challenge anyway."
                      : "Use Find Players above to search by username or ELO and send your first friend request."}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {visibleFriends.map((friend) => {
                    const statusMeta = getPresenceMeta(friend.presence);
                    const isChallenging =
                      busyKey === `challenge:${friend.userId}`;
                    return (
                      <Card
                        key={friend.friendshipId}
                        variant="stat"
                        size="sm"
                        className="gap-3.5 rounded-2xl border-zinc-800/85 bg-[#101521]/95 p-4"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `/players/${encodeURIComponent(friend.handle)}`,
                              { state: location.state }
                            )
                          }
                          className="flex min-w-0 items-center gap-3 text-left cursor-pointer group"
                        >
                          <Avatar size="lg" className="shrink-0">
                            <AvatarFallback className="bg-[#182231] text-xs font-bold text-cyan-300">
                              {computeInitials(friend.displayName)}
                            </AvatarFallback>
                            <AvatarBadge className={statusMeta.dotClass} />
                          </Avatar>

                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold text-white group-hover:text-cyan-300 transition-colors">
                              {friend.displayName}
                            </p>
                            <p className="mt-0.5 truncate text-xs font-medium tabular-nums">
                              <span
                                className={
                                  friend.presence === "offline"
                                    ? "text-zinc-400"
                                    : "text-cyan-400"
                                }
                              >
                                {friend.bestRating.toLocaleString("en-US")} ELO
                              </span>
                              <span className="mx-1.5 text-zinc-600">•</span>
                              <span className={statusMeta.textClass}>
                                {statusMeta.label}
                              </span>
                            </p>
                          </div>
                        </button>

                        <div className="grid grid-cols-2 gap-2.5">
                          <Button
                            type="button"
                            variant="cyan"
                            size="sm"
                            disabled={isChallenging}
                            onClick={() =>
                              void handleChallengeFriend(
                                friend.userId,
                                friend.displayName
                              )
                            }
                            className="h-9 rounded-xl text-xs cursor-pointer"
                          >
                            {isChallenging ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <>
                                <Swords className="h-3.5 w-3.5" />
                                <span>Challenge</span>
                              </>
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="leagueOutline"
                            size="sm"
                            onClick={() =>
                              navigate("/messages", {
                                state: {
                                  ...(location.state &&
                                  typeof location.state === "object"
                                    ? location.state
                                    : {}),
                                  recipientUserId: friend.userId,
                                  recipientName: friend.displayName,
                                  recipientHandle: friend.handle,
                                },
                              })
                            }
                            className="h-9 rounded-xl text-xs cursor-pointer"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span>Message</span>
                          </Button>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </main>
      </div>
    </div>
  );
};

export default FriendsPage;
