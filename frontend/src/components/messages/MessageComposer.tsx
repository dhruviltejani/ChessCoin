import React, { useEffect, useRef, useState } from "react";
import { Send, Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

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

interface MessageComposerProps {
  peerDisplay: string;
  onSendMessage: (body: string) => void;
  onTypingChange?: (isTyping: boolean) => void;
}

export const MessageComposer: React.FC<MessageComposerProps> = React.memo(
  ({ peerDisplay, onSendMessage, onTypingChange }) => {
    const [draft, setDraft] = useState("");
    const [emojiOpen, setEmojiOpen] = useState(false);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const typingActiveRef = useRef(false);
    const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      return () => {
        if (typingTimerRef.current) {
          clearTimeout(typingTimerRef.current);
        }
        if (typingActiveRef.current) {
          typingActiveRef.current = false;
          onTypingChange?.(false);
        }
      };
    }, [onTypingChange]);

    const stopTyping = () => {
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
      if (typingActiveRef.current) {
        typingActiveRef.current = false;
        onTypingChange?.(false);
      }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setDraft(value);

      if (!onTypingChange) return;
      if (value.trim().length > 0) {
        if (!typingActiveRef.current) {
          typingActiveRef.current = true;
          onTypingChange(true);
        }
        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        typingTimerRef.current = setTimeout(() => {
          typingActiveRef.current = false;
          onTypingChange(false);
        }, 1800);
      } else {
        stopTyping();
      }
    };

    const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = draft.trim();
      if (!trimmed) return;
      stopTyping();
      onSendMessage(trimmed);
      setDraft("");
      inputRef.current?.focus();
    };

    const handleInsertEmoji = (emoji: string) => {
      setDraft((prev) => `${prev}${emoji}`);
      setEmojiOpen(false);
      inputRef.current?.focus();
    };

    return (
      <form
        onSubmit={handleSubmit}
        className="border-t border-zinc-800/80 bg-[#0b0f18]/90 px-4 py-3.5 sm:px-6"
      >
        <div className="flex items-center gap-2 rounded-2xl border border-zinc-800/90 bg-[#070a11] p-1.5 pl-3.5 transition-colors focus-within:border-cyan-400/50">
          <Input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={handleChange}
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
            disabled={!draft.trim()}
            className="h-9 rounded-xl px-4 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <span>Send</span>
            <Send className="h-3.5 w-3.5" />
          </Button>
        </div>
      </form>
    );
  }
);

MessageComposer.displayName = "MessageComposer";

export default MessageComposer;
