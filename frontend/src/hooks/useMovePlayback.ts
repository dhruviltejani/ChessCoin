import { useCallback, useEffect, useRef, useState } from "react";

interface UseMovePlaybackOptions {
  totalMoves: number;
  currentIndex: number;
  onNavigate: (index: number) => void;
  intervalMs?: number;
}

export interface MovePlaybackState {
  canGoBack: boolean;
  canGoForward: boolean;
  canPlay: boolean;
  isPlaying: boolean;
  handleFirstMove: () => void;
  handlePrevMove: () => void;
  handleTogglePlay: () => void;
  handleNextMove: () => void;
  handleLastMove: () => void;
  handleSelectMove: (index: number) => void;
  stopAutoPlay: () => void;
}

/**
 * Manages move history navigation (first, previous, next, last, jump) and automatic move playback.
 */
export function useMovePlayback({
  totalMoves,
  currentIndex,
  onNavigate,
  intervalMs = 1000,
}: UseMovePlaybackOptions): MovePlaybackState {
  const [isPlaying, setIsPlaying] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const currentIndexRef = useRef(currentIndex);
  const totalMovesRef = useRef(totalMoves);
  const onNavigateRef = useRef(onNavigate);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  useEffect(() => {
    totalMovesRef.current = totalMoves;
  }, [totalMoves]);

  useEffect(() => {
    onNavigateRef.current = onNavigate;
  }, [onNavigate]);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopAutoPlay = useCallback(() => {
    clearTimer();
    setIsPlaying(false);
  }, [clearTimer]);

  const jumpToMove = useCallback(
    (targetIdx: number) => {
      stopAutoPlay();
      const maxIdx = totalMovesRef.current - 1;
      const clamped = Math.max(-1, Math.min(maxIdx, targetIdx));
      currentIndexRef.current = clamped;
      onNavigateRef.current(clamped);
    },
    [stopAutoPlay]
  );

  const handleFirstMove = useCallback(() => {
    jumpToMove(-1);
  }, [jumpToMove]);

  const handlePrevMove = useCallback(() => {
    stopAutoPlay();
    if (currentIndexRef.current > -1) {
      jumpToMove(currentIndexRef.current - 1);
    }
  }, [stopAutoPlay, jumpToMove]);

  const handleNextMove = useCallback(() => {
    stopAutoPlay();
    if (currentIndexRef.current < totalMovesRef.current - 1) {
      jumpToMove(currentIndexRef.current + 1);
    }
  }, [stopAutoPlay, jumpToMove]);

  const handleLastMove = useCallback(() => {
    jumpToMove(totalMovesRef.current - 1);
  }, [jumpToMove]);

  const handleSelectMove = useCallback(
    (index: number) => {
      jumpToMove(index);
    },
    [jumpToMove]
  );

  const handleTogglePlay = useCallback(() => {
    const total = totalMovesRef.current;
    if (total === 0) return;

    if (isPlaying) {
      stopAutoPlay();
      return;
    }

    // Restart from the initial position when starting auto-play from the end of the game.
    if (currentIndexRef.current >= total - 1) {
      currentIndexRef.current = -1;
      onNavigateRef.current(-1);
    }
    setIsPlaying(true);
  }, [isPlaying, stopAutoPlay]);

  useEffect(() => {
    if (!isPlaying) return;

    timerRef.current = setInterval(() => {
      const total = totalMovesRef.current;
      const nextIdx = currentIndexRef.current + 1;
      if (total === 0 || nextIdx >= total) {
        stopAutoPlay();
        return;
      }

      currentIndexRef.current = nextIdx;
      onNavigateRef.current(nextIdx);

      if (nextIdx >= total - 1) {
        stopAutoPlay();
      }
    }, intervalMs);

    return clearTimer;
  }, [isPlaying, intervalMs, stopAutoPlay, clearTimer]);

  return {
    canGoBack: currentIndex > -1,
    canGoForward: currentIndex < totalMoves - 1,
    canPlay: totalMoves > 0,
    isPlaying,
    handleFirstMove,
    handlePrevMove,
    handleTogglePlay,
    handleNextMove,
    handleLastMove,
    handleSelectMove,
    stopAutoPlay,
  };
}
