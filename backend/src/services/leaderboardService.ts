import { z } from "zod";
import { query } from "../config/db.js";
import { presenceStore, type UserPresenceStatus } from "../realtime/presence.js";
import { DEFAULT_INITIAL_RATING } from "../utils/elo.js";
import { DEFAULT_LEAGUE_RATING } from "../utils/leagueRules.js";

export type LeaderboardCategory =
  | "blitz"
  | "rapid"
  | "bullet"
  | "classical"
  | "league_points";

export const leaderboardQuerySchema = z.object({
  category: z
    .enum(["blitz", "rapid", "bullet", "classical", "league_points"])
    .optional()
    .default("blitz"),
  search: z.string().trim().max(64).optional().default(""),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(15),
});

export interface LeaderboardEntryBase {
  rank: number;
  userId: string;
  displayName: string;
  handle: string;
  avatarPiece: string;
  /** Primary leaderboard ranking score: ELO for time controls, LP for league_points */
  score: number;
  /** ELO rating for time controls, or League Rating (LR) for league_points */
  rating: number;
  lp: number | null;
  wins: number;
  losses: number;
  draws: number;
  gamesCount: number;
  winRate: number;
  provisional: boolean;
  tierId: string | null;
  tierBadge: string | null;
  isYou: boolean;
}

export interface LeaderboardEntryDto extends LeaderboardEntryBase {
  presence: UserPresenceStatus;
  activeGameId: string | null;
}

export interface LeaderboardStandingSummary {
  rank: number;
  totalPlayers: number;
  score: number;
  rating: number;
  lp: number | null;
  wins: number;
  losses: number;
  draws: number;
  gamesCount: number;
  winRate: number;
  tierId: string | null;
  tierBadge: string | null;
  nextRankPlayer: {
    rank: number;
    displayName: string;
    handle: string;
    score: number;
    gap: number;
  } | null;
}

export interface LeaderboardResponse {
  category: LeaderboardCategory;
  search: string;
  page: number;
  limit: number;
  totalPlayers: number;
  filteredTotal: number;
  totalPages: number;
  podium: LeaderboardEntryDto[];
  entries: LeaderboardEntryDto[];
  neighborEntries: LeaderboardEntryDto[];
  myStanding: LeaderboardStandingSummary | null;
}

export function computeWinRate(wins: number, gamesCount: number): number {
  if (gamesCount <= 0) return 0;
  return Math.round((wins / gamesCount) * 1000) / 10;
}

/**
 * Pure helper to filter, paginate, and compute podium, myStanding, and neighbor entries
 * from a pre-sorted full ranking list.
 */
export function buildLeaderboardSlices(params: {
  rankedRows: LeaderboardEntryBase[];
  search: string;
  page: number;
  limit: number;
  viewerUserId?: string;
}): {
  page: number;
  limit: number;
  totalPlayers: number;
  filteredTotal: number;
  totalPages: number;
  podium: LeaderboardEntryBase[];
  entries: LeaderboardEntryBase[];
  neighborEntries: LeaderboardEntryBase[];
  myStanding: LeaderboardStandingSummary | null;
} {
  const { rankedRows, search, page, limit, viewerUserId } = params;
  const totalPlayers = rankedRows.length;
  const podium = rankedRows.slice(0, 3);

  const normalizedSearch = search.trim().toLowerCase().replace(/^@/, "");
  const filteredRows = normalizedSearch
    ? rankedRows.filter(
        (row) =>
          row.displayName.toLowerCase().includes(normalizedSearch) ||
          row.handle.toLowerCase().includes(normalizedSearch)
      )
    : rankedRows;

  const filteredTotal = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(filteredTotal / limit));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * limit;
  const entries = filteredRows.slice(startIdx, startIdx + limit);

  let myStanding: LeaderboardStandingSummary | null = null;
  let neighborEntries: LeaderboardEntryBase[] = [];

  if (viewerUserId) {
    const myIdx = rankedRows.findIndex((row) => row.userId === viewerUserId);
    if (myIdx !== -1) {
      const me = rankedRows[myIdx];
      const above = myIdx > 0 ? rankedRows[myIdx - 1] : null;
      myStanding = {
        rank: me.rank,
        totalPlayers,
        score: me.score,
        rating: me.rating,
        lp: me.lp,
        wins: me.wins,
        losses: me.losses,
        draws: me.draws,
        gamesCount: me.gamesCount,
        winRate: me.winRate,
        tierId: me.tierId,
        tierBadge: me.tierBadge,
        nextRankPlayer: above
          ? {
              rank: above.rank,
              displayName: above.displayName,
              handle: above.handle,
              score: above.score,
              gap: Math.max(0, above.score - me.score),
            }
          : null,
      };

      const isViewerInCurrentPage = entries.some((row) => row.userId === viewerUserId);
      if (!normalizedSearch && !isViewerInCurrentPage) {
        const neighborIndices = [myIdx - 1, myIdx, myIdx + 1].filter(
          (idx) => idx >= 0 && idx < rankedRows.length
        );
        neighborEntries = neighborIndices.map((idx) => rankedRows[idx]);
      }
    }
  }

  return {
    page: safePage,
    limit,
    totalPlayers,
    filteredTotal,
    totalPages,
    podium,
    entries,
    neighborEntries,
    myStanding,
  };
}

interface TimeClassQueryRow {
  user_id: string;
  display_name: string;
  handle: string;
  avatar_piece: string;
  rating: number;
  games_count: number;
  wins_count: number;
  losses_count: number;
  draws_count: number;
  provisional: boolean;
  tier_id: string | null;
  tier_badge: string | null;
}

interface LeaguePointsQueryRow {
  user_id: string;
  display_name: string;
  handle: string;
  avatar_piece: string;
  lp: number;
  league_rating: number;
  games_count: number;
  wins_count: number;
  losses_count: number;
  draws_count: number;
  calibrated: boolean;
  tier_id: string | null;
  tier_badge: string | null;
}

async function queryRankedRows(
  category: LeaderboardCategory,
  viewerUserId?: string
): Promise<LeaderboardEntryBase[]> {
  if (category === "league_points") {
    const res = await query(
      `WITH active_season AS (
         SELECT id
         FROM league_seasons
         WHERE status = 'active'
         ORDER BY ends_at DESC
         LIMIT 1
       )
       SELECT
         u.id AS user_id,
         u.display_name,
         u.handle,
         u.avatar_piece::text AS avatar_piece,
         COALESCE(lm.lp, 0)::int AS lp,
         COALESCE(plp.league_rating, $1)::int AS league_rating,
         (COALESCE(lm.wins, 0) + COALESCE(lm.losses, 0) + COALESCE(lm.draws, 0))::int AS games_count,
         COALESCE(lm.wins, 0)::int AS wins_count,
         COALESCE(lm.losses, 0)::int AS losses_count,
         COALESCE(lm.draws, 0)::int AS draws_count,
         COALESCE(plp.calibrated, false) AS calibrated,
         CASE WHEN COALESCE(plp.calibrated, false) THEN plp.tier_id ELSE NULL END AS tier_id,
         CASE WHEN COALESCE(plp.calibrated, false) THEN lt.badge_label ELSE NULL END AS tier_badge
       FROM users u
       LEFT JOIN player_league_profiles plp ON plp.user_id = u.id
       LEFT JOIN league_tiers lt ON lt.id = plp.tier_id
       LEFT JOIN active_season s ON true
       LEFT JOIN league_memberships lm ON lm.user_id = u.id AND lm.season_id = s.id
       ORDER BY
         COALESCE(lm.lp, 0) DESC,
         COALESCE(plp.league_rating, $1) DESC,
         COALESCE(lm.wins, 0) DESC,
         u.created_at ASC,
         u.id ASC`,
      [DEFAULT_LEAGUE_RATING]
    );

    return res.rows.map((rawRow, idx) => {
      const row = rawRow as LeaguePointsQueryRow;
      const wins = Number(row.wins_count ?? 0);
      const losses = Number(row.losses_count ?? 0);
      const draws = Number(row.draws_count ?? 0);
      const gamesCount = Number(row.games_count ?? wins + losses + draws);
      const lp = Number(row.lp ?? 0);
      const leagueRating = Number(row.league_rating ?? DEFAULT_LEAGUE_RATING);

      return {
        rank: idx + 1,
        userId: row.user_id,
        displayName: row.display_name,
        handle: row.handle,
        avatarPiece: row.avatar_piece,
        score: lp,
        rating: leagueRating,
        lp,
        wins,
        losses,
        draws,
        gamesCount,
        winRate: computeWinRate(wins, gamesCount),
        provisional: !row.calibrated,
        tierId: row.tier_id,
        tierBadge: row.tier_badge,
        isYou: Boolean(viewerUserId && row.user_id === viewerUserId),
      };
    });
  }

  const res = await query(
    `SELECT
       u.id AS user_id,
       u.display_name,
       u.handle,
       u.avatar_piece::text AS avatar_piece,
       COALESCE(pr.rating, $2)::int AS rating,
       COALESCE(pr.games_count, 0)::int AS games_count,
       COALESCE(pr.wins_count, 0)::int AS wins_count,
       COALESCE(pr.losses_count, 0)::int AS losses_count,
       COALESCE(pr.draws_count, 0)::int AS draws_count,
       COALESCE(pr.provisional, true) AS provisional,
       CASE WHEN COALESCE(plp.calibrated, false) THEN plp.tier_id ELSE NULL END AS tier_id,
       CASE WHEN COALESCE(plp.calibrated, false) THEN lt.badge_label ELSE NULL END AS tier_badge
     FROM users u
     LEFT JOIN player_ratings pr
       ON pr.user_id = u.id AND pr.time_class = $1
     LEFT JOIN player_league_profiles plp ON plp.user_id = u.id
     LEFT JOIN league_tiers lt ON lt.id = plp.tier_id
     ORDER BY
       COALESCE(pr.rating, $2) DESC,
       COALESCE(pr.wins_count, 0) DESC,
       COALESCE(pr.games_count, 0) DESC,
       u.created_at ASC,
       u.id ASC`,
    [category, DEFAULT_INITIAL_RATING]
  );

  return res.rows.map((rawRow, idx) => {
    const row = rawRow as TimeClassQueryRow;
    const wins = Number(row.wins_count ?? 0);
    const losses = Number(row.losses_count ?? 0);
    const draws = Number(row.draws_count ?? 0);
    const gamesCount = Number(row.games_count ?? wins + losses + draws);
    const rating = Number(row.rating ?? DEFAULT_INITIAL_RATING);

    return {
      rank: idx + 1,
      userId: row.user_id,
      displayName: row.display_name,
      handle: row.handle,
      avatarPiece: row.avatar_piece,
      score: rating,
      rating,
      lp: null,
      wins,
      losses,
      draws,
      gamesCount,
      winRate: computeWinRate(wins, gamesCount),
      provisional: Boolean(row.provisional),
      tierId: row.tier_id,
      tierBadge: row.tier_badge,
      isYou: Boolean(viewerUserId && row.user_id === viewerUserId),
    };
  });
}

async function attachPresence(
  items: LeaderboardEntryBase[],
  presenceCache: Map<string, { status: UserPresenceStatus; activeGameId: string | null }>
): Promise<LeaderboardEntryDto[]> {
  const missingIds = items
    .map((item) => item.userId)
    .filter((id) => !presenceCache.has(id));

  if (missingIds.length > 0) {
    const uniqueMissing = [...new Set(missingIds)];
    const summaries = await Promise.all(
      uniqueMissing.map((uid) => presenceStore.getUserPresence(uid))
    );
    uniqueMissing.forEach((uid, idx) => {
      const summary = summaries[idx];
      presenceCache.set(uid, {
        status: summary?.status ?? "offline",
        activeGameId: summary?.activeGameId ?? null,
      });
    });
  }

  return items.map((item) => {
    const p = presenceCache.get(item.userId);
    return {
      ...item,
      presence: p?.status ?? "offline",
      activeGameId: p?.activeGameId ?? null,
    };
  });
}

export async function getGlobalLeaderboard(params: {
  category: LeaderboardCategory;
  search: string;
  page: number;
  limit: number;
  viewerUserId?: string;
}): Promise<LeaderboardResponse> {
  const rankedRows = await queryRankedRows(params.category, params.viewerUserId);
  const slices = buildLeaderboardSlices({
    rankedRows,
    search: params.search,
    page: params.page,
    limit: params.limit,
    viewerUserId: params.viewerUserId,
  });

  const presenceCache = new Map<
    string,
    { status: UserPresenceStatus; activeGameId: string | null }
  >();

  const [podium, entries, neighborEntries] = await Promise.all([
    attachPresence(slices.podium, presenceCache),
    attachPresence(slices.entries, presenceCache),
    attachPresence(slices.neighborEntries, presenceCache),
  ]);

  return {
    category: params.category,
    search: params.search,
    page: slices.page,
    limit: slices.limit,
    totalPlayers: slices.totalPlayers,
    filteredTotal: slices.filteredTotal,
    totalPages: slices.totalPages,
    podium,
    entries,
    neighborEntries,
    myStanding: slices.myStanding,
  };
}
