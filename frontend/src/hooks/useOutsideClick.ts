import { useEffect, type RefObject } from "react";

/**
 * Invokes `onOutsideClick` when a pointer press occurs anywhere outside `targetRef`.
 */
export function useOutsideClick(
  targetRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  onOutsideClick: () => void
): void {
  useEffect(() => {
    if (!enabled) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (targetRef.current && targetRef.current.contains(event.target as Node)) {
        return;
      }
      onOutsideClick();
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [targetRef, enabled, onOutsideClick]);
}
