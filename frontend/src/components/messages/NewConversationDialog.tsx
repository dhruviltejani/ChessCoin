import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, MessageSquarePlus, Search, Users, X } from "lucide-react";
import { getChessPiece } from "@/components/chessPieces";
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
} from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  fetchFriendsOverview,
  searchPlayersDirectoryApi,
  type FriendsOverviewResponse,
  type PlayerDirectoryEntry,
} from "@/lib/friendsApi";
import { queryKeys } from "@/lib/queryClient";
import { computeInitials, getPresenceMeta } from "./messageHelpers";

interface NewConversationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  isAuthenticated: boolean;
  isStartingUserId: string | null;
  onSelectRecipient: (recipient: {
    userId: string;
    displayName: string;
    handle: string;
  }) => void;
}

export const NewConversationDialog: React.FC<NewConversationDialogProps> = ({
  open,
  onOpenChange,
  userId,
  isAuthenticated,
  isStartingUserId,
  onSelectRecipient,
}) => {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const overviewQuery = useQuery<FriendsOverviewResponse>({
    queryKey: queryKeys.friendsOverview(userId || "anon"),
    queryFn: fetchFriendsOverview,
    enabled: open && isAuthenticated,
    staleTime: 15_000,
  });

  const searchQuery = useQuery<PlayerDirectoryEntry[]>({
    queryKey: queryKeys.friendsSearch(userId || "anon", debouncedQuery),
    queryFn: () => searchPlayersDirectoryApi(debouncedQuery, 12),
    enabled: open && isAuthenticated && debouncedQuery.length > 0,
    staleTime: 15_000,
  });

  const friends = overviewQuery.data?.friends ?? [];
  const directoryPlayers =
    debouncedQuery.length > 0
      ? searchQuery.data ?? []
      : overviewQuery.data?.directory ?? [];

  const isLoading =
    debouncedQuery.length > 0 ? searchQuery.isPending : overviewQuery.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-zinc-800/90 bg-[#0c101a] p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-white">
            <MessageSquarePlus className="h-5 w-5 text-cyan-400" />
            <span>New Conversation</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-400">
            Message a friend or search any player by username, handle, or ELO.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <Input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search players by @handle or rating..."
            aria-label="Search players to message"
            className="h-10 rounded-xl border-zinc-800/90 bg-[#070a11] pl-10 pr-9 text-sm text-white placeholder:text-zinc-500 focus-visible:border-cyan-400/50 focus-visible:ring-cyan-400/20 dark:bg-[#070a11]"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setDebouncedQuery("");
              }}
              aria-label="Clear search"
              className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-zinc-500 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <ScrollArea className="max-h-80 pr-2">
          <div className="space-y-4">
            {debouncedQuery.length === 0 && friends.length > 0 && (
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                  <Users className="h-3.5 w-3.5 text-cyan-400" />
                  <span>Friends ({friends.length})</span>
                </p>
                <div className="space-y-1.5">
                  {friends.map((friend) => {
                    const presenceMeta = getPresenceMeta(friend.presence);
                    const isStarting = isStartingUserId === friend.userId;
                    return (
                      <button
                        key={friend.userId}
                        type="button"
                        disabled={Boolean(isStartingUserId)}
                        onClick={() =>
                          onSelectRecipient({
                            userId: friend.userId,
                            displayName: friend.displayName,
                            handle: friend.handle,
                          })
                        }
                        className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-[#101521]/90 px-3.5 py-2.5 text-left transition-colors hover:border-cyan-500/40 hover:bg-[#141b2b] disabled:opacity-60"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar size="lg" className="shrink-0">
                            <AvatarFallback className="bg-[#182231] text-xs font-bold text-cyan-300">
                              {computeInitials(friend.displayName)}
                            </AvatarFallback>
                            <AvatarBadge className={presenceMeta.dotClass} />
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold text-white">
                                {friend.displayName}
                              </span>
                              <span className="truncate text-xs text-zinc-400">
                                @{friend.handle}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-400 tabular-nums">
                              <span className="text-cyan-400 font-medium">
                                {friend.bestRating.toLocaleString("en-US")} ELO
                              </span>
                              <span className="mx-1.5 text-zinc-600">•</span>
                              <span className={presenceMeta.textClass}>
                                {presenceMeta.label}
                              </span>
                            </p>
                          </div>
                        </div>

                        <Button
                          type="button"
                          variant="cyan"
                          size="sm"
                          className="h-7 rounded-lg px-3 text-xs pointer-events-none"
                        >
                          {isStarting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            "Chat"
                          )}
                        </Button>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                {debouncedQuery.length > 0 ? "Search Results" : "Player Directory"}
              </p>

              {isLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                  <span>Loading players...</span>
                </div>
              ) : directoryPlayers.length === 0 ? (
                <div className="rounded-xl border border-zinc-800/80 bg-[#080b12] px-4 py-6 text-center text-xs text-zinc-400">
                  {debouncedQuery
                    ? `No players found matching "${debouncedQuery}".`
                    : "No other players available yet."}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {directoryPlayers.map((entry) => {
                    const pieceMeta = getChessPiece(entry.avatarPiece);
                    const PieceIcon = pieceMeta.icon;
                    const isStarting = isStartingUserId === entry.userId;

                    return (
                      <button
                        key={entry.userId}
                        type="button"
                        disabled={Boolean(isStartingUserId)}
                        onClick={() =>
                          onSelectRecipient({
                            userId: entry.userId,
                            displayName: entry.displayName,
                            handle: entry.handle,
                          })
                        }
                        className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-[#101521]/90 px-3.5 py-2.5 text-left transition-colors hover:border-cyan-500/40 hover:bg-[#141b2b] disabled:opacity-60"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar size="lg" className="shrink-0">
                            <AvatarFallback className="bg-[#182231] text-xs font-bold text-cyan-300">
                              {computeInitials(entry.displayName)}
                            </AvatarFallback>
                            <AvatarBadge className="size-4 bg-[#0c101a] text-cyan-300 ring-[#101521]">
                              <PieceIcon className="h-2.5 w-2.5" />
                            </AvatarBadge>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold text-white">
                                {entry.displayName}
                              </span>
                              <span className="truncate text-xs text-zinc-400">
                                @{entry.handle}
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-cyan-400 tabular-nums">
                              {entry.bestRating.toLocaleString("en-US")} ELO
                            </p>
                          </div>
                        </div>

                        {entry.relationshipStatus === "accepted" ? (
                          <Badge
                            variant="outline"
                            className="h-7 rounded-lg border-emerald-500/35 bg-emerald-500/12 px-2.5 text-[11px] text-emerald-300"
                          >
                            {isStarting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              "Friend • Chat"
                            )}
                          </Badge>
                        ) : (
                          <Button
                            type="button"
                            variant="leagueOutline"
                            size="sm"
                            className="h-7 rounded-lg px-3 text-xs pointer-events-none"
                          >
                            {isStarting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              "Message"
                            )}
                          </Button>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
};

export default NewConversationDialog;
