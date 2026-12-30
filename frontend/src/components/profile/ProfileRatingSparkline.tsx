import React, { useId, useMemo } from "react";
import { Area, AreaChart, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import type { ProfileRatingSparkPoint } from "@/lib/profileApi";

interface ProfileRatingSparklineProps {
  points: ProfileRatingSparkPoint[];
  currentRating: number;
  strokeColor: string;
}

interface SparkRow {
  idx: number;
  label: string;
  rating: number;
  delta: number;
}

export const ProfileRatingSparkline: React.FC<ProfileRatingSparklineProps> = ({
  points,
  currentRating,
  strokeColor,
}) => {
  const rawId = useId();
  const gradientId = `profile-spark-${rawId.replace(/:/g, "")}`;

  const { data, yDomain } = useMemo(() => {
    if (points.length === 0) {
      return {
        data: [
          { idx: 0, label: "Start", rating: currentRating, delta: 0 },
          { idx: 1, label: "Current", rating: currentRating, delta: 0 },
        ] satisfies SparkRow[],
        yDomain: [currentRating - 20, currentRating + 20] as [number, number],
      };
    }

    const mapped: SparkRow[] =
      points.length === 1
        ? [
            {
              idx: 0,
              label: "Prev",
              rating: points[0].rating - points[0].delta,
              delta: 0,
            },
            {
              idx: 1,
              label: "Latest",
              rating: points[0].rating,
              delta: points[0].delta,
            },
          ]
        : points.map((p, i) => ({
            idx: i,
            label: `Match ${i + 1}`,
            rating: p.rating,
            delta: p.delta,
          }));

    const ratings = mapped.map((d) => d.rating);
    const minR = Math.min(...ratings);
    const maxR = Math.max(...ratings);
    const pad = Math.max(10, Math.round((maxR - minR) * 0.25));

    return {
      data: mapped,
      yDomain: [minR - pad, maxR + pad] as [number, number],
    };
  }, [points, currentRating]);

  const chartConfig = {
    rating: {
      label: "Rating",
      color: strokeColor,
    },
  } satisfies ChartConfig;

  const isEmpty = points.length === 0;

  return (
    <div className="h-14 w-full">
      <ChartContainer
        config={chartConfig}
        initialDimension={{ width: 220, height: 56 }}
        className="h-14 w-full aspect-auto overflow-hidden"
      >
        <AreaChart
          accessibilityLayer
          data={data}
          margin={{ top: 6, right: 4, bottom: 2, left: 4 }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="5%"
                stopColor="var(--color-rating)"
                stopOpacity={isEmpty ? 0.08 : 0.28}
              />
              <stop
                offset="95%"
                stopColor="var(--color-rating)"
                stopOpacity={0.01}
              />
            </linearGradient>
          </defs>
          <XAxis dataKey="label" hide />
          <YAxis hide domain={yDomain} />
          {!isEmpty && (
            <ChartTooltip
              cursor={{ stroke: "#3f3f46", strokeWidth: 1, strokeDasharray: "3 3" }}
              content={
                <ChartTooltipContent
                  indicator="line"
                  formatter={(value, _name, item) => {
                    const row = item.payload as SparkRow | undefined;
                    const delta = row?.delta ?? 0;
                    const deltaStr =
                      delta > 0 ? `+${delta}` : delta < 0 ? String(delta) : "0";
                    return (
                      <div className="flex flex-1 items-center justify-between gap-3 leading-none">
                        <span className="text-zinc-400">ELO</span>
                        <span className="font-mono font-semibold text-white tabular-nums">
                          {Number(value).toLocaleString()}{" "}
                          <span
                            className={
                              delta > 0
                                ? "text-emerald-400 text-[10px]"
                                : delta < 0
                                  ? "text-rose-400 text-[10px]"
                                  : "text-zinc-400 text-[10px]"
                            }
                          >
                            ({deltaStr})
                          </span>
                        </span>
                      </div>
                    );
                  }}
                />
              }
            />
          )}
          <Area
            dataKey="rating"
            type="monotone"
            stroke="var(--color-rating)"
            strokeWidth={isEmpty ? 1.5 : 2}
            strokeDasharray={isEmpty ? "4 4" : undefined}
            strokeOpacity={isEmpty ? 0.35 : 1}
            fill={`url(#${gradientId})`}
            fillOpacity={1}
            isAnimationActive={false}
          />
        </AreaChart>
      </ChartContainer>
    </div>
  );
};

export default ProfileRatingSparkline;
