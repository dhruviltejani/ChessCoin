import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Banknote,
  Bell,
  CheckCheck,
  Inbox as InboxIcon,
  Loader2,
  Medal,
  Menu,
  Sparkles,
  Trophy,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import Sidebar from "@/components/Sidebar/Sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentPlayer } from "@/hooks/useAuth";
import {
  fetchUserInbox,
  markAllInboxReadApi,
  markInboxItemReadApi,
  respondFriendRequestApi,
  type InboxCategory,
  type InboxFilterCategory,
  type InboxNotification,
  type InboxResponse,
} from "@/lib/inboxApi";
import { createPvpSocket, createChallengeGame } from "@/lib/pvpApi";
import { queryKeys } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

const CATEGORY_LABELS: Record<InboxCategory, string> = {
  tournaments: "Tournaments",
  leagues: "Leagues",
  friend_requests: "Friend Requests",
  system: "System",
};

function formatRelativeInboxTime(iso: string, nowMs: number): string {
  const diffMs = Math.max(0, nowMs - new Date(iso).getTime());
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function getNotificationVisual(item: InboxNotification): {
  Icon: React.ComponentType<{ className?: string }>;
  tileClass: string;
} {
  switch (item.kind) {
    case "tournament_payout":
      return {
        Icon: Banknote,
        tileClass: "border-amber-500/35 bg-amber-500/12 text-amber-400",
      };
    case "tournament_joined":
    case "tournament_withdrawn":
    case "tournament_cancelled":
      return {
        Icon: Trophy,
        tileClass: "border-cyan-500/35 bg-cyan-500/12 text-cyan-400",
      };
    case "friend_request":
      return {
        Icon: UserPlus,
        tileClass: "border-amber-500/35 bg-amber-500/12 text-amber-400",
      };
    case "friend_accepted":
      return {
        Icon: UserCheck,
        tileClass: "border-cyan-500/35 bg-cyan-500/12 text-cyan-400",
      };
    case "league_update":
    case "league_calibrated":
      return {
        Icon: Medal,
        tileClass: "border-emerald-500/35 bg-emerald-500/12 text-emerald-400",
      };
    case "system_alert":
    default:
      return {
        Icon: Sparkles,
        tileClass: "border-sky-500/35 bg-sky-500/12 text-sky-400",
      };
  }
}

function renderFormattedBody(item: InboxNotification): React.ReactNode {
  const m = item.metadata;
  if (item.kind === "tournament_joined" && typeof m.tournamentName === "string") {
    const tc = typeof m.timeControl === "string" ? ` (${m.timeControl})` : "";
    return (
      <>
        You have successfully joined{" "}
        <span className="font-semibold text-white">
          {m.tournamentName}
          {tc}
        </span>
        .
      </>
    );
  }

  if (item.kind === "league_update" && typeof m.leagueName === "string") {
    const cohort = typeof m.cohortName === "string" ? m.cohortName : "Division 1";
    const lpDelta = typeof m.lpDelta === "number" ? m.lpDelta : null;
    const lpAfter = typeof m.lpAfter === "number" ? m.lpAfter : null;
    const opp = typeof m.opponentName === "string" ? m.opponentName : "opponent";
    const lpSign = lpDelta !== null && lpDelta >= 0 ? `+${lpDelta}` : String(lpDelta ?? "");

    return (
      <>
        <span className="font-semibold text-amber-400">
          {m.leagueName} • {cohort}:
        </span>{" "}
        {lpAfter !== null ? (
          <>
            You reached{" "}
            <span
              className={cn(
                "font-semibold",
                (lpDelta ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"
              )}
            >
              {lpAfter} LP ({lpSign} LP)
            </span>{" "}
            after your match against{" "}
            <span className="font-medium text-white">{opp}</span>.
          </>
        ) : (
          item.body
        )}
      </>
    );
  }

  if (item.kind === "friend_request" && typeof m.friendName === "string") {
    const elo = typeof m.friendElo === "number" ? m.friendElo : null;
    return (
      <>
        <span className="font-semibold text-white">{m.friendName}</span>
        {elo !== null ? ` (${elo.toLocaleString("en-US")} ELO)` : ""} sent you a friend request.
      </>
    );
  }

  if (item.kind === "friend_accepted" && typeof m.friendName === "string") {
    return (
      <>
        <span className="font-semibold text-white">{m.friendName}</span> accepted your friend request.
      </>
    );
  }

  return item.body;
}

export const InboxPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { player, isAuthenticated } = useCurrentPlayer(location.state);
  const { userId, displayName, avatarUrl, user } = player;

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<InboxFilterCategory>("all");
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);
  const [initialNowMs] = useState<number>(() => Date.now());

  const inboxQuery = useQuery<InboxResponse>({
    queryKey: queryKeys.inbox(userId || "anon", "all"),
    queryFn: () => fetchUserInbox("all"),
    enabled: isAuthenticated,
    staleTime: 20_000,
  });

  // Live refresh via user-scoped Socket.IO room (`inbox_updated`)
  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    const socket = createPvpSocket();
    const handleInboxUpdated = () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.inbox(userId, "all"),
      });
    };
    socket.on("inbox_updated", handleInboxUpdated);
    return () => {
      socket.off("inbox_updated", handleInboxUpdated);
      socket.disconnect();
    };
  }, [isAuthenticated, userId, queryClient]);

  useEffect(() => {
    if (!actionBanner) return;
    const timer = setTimeout(() => setActionBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [actionBanner]);

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markInboxItemReadApi(id),
    onSuccess: (updatedItem) => {
      queryClient.setQueryData<InboxResponse>(
        queryKeys.inbox(userId || "anon", "all"),
        (prev) => {
          if (!prev) return prev;
          let wasUnread = false;
          const nextItems = prev.items.map((item) => {
            if (item.id === updatedItem.id) {
              if (!item.isRead) wasUnread = true;
              return updatedItem;
            }
            return item;
          });
          return {
            items: nextItems,
            counts: {
              ...prev.counts,
              unread: wasUnread
                ? Math.max(0, prev.counts.unread - 1)
                : prev.counts.unread,
            },
          };
        }
      );
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: markAllInboxReadApi,
    onSuccess: () => {
      queryClient.setQueryData<InboxResponse>(
        queryKeys.inbox(userId || "anon", "all"),
        (prev) => {
          if (!prev) return prev;
          const nowIso = new Date().toISOString();
          return {
            items: prev.items.map((item) => ({
              ...item,
              isRead: true,
              readAt: item.readAt ?? nowIso,
            })),
            counts: {
              ...prev.counts,
              unread: 0,
            },
          };
        }
      );
      setActionBanner({ tone: "info", text: "All inbox notifications marked as read." });
    },
    onError: (err) => {
      setActionBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to mark all as read",
      });
    },
  });

  const respondFriendMutation = useMutation({
    mutationFn: (vars: {
      notificationId: string;
      friendshipId: string;
      action: "accept" | "decline";
      friendName?: string;
    }) => respondFriendRequestApi(vars.friendshipId, vars.action),
    onMutate: (vars) => {
      setBusyItemId(vars.notificationId);
    },
    onSuccess: (res, vars) => {
      queryClient.setQueryData<InboxResponse>(
        queryKeys.inbox(userId || "anon", "all"),
        (prev) => {
          if (!prev) return prev;
          let decremented = 0;
          const nextItems = prev.items.map((item) => {
            if (item.id === vars.notificationId) {
              if (!item.isRead) decremented = 1;
              return {
                ...item,
                isRead: true,
                readAt: new Date().toISOString(),
                metadata: {
                  ...item.metadata,
                  actionState: res.status,
                },
              };
            }
            return item;
          });
          return {
            items: nextItems,
            counts: {
              ...prev.counts,
              unread: Math.max(0, prev.counts.unread - decremented),
            },
          };
        }
      );
      setActionBanner({
        tone: "info",
        text:
          res.status === "accepted"
            ? `You are now friends with ${vars.friendName || "this player"}.`
            : "Friend request declined.",
      });
    },
    onError: (err) => {
      setActionBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Could not respond to friend request",
      });
    },
    onSettled: () => {
      setBusyItemId(null);
    },
  });

  const allItems = useMemo(() => inboxQuery.data?.items ?? [], [inboxQuery.data]);
  const counts = inboxQuery.data?.counts ?? {
    all: 0,
    unread: 0,
    tournaments: 0,
    leagues: 0,
    friend_requests: 0,
    system: 0,
  };

  const filteredItems = useMemo(() => {
    if (activeCategory === "all") return allItems;
    return allItems.filter((item) => item.category === activeCategory);
  }, [activeCategory, allItems]);

  const nowMs = inboxQuery.dataUpdatedAt || initialNowMs;

  const handleSidebarItemClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "inbox") return;
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  const handleNavigateAction = async (
    item: InboxNotification,
    targetRoute: string
  ) => {
    if (!item.isRead) {
      void markReadMutation.mutateAsync(item.id).catch(() => undefined);
    }
    navigate(targetRoute, { state: location.state });
  };

  const handleChallengeFriend = async (item: InboxNotification) => {
    setBusyItemId(item.id);
    if (!item.isRead) {
      void markReadMutation.mutateAsync(item.id).catch(() => undefined);
    }
    try {
      const challenge = await createChallengeGame({
        timeControl: "300+0",
        rated: false,
        mode: "pvp",
        preferredColor: "random",
      });
      navigate(`/pvp/${challenge.gameId}`, { state: location.state });
    } catch {
      navigate("/play", { state: location.state });
    } finally {
      setBusyItemId(null);
    }
  };

  const renderItemActions = (item: InboxNotification) => {
    const isBusy = busyItemId === item.id;

    if (item.kind === "friend_request") {
      const actionState = item.metadata.actionState;
      const friendshipId =
        typeof item.metadata.friendshipId === "string"
          ? item.metadata.friendshipId
          : "";
      const friendName =
        typeof item.metadata.friendName === "string"
          ? item.metadata.friendName
          : undefined;

      if (actionState === "accepted") {
        return (
          <Badge
            variant="outline"
            className="h-7 rounded-lg border-emerald-500/35 bg-emerald-500/12 px-2.5 text-xs font-semibold text-emerald-300"
          >
            Accepted
          </Badge>
        );
      }

      if (actionState === "declined") {
        return (
          <Badge
            variant="outline"
            className="h-7 rounded-lg border-zinc-700 bg-zinc-800/70 px-2.5 text-xs font-medium text-zinc-400"
          >
            Declined
          </Badge>
        );
      }

      return (
        <>
          <Button
            type="button"
            variant="cyan"
            size="sm"
            disabled={isBusy || !friendshipId}
            onClick={(e) => {
              e.stopPropagation();
              respondFriendMutation.mutate({
                notificationId: item.id,
                friendshipId,
                action: "accept",
                friendName,
              });
            }}
            className="h-8 rounded-lg px-3.5 text-xs cursor-pointer"
          >
            {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Accept"}
          </Button>
          <Button
            type="button"
            variant="leagueOutline"
            size="sm"
            disabled={isBusy || !friendshipId}
            onClick={(e) => {
              e.stopPropagation();
              respondFriendMutation.mutate({
                notificationId: item.id,
                friendshipId,
                action: "decline",
                friendName,
              });
            }}
            className="h-8 rounded-lg px-3.5 text-xs cursor-pointer"
          >
            Decline
          </Button>
        </>
      );
    }

    if (item.kind === "friend_accepted") {
      return (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isBusy}
          onClick={(e) => {
            e.stopPropagation();
            void handleChallengeFriend(item);
          }}
          className="h-8 rounded-lg border-cyan-500/40 bg-cyan-500/10 px-3.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 hover:text-cyan-200 cursor-pointer"
        >
          {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Challenge"}
        </Button>
      );
    }

    if (item.kind === "tournament_joined") {
      return (
        <Button
          type="button"
          variant={item.isRead ? "leagueOutline" : "cyan"}
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            void handleNavigateAction(item, "/tournaments");
          }}
          className="h-8 rounded-lg px-3.5 text-xs cursor-pointer"
        >
          {typeof item.metadata.actionLabel === "string"
            ? item.metadata.actionLabel
            : "View Lobby"}
        </Button>
      );
    }

    if (
      item.kind === "tournament_payout" ||
      item.kind === "tournament_withdrawn" ||
      item.kind === "tournament_cancelled"
    ) {
      return (
        <Button
          type="button"
          variant="leagueOutline"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            void handleNavigateAction(item, "/tournaments");
          }}
          className="h-8 rounded-lg px-3.5 text-xs cursor-pointer"
        >
          View Results
        </Button>
      );
    }

    if (item.kind === "league_update" || item.kind === "league_calibrated") {
      return (
        <Button
          type="button"
          variant="leagueOutline"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            void handleNavigateAction(item, "/leagues");
          }}
          className="h-8 rounded-lg px-3.5 text-xs cursor-pointer"
        >
          View Standings
        </Button>
      );
    }

    const actionUrl =
      typeof item.metadata.actionUrl === "string"
        ? item.metadata.actionUrl
        : "/dashboard";
    const actionLabel =
      typeof item.metadata.actionLabel === "string"
        ? item.metadata.actionLabel
        : "Open";

    return (
      <Button
        type="button"
        variant="leagueOutline"
        size="sm"
        onClick={(e) => {
          e.stopPropagation();
          void handleNavigateAction(item, actionUrl);
        }}
        className="h-8 rounded-lg px-3.5 text-xs cursor-pointer"
      >
        {actionLabel}
      </Button>
    );
  };

  const renderFeedList = (items: InboxNotification[]) => {
    if (inboxQuery.isPending) {
      return (
        <Card variant="status" className="py-16">
          <CardContent className="flex items-center justify-center gap-2.5 text-xs text-zinc-400">
            <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
            <span>Loading your inbox feed...</span>
          </CardContent>
        </Card>
      );
    }

    if (inboxQuery.isError) {
      return (
        <Card variant="status" className="border-rose-500/35 bg-rose-500/10 py-6">
          <CardContent className="flex flex-col items-center justify-between gap-3 text-xs text-rose-300 sm:flex-row">
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-400" />
              {inboxQuery.error instanceof Error
                ? inboxQuery.error.message
                : "Failed to load inbox."}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void inboxQuery.refetch()}
              className="border-rose-500/40 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25 cursor-pointer"
            >
              Retry
            </Button>
          </CardContent>
        </Card>
      );
    }

    if (items.length === 0) {
      return (
        <Card variant="status" className="py-14">
          <CardContent className="flex flex-col items-center justify-center gap-2 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 bg-[#101521] text-zinc-400">
              <InboxIcon className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-white">No updates here yet</p>
            <p className="max-w-sm text-xs text-zinc-400">
              Updates for{" "}
              {activeCategory === "all"
                ? "tournaments, leagues, friend requests, and platform alerts"
                : CATEGORY_LABELS[activeCategory].toLowerCase()}{" "}
              will appear here automatically.
            </p>
          </CardContent>
        </Card>
      );
    }

    return (
      <ItemGroup className="w-full gap-3.5">
        {items.map((item) => {
          const { Icon, tileClass } = getNotificationVisual(item);
          return (
            <Item
              key={item.id}
              role="listitem"
              variant="league"
              size="lg"
              onClick={() => {
                if (!item.isRead) {
                  markReadMutation.mutate(item.id);
                }
              }}
              className={cn(
                "w-full flex-col items-start justify-between gap-3.5 rounded-2xl px-4 py-3.5 sm:flex-row sm:flex-nowrap sm:items-center sm:px-5 sm:py-4 transition-colors",
                !item.isRead
                  ? "border-zinc-800/90 bg-[#0d1320]/95 hover:border-zinc-700/90 cursor-pointer"
                  : "border-zinc-800/80 bg-[#0c101a]/90 hover:border-zinc-700/80"
              )}
            >
              <div className="flex min-w-0 flex-1 items-start gap-3.5 sm:items-center">
                <ItemMedia
                  variant="tile"
                  className={cn("relative size-11 rounded-xl shrink-0", tileClass)}
                >
                  <Icon className="h-5 w-5" />
                  {!item.isRead && (
                    <span
                      aria-label="Unread"
                      className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-cyan-400 ring-2 ring-[#0f1522] shadow-[0_0_8px_rgba(34,211,238,0.9)]"
                    />
                  )}
                </ItemMedia>

                <ItemContent className="min-w-0 gap-1">
                  <ItemTitle className="w-full flex-wrap items-center gap-2 text-sm font-bold text-white">
                    <span>{item.title}</span>
                    <Badge
                      variant="outline"
                      className="h-5 rounded-md border-zinc-700/80 bg-zinc-800/85 px-2 py-0 text-[10px] font-medium text-zinc-300"
                    >
                      {CATEGORY_LABELS[item.category]}
                    </Badge>
                    <span className="text-xs font-normal text-zinc-400">
                      • {formatRelativeInboxTime(item.createdAt, nowMs)}
                    </span>
                  </ItemTitle>

                  <ItemDescription className="line-clamp-none text-xs sm:text-sm text-zinc-300">
                    {renderFormattedBody(item)}
                  </ItemDescription>
                </ItemContent>
              </div>

              <ItemActions className="w-full shrink-0 justify-end sm:w-auto">
                {renderItemActions(item)}
              </ItemActions>
            </Item>
          );
        })}
      </ItemGroup>
    );
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#07090e] font-sans text-white selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Desktop Sidebar */}
      <div className="hidden shrink-0 md:flex">
        <Sidebar
          activeItem="inbox"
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
            activeItem="inbox"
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
        {/* Atmospheric glows scoped cleanly to the main content pane */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden z-0"
        >
          <div className="absolute -top-12 left-[18%] h-80 w-[440px] rounded-full bg-cyan-500/[0.08] blur-[110px]" />
          <div className="absolute -bottom-12 left-1/2 h-80 w-[480px] -translate-x-1/2 rounded-full bg-emerald-500/[0.07] blur-[120px]" />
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
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                Inbox
              </h1>
              <Badge
                variant="outline"
                className="h-auto rounded-md border-cyan-500/35 bg-cyan-500/12 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-300"
              >
                LIVE FEED
              </Badge>
            </div>
            <p className="text-xs sm:text-sm text-zinc-400">
              Your updates on tournament enrollments, league matches, friend requests, and platform alerts.
            </p>
          </header>

          {actionBanner && (
            <div
              className={cn(
                "flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium",
                actionBanner.tone === "error"
                  ? "border-rose-500/35 bg-rose-500/10 text-rose-300"
                  : "border-cyan-500/35 bg-cyan-500/10 text-cyan-300"
              )}
            >
              <span className="inline-flex items-center gap-2">
                {actionBanner.tone === "error" ? (
                  <AlertCircle className="h-4 w-4 text-rose-400" />
                ) : (
                  <Bell className="h-4 w-4 text-cyan-400" />
                )}
                <span>{actionBanner.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setActionBanner(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Shadcn Tabs Filter + Mark All Read */}
          <Tabs
            value={activeCategory}
            onValueChange={(value) => setActiveCategory(value as InboxFilterCategory)}
            className="w-full gap-5"
          >
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <TabsList className="group-data-horizontal/tabs:h-auto flex-wrap justify-start gap-2 bg-transparent p-0">
                {(
                  [
                    { id: "all", label: `All (${counts.all})` },
                    { id: "tournaments", label: "Tournaments" },
                    { id: "leagues", label: "Leagues" },
                    { id: "friend_requests", label: "Friend Requests" },
                    { id: "system", label: "System" },
                  ] as const
                ).map((tab) => (
                  <TabsTrigger
                    key={tab.id}
                    value={tab.id}
                    className="h-8 flex-none rounded-lg border border-zinc-800/90 bg-[#0d121c] px-3.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-white data-active:border-[#22d3ee] data-active:bg-[#22d3ee] data-active:font-bold data-active:text-zinc-950 data-active:shadow-md data-active:shadow-cyan-500/20 dark:data-active:border-[#22d3ee] dark:data-active:bg-[#22d3ee] dark:data-active:text-zinc-950 cursor-pointer"
                  >
                    {tab.label}
                  </TabsTrigger>
                ))}
              </TabsList>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={counts.unread === 0 || markAllReadMutation.isPending}
                onClick={() => markAllReadMutation.mutate()}
                className="h-8 rounded-lg px-2.5 text-xs font-semibold text-cyan-400 hover:bg-cyan-500/10 hover:text-cyan-300 disabled:opacity-40 cursor-pointer"
              >
                {markAllReadMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCheck className="h-3.5 w-3.5 text-cyan-400" />
                )}
                <span>Mark all as read</span>
              </Button>
            </div>

            <TabsContent value={activeCategory} className="w-full">
              {renderFeedList(filteredItems)}
            </TabsContent>
          </Tabs>
        </main>
      </div>
    </div>
  );
};

export default InboxPage;
