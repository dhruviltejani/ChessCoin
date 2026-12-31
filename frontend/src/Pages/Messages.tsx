import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { Socket } from "socket.io-client";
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
  type ConversationsCounts,
  type ConversationSummary,
  type DirectMessageItem,
} from "@/lib/messagesApi";
import { createChallengeGame, createPvpSocket } from "@/lib/pvpApi";
import { cn } from "@/lib/utils";

interface MessagesRouteState {
  recipientUserId?: string;
  recipientName?: string;
  recipientHandle?: string;
}

type ActiveFilterTab = Exclude<ConversationFilter, "everything">;

interface SendAckPayload {
  ok: boolean;
  message?: DirectMessageItem;
  clientTempId?: string | null;
  error?: string;
}

function upsertConversationWithMessage(
  list: ConversationSummary[],
  conversationId: string,
  msg: DirectMessageItem,
  incrementUnread: boolean
): ConversationSummary[] {
  const idx = list.findIndex((c) => c.id === conversationId);
  if (idx === -1) return list;

  const existing = list[idx];
  const updated: ConversationSummary = {
    ...existing,
    isArchived: false,
    unreadCount: incrementUnread ? existing.unreadCount + 1 : 0,
    lastMessageAt: msg.createdAt,
    lastMessage: {
      id: msg.id,
      senderId: msg.senderId,
      kind: msg.kind,
      body: msg.body,
      createdAt: msg.createdAt,
    },
  };

  const next = list.filter((c) => c.id !== conversationId);
  return [updated, ...next];
}

export const MessagesPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { player, isAuthenticated } = useCurrentPlayer(location.state);
  const { userId, displayName, cleanHandle, avatarUrl, user } = player;

  const routeState = (location.state ?? null) as MessagesRouteState | null;
  const hasRouteRecipient = Boolean(
    routeState?.recipientUserId || routeState?.recipientHandle
  );

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"list" | "thread">(
    hasRouteRecipient ? "thread" : "list"
  );
  const [activeFilter, setActiveFilter] = useState<ActiveFilterTab>("all");
  const [searchInput, setSearchInput] = useState("");
  const [selectedConversationId, setSelectedConversationId] = useState<
    string | null
  >(null);

  const [allConversations, setAllConversations] = useState<
    ConversationSummary[]
  >([]);
  const [isLoadingConversations, setIsLoadingConversations] =
    useState(isAuthenticated);
  const [conversationsError, setConversationsError] = useState<string | null>(
    null
  );

  const [messagesByConv, setMessagesByConv] = useState<
    Record<string, DirectMessageItem[]>
  >({});
  const [typingByConv, setTypingByConv] = useState<Record<string, boolean>>({});

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [startingUserId, setStartingUserId] = useState<string | null>(null);
  const [isChallenging, setIsChallenging] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const loadedThreadsRef = useRef<Set<string>>(new Set());
  const activeConversationIdRef = useRef<string | null>(null);
  const handledRouteRecipientRef = useRef<string | null>(null);
  const typingClearTimersRef = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});

  useEffect(() => {
    if (!feedbackBanner) return;
    const timer = setTimeout(() => setFeedbackBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [feedbackBanner]);

  // Manual retry helper for conversation list
  const loadAllConversations = useCallback(async () => {
    if (!isAuthenticated) return;
    setIsLoadingConversations(true);
    setConversationsError(null);
    try {
      const res = await fetchConversations("everything", "");
      setAllConversations(res.conversations);
      setNowMs(Date.now());
    } catch (err) {
      setConversationsError(
        err instanceof Error ? err.message : "Failed to load conversations."
      );
    } finally {
      setIsLoadingConversations(false);
    }
  }, [isAuthenticated]);

  // Initial load of all conversations once (no polling, no React Query)
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;

    void fetchConversations("everything", "")
      .then((res) => {
        if (cancelled) return;
        setAllConversations(res.conversations);
        setConversationsError(null);
        setNowMs(Date.now());
      })
      .catch((err) => {
        if (cancelled) return;
        setConversationsError(
          err instanceof Error ? err.message : "Failed to load conversations."
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoadingConversations(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  // In-memory counts & instant filtering (< 1ms on tab switch or search typing)
  const counts: ConversationsCounts = useMemo(() => {
    let all = 0;
    let unread = 0;
    let archived = 0;
    for (const c of allConversations) {
      if (c.isArchived) {
        archived += 1;
      } else {
        all += 1;
        if (c.unreadCount > 0) unread += 1;
      }
    }
    return { all, unread, archived };
  }, [allConversations]);

  const visibleConversations = useMemo(() => {
    const q = searchInput.trim().replace(/^@/, "").toLowerCase();
    return allConversations.filter((c) => {
      if (activeFilter === "archived" && !c.isArchived) return false;
      if (activeFilter === "unread" && (c.isArchived || c.unreadCount === 0)) {
        return false;
      }
      if (activeFilter === "all" && c.isArchived) return false;

      if (!q) return true;
      const haystack = [
        c.title ?? "",
        c.peer?.displayName ?? "",
        c.peer?.handle ?? "",
        c.lastMessage?.body ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allConversations, activeFilter, searchInput]);

  const effectiveConversationId = useMemo(() => {
    if (
      selectedConversationId &&
      allConversations.some((c) => c.id === selectedConversationId)
    ) {
      return selectedConversationId;
    }
    return visibleConversations[0]?.id ?? null;
  }, [allConversations, visibleConversations, selectedConversationId]);

  useEffect(() => {
    activeConversationIdRef.current = effectiveConversationId;
  }, [effectiveConversationId]);

  const activeConversation = useMemo(() => {
    if (!effectiveConversationId) return null;
    return (
      allConversations.find((c) => c.id === effectiveConversationId) ?? null
    );
  }, [allConversations, effectiveConversationId]);

  // Fetch thread history only once per conversation; afterwards rely on WebSocket memory cache
  useEffect(() => {
    if (!isAuthenticated || !effectiveConversationId) return;
    if (loadedThreadsRef.current.has(effectiveConversationId)) return;

    let cancelled = false;

    void fetchConversationMessages(effectiveConversationId)
      .then((res) => {
        if (cancelled) return;
        loadedThreadsRef.current.add(effectiveConversationId);
        setMessagesByConv((prev) => ({
          ...prev,
          [effectiveConversationId]: res.messages,
        }));
        setAllConversations((prev) =>
          prev.map((c) =>
            c.id === effectiveConversationId ? { ...c, unreadCount: 0 } : c
          )
        );
        setNowMs(Date.now());
      })
      .catch((err) => {
        if (cancelled) return;
        setMessagesByConv((prev) => ({
          ...prev,
          [effectiveConversationId]: prev[effectiveConversationId] ?? [],
        }));
        setFeedbackBanner({
          tone: "error",
          text:
            err instanceof Error ? err.message : "Failed to load messages.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, effectiveConversationId]);

  // Persistent Socket.IO connection for sub-second push delivery
  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    const socket = createPvpSocket();
    socketRef.current = socket;

    const handleDirectMessageNew = (payload?: {
      conversationId?: string;
      message?: DirectMessageItem;
    }) => {
      const convId = payload?.conversationId;
      const incoming = payload?.message;
      if (!convId || !incoming) return;

      const isCurrentlyOpen = activeConversationIdRef.current === convId;
      const isFromOther = incoming.senderId !== userId;

      setMessagesByConv((prev) => {
        if (!loadedThreadsRef.current.has(convId)) return prev;
        const existing = prev[convId] ?? [];
        if (existing.some((m) => m.id === incoming.id)) return prev;
        return {
          ...prev,
          [convId]: [...existing, incoming],
        };
      });

      setAllConversations((prev) => {
        const exists = prev.some((c) => c.id === convId);
        if (!exists) {
          void fetchConversations("everything", "").then((res) => {
            setAllConversations(res.conversations);
          });
          return prev;
        }
        return upsertConversationWithMessage(
          prev,
          convId,
          incoming,
          isFromOther && !isCurrentlyOpen
        );
      });

      setTypingByConv((prev) =>
        prev[convId] ? { ...prev, [convId]: false } : prev
      );
      setNowMs(Date.now());

      if (isFromOther && isCurrentlyOpen) {
        socket.emit("mark_conversation_read", { conversationId: convId });
      }
    };

    const handleConversationRead = (payload?: { conversationId?: string }) => {
      const convId = payload?.conversationId;
      if (!convId) return;
      setAllConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c))
      );
    };

    const handleTyping = (payload?: {
      conversationId?: string;
      senderUserId?: string;
      isTyping?: boolean;
    }) => {
      const convId = payload?.conversationId;
      if (!convId || payload?.senderUserId === userId) return;
      const active = Boolean(payload?.isTyping);
      setTypingByConv((prev) => ({ ...prev, [convId]: active }));

      if (typingClearTimersRef.current[convId]) {
        clearTimeout(typingClearTimersRef.current[convId]);
      }
      if (active) {
        typingClearTimersRef.current[convId] = setTimeout(() => {
          setTypingByConv((prev) => ({ ...prev, [convId]: false }));
        }, 2500);
      }
    };

    socket.on("direct_message_new", handleDirectMessageNew);
    socket.on("conversation_read", handleConversationRead);
    socket.on("dm_typing", handleTyping);

    return () => {
      socket.off("direct_message_new", handleDirectMessageNew);
      socket.off("conversation_read", handleConversationRead);
      socket.off("dm_typing", handleTyping);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [isAuthenticated, userId]);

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
        setAllConversations((prev) => {
          const filtered = prev.filter((c) => c.id !== conv.id);
          return [conv, ...filtered];
        });
        setSelectedConversationId(conv.id);
        setMobilePane("thread");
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
  ]);

  // Optimistic 0ms send via WebSocket (+ REST fallback if socket temporarily offline)
  const sendMessageInstant = useCallback(
    (
      conversationId: string,
      body: string,
      kind: "text" | "challenge" = "text",
      metadata: Record<string, unknown> = {}
    ) => {
      const trimmed = body.trim();
      if (!trimmed || !userId) return;

      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const nowIso = new Date().toISOString();
      const optimisticMsg: DirectMessageItem = {
        id: tempId,
        conversationId,
        senderId: userId,
        senderName: displayName,
        senderHandle: cleanHandle,
        senderAvatarPiece: "queen",
        kind,
        body: trimmed,
        metadata,
        createdAt: nowIso,
      };

      // 1. Update UI instantaneously (0ms)
      loadedThreadsRef.current.add(conversationId);
      setMessagesByConv((prev) => ({
        ...prev,
        [conversationId]: [...(prev[conversationId] ?? []), optimisticMsg],
      }));
      setAllConversations((prev) =>
        upsertConversationWithMessage(prev, conversationId, optimisticMsg, false)
      );
      setNowMs(Date.now());

      const reconcileSavedMessage = (saved: DirectMessageItem) => {
        setMessagesByConv((prev) => {
          const list = prev[conversationId] ?? [];
          const withoutDuplicate = list.filter((m) => m.id !== saved.id);
          return {
            ...prev,
            [conversationId]: withoutDuplicate.map((m) =>
              m.id === tempId ? saved : m
            ),
          };
        });
        setAllConversations((prev) =>
          prev.map((c) =>
            c.id === conversationId && c.lastMessage?.id === tempId
              ? {
                  ...c,
                  lastMessageAt: saved.createdAt,
                  lastMessage: {
                    id: saved.id,
                    senderId: saved.senderId,
                    kind: saved.kind,
                    body: saved.body,
                    createdAt: saved.createdAt,
                  },
                }
              : c
          )
        );
      };

      const rollbackOptimistic = (errorMsg: string) => {
        setMessagesByConv((prev) => ({
          ...prev,
          [conversationId]: (prev[conversationId] ?? []).filter(
            (m) => m.id !== tempId
          ),
        }));
        setFeedbackBanner({ tone: "error", text: errorMsg });
      };

      // 2. Persist over live Socket.IO connection
      const socket = socketRef.current;
      if (socket && socket.connected) {
        socket.emit(
          "send_direct_message",
          {
            conversationId,
            body: trimmed,
            kind,
            metadata,
            clientTempId: tempId,
          },
          (ack?: SendAckPayload) => {
            if (ack?.ok && ack.message) {
              reconcileSavedMessage(ack.message);
            } else {
              rollbackOptimistic(ack?.error || "Failed to send message.");
            }
          }
        );
        return;
      }

      // 3. Fallback to REST if socket is reconnecting
      void sendDirectMessageApi(conversationId, {
        body: trimmed,
        kind,
        metadata,
      })
        .then(reconcileSavedMessage)
        .catch((err) => {
          rollbackOptimistic(
            err instanceof Error ? err.message : "Failed to send message."
          );
        });
    },
    [userId, displayName, cleanHandle]
  );

  const handleSendMessage = useCallback(
    (body: string) => {
      if (!effectiveConversationId) return;
      sendMessageInstant(effectiveConversationId, body, "text");
    },
    [effectiveConversationId, sendMessageInstant]
  );

  const handleTypingChange = useCallback(
    (isTyping: boolean) => {
      const conv = activeConversation;
      const socket = socketRef.current;
      if (!conv?.peer?.userId || !socket?.connected) return;
      socket.emit("dm_typing", {
        conversationId: conv.id,
        recipientUserId: conv.peer.userId,
        isTyping,
      });
    },
    [activeConversation]
  );

  const handleStartConversation = useCallback(
    async (recipient: {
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
        setAllConversations((prev) => {
          const filtered = prev.filter((c) => c.id !== conv.id);
          return [conv, ...filtered];
        });
        setSelectedConversationId(conv.id);
        setMobilePane("thread");
        setNewChatOpen(false);
      } catch (err) {
        setFeedbackBanner({
          tone: "error",
          text:
            err instanceof Error
              ? err.message
              : "Could not start conversation.",
        });
      } finally {
        setStartingUserId(null);
      }
    },
    []
  );

  const handleChallengePeer = useCallback(async () => {
    if (!activeConversation?.peer || isChallenging) return;
    setIsChallenging(true);
    try {
      const challenge = await createChallengeGame({
        timeControl: "180+2",
        rated: false,
        mode: "pvp",
        preferredColor: "random",
      });

      sendMessageInstant(
        activeConversation.id,
        `Challenged @${activeConversation.peer.handle} to a 3+2 Blitz match!`,
        "challenge",
        {
          gameId: challenge.gameId,
          timeControl: "3+2",
          rated: false,
        }
      );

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
          err instanceof Error
            ? err.message
            : "Failed to create match challenge.",
      });
    } finally {
      setIsChallenging(false);
    }
  }, [
    activeConversation,
    isChallenging,
    sendMessageInstant,
    navigate,
    location.state,
  ]);

  const handleUpdateConversationState = useCallback(
    async (patch: {
      isArchived?: boolean;
      isMuted?: boolean;
      markUnread?: boolean;
    }) => {
      if (!effectiveConversationId) return;
      const targetId = effectiveConversationId;

      // Optimistic state update
      setAllConversations((prev) =>
        prev.map((c) =>
          c.id === targetId
            ? {
                ...c,
                ...(patch.isArchived !== undefined
                  ? { isArchived: patch.isArchived }
                  : {}),
                ...(patch.isMuted !== undefined
                  ? { isMuted: patch.isMuted }
                  : {}),
                ...(patch.markUnread
                  ? { unreadCount: Math.max(1, c.unreadCount) }
                  : {}),
              }
            : c
        )
      );

      try {
        const updated = await updateConversationStateApi(targetId, patch);
        setAllConversations((prev) =>
          prev.map((c) => (c.id === targetId ? updated : c))
        );
        if (patch.isArchived !== undefined) {
          setFeedbackBanner({
            tone: "success",
            text: updated.isArchived
              ? "Conversation archived."
              : "Conversation moved back to All.",
          });
        } else if (patch.markUnread) {
          setFeedbackBanner({
            tone: "success",
            text: "Conversation marked as unread.",
          });
        }
      } catch (err) {
        setFeedbackBanner({
          tone: "error",
          text:
            err instanceof Error
              ? err.message
              : "Failed to update conversation.",
        });
        void loadAllConversations();
      }
    },
    [effectiveConversationId, loadAllConversations]
  );

  const handleSelectConversation = useCallback((id: string) => {
    setSelectedConversationId(id);
    setMobilePane("thread");
    if (loadedThreadsRef.current.has(id)) {
      setAllConversations((prev) =>
        prev.map((c) =>
          c.id === id && c.unreadCount > 0 ? { ...c, unreadCount: 0 } : c
        )
      );
      socketRef.current?.emit("mark_conversation_read", { conversationId: id });
    }
  }, []);

  const handleSidebarItemClick = useCallback(
    (id: string) => {
      const target = id.toLowerCase();
      if (target === "messages") return;
      if (target === "home") {
        navigate("/dashboard", { state: location.state });
        return;
      }
      navigate(`/${target}`, { state: location.state });
    },
    [navigate, location.state]
  );

  const handleBackToList = useCallback(() => setMobilePane("list"), []);
  const handleOpenNewChat = useCallback(() => setNewChatOpen(true), []);
  const handleViewPeerProfile = useCallback(
    (handle: string) =>
      navigate(`/players/${encodeURIComponent(handle)}`, {
        state: location.state,
      }),
    [navigate, location.state]
  );
  const handleOpenChallengeGame = useCallback(
    (gameId: string) => navigate(`/pvp/${gameId}`, { state: location.state }),
    [navigate, location.state]
  );

  const activeMessages = effectiveConversationId
    ? messagesByConv[effectiveConversationId] ?? []
    : [];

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

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
              <div
                className={cn(
                  "min-h-0 flex-col",
                  mobilePane === "thread" ? "hidden lg:flex" : "flex"
                )}
              >
                <ConversationListPanel
                  conversations={visibleConversations}
                  counts={counts}
                  activeFilter={activeFilter}
                  onFilterChange={setActiveFilter}
                  searchQuery={searchInput}
                  onSearchChange={setSearchInput}
                  selectedConversationId={effectiveConversationId}
                  onSelectConversation={handleSelectConversation}
                  onOpenNewConversation={handleOpenNewChat}
                  currentUserId={userId}
                  nowMs={nowMs}
                  isLoading={isLoadingConversations}
                  errorMessage={conversationsError}
                  onRetry={() => void loadAllConversations()}
                />
              </div>

              <div
                className={cn(
                  "min-h-0 flex-col",
                  mobilePane === "list" ? "hidden lg:flex" : "flex"
                )}
              >
                <ChatThreadPanel
                  conversation={activeConversation}
                  messages={activeMessages}
                  currentUserId={userId}
                  currentUserName={displayName}
                  currentUserAvatarUrl={avatarUrl}
                  nowMs={nowMs}
                  isLoadingMessages={
                    Boolean(effectiveConversationId) &&
                    !(effectiveConversationId! in messagesByConv)
                  }
                  isPeerTyping={Boolean(
                    effectiveConversationId &&
                      typingByConv[effectiveConversationId]
                  )}
                  isChallenging={isChallenging}
                  onBackToList={handleBackToList}
                  onOpenNewConversation={handleOpenNewChat}
                  onSendMessage={handleSendMessage}
                  onTypingChange={handleTypingChange}
                  onChallengePeer={() => void handleChallengePeer()}
                  onViewPeerProfile={handleViewPeerProfile}
                  onOpenChallengeGame={handleOpenChallengeGame}
                  onToggleArchive={(nextArchived) =>
                    void handleUpdateConversationState({
                      isArchived: nextArchived,
                    })
                  }
                  onToggleMute={(nextMuted) =>
                    void handleUpdateConversationState({ isMuted: nextMuted })
                  }
                  onMarkUnread={() =>
                    void handleUpdateConversationState({ markUnread: true })
                  }
                />
              </div>
            </div>
          </main>
        </div>

        <NewConversationDialog
          open={newChatOpen}
          onOpenChange={setNewChatOpen}
          isAuthenticated={isAuthenticated}
          isStartingUserId={startingUserId}
          onSelectRecipient={(recipient) =>
            void handleStartConversation(recipient)
          }
        />
      </div>
    </TooltipProvider>
  );
};

export default MessagesPage;
