import React from "react";
import { BookOpen, Check, X } from "lucide-react";
import type { MoveClassificationType } from "../../services/stockfishService";
import { MOVE_CLASSIFICATION_META } from "../../lib/moveClassification";

export const ClassificationBadgeIcon: React.FC<{
  classification: MoveClassificationType;
  size?: "xs" | "sm" | "md";
}> = ({ classification, size = "sm" }) => {
  const meta = MOVE_CLASSIFICATION_META[classification];
  const boxClass =
    size === "xs"
      ? "w-3.5 h-3.5 text-[8px]"
      : size === "md"
      ? "w-5 h-5 text-[10px]"
      : "w-4 h-4 text-[9px]";

  if (classification === "best") {
    return (
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={`${boxClass} shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]`}
      >
        <circle cx="12" cy="12" r="11.5" fill="#81b64c" />
        <path
          d="M12 5.8 L13.85 10.05 L18.47 10.5 L15 13.57 L16 18.1 L12 15.75 L8 18.1 L9 13.57 L5.53 10.5 L10.15 10.05 Z"
          fill="#ffffff"
          stroke="#ffffff"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  const renderGlyph = () => {
    if (classification === "book") {
      return <BookOpen className={size === "xs" ? "w-2 h-2" : "w-2.5 h-2.5"} />;
    }
    if (classification === "excellent" || classification === "good") {
      return <Check className={size === "xs" ? "w-2 h-2 stroke-[2.8]" : "w-2.5 h-2.5 stroke-[2.8]"} />;
    }
    if (classification === "miss") {
      return <X className={size === "xs" ? "w-2.5 h-2.5 stroke-[2.8]" : "w-3 h-3 stroke-[2.8]"} />;
    }
    return meta.symbol;
  };

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full border font-mono font-black shrink-0 ${boxClass} ${meta.badgeClass}`}
    >
      {renderGlyph()}
    </span>
  );
};

export default ClassificationBadgeIcon;
