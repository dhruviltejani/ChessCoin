import type { FriendPresenceStatus } from "@/lib/friendsApi";

export function computeInitials(name: string): string {
  const parts = name
    .trim()
    .replace(/[^a-zA-Z0-9\s_]/g, " ")
    .split(/[\s_]+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (name.trim().slice(0, 2) || "P").toUpperCase();
}

export function getPresenceMeta(presence: FriendPresenceStatus): {
  label: string;
  activeLabel: string;
  textClass: string;
  dotClass: string;
} {
  switch (presence) {
    case "online":
      return {
        label: "Online",
        activeLabel: "Active Now",
        textClass: "text-emerald-400",
        dotClass: "bg-emerald-400 ring-[#0d121d]",
      };
    case "in_game":
      return {
        label: "In-Game",
        activeLabel: "In-Game",
        textClass: "text-amber-400",
        dotClass: "bg-amber-400 ring-[#0d121d]",
      };
    case "offline":
    default:
      return {
        label: "Offline",
        activeLabel: "Offline",
        textClass: "text-zinc-400",
        dotClass: "bg-zinc-500 ring-[#0d121d]",
      };
  }
}

export function getRatingBadgeMeta(rating: number): {
  shortLabel: string;
  fullLabel: string;
  className: string;
} {
  if (rating >= 2400) {
    return {
      shortLabel: "GM",
      fullLabel: "Grandmaster",
      className: "border-amber-400/40 bg-amber-500/15 text-amber-300",
    };
  }
  if (rating >= 2200) {
    return {
      shortLabel: "IM",
      fullLabel: "International Master",
      className: "border-amber-400/35 bg-amber-500/12 text-amber-300",
    };
  }
  if (rating >= 2000) {
    return {
      shortLabel: "CM",
      fullLabel: "Candidate Master",
      className: "border-cyan-400/35 bg-cyan-500/12 text-cyan-300",
    };
  }
  if (rating >= 1600) {
    return {
      shortLabel: String(rating),
      fullLabel: `${rating} Peak ELO`,
      className: "border-cyan-400/30 bg-cyan-500/10 text-cyan-300",
    };
  }
  return {
    shortLabel: String(rating),
    fullLabel: `${rating} Peak ELO`,
    className: "border-zinc-700/80 bg-zinc-800/80 text-zinc-300",
  };
}

export function formatRelativeChatTime(iso: string | null, nowMs: number): string {
  if (!iso) return "";
  const timeMs = new Date(iso).getTime();
  if (Number.isNaN(timeMs)) return "";
  const diffMs = Math.max(0, nowMs - timeMs);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "1d ago";
  if (days < 7) return `${days}d ago`;
  return new Date(timeMs).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function formatMessageClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatDayDivider(iso: string, nowMs: number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date(nowMs);
  const isToday =
    d.getUTCFullYear() === now.getUTCFullYear() &&
    d.getUTCMonth() === now.getUTCMonth() &&
    d.getUTCDate() === now.getUTCDate();

  const yesterday = new Date(nowMs - 86_400_000);
  const isYesterday =
    d.getUTCFullYear() === yesterday.getUTCFullYear() &&
    d.getUTCMonth() === yesterday.getUTCMonth() &&
    d.getUTCDate() === yesterday.getUTCDate();

  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");

  if (isToday) return `TODAY • ${hh}:${mm} UTC`;
  if (isYesterday) return `YESTERDAY • ${hh}:${mm} UTC`;

  const datePart = d
    .toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: d.getUTCFullYear() !== now.getUTCFullYear() ? "numeric" : undefined,
    })
    .toUpperCase();
  return `${datePart} • ${hh}:${mm} UTC`;
}

export function isSameUtcDay(isoA: string, isoB: string): boolean {
  const a = new Date(isoA);
  const b = new Date(isoB);
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}
