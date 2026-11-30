import React from "react";
import { Shuffle } from "lucide-react";

export type ColorChoice = "w" | "b" | "random";

const COLOR_OPTIONS: { value: ColorChoice; label: string }[] = [
  { value: "w", label: "White" },
  { value: "random", label: "Random" },
  { value: "b", label: "Black" },
];

interface ColorSelectorProps {
  value: ColorChoice;
  onChange: (choice: ColorChoice) => void;
  showLabel?: boolean;
  fullWidth?: boolean;
  className?: string;
  buttonRadiusClass?: string;
}

/** Segmented piece-color selector (White / Random / Black) styled in the ChessCoin theme. */
export const ColorSelector: React.FC<ColorSelectorProps> = ({
  value,
  onChange,
  showLabel = false,
  fullWidth = false,
  className = "",
  buttonRadiusClass = "rounded-xl",
}) => {
  return (
    <div
      className={`${
        fullWidth ? "grid grid-cols-3 w-full" : "inline-flex items-center"
      } gap-1 ${className}`}
    >
      {showLabel && !fullWidth && (
        <span className="text-[10px] font-bold text-zinc-400 px-2.5 uppercase tracking-wider">
          Play As
        </span>
      )}
      {COLOR_OPTIONS.map((opt) => {
        const isActive = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`px-3 py-2 ${buttonRadiusClass} text-xs transition cursor-pointer flex items-center justify-center gap-1.5 ${
              isActive
                ? "bg-[#00bcd4] text-zinc-950 font-bold shadow-[0_0_16px_rgba(0,188,212,0.28)]"
                : "text-zinc-400 hover:text-white hover:bg-white/[0.04] font-semibold"
            }`}
          >
            {opt.value === "w" && (
              <span
                className={`w-2.5 h-2.5 rounded-full bg-white border ${
                  isActive ? "border-zinc-950/40" : "border-zinc-400"
                }`}
              />
            )}
            {opt.value === "random" && <Shuffle className="w-3 h-3" />}
            {opt.value === "b" && (
              <span
                className={`w-2.5 h-2.5 rounded-full bg-zinc-950 border ${
                  isActive ? "border-zinc-950/60 ring-1 ring-white/40" : "border-zinc-500"
                }`}
              />
            )}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export default ColorSelector;
