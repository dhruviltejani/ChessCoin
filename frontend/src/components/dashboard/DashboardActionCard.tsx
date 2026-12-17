import React from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface DashboardActionCardProps
  extends Omit<React.ComponentProps<typeof Card>, "onClick"> {
  onClick?: () => void;
}

/**
 * Accessible interactive card wrapper built on shadcn Card for dashboard launch tiles.
 */
export const DashboardActionCard: React.FC<DashboardActionCardProps> = ({
  className,
  onClick,
  onKeyDown,
  children,
  ...props
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onClick?.();
    }
  };

  return (
    <Card
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      className={cn(
        "relative cursor-pointer gap-3 rounded-2xl bg-[#0c101a]/90 hover:bg-[#111726]/90 shadow-lg transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60",
        className
      )}
      {...props}
    >
      {children}
    </Card>
  );
};

export default DashboardActionCard;
