import { useEffect, useState, type RefObject } from "react";

export interface PlayBoardLayout {
  boardSize: number;
  rightColumnHeight: number | undefined;
  isDesktop: boolean;
}

export interface UsePlayBoardLayoutOptions {
  extraHorizontalOverhead?: number;
  hideRightPanel?: boolean;
}

const DEFAULT_DESKTOP_CAP = 880;
const DEFAULT_MOBILE_CAP = 600;
const MIN_BOARD_SIZE = 260;

function computePlayBoardLayout(
  containerWidth: number,
  containerHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  extraHorizontalOverhead = 0,
  hideRightPanel = false
): PlayBoardLayout {
  const isDesktop = viewportWidth >= 1024;
  if (!isDesktop) {
    const maxW = Math.max(MIN_BOARD_SIZE, containerWidth - 32 - extraHorizontalOverhead);
    const maxH = Math.max(MIN_BOARD_SIZE, viewportHeight - 230);
    const boardSize = Math.floor(Math.min(maxW, maxH, DEFAULT_MOBILE_CAP));
    return {
      boardSize,
      rightColumnHeight: undefined,
      isDesktop: false,
    };
  }

  const rightPanelWidth = hideRightPanel ? 0 : viewportWidth >= 1280 ? 330 : 290;
  const horizontalOverhead = rightPanelWidth + (hideRightPanel ? 48 : 96) + extraHorizontalOverhead;
  const verticalOverhead = 150;

  const maxW = Math.max(MIN_BOARD_SIZE, containerWidth - horizontalOverhead);
  const maxH = Math.max(MIN_BOARD_SIZE, containerHeight - verticalOverhead);
  const boardSize = Math.floor(Math.min(maxW, maxH, DEFAULT_DESKTOP_CAP));

  return {
    boardSize,
    rightColumnHeight: boardSize + 118,
    isDesktop: true,
  };
}

/**
 * Computes the largest square chessboard size that fits cleanly alongside
 * top/bottom player bars and the right-hand moves panel without page scroll.
 */
export function usePlayBoardLayout(
  containerRef: RefObject<HTMLDivElement | null>,
  reobserveKey: unknown = true,
  options?: UsePlayBoardLayoutOptions
): PlayBoardLayout {
  const extraHorizontalOverhead = options?.extraHorizontalOverhead ?? 0;
  const hideRightPanel = options?.hideRightPanel ?? false;

  const [layout, setLayout] = useState<PlayBoardLayout>(() => {
    if (typeof window !== "undefined") {
      const approxWidth = window.innerWidth >= 768 ? window.innerWidth - 256 : window.innerWidth;
      return computePlayBoardLayout(
        approxWidth,
        window.innerHeight,
        window.innerWidth,
        window.innerHeight,
        extraHorizontalOverhead,
        hideRightPanel
      );
    }
    return { boardSize: 640, rightColumnHeight: 758, isDesktop: true };
  });

  useEffect(() => {
    const update = () => {
      const el = containerRef.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cw = el?.clientWidth || (vw >= 768 ? vw - 256 : vw);
      const ch = el?.clientHeight || vh;
      const next = computePlayBoardLayout(
        cw,
        ch,
        vw,
        vh,
        extraHorizontalOverhead,
        hideRightPanel
      );

      setLayout((prev) =>
        prev.boardSize === next.boardSize &&
        prev.rightColumnHeight === next.rightColumnHeight &&
        prev.isDesktop === next.isDesktop
          ? prev
          : next
      );
    };

    update();
    const observer = new ResizeObserver(update);
    if (containerRef.current) {
      observer.observe(containerRef.current);
    }
    window.addEventListener("resize", update);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [containerRef, reobserveKey, extraHorizontalOverhead, hideRightPanel]);

  return layout;
}
