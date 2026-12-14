import React, { useId, useMemo } from "react";
import { Area, AreaChart, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import type { DashboardStatsResponse } from "@/lib/gamesApi";
import { formatTimeClassLabel } from "@/lib/tournamentsApi";

interface RatingMomentumChartProps {
  points: DashboardStatsResponse["ratingMomentum"];
}

interface MomentumChartPoint {
  label: string;
  rating: number;
  delta: number;
  timeClass: string;
  isBaseline: boolean;
}

/**
 * Renders the player's recent rated PvP rating trajectory using the shadcn AreaChart primitive.
 */
export const RatingMomentumChart: React.FC<RatingMomentumChartProps> = ({
  points,
}) => {
  const rawGradientId = useId();
  const gradientId = `momentum-grad-${rawGradientId.replace(/:/g, "")}`;

  const { chartData, firstRating, lastRating, isPositive, yDomain } = useMemo(() => {
    if (points.length === 0) {
      return {
        chartData: [] as MomentumChartPoint[],
        firstRating: 0,
        lastRating: 0,
        isPositive: true,
        yDomain: [0, 100] as [number, number],
      };
    }

    const mapped: MomentumChartPoint[] =
      points.length === 1
        ? [
            {
              label: "Start",
              rating: points[0].oldRating,
              delta: 0,
              timeClass: formatTimeClassLabel(points[0].timeClass),
              isBaseline: true,
            },
            {
              label: "Match 1",
              rating: points[0].newRating,
              delta: points[0].delta,
              timeClass: formatTimeClassLabel(points[0].timeClass),
              isBaseline: false,
            },
          ]
        : points.map((pt, idx) => ({
            label: `Match ${idx + 1}`,
            rating: pt.newRating,
            delta: pt.delta,
            timeClass: formatTimeClassLabel(pt.timeClass),
            isBaseline: false,
          }));

    const first = points[0].oldRating;
    const last = points[points.length - 1].newRating;
    const ratings = mapped.map((d) => d.rating);
    const minR = Math.min(...ratings);
    const maxR = Math.max(...ratings);
    const pad = Math.max(8, Math.round((maxR - minR) * 0.18));

    return {
      chartData: mapped,
      firstRating: first,
      lastRating: last,
      isPositive: last >= first,
      yDomain: [minR - pad, maxR + pad] as [number, number],
    };
  }, [points]);

  if (points.length === 0) {
    return (
      <div className="w-full pt-2 space-y-2">
        <div className="h-12 flex items-center px-1">
          <div className="w-full border-t-2 border-dashed border-zinc-800" />
        </div>
        <p className="text-[11px] text-zinc-500">
          Play rated PvP matches to track your rating momentum.
        </p>
      </div>
    );
  }

  const strokeColor = isPositive ? "#10b981" : "#f43f5e";
  const dotColor = isPositive ? "#34d399" : "#fb7185";

  const chartConfig = {
    rating: {
      label: "Rating",
      color: strokeColor,
    },
  } satisfies ChartConfig;

  return (
    <div className="w-full pt-2 space-y-1.5">
      <ChartContainer
        config={chartConfig}
        initialDimension={{ width: 240, height: 64 }}
        className="h-16 w-full aspect-auto overflow-hidden"
      >
        <AreaChart
          accessibilityLayer
          data={chartData}
          margin={{ top: 8, right: 8, bottom: 6, left: 8 }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--color-rating)" stopOpacity={0.28} />
              <stop offset="95%" stopColor="var(--color-rating)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <XAxis dataKey="label" hide />
          <YAxis hide domain={yDomain} />
          <ChartTooltip
            cursor={{ stroke: "#3f3f46", strokeWidth: 1, strokeDasharray: "3 3" }}
            content={
              <ChartTooltipContent
                indicator="line"
                labelFormatter={(value, payload) => {
                  const row = payload?.[0]?.payload as MomentumChartPoint | undefined;
                  if (!row) return String(value ?? "");
                  return `${row.label} • ${row.timeClass}`;
                }}
                formatter={(value, _name, item) => {
                  const row = item.payload as MomentumChartPoint | undefined;
                  const delta = row?.delta ?? 0;
                  const deltaText = row?.isBaseline
                    ? "Start"
                    : delta > 0
                      ? `+${delta}`
                      : String(delta);
                  const deltaClass = row?.isBaseline
                    ? "text-zinc-400"
                    : delta >= 0
                      ? "text-emerald-400"
                      : "text-rose-400";

                  return (
                    <div className="flex flex-1 items-center justify-between gap-4 leading-none">
                      <span className="text-zinc-400">Rating</span>
                      <span className="font-mono font-semibold text-white tabular-nums">
                        {Number(value).toLocaleString()}{" "}
                        <span className={`text-[10px] ${deltaClass}`}>({deltaText})</span>
                      </span>
                    </div>
                  );
                }}
              />
            }
          />
          <Area
            dataKey="rating"
            type="monotone"
            stroke="var(--color-rating)"
            strokeWidth={2.25}
            fill={`url(#${gradientId})`}
            fillOpacity={1}
            isAnimationActive={false}
            dot={({ cx, cy, index }) => {
              if (
                typeof cx !== "number" ||
                typeof cy !== "number" ||
                index !== chartData.length - 1
              ) {
                return <g key={`momentum-dot-empty-${index}`} />;
              }
              return (
                <circle
                  key={`momentum-dot-last-${index}`}
                  cx={cx}
                  cy={cy}
                  r={3.5}
                  fill={dotColor}
                  stroke="#0c101a"
                  strokeWidth={1.5}
                />
              );
            }}
            activeDot={{
              r: 4,
              fill: dotColor,
              stroke: "#0c101a",
              strokeWidth: 2,
            }}
          />
        </AreaChart>
      </ChartContainer>

      <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
        <span>Start: {firstRating}</span>
        <span
          className={
            isPositive
              ? "text-emerald-400 font-semibold"
              : "text-rose-400 font-semibold"
          }
        >
          Latest: {lastRating}
        </span>
      </div>
    </div>
  );
};

export default RatingMomentumChart;
