import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, Menu, X } from "lucide-react";
import Sidebar from "@/components/Sidebar/Sidebar";
import ChatThreadPanel from "@/components/messages/ChatThreadPanel";
import ConversationListPanel from "@/components/messages/ConversationListPanel";
import NewConversationDialog from "@/components/messages/NewConversationDialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useCurrentPlayer } from "@/hooks/useAuth";
import {
  fetchConversationMessages,
  fetchConversations,
  sendDirectMessageApi,
  startDirectConversationApi,
  updateConversationStateApi,
  type ConversationFilter,
  type ConversationMessagesResponse,
  type ConversationsResponse,
  type ConversationSummary,
} from "@/lib/messagesApi";
import { createChallengeGame, createPvpSocket } from "@/lib/pvpApi";
import { queryKeys } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

interface MessagesRouteState {
  recipientUserId?: string;
  recipientName?: string;
  recipientHandle?: string;
}

export const MessagesPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { player, isAuthenticated } = useCurrentPlayer(location.state);
  const { userId, displayName, avatarUrl, user } = player;

  const routeState = (location.state ?? null) as MessagesRouteState | null;
  const hasRouteRecipient = Boolean(
    routeState?.recipientUserId || routeState?.recipientHandle
  );

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"list" | "thread">(
    hasRouteRecipient ? "thread" : "list"
  );
  const [activeFilter, setActiveFilter] = useState<ConversationFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedConversationId, setSelectedConversationId] = useState<
    string | null
  >(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [startingUserId, setStartingUserId] = useState<string | null>(null);
  const [isChallenging, setIsChallenging] = useState(false);
  const [initialNowMs] = useState<number>(() => Date.now());
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const handledRouteRecipientRef = useRef<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!feedbackBanner) return;
    const timer = setTimeout(() => setFeedbackBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [feedbackBanner]);

  const conversationsQuery = useQuery<ConversationsResponse>({
    queryKey: [
      ...queryKeys.conversations(userId || "anon", activeFilter),
      debouncedSearch,
    ],
    queryFn: () => fetchConversations(activeFilter, debouncedSearch),
    enabled: isAuthenticated,
    staleTime: 10_000,
  });

  const conversations = useMemo(
    () => conversationsQuery.data?.conversations ?? [],
    [conversationsQuery.data?.conversations]
  );

  const counts = conversationsQuery.data?.counts ?? {
    all: 0,
    unread: 0,
    archived: 0,
  };

  // Auto-select the first conversation in the list if none is explicitly chosen
  const effectiveConversationId = useMemo(() => {
    if (selectedConversationId) {
      if (
        conversations.some((c) => c.id === selectedConversationId) ||
        activeFilter !== "all"
      ) {
        return selectedConversationId;
      }
    }
    return conversations[0]?.id ?? null;
  }, [conversations, selectedConversationId, activeFilter]);

  const messagesQuery = useQuery<ConversationMessagesResponse>({
    queryKey: queryKeys.conversationMessages(
      userId || "anon",
      effectiveConversationId || "none"
    ),
    queryFn: () => fetchConversationMessages(effectiveConversationId!),
    enabled: isAuthenticated && Boolean(effectiveConversationId),
    staleTime: 5_000,
  });

  // When opening a thread clears unread messages on the server, refresh list counts
  useEffect(() => {
    if (!messagesQuery.data || !userId) return;
    void queryClient.invalidateQueries({
      queryKey: ["conversations", userId],
    });
  }, [messagesQuery.data, userId, queryClient]);

  // Real-time Socket.IO listener for incoming messages
  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    const socket = createPvpSocket();
    const handleMessagesUpdated = (payload?: { conversationId?: string }) => {
      void queryClient.invalidateQueries({
        queryKey: ["conversations", userId],
      });
      if (payload?.conversationId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.conversationMessages(
            userId,
            payload.conversationId
          ),
        });
      }
    };
    socket.on("messages_updated", handleMessagesUpdated);
    return () => {
      socket.off("messages_updated", handleMessagesUpdated);
      socket.disconnect();
    };
  }, [isAuthenticated, userId, queryClient]);

  // Handle direct handoff from Friends page ("Message" button)
  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    const key =
      routeState?.recipientUserId || routeState?.recipientHandle || null;
    if (!key || handledRouteRecipientRef.current === key) return;
    handledRouteRecipientRef.current = key;

    let cancelled = false;
    void startDirectConversationApi({
      ...(routeState?.recipientUserId
        ? { recipientUserId: routeState.recipientUserId }
        : {}),
      ...(routeState?.recipientHandle
        ? { recipientHandle: routeState.recipientHandle }
        : {}),
    })
      .then((conv) => {
        if (cancelled) return;
        setActiveFilter("all");
        setSelectedConversationId(conv.id);
        setMobilePane("thread");
        void queryClient.invalidateQueries({
          queryKey: ["conversations", userId],
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setFeedbackBanner({
          tone: "error",
          text:
            err instanceof Error
              ? err.message
              : "Could not open conversation with player.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [
    isAuthenticated,
    userId,
    routeState?.recipientUserId,
    routeState?.recipientHandle,
    queryClient,
  ]);

  const sendMessageMutation = useMutation({
    mutationFn: (vars: {
      conversationId: string;
      body: string;
      kind?: "text" | "challenge";
      metadata?: Record<string, unknown>;
    }) =>
      sendDirectMessageApi(vars.conversationId, {
        body: vars.body,
        kind: vars.kind,
        metadata: vars.metadata,
      }),
    onSuccess: (_msg, vars) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.conversationMessages(
          userId || "anon",
          vars.conversationId
        ),
      });
      void queryClient.invalidateQueries({
        queryKey: ["conversations", userId || "anon"],
      });
    },
    onError: (err) => {
      setFeedbackBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to send message.",
      });
    },
  });

  const updateStateMutation = useMutation({
    mutationFn: (vars: {
      conversationId: string;
      isArchived?: boolean;
      isMuted?: boolean;
      markUnread?: boolean;
    }) =>
      updateConversationStateApi(vars.conversationId, {
        isArchived: vars.isArchived,
        isMuted: vars.isMuted,
        markUnread: vars.markUnread,
      }),
    onSuccess: (updated, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ["conversations", userId || "anon"],
      });
      if (!vars.markUnread) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.conversationMessages(
            userId || "anon",
            vars.conversationId
          ),
        });
      }
      if (vars.isArchived !== undefined) {
        setFeedbackBanner({
          tone: "success",
          text: updated.isArchived
            ? "Conversation archived."
            : "Conversation moved back to All.",
        });
      } else if (vars.markUnread) {
        setFeedbackBanner({
          tone: "success",
          text: "Conversation marked as unread.",
        });
      }
    },
    onError: (err) => {
      setFeedbackBanner({
        tone: "error",
        text:
          err instanceof Error ? err.message : "Failed to update conversation.",
      });
    },
  });

  const handleStartConversation = async (recipient: {
    userId: string;
    displayName: string;
    handle: string;
  }) => {
    setStartingUserId(recipient.userId);
    try {
      const conv = await startDirectConversationApi({
        recipientUserId: recipient.userId,
      });
      setActiveFilter("all");
      setSearchInput("");
      setDebouncedSearch("");
      setSelectedConversationId(conv.id);
      setMobilePane("thread");
      setNewChatOpen(false);
      await queryClient.invalidateQueries({
        queryKey: ["conversations", userId || "anon"],
      });
    } catch (err) {
      setFeedbackBanner({
        tone: "error",
        text:
          err instanceof Error ? err.message : "Could not start conversation.",
      });
    } finally {
      setStartingUserId(null);
    }
  };

  const activeConversation: ConversationSummary | null = useMemo(() => {
    if (!effectiveConversationId) return null;
    return (
      conversations.find((c) => c.id === effectiveConversationId) ??
      messagesQuery.data?.conversation ??
      null
    );
  }, [conversations, effectiveConversationId, messagesQuery.data?.conversation]);

  const handleChallengePeer = async () => {
    if (!activeConversation?.peer || isChallenging) return;
    setIsChallenging(true);
    try {
      const challenge = await createChallengeGame({
        timeControl: "180+2",
        rated: false,
        mode: "pvp",
        preferredColor: "random",
      });

      await sendDirectMessageApi(activeConversation.id, {
        body: `Challenged @${activeConversation.peer.handle} to a 3+2 Blitz match!`,
        kind: "challenge",
        metadata: {
          gameId: challenge.gameId,
          timeControl: "3+2",
          rated: false,
        },
      });

      void queryClient.invalidateQueries({
        queryKey: queryKeys.conversationMessages(
          userId || "anon",
          activeConversation.id
        ),
      });

      navigate(`/pvp/${challenge.gameId}`, {
        state: {
          ...(location.state && typeof location.state === "object"
            ? location.state
            : {}),
          challengedFriendName: activeConversation.peer.displayName,
        },
      });
    } catch (err) {
      setFeedbackBanner({
        tone: "error",
        text:
          err instanceof Error ? err.message : "Failed to create match challenge.",
      });
    } finally {
      setIsChallenging(false);
    }
  };

  const handleSidebarItemClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "messages") return;
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  const nowMs =
    conversationsQuery.dataUpdatedAt ||
    messagesQuery.dataUpdatedAt ||
    initialNowMs;

  return (
    <TooltipProvider>
      <div className="flex h-screen w-full overflow-hidden bg-[#07090e] font-sans text-white selection:bg-cyan-500/30 selection:text-cyan-200">
        {/* Desktop Sidebar */}
        <div className="hidden shrink-0 md:flex">
          <Sidebar
            activeItem="messages"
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
              activeItem="messages"
              onItemClick={(id) => {
                handleSidebarItemClick(id);
                setMobileSidebarOpen(false);
              }}
              user={user}
            />
          </div>
        </div>

        {/* Main Content Area */}
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Ambient Background Glows */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
          >
            <div className="absolute -top-12 left-[22%] h-80 w-[440px] rounded-full bg-cyan-500/[0.07] blur-[110px]" />
            <div className="absolute -bottom-12 left-[60%] h-80 w-[480px] -translate-x-1/2 rounded-full bg-emerald-500/[0.05] blur-[120px]" />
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

          <main className="relative z-10 flex min-h-0 flex-1 flex-col gap-5 p-4 sm:p-6 lg:px-10 lg:py-8">
            {/* Page Header */}
            <header className="shrink-0 space-y-1">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                Messages
              </h1>
              <p className="text-xs sm:text-sm text-zinc-400">
                Manage direct conversations, club group chats, and match challenges.
              </p>
            </header>

            {feedbackBanner && (
              <div
                className={cn(
                  "flex shrink-0 items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium",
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

            {/* Two-Column Messaging Workspace */}
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
              {/* Left Column: Conversations */}
              <div
                className={cn(
                  "min-h-0 flex-col",
                  mobilePane === "thread" ? "hidden lg:flex" : "flex"
                )}
              >
                <ConversationListPanel
                  conversations={conversations}
                  counts={counts}
                  activeFilter={activeFilter}
                  onFilterChange={(filter) => {
                    setActiveFilter(filter);
                  }}
                  searchQuery={searchInput}
                  onSearchChange={setSearchInput}
                  selectedConversationId={effectiveConversationId}
                  onSelectConversation={(id) => {
                    setSelectedConversationId(id);
                    setMobilePane("thread");
                  }}
                  onOpenNewConversation={() => setNewChatOpen(true)}
                  currentUserId={userId}
                  nowMs={nowMs}
                  isLoading={conversationsQuery.isPending}
                  isError={conversationsQuery.isError}
                  errorMessage={
                    conversationsQuery.error instanceof Error
                      ? conversationsQuery.error.message
                      : undefined
                  }
                  onRetry={() => void conversationsQuery.refetch()}
                />
              </div>

              {/* Right Column: Active Chat Thread */}
              <div
                className={cn(
                  "min-h-0 flex-col",
                  mobilePane === "list" ? "hidden lg:flex" : "flex"
                )}
              >
                <ChatThreadPanel
                  key={activeConversation?.id ?? "empty"}
                  conversation={activeConversation}
                  messages={messagesQuery.data?.messages ?? []}
                  currentUserId={userId}
                  currentUserName={displayName}
                  currentUserAvatarUrl={avatarUrl}
                  nowMs={nowMs}
                  isLoadingMessages={
                    Boolean(effectiveConversationId) && messagesQuery.isPending
                  }
                  isSending={sendMessageMutation.isPending}
                  isChallenging={isChallenging}
                  onBackToList={() => setMobilePane("list")}
                  onOpenNewConversation={() => setNewChatOpen(true)}
                  onSendMessage={(body) => {
                    if (!effectiveConversationId) return;
                    sendMessageMutation.mutate({
                      conversationId: effectiveConversationId,
                      body,
                    });
                  }}
                  onChallengePeer={() => void handleChallengePeer()}
                  onViewPeerProfile={(handle) =>
                    navigate(`/players/${encodeURIComponent(handle)}`, {
                      state: location.state,
                    })
                  }
                  onOpenChallengeGame={(gameId) =>
                    navigate(`/pvp/${gameId}`, { state: location.state })
                  }
                  onToggleArchive={(nextArchived) => {
                    if (!effectiveConversationId) return;
                    updateStateMutation.mutate({
                      conversationId: effectiveConversationId,
                      isArchived: nextArchived,
                    });
                  }}
                  onToggleMute={(nextMuted) => {
                    if (!effectiveConversationId) return;
                    updateStateMutation.mutate({
                      conversationId: effectiveConversationId,
                      isMuted: nextMuted,
                    });
                  }}
                  onMarkUnread={() => {
                    if (!effectiveConversationId) return;
                    updateStateMutation.mutate({
                      conversationId: effectiveConversationId,
                      markUnread: true,
                    });
                  }}
                />
              </div>
            </div>
          </main>
        </div>

        <NewConversationDialog
          open={newChatOpen}
          onOpenChange={setNewChatOpen}
          userId={userId}
          isAuthenticated={isAuthenticated}
          isStartingUserId={startingUserId}
          onSelectRecipient={(recipient) => void handleStartConversation(recipient)}
        />
      </div>
    </TooltipProvider>
  );
};

export default MessagesPage;
