import React, { useState } from "react";
import { Award, Lock, X } from "lucide-react";
import type { ProfileAchievement } from "@/lib/profileApi";
import { getAccentClasses, getAchievementIcon } from "./achievementHelpers";

interface AchievementsModalProps {
  isOpen: boolean;
  unlockedCount: number;
  totalCount: number;
  percentage: number;
  achievements: ProfileAchievement[];
  onClose: () => void;
}

export const AchievementsModal: React.FC<AchievementsModalProps> = ({
  isOpen,
  unlockedCount,
  totalCount,
  percentage,
  achievements,
  onClose,
}) => {
  const [filter, setFilter] = useState<"all" | "unlocked" | "locked">("all");

  if (!isOpen) return null;

  const filtered = achievements.filter((item) => {
    if (filter === "unlocked") return item.unlocked;
    if (filter === "locked") return !item.unlocked;
    return true;
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="achievements-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-zinc-800 bg-[#0c101a] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800/80 shrink-0">
          <div>
            <h2 id="achievements-modal-title" className="text-base font-bold text-white flex items-center gap-2">
              <Award className="h-4 w-4 text-emerald-400" />
              <span>Player Achievements</span>
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              {unlockedCount} of {totalCount} unlocked ({percentage}%)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close achievements"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/70 transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-zinc-800/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1.5 bg-[#080b12] border border-zinc-800 rounded-xl p-1">
            {(
              [
                { id: "all", label: `All (${totalCount})` },
                { id: "unlocked", label: `Unlocked (${unlockedCount})` },
                { id: "locked", label: `Locked (${totalCount - unlockedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  filter === tab.id
                    ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filtered.length === 0 ? (
            <div className="col-span-full py-10 text-center text-xs text-zinc-400">
              No achievements match this filter yet.
            </div>
          ) : (
            filtered.map((item) => {
              const Icon = getAchievementIcon(item.id);
              const styles = getAccentClasses(item.accent, item.unlocked);
              const pct = Math.min(
                100,
                Math.round((item.progress / Math.max(1, item.target)) * 100)
              );

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 ${styles.card}`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 ${styles.iconWrap}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-white truncate">
                          {item.title}
                        </h3>
                        {item.unlocked ? (
                          <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider shrink-0">
                            Unlocked
                          </span>
                        ) : (
                          <Lock className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] font-semibold text-zinc-300">
                        {item.subtitle}
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-1 leading-snug">
                        {item.description}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-zinc-400 tabular-nums">
                      <span>Progress</span>
                      <span>
                        {item.progress.toLocaleString()} / {item.target.toLocaleString()}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-zinc-800/90 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${styles.bar}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default AchievementsModal;
