import React from "react";
import {
  Label,
  PolarAngleAxis,
  PolarRadiusAxis,
  RadialBar,
  RadialBarChart,
} from "recharts";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";

interface WinRatioGaugeChartProps {
  percentage: number;
  color: string;
  label: string;
}

/**
 * Renders a compact radial percentage gauge using the shadcn RadialBarChart primitive.
 */
export const WinRatioGaugeChart: React.FC<WinRatioGaugeChartProps> = ({
  percentage,
  color,
  label,
}) => {
  const clamped = Math.max(0, Math.min(100, percentage));

  const chartData = [
    {
      metric: "value",
      value: clamped,
      fill: "var(--color-value)",
    },
  ];

  const chartConfig = {
    value: {
      label,
      color,
    },
  } satisfies ChartConfig;

  return (
    <div className="flex flex-col items-center flex-1">
      <ChartContainer
        config={chartConfig}
        initialDimension={{ width: 64, height: 64 }}
        className="aspect-square h-16 w-16 [&_.recharts-radial-bar-background-sector]:fill-[#161c2b]!"
      >
        <RadialBarChart
          data={chartData}
          startAngle={90}
          endAngle={-270}
          innerRadius="72%"
          outerRadius="98%"
          barSize={5}
        >
          <PolarAngleAxis
            type="number"
            domain={[0, 100]}
            angleAxisId={0}
            tick={false}
            tickLine={false}
            axisLine={false}
          />
          <RadialBar
            dataKey="value"
            background={{ fill: "#161c2b" }}
            cornerRadius={10}
            isAnimationActive={false}
          />
          <PolarRadiusAxis tick={false} tickLine={false} axisLine={false}>
            <Label
              content={({ viewBox }) => {
                if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                  return (
                    <text
                      x={viewBox.cx}
                      y={viewBox.cy}
                      textAnchor="middle"
                      dominantBaseline="middle"
                    >
                      <tspan
                        x={viewBox.cx}
                        y={viewBox.cy}
                        className="fill-white text-xs font-extrabold"
                      >
                        {clamped}%
                      </tspan>
                    </text>
                  );
                }
                return null;
              }}
            />
          </PolarRadiusAxis>
        </RadialBarChart>
      </ChartContainer>
      <span className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider text-center mt-2 leading-tight">
        {label}
      </span>
    </div>
  );
};

export default WinRatioGaugeChart;
