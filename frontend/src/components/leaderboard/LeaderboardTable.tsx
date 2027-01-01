import React from "react";
import { BadgeCheck, Eye, Loader2, Swords, User } from "lucide-react";
import { getChessPiece } from "@/components/chessPieces";
import { Avatar, AvatarBadge, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  LeaderboardCategory,
  LeaderboardEntryDto,
} from "@/lib/leaderboardApi";
import { cn } from "@/lib/utils";
import {
  getLeaderboardCategoryConfig,
  getPresenceDisplay,
  getTierPillClass,
} from "./leaderboardMeta";

interface LeaderboardTableProps {
  entries: LeaderboardEntryDto[];
  neighborEntries: LeaderboardEntryDto[];
  category: LeaderboardCategory;
  page: number;
  limit: number;
  totalPages: number;
  totalPlayers: number;
  filteredTotal: number;
  isLoading: boolean;
  busyUserId: string | null;
  onPageChange: (page: number) => void;
  onSelectPlayer: (handle: string) => void;
  onChallengePlayer: (entry: LeaderboardEntryDto) => void;
  onSpectatePlayer: (entry: LeaderboardEntryDto) => void;
  onViewMyProfile: () => void;
}

function getRankColorClass(rank: number, isYou: boolean): string {
  if (isYou) return "text-cyan-400";
  if (rank === 1) return "text-amber-400";
  if (rank === 2) return "text-slate-300";
  if (rank === 3) return "text-orange-400";
  return "text-zinc-400";
}

function buildPageNumbers(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 5) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push("ellipsis");
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

export const LeaderboardTable: React.FC<LeaderboardTableProps> = ({
  entries,
  neighborEntries,
  category,
  page,
  limit,
  totalPages,
  totalPlayers,
  filteredTotal,
  isLoading,
  busyUserId,
  onPageChange,
  onSelectPlayer,
  onChallengePlayer,
  onSpectatePlayer,
  onViewMyProfile,
}) => {
  const categoryCfg = getLeaderboardCategoryConfig(category);
  const isLeagueMode = category === "league_points";

  const rangeStart = filteredTotal === 0 ? 0 : (page - 1) * limit + 1;
  const rangeEnd = Math.min(filteredTotal, (page - 1) * limit + entries.length);
  const pageTokens = buildPageNumbers(page, totalPages);

  const renderPlayerRow = (entry: LeaderboardEntryDto, keyPrefix: string) => {
    const piece = getChessPiece(entry.avatarPiece);
    const PieceIcon = piece.icon;
    const presenceMeta = getPresenceDisplay(entry.presence);
    const isSpectatable =
      entry.presence === "in_game" && Boolean(entry.activeGameId);
    const isBusy = busyUserId === entry.userId;

    return (
      <TableRow
        key={`${keyPrefix}-${entry.userId}`}
        className={cn(
          "border-zinc-800/60 transition-colors",
          entry.isYou
            ? "border-y border-y-cyan-500/40 bg-[#0c2633]/85 shadow-[inset_3px_0_0_0_#22d3ee] hover:bg-[#0e2d3c]/90"
            : "hover:bg-zinc-800/30"
        )}
      >
        {/* RANK */}
        <TableCell className="w-16 py-3.5 pl-4 pr-2 sm:pl-6 text-center sm:text-left">
          <span
            className={cn(
              "font-extrabold tabular-nums",
              entry.isYou ? "text-base" : "text-sm",
              getRankColorClass(entry.rank, entry.isYou)
            )}
          >
            {entry.rank}
          </span>
        </TableCell>

        {/* PLAYER & TITLE */}
        <TableCell className="py-3.5 px-2.5 sm:px-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onSelectPlayer(entry.handle)}
              className="shrink-0 cursor-pointer rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              aria-label={`View profile for ${entry.displayName}`}
            >
              <Avatar
                size={entry.isYou ? "lg" : "default"}
                className={cn(
                  "after:border-zinc-700/60",
                  entry.isYou && "after:border-cyan-400/60"
                )}
              >
                <AvatarFallback
                  className={cn(
                    entry.isYou
                      ? "bg-[#1ea5be]/20 text-cyan-300"
                      : entry.rank === 1
                        ? "bg-amber-500/15 text-amber-300"
                        : "bg-[#161c2b] text-zinc-200"
                  )}
                >
                  <PieceIcon className="h-4 w-4" />
                </AvatarFallback>
                <AvatarBadge className={presenceMeta.dotClass} />
              </Avatar>
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {entry.isYou ? (
                  <Badge
                    variant="cyan"
                    className="h-4.5 rounded px-1.5 py-0 text-[9px]"
                  >
                    YOU
                  </Badge>
                ) : null}

                {entry.tierBadge ? (
                  <Badge
                    variant="outline"
                    className={cn(
                      "h-4.5 rounded px-1.5 py-0 text-[9px] font-extrabold uppercase tracking-wider",
                      getTierPillClass(entry.tierId)
                    )}
                  >
                    {entry.tierBadge}
                  </Badge>
                ) : null}

                <button
                  type="button"
                  onClick={() => onSelectPlayer(entry.handle)}
                  className={cn(
                    "truncate text-left text-xs sm:text-sm transition-colors hover:text-cyan-300 cursor-pointer",
                    entry.isYou ? "font-bold text-white" : "font-semibold text-zinc-100"
                  )}
                >
                  {entry.displayName}
                </button>

                {entry.rank <= 10 ? (
                  <BadgeCheck
                    className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      entry.rank === 1 ? "text-amber-400" : "text-cyan-400"
                    )}
                  />
                ) : null}
              </div>

              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-400">
                <span className="truncate">@{entry.handle}</span>
                <span>•</span>
                <span className={cn("font-medium", presenceMeta.textClass)}>
                  {entry.isYou && entry.presence === "online"
                    ? "Online Now"
                    : presenceMeta.label}
                </span>
              </div>
            </div>
          </div>
        </TableCell>

        {/* RATING / LP & RECORD */}
        <TableCell className="py-3.5 px-3 sm:px-4 text-right tabular-nums">
          <div
            className={cn(
              "leading-tight font-extrabold",
              entry.isYou
                ? "text-base text-cyan-400"
                : entry.rank === 1
                  ? "text-sm sm:text-base text-white"
                  : "text-sm text-zinc-100"
            )}
          >
            {isLeagueMode
              ? `${entry.score.toLocaleString("en-US")} LP`
              : entry.score.toLocaleString("en-US")}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-400">
            {entry.wins}-{entry.losses}-{entry.draws}
            {isLeagueMode ? ` • ${entry.rating} LR` : ""}
          </div>
        </TableCell>

        {/* ACTION */}
        <TableCell className="py-3.5 pl-2 pr-4 sm:pl-4 sm:pr-6 text-right">
          {entry.isYou ? (
            <Button
              type="button"
              variant="leagueOutline"
              size="sm"
              onClick={onViewMyProfile}
              className="h-8 rounded-lg px-3 text-xs cursor-pointer"
            >
              <User className="h-3.5 w-3.5" />
              <span>Your Profile</span>
            </Button>
          ) : isSpectatable ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onSpectatePlayer(entry)}
              className="h-8 rounded-lg border-amber-400/35 bg-amber-500/10 px-3 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 hover:text-amber-200 cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Spectate</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => onChallengePlayer(entry)}
              className="h-8 rounded-lg border-cyan-500/30 bg-cyan-500/10 px-3 text-xs font-semibold text-cyan-300 hover:border-cyan-400/50 hover:bg-cyan-500/20 hover:text-cyan-200 cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Swords className="h-3.5 w-3.5" />
              )}
              <span>Challenge</span>
            </Button>
          )}
        </TableCell>
      </TableRow>
    );
  };

  return (
    <Card className="overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#0c101a]/95 py-0 gap-0 ring-0 shadow-xl">
      {isLoading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-zinc-400">
          <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
          <span className="text-xs font-medium">Loading global ladder...</span>
        </div>
      ) : entries.length === 0 ? (
        <div className="px-6 py-14 text-center space-y-1.5">
          <p className="text-sm font-semibold text-white">
            No players match your search
          </p>
          <p className="text-xs text-zinc-400">
            Try searching by another player name or @handle.
          </p>
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="border-zinc-800/80 bg-[#0e131f] hover:bg-[#0e131f]">
              <TableHead className="h-10 w-16 pl-4 pr-2 sm:pl-6 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                RANK
              </TableHead>
              <TableHead className="h-10 px-2.5 sm:px-4 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                PLAYER &amp; TITLE
              </TableHead>
              <TableHead className="h-10 px-3 sm:px-4 text-right text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                {categoryCfg.scoreHeading}
              </TableHead>
              <TableHead className="h-10 pl-2 pr-4 sm:pl-4 sm:pr-6 text-right text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                ACTION
              </TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {entries.map((entry) => renderPlayerRow(entry, "main"))}

            {neighborEntries.length > 0 ? (
              <>
                <TableRow className="border-y border-dashed border-zinc-800 bg-[#090d16] hover:bg-[#090d16]">
                  <TableCell colSpan={4} className="py-2.5 text-center">
                    <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-400">
                      ••• SKIPPING TO NEIGHBORING RANKS •••
                    </span>
                  </TableCell>
                </TableRow>
                {neighborEntries.map((entry) =>
                  renderPlayerRow(entry, "neighbor")
                )}
              </>
            ) : null}
          </TableBody>
        </Table>
      )}

      {/* Table Footer & Pagination */}
      {!isLoading && filteredTotal > 0 ? (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-zinc-800/80 bg-[#0a0e17] px-5 py-3 sm:flex-row">
          <p className="text-xs text-zinc-400 tabular-nums">
            Showing{" "}
            <span className="font-semibold text-zinc-200">
              {rangeStart} – {rangeEnd}
            </span>{" "}
            of{" "}
            <span className="font-semibold text-zinc-200">
              {filteredTotal.toLocaleString("en-US")}
            </span>{" "}
            {filteredTotal === totalPlayers ? "ranked players" : "matching players"}
          </p>

          {totalPages > 1 ? (
            <Pagination className="mx-0 w-auto justify-end">
              <PaginationContent className="gap-1.5">
                <PaginationItem>
                  <PaginationPrevious
                    disabled={page <= 1}
                    onClick={() => onPageChange(Math.max(1, page - 1))}
                    className="h-8 rounded-lg border-zinc-800 bg-[#141926] text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-40 cursor-pointer"
                  />
                </PaginationItem>

                {pageTokens.map((token, idx) =>
                  token === "ellipsis" ? (
                    <PaginationItem key={`ellipsis-${idx}`}>
                      <PaginationEllipsis className="text-zinc-500" />
                    </PaginationItem>
                  ) : (
                    <PaginationItem key={token}>
                      <PaginationLink
                        isActive={token === page}
                        onClick={() => onPageChange(token)}
                        className={cn(
                          "h-8 w-8 rounded-lg text-xs cursor-pointer",
                          token === page
                            ? "border-cyan-400 bg-[#22d3ee] font-bold text-[#041820] hover:bg-[#38e0fa] hover:text-[#041820]"
                            : "border-zinc-800 bg-[#141926] text-zinc-300 hover:bg-zinc-800 hover:text-white"
                        )}
                      >
                        {token}
                      </PaginationLink>
                    </PaginationItem>
                  )
                )}

                <PaginationItem>
                  <PaginationNext
                    disabled={page >= totalPages}
                    onClick={() => onPageChange(Math.min(totalPages, page + 1))}
                    className="h-8 rounded-lg border-zinc-800 bg-[#141926] text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-40 cursor-pointer"
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
};

export default LeaderboardTable;
