import { useEffect, useRef } from "react";

interface UseMoveNavigationKeysOptions {
  enabled?: boolean;
  onPrevMove: () => void;
  onNextMove: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/**
 * Registers window keydown listeners for ArrowLeft (previous move) and ArrowRight (next move).
 * Ignores modified keystrokes and events inside editable controls.
 */
export function useMoveNavigationKeys({
  enabled = true,
  onPrevMove,
  onNextMove,
}: UseMoveNavigationKeysOptions): void {
  const handlersRef = useRef({ onPrevMove, onNextMove });

  useEffect(() => {
    handlersRef.current = { onPrevMove, onNextMove };
  }, [onPrevMove, onNextMove]);

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (isEditableTarget(e.target)) return;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlersRef.current.onPrevMove();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handlersRef.current.onNextMove();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled]);
}
