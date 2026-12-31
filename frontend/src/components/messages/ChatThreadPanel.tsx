import React, { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  Loader2,
  Lock,
  MailCheck,
  MailPlus,
  MessageSquare,
  MoreVertical,
  Send,
  Smile,
  Swords,
  User,
} from "lucide-react";
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
} from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import type {
  ConversationSummary,
  DirectMessageItem,
} from "@/lib/messagesApi";
import { cn } from "@/lib/utils";
import {
  computeInitials,
  formatDayDivider,
  formatMessageClock,
  getPresenceMeta,
  getRatingBadgeMeta,
  isSameUtcDay,
} from "./messageHelpers";

const QUICK_EMOJIS = [
  "♟️",
  "👑",
  "⚔️",
  "🔥",
  "👏",
  "🤝",
  "😂",
  "🎯",
  "⚡",
  "🏆",
  "👀",
  "💯",
];

interface ChatThreadPanelProps {
  conversation: ConversationSummary | null;
  messages: DirectMessageItem[];
  currentUserId: string;
  currentUserName: string;
  currentUserAvatarUrl?: string;
  nowMs: number;
  isLoadingMessages: boolean;
  isSending: boolean;
  isChallenging: boolean;
  onBackToList: () => void;
  onOpenNewConversation: () => void;
  onSendMessage: (body: string) => void;
  onChallengePeer: () => void;
  onViewPeerProfile: (handle: string) => void;
  onOpenChallengeGame: (gameId: string) => void;
  onToggleArchive: (nextArchived: boolean) => void;
  onToggleMute: (nextMuted: boolean) => void;
  onMarkUnread: () => void;
}

export const ChatThreadPanel: React.FC<ChatThreadPanelProps> = ({
  conversation,
  messages,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  nowMs,
  isLoadingMessages,
  isSending,
  isChallenging,
  onBackToList,
  onOpenNewConversation,
  onSendMessage,
  onChallengePeer,
  onViewPeerProfile,
  onOpenChallengeGame,
  onToggleArchive,
  onToggleMute,
  onMarkUnread,
}) => {
  const [draft, setDraft] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conversation?.id, messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isSending || !conversation) return;
    onSendMessage(trimmed);
    setDraft("");
  };

  const handleInsertEmoji = (emoji: string) => {
    setDraft((prev) => `${prev}${emoji}`);
    setEmojiOpen(false);
    inputRef.current?.focus();
  };

  if (!conversation) {
    return (
      <Card
        variant="status"
        className="flex h-full min-h-[460px] flex-col items-center justify-center gap-4 p-8 text-center"
      >
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
          <MessageSquare className="h-7 w-7" />
        </div>
        <div className="max-w-sm space-y-1.5">
          <h2 className="text-lg font-bold text-white">
            Select a conversation
          </h2>
          <p className="text-xs leading-relaxed text-zinc-400">
            Choose an existing thread from the left or start a new encrypted direct
            conversation with any ChessCoin player.
          </p>
        </div>
        <Button
          type="button"
          variant="cyan"
          onClick={onOpenNewConversation}
          className="h-9 rounded-xl px-5 text-xs font-bold cursor-pointer"
        >
          New Conversation
        </Button>
      </Card>
    );
  }

  const peer = conversation.peer;
  const presenceMeta = getPresenceMeta(peer?.presence ?? "offline");
  const ratingMeta = getRatingBadgeMeta(peer?.bestRating ?? 1200);
  const peerHandle = peer?.handle ?? "club";
  const peerDisplay = peer ? `@${peer.handle}` : conversation.title || "Club Chat";

  return (
    <Card
      variant="status"
      className="flex h-full min-h-[460px] flex-col gap-0 overflow-hidden py-0"
    >
      {/* Active Chat Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-4 py-3.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onBackToList}
            aria-label="Back to conversations"
            className="h-8 w-8 shrink-0 rounded-lg text-zinc-400 hover:bg-zinc-800/60 hover:text-white lg:hidden cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>

          <Avatar
            size="lg"
            className="size-11 shrink-0 rounded-xl after:rounded-xl"
          >
            <AvatarFallback className="rounded-xl bg-[#182231] text-xs font-bold text-cyan-300">
              {computeInitials(peer?.displayName ?? conversation.title ?? "CH")}
            </AvatarFallback>
            <AvatarBadge className={presenceMeta.dotClass} />
          </Avatar>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-bold text-white sm:text-lg">
                {peerDisplay}
              </h2>
              {peer && (
                <Badge
                  variant="outline"
                  className={cn(
                    "h-5 rounded-md px-2 text-[11px] font-semibold",
                    ratingMeta.className
                  )}
                >
                  {ratingMeta.fullLabel}
                </Badge>
              )}
              {conversation.isMuted && (
                <Badge
                  variant="outline"
                  className="h-5 rounded-md border-zinc-700 bg-zinc-800/70 px-1.5 text-[10px] text-zinc-400"
                >
                  Muted
                </Badge>
              )}
            </div>

            {peer && (
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-medium">
                <span className={cn("inline-flex items-center gap-1.5", presenceMeta.textClass)}>
                  <span
                    className={cn(
                      "inline-block h-1.5 w-1.5 rounded-full",
                      peer.presence === "online"
                        ? "bg-emerald-400"
                        : peer.presence === "in_game"
                          ? "bg-amber-400"
                          : "bg-zinc-500"
                    )}
                  />
                  {presenceMeta.activeLabel}
                </span>
                <span className="text-zinc-600">•</span>
                <span className="font-semibold text-amber-400 tabular-nums">
                  {peer.blitzRating.toLocaleString("en-US")} Blitz ELO
                </span>
              </p>
            )}
          </div>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-2">
          {peer && (
            <>
              <Button
                type="button"
                variant="cyan"
                size="sm"
                disabled={isChallenging}
                onClick={onChallengePeer}
                className="h-9 rounded-xl px-3.5 text-xs font-bold cursor-pointer"
              >
                {isChallenging ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Swords className="h-3.5 w-3.5" />
                )}
                <span>Challenge</span>
              </Button>

              <Button
                type="button"
                variant="leagueOutline"
                size="sm"
                onClick={() => onViewPeerProfile(peerHandle)}
                className="h-9 rounded-xl px-3.5 text-xs cursor-pointer"
              >
                Profile
              </Button>
            </>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="leagueOutline"
                size="icon"
                aria-label="Conversation options"
                className="h-9 w-9 rounded-xl cursor-pointer"
              >
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {peer && (
                <DropdownMenuItem onClick={() => onViewPeerProfile(peerHandle)}>
                  <User className="h-3.5 w-3.5 text-cyan-400" />
                  <span>View Player Profile</span>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={onMarkUnread}>
                {conversation.unreadCount > 0 ? (
                  <MailCheck className="h-3.5 w-3.5 text-cyan-400" />
                ) : (
                  <MailPlus className="h-3.5 w-3.5 text-cyan-400" />
                )}
                <span>Mark as Unread</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => onToggleMute(!conversation.isMuted)}
              >
                {conversation.isMuted ? (
                  <>
                    <Bell className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Unmute Notifications</span>
                  </>
                ) : (
                  <>
                    <BellOff className="h-3.5 w-3.5 text-zinc-400" />
                    <span>Mute Notifications</span>
                  </>
                )}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onToggleArchive(!conversation.isArchived)}
              >
                {conversation.isArchived ? (
                  <>
                    <ArchiveRestore className="h-3.5 w-3.5 text-cyan-400" />
                    <span>Unarchive Chat</span>
                  </>
                ) : (
                  <>
                    <Archive className="h-3.5 w-3.5 text-amber-400" />
                    <span>Archive Chat</span>
                  </>
                )}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Message Feed */}
      <ScrollArea className="min-h-0 flex-1 px-4 sm:px-6">
        <div className="flex flex-col gap-5 py-5">
          {/* Session Encryption Pill */}
          <div className="flex justify-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800/90 bg-[#121722] px-3.5 py-1 text-[11px] font-medium text-zinc-400">
              <Lock className="h-3 w-3 text-cyan-400" />
              <span>End-to-end encrypted session.</span>
            </span>
          </div>

          {isLoadingMessages ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
              <span>Loading conversation history...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto my-6 max-w-sm rounded-2xl border border-zinc-800/80 bg-[#080b12] px-5 py-6 text-center">
              <p className="text-sm font-semibold text-white">
                Start chatting with {peerDisplay}
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Discuss openings, review endgames, or send an instant blitz challenge.
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const isMine = msg.senderId === currentUserId;
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const showDayDivider =
                !prevMsg || !isSameUtcDay(prevMsg.createdAt, msg.createdAt);

              const challengeGameId =
                msg.kind === "challenge" &&
                typeof msg.metadata?.gameId === "string"
                  ? msg.metadata.gameId
                  : null;
              const challengeTimeControl =
                msg.kind === "challenge" &&
                typeof msg.metadata?.timeControl === "string"
                  ? msg.metadata.timeControl
                  : "3+2";

              return (
                <React.Fragment key={msg.id}>
                  {showDayDivider && (
                    <div className="flex justify-center">
                      <span className="text-[10px] font-semibold tracking-widest text-zinc-500 uppercase">
                        {formatDayDivider(msg.createdAt, nowMs)}
                      </span>
                    </div>
                  )}

                  {isMine ? (
                    <div className="flex flex-col items-end gap-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-medium text-zinc-500 tabular-nums">
                          {formatMessageClock(msg.createdAt)}
                        </span>
                        <span className="text-xs font-bold text-white">You</span>
                        <Avatar size="sm" className="size-6 rounded-md after:rounded-md">
                          {currentUserAvatarUrl ? (
                            <img
                              src={currentUserAvatarUrl}
                              alt={currentUserName}
                              className="h-full w-full rounded-md object-cover"
                            />
                          ) : (
                            <AvatarFallback className="rounded-md bg-[#1e2738] text-[11px] font-bold text-zinc-200">
                              {currentUserName.charAt(0).toUpperCase()}
                            </AvatarFallback>
                          )}
                        </Avatar>
                      </div>

                      <div className="max-w-[85%] sm:max-w-[72%] rounded-2xl rounded-tr-sm bg-[#00bcd4] px-4 py-3 text-sm leading-relaxed font-medium text-[#041820] shadow-[0_6px_24px_-10px_rgba(0,188,212,0.55)]">
                        <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                        {challengeGameId && (
                          <div className="mt-2.5 flex items-center justify-between gap-3 rounded-xl bg-black/15 px-3 py-2 text-xs">
                            <span className="font-semibold">
                              Match Challenge • {challengeTimeControl}
                            </span>
                            <Button
                              type="button"
                              size="xs"
                              onClick={() => onOpenChallengeGame(challengeGameId)}
                              className="rounded-lg bg-[#041820] text-cyan-300 hover:bg-[#072633] cursor-pointer"
                            >
                              Open Match
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-start gap-1.5">
                      <div className="flex items-center gap-2">
                        <Avatar size="sm" className="size-6 rounded-md after:rounded-md">
                          <AvatarFallback className="rounded-md bg-[#182231] text-[11px] font-bold text-cyan-300">
                            {computeInitials(msg.senderName)}
                          </AvatarFallback>
                        </Avatar>
                        <span className="text-xs font-bold text-white">
                          @{msg.senderHandle}
                        </span>
                        <span className="text-[11px] font-medium text-zinc-500 tabular-nums">
                          {formatMessageClock(msg.createdAt)}
                        </span>
                      </div>

                      <div className="max-w-[85%] sm:max-w-[72%] rounded-2xl rounded-tl-sm border border-zinc-800/85 bg-[#161c28] px-4 py-3 text-sm leading-relaxed text-zinc-200 shadow-md">
                        <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                        {challengeGameId && (
                          <div className="mt-2.5 flex items-center justify-between gap-3 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">
                            <span className="font-semibold">
                              Match Challenge • {challengeTimeControl}
                            </span>
                            <Button
                              type="button"
                              variant="cyan"
                              size="xs"
                              onClick={() => onOpenChallengeGame(challengeGameId)}
                              className="rounded-lg cursor-pointer"
                            >
                              Join Match
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      {/* Message Composer */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-zinc-800/80 bg-[#0b0f18]/90 px-4 py-3.5 sm:px-6"
      >
        <div className="flex items-center gap-2 rounded-2xl border border-zinc-800/90 bg-[#070a11] p-1.5 pl-3.5 transition-colors focus-within:border-cyan-400/50">
          <Input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Type a message or challenge ${peerDisplay}...`}
            aria-label={`Message ${peerDisplay}`}
            maxLength={2000}
            className="h-9 flex-1 border-0 bg-transparent px-0 text-sm text-white shadow-none placeholder:text-zinc-500 focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent"
          />

          <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Insert emoji"
                className="h-9 w-9 shrink-0 rounded-xl text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100 cursor-pointer"
              >
                <Smile className="h-4 w-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-60 p-2.5">
              <p className="mb-2 text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
                Quick Reactions
              </p>
              <div className="grid grid-cols-6 gap-1">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleInsertEmoji(emoji)}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-base transition-colors hover:bg-zinc-800/80"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>

          <Button
            type="submit"
            variant="cyan"
            disabled={!draft.trim() || isSending}
            className="h-9 rounded-xl px-4 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {isSending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <>
                <span>Send</span>
                <Send className="h-3.5 w-3.5" />
              </>
            )}
          </Button>
        </div>
      </form>
    </Card>
  );
};

export default ChatThreadPanel;
