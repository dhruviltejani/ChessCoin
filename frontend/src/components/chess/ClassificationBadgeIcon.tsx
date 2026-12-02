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
