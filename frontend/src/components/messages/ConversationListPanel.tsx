import React from "react";
import { Loader2, MessageSquare, Search, SquarePen, X } from "lucide-react";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type {
  ConversationFilter,
  ConversationsCounts,
  ConversationSummary,
} from "@/lib/messagesApi";
import { cn } from "@/lib/utils";
import {
  computeInitials,
  formatRelativeChatTime,
  getPresenceMeta,
  getRatingBadgeMeta,
} from "./messageHelpers";

interface ConversationListPanelProps {
  conversations: ConversationSummary[];
  counts: ConversationsCounts;
  activeFilter: Exclude<ConversationFilter, "everything">;
  onFilterChange: (filter: Exclude<ConversationFilter, "everything">) => void;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  selectedConversationId: string | null;
  onSelectConversation: (conversationId: string) => void;
  onOpenNewConversation: () => void;
  currentUserId: string;
  nowMs: number;
  isLoading: boolean;
  errorMessage: string | null;
  onRetry: () => void;
}

export const ConversationListPanel: React.FC<ConversationListPanelProps> =
  React.memo(
    ({
      conversations,
      counts,
      activeFilter,
      onFilterChange,
      searchQuery,
      onSearchChange,
      selectedConversationId,
      onSelectConversation,
      onOpenNewConversation,
      currentUserId,
      nowMs,
      isLoading,
      errorMessage,
      onRetry,
    }) => {
      return (
        <Card
          variant="status"
          className="flex h-full min-h-[460px] flex-col gap-4 overflow-hidden py-5"
        >
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-5">
            <div className="flex items-center gap-2.5">
              <CardTitle className="text-lg font-bold tracking-tight text-white">
                Conversations
              </CardTitle>
              <Badge
                variant="outline"
                className="h-6 rounded-full border-cyan-500/40 bg-cyan-500/12 px-2.5 text-[11px] font-semibold text-cyan-300 tabular-nums"
              >
                {counts.unread} Unread
              </Badge>
            </div>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="leagueOutline"
                  size="icon"
                  onClick={onOpenNewConversation}
                  aria-label="New conversation"
                  className="h-8 w-8 rounded-lg border-zinc-700/80 bg-[#121826] text-cyan-300 hover:border-cyan-500/50 hover:bg-[#172033] hover:text-cyan-200 cursor-pointer"
                >
                  <SquarePen className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">New conversation</TooltipContent>
            </Tooltip>
          </CardHeader>

          <CardContent className="flex min-h-0 flex-1 flex-col gap-3.5 px-5">
            {/* Search Chats */}
            <div className="relative shrink-0">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <Input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search chats, grandmasters, clubs..."
                aria-label="Search conversations"
                className="h-10 rounded-xl border-zinc-800/90 bg-[#070a11] pl-9 pr-8 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus-visible:border-cyan-400/50 focus-visible:ring-cyan-400/20 dark:bg-[#070a11]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange("")}
                  aria-label="Clear conversation search"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer text-zinc-500 hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Filter Tabs */}
            <Tabs
              value={activeFilter}
              onValueChange={(val) =>
                onFilterChange(
                  val as Exclude<ConversationFilter, "everything">
                )
              }
              className="shrink-0"
            >
              <TabsList className="grid w-full grid-cols-3 rounded-xl border border-zinc-800/80 bg-[#080b12] p-1 group-data-horizontal/tabs:h-auto">
                <TabsTrigger
                  value="all"
                  className="h-8 rounded-lg text-[11px] font-bold tracking-wider uppercase text-zinc-400 hover:text-white data-active:border-cyan-400/40 data-active:bg-[#00bcd4] data-active:text-zinc-950 dark:data-active:border-cyan-400/40 dark:data-active:bg-[#00bcd4] dark:data-active:text-zinc-950 cursor-pointer"
                >
                  ALL
                </TabsTrigger>
                <TabsTrigger
                  value="unread"
                  className="h-8 rounded-lg text-[11px] font-bold tracking-wider uppercase text-zinc-400 hover:text-white data-active:border-cyan-400/40 data-active:bg-[#00bcd4] data-active:text-zinc-950 dark:data-active:border-cyan-400/40 dark:data-active:bg-[#00bcd4] dark:data-active:text-zinc-950 cursor-pointer"
                >
                  UNREAD
                </TabsTrigger>
                <TabsTrigger
                  value="archived"
                  className="h-8 rounded-lg text-[11px] font-bold tracking-wider uppercase text-zinc-400 hover:text-white data-active:border-cyan-400/40 data-active:bg-[#00bcd4] data-active:text-zinc-950 dark:data-active:border-cyan-400/40 dark:data-active:bg-[#00bcd4] dark:data-active:text-zinc-950 cursor-pointer"
                >
                  ARCHIVED
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {/* Conversations List */}
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              {isLoading ? (
                <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-zinc-400">
                  <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
                  <span>Loading conversations...</span>
                </div>
              ) : errorMessage ? (
                <div className="space-y-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200">
                  <p>{errorMessage}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onRetry}
                    className="border-rose-500/40 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25 cursor-pointer"
                  >
                    Retry
                  </Button>
                </div>
              ) : conversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-zinc-800/80 bg-[#080b12] px-4 py-10 text-center">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-800 bg-[#101521] text-cyan-400">
                    <MessageSquare className="h-5 w-5" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-white">
                      {activeFilter === "unread"
                        ? "All caught up!"
                        : activeFilter === "archived"
                          ? "No archived chats"
                          : searchQuery.trim()
                            ? "No matching chats"
                            : "No conversations yet"}
                    </p>
                    <p className="max-w-xs text-xs text-zinc-400">
                      {activeFilter === "unread"
                        ? "You have no unread messages right now."
                        : activeFilter === "archived"
                          ? "Archived conversations will appear here."
                          : searchQuery.trim()
                            ? "Try searching a different handle or message keyword."
                            : "Start a direct chat with a friend or challenge a grandmaster."}
                    </p>
                  </div>
                  {activeFilter === "all" && !searchQuery.trim() && (
                    <Button
                      type="button"
                      variant="cyan"
                      size="sm"
                      onClick={onOpenNewConversation}
                      className="mt-1 h-8 rounded-xl px-4 text-xs cursor-pointer"
                    >
                      Start New Chat
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5 pb-1">
                  {conversations.map((conv) => {
                    const isSelected = conv.id === selectedConversationId;
                    const peer = conv.peer;
                    const presenceMeta = getPresenceMeta(
                      peer?.presence ?? "offline"
                    );
                    const ratingMeta = getRatingBadgeMeta(
                      peer?.bestRating ?? 1200
                    );
                    const pieceMeta = getChessPiece(
                      peer?.avatarPiece ?? "queen"
                    );
                    const PieceIcon = pieceMeta.icon;
                    const lastTime = formatRelativeChatTime(
                      conv.lastMessage?.createdAt ??
                        conv.lastMessageAt ??
                        conv.createdAt,
                      nowMs
                    );
                    const previewPrefix =
                      conv.lastMessage?.senderId === currentUserId
                        ? "You: "
                        : "";
                    const previewText = conv.lastMessage
                      ? `${previewPrefix}${conv.lastMessage.body}`
                      : "No messages yet — say hello!";

                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => onSelectConversation(conv.id)}
                        className={cn(
                          "group relative flex w-full cursor-pointer items-center gap-3 overflow-hidden rounded-2xl border p-3.5 text-left transition-colors",
                          isSelected
                            ? "border-cyan-500/40 bg-[#141c2b] shadow-[0_0_24px_-12px_rgba(34,211,238,0.45)]"
                            : "border-zinc-800/85 bg-[#101521]/90 hover:border-zinc-700/85 hover:bg-[#131a29]"
                        )}
                      >
                        {isSelected && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-[#00bcd4]"
                          />
                        )}

                        <Avatar
                          size="lg"
                          className="size-11 shrink-0 rounded-xl after:rounded-xl"
                        >
                          <AvatarFallback className="rounded-xl bg-[#182231] text-xs font-bold text-cyan-300">
                            {peer ? (
                              computeInitials(peer.displayName)
                            ) : (
                              <PieceIcon className="h-4 w-4" />
                            )}
                          </AvatarFallback>
                          <AvatarBadge className={presenceMeta.dotClass} />
                        </Avatar>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-sm font-bold text-white">
                                {peer
                                  ? `@${peer.handle}`
                                  : conv.title || "Club Chat"}
                              </span>
                              {peer && (
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    "h-4.5 rounded-md px-1.5 text-[10px] font-bold tabular-nums",
                                    ratingMeta.className
                                  )}
                                >
                                  {ratingMeta.shortLabel}
                                </Badge>
                              )}
                            </div>
                            <span
                              className={cn(
                                "shrink-0 text-[11px] font-medium tabular-nums",
                                isSelected || conv.unreadCount > 0
                                  ? "text-cyan-400"
                                  : "text-zinc-500"
                              )}
                            >
                              {lastTime}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <p
                              className={cn(
                                "truncate text-xs",
                                isSelected && conv.lastMessage
                                  ? "rounded bg-[#00bcd4]/15 px-1.5 py-0.5 font-medium text-cyan-300"
                                  : conv.unreadCount > 0
                                    ? "font-medium text-zinc-200"
                                    : "text-zinc-400"
                              )}
                            >
                              {previewText}
                            </p>

                            {conv.unreadCount > 0 && (
                              <span
                                aria-label={`${conv.unreadCount} unread messages`}
                                className="inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-[#00bcd4] shadow-[0_0_8px_rgba(0,188,212,0.8)]"
                              />
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      );
    }
  );

ConversationListPanel.displayName = "ConversationListPanel";

export default ConversationListPanel;
