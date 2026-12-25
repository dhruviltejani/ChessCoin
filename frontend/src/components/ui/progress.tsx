import * as React from "react"
import { cn } from "cn"
import { Progress as ProgressPrimitive } from "radix-ui"

function Progress({
  className,
  indicatorClassName,
  trackStyle,
  markerPercent,
  markerClassName,
  value,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root> & {
  indicatorClassName?: string
  trackStyle?: React.CSSProperties
  markerPercent?: number
  markerClassName?: string
}) {
  const safeValue = Math.max(0, Math.min(100, value ?? 0))
  const hasMarker = typeof markerPercent === "number" && Number.isFinite(markerPercent)
  const clampedMarker = hasMarker
    ? Math.max(0, Math.min(100, markerPercent))
    : undefined

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={safeValue}
      style={trackStyle}
      className={cn(
        "relative h-2 w-full rounded-full bg-primary/20",
        !hasMarker && "overflow-hidden",
        className
      )}
      {...props}
    >
      {!hasMarker && (
        <ProgressPrimitive.Indicator
          data-slot="progress-indicator"
          className={cn(
            "h-full w-full flex-1 bg-primary transition-all duration-300 ease-out",
            indicatorClassName
          )}
          style={{ transform: `translateX(-${100 - safeValue}%)` }}
        />
      )}
      {hasMarker && (
        <span
          aria-hidden="true"
          data-slot="progress-marker"
          className={cn(
            "absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#22d3ee] bg-white shadow-[0_0_10px_rgba(34,211,238,0.9)]",
            markerClassName
          )}
          style={{ left: `${clampedMarker}%` }}
        />
      )}
    </ProgressPrimitive.Root>
  )
}

export { Progress }
