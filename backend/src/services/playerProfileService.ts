import { z } from "zod";
import { query } from "../config/db.js";
import { DEFAULT_INITIAL_RATING } from "../utils/elo.js";
import { getLeagueTier, type LeagueTierId } from "../utils/leagueRules.js";
import { getPlayerLeagueOverview } from "./leagueService.js";
import { ArchiveServiceError } from "./playerArchiveService.js";
import { signAuthToken } from "./tokenService.js";

export type ProfileTimeClass = "bullet" | "blitz" | "rapid" | "classical";
export type AchievementAccent = "cyan" | "amber" | "emerald";

export interface ProfileRatingSparkPoint {
  rating: number;
  delta: number;
  createdAt: string;
}

export interface ProfileTimeControlStats {
  timeClass: ProfileTimeClass;
  rating: number;
  peakRating: number;
  todayDelta: number | null;
  matchesCount: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  provisional: boolean;
  sparkline: ProfileRatingSparkPoint[];
}

export interface ProfileRecentMatch {
  gameId: string;
  endedAt: string;
  color: "w" | "b";
  outcome: "win" | "loss" | "draw";
  result: string;
  termination: string;
  mode: string;
  rated: boolean;
  timeControl: string;
  timeClass: ProfileTimeClass;
  opponentId: string | null;
  opponentBotId: string | null;
  opponentName: string;
  opponentRating: number | null;
  ratingDelta: number;
  accuracy: number | null;
  brilliantMoves: number;
  plyCount: number;
}

export interface ProfileLeagueStanding {
  calibrated: boolean;
  placementGamesPlayed: number;
  placementGamesRequired: number;
  leagueRating: number;
  seasonLabel: string;
  seasonEndsAt: string;
  tierId: LeagueTierId | null;
  leagueName: string | null;
  cohortName: string | null;
  rank: number | null;
  totalPlayers: number | null;
  lp: number | null;
  promotionCutoffRank: number | null;
  promotionCutoffLp: number | null;
  relegationCutoffLp: number | null;
  needsWeeklyMatchForCohort: boolean;
}

export interface ProfileTournamentHighlight {
  id: string;
  name: string;
  format: string;
  timeControl: string;
  timeClass: ProfileTimeClass;
  startsAt: string;
  status: string;
  prizePool: number;
}

export interface ProfileTournamentGlory {
  played: number;
  wins: number;
  podiums: number;
  trophies: number;
  totalPrizeEarnings: number;
  latestCompleted: ProfileTournamentHighlight | null;
  nextEnrolled: ProfileTournamentHighlight | null;
}

export interface ProfileAchievement {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  accent: AchievementAccent;
  featured: boolean;
  unlocked: boolean;
  progress: number;
  target: number;
}

export interface FullPlayerProfileResponse {
  isSelf: boolean;
  identity: {
    id: string;
    displayName: string;
    handle: string;
    email?: string;
    avatarPiece: string;
    joinedAt: string;
    globalRank: number;
    totalPlayers: number;
  };
  summary: {
    totalGames: number;
    wins: number;
    losses: number;
    draws: number;
    winRate: number;
    allTimePeak: number;
  };
  timeControls: Record<ProfileTimeClass, ProfileTimeControlStats>;
  recentMatches: ProfileRecentMatch[];
  league: ProfileLeagueStanding;
  tournaments: ProfileTournamentGlory;
  achievements: {
    unlockedCount: number;
    totalCount: number;
    percentage: number;
    items: ProfileAchievement[];
  };
}

export const updateProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, "Display name must be at least 2 characters")
    .max(20, "Display name cannot exceed 20 characters"),
  handle: z
    .string()
    .trim()
    .transform((val) => val.replace(/^@/, ""))
    .pipe(
      z
        .string()
        .min(3, "Handle must be at least 3 characters")
        .max(20, "Handle cannot exceed 20 characters")
        .regex(/^[a-zA-Z0-9_]+$/, "Handle can only contain letters, numbers, and underscores")
    ),
  avatarPiece: z.enum(["rook", "pawn", "bishop", "queen", "king", "knight"]),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

const TIME_CLASSES: readonly ProfileTimeClass[] = [
  "bullet",
  "blitz",
  "rapid",
  "classical",
];

function createEmptyTimeControl(tc: ProfileTimeClass): ProfileTimeControlStats {
  return {
    timeClass: tc,
    rating: DEFAULT_INITIAL_RATING,
    peakRating: DEFAULT_INITIAL_RATING,
    todayDelta: null,
    matchesCount: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    winRate: 0,
    provisional: true,
    sparkline: [],
  };
}

function countUserBrilliantMoves(
  moveEvaluations: unknown,
  playerColor: "w" | "b"
): number {
  if (!Array.isArray(moveEvaluations)) return 0;
  let count = 0;
  for (const item of moveEvaluations) {
    if (
      item &&
      typeof item === "object" &&
      (item as { color?: unknown }).color === playerColor &&
      (item as { classification?: unknown }).classification === "brilliant"
    ) {
      count += 1;
    }
  }
  return count;
}

async function buildFullProfileForUserRow(
  userRow: {
    id: string;
    display_name: string;
    handle: string;
    email: string;
    avatar_piece: string;
    created_at: Date | string;
  },
  isSelf: boolean
): Promise<FullPlayerProfileResponse> {
  const userId = userRow.id;

  const [
    rankRes,
    ratingsRes,
    gameCountsRes,
    peakHistoryRes,
    todayDeltaRes,
    sparklineRes,
    recentMatchesRes,
    tournamentsRes,
    milestoneAggRes,
    outcomesOrderRes,
    analysisRowsRes,
    leagueOverview,
  ] = await Promise.all([
    query(
      `WITH user_best AS (
         SELECT u.id, COALESCE(MAX(pr.rating), $2)::int AS best_rating
         FROM users u
         LEFT JOIN player_ratings pr ON pr.user_id = u.id
         GROUP BY u.id
       ),
       ranked AS (
         SELECT id, RANK() OVER (ORDER BY best_rating DESC, id ASC)::int AS global_rank
         FROM user_best
       )
       SELECT
         (SELECT global_rank FROM ranked WHERE id = $1) AS global_rank,
         (SELECT COUNT(*)::int FROM users) AS total_players`,
      [userId, DEFAULT_INITIAL_RATING]
    ),
    query(
      `SELECT time_class, rating, provisional
       FROM player_ratings
       WHERE user_id = $1`,
      [userId]
    ),
    query(
      `SELECT
         time_class,
         COUNT(*)::int AS matches_count,
         COUNT(*) FILTER (WHERE outcome = 'win')::int AS wins_count,
         COUNT(*) FILTER (WHERE outcome = 'draw')::int AS draws_count,
         COUNT(*) FILTER (WHERE outcome = 'loss')::int AS losses_count
       FROM player_games
       WHERE user_id = $1
       GROUP BY time_class`,
      [userId]
    ),
    query(
      `SELECT
         time_class,
         GREATEST(MAX(new_rating), MAX(old_rating))::int AS hist_peak
       FROM rating_history
       WHERE user_id = $1
       GROUP BY time_class`,
      [userId]
    ),
    query(
      `SELECT
         time_class,
         COALESCE(SUM(delta), 0)::int AS today_delta
       FROM rating_history
       WHERE user_id = $1
         AND created_at >= date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
       GROUP BY time_class`,
      [userId]
    ),
    query(
      `SELECT time_class, new_rating, delta, created_at
       FROM (
         SELECT
           time_class,
           new_rating,
           delta,
           created_at,
           id,
           ROW_NUMBER() OVER (PARTITION BY time_class ORDER BY created_at DESC, id DESC) AS rn
         FROM rating_history
         WHERE user_id = $1
       ) ranked
       WHERE rn <= 20
       ORDER BY time_class ASC, created_at ASC, id ASC`,
      [userId]
    ),
    query(
      `SELECT
         pg.game_id,
         pg.ended_at,
         pg.color,
         pg.outcome,
         pg.result,
         pg.termination,
         pg.mode,
         pg.rated,
         pg.time_control,
         pg.time_class,
         pg.opponent_id,
         pg.opponent_bot_id,
         pg.opponent_name,
         pg.opponent_rating,
         pg.rating_delta,
         pg.user_accuracy,
         pg.ply_count,
         ga.move_evaluations
       FROM player_games pg
       LEFT JOIN game_analysis ga ON ga.game_id = pg.game_id
       WHERE pg.user_id = $1
       ORDER BY pg.ended_at DESC, pg.game_id DESC
       LIMIT 5`,
      [userId]
    ),
    query(
      `SELECT
         t.id,
         t.name,
         t.format,
         t.time_control,
         t.time_class,
         t.starts_at,
         t.status,
         t.prize_pool
       FROM tournament_registrations tr
       JOIN tournaments t ON t.id = tr.tournament_id
       WHERE tr.user_id = $1
         AND t.status <> 'cancelled'
       ORDER BY t.starts_at ASC`,
      [userId]
    ),
    query(
      `SELECT
         COUNT(*) FILTER (WHERE outcome = 'win' AND termination = 'checkmate')::int AS checkmate_wins,
         COUNT(*) FILTER (WHERE outcome = 'win' AND time_class = 'bullet')::int AS bullet_wins,
         COALESCE(MAX(opponent_rating) FILTER (WHERE outcome = 'win'), 0)::int AS max_beaten_rating,
         COALESCE(MAX(user_accuracy), 0)::float AS best_accuracy,
         COUNT(user_accuracy)::int AS analyzed_games,
         COUNT(DISTINCT opponent_bot_id) FILTER (
           WHERE mode = 'bot' AND outcome = 'win' AND opponent_bot_id IS NOT NULL
         )::int AS bots_beaten_distinct
       FROM player_games
       WHERE user_id = $1`,
      [userId]
    ),
    query(
      `SELECT outcome
       FROM player_games
       WHERE user_id = $1
       ORDER BY ended_at ASC, game_id ASC`,
      [userId]
    ),
    query(
      `SELECT pg.color, ga.move_evaluations
       FROM player_games pg
       JOIN game_analysis ga ON ga.game_id = pg.game_id
       WHERE pg.user_id = $1`,
      [userId]
    ),
    getPlayerLeagueOverview(userId),
  ]);

  const timeControls: Record<ProfileTimeClass, ProfileTimeControlStats> = {
    bullet: createEmptyTimeControl("bullet"),
    blitz: createEmptyTimeControl("blitz"),
    rapid: createEmptyTimeControl("rapid"),
    classical: createEmptyTimeControl("classical"),
  };

  for (const row of ratingsRes.rows) {
    const tc = row.time_class as ProfileTimeClass;
    if (timeControls[tc]) {
      const rating = Number(row.rating);
      timeControls[tc].rating = rating;
      timeControls[tc].peakRating = Math.max(timeControls[tc].peakRating, rating);
      timeControls[tc].provisional = Boolean(row.provisional);
    }
  }

  for (const row of gameCountsRes.rows) {
    const tc = row.time_class as ProfileTimeClass;
    if (timeControls[tc]) {
      const matches = Number(row.matches_count ?? 0);
      const wins = Number(row.wins_count ?? 0);
      const draws = Number(row.draws_count ?? 0);
      const losses = Number(row.losses_count ?? 0);
      timeControls[tc].matchesCount = matches;
      timeControls[tc].wins = wins;
      timeControls[tc].draws = draws;
      timeControls[tc].losses = losses;
      timeControls[tc].winRate =
        matches > 0 ? Math.round((wins / matches) * 1000) / 10 : 0;
    }
  }

  for (const row of peakHistoryRes.rows) {
    const tc = row.time_class as ProfileTimeClass;
    if (timeControls[tc] && row.hist_peak !== null && row.hist_peak !== undefined) {
      timeControls[tc].peakRating = Math.max(
        timeControls[tc].peakRating,
        Number(row.hist_peak)
      );
    }
  }

  for (const row of todayDeltaRes.rows) {
    const tc = row.time_class as ProfileTimeClass;
    if (timeControls[tc]) {
      timeControls[tc].todayDelta = Number(row.today_delta ?? 0);
    }
  }

  for (const row of sparklineRes.rows) {
    const tc = row.time_class as ProfileTimeClass;
    if (timeControls[tc]) {
      timeControls[tc].sparkline.push({
        rating: Number(row.new_rating),
        delta: Number(row.delta),
        createdAt:
          row.created_at instanceof Date
            ? row.created_at.toISOString()
            : String(row.created_at),
      });
    }
  }

  let totalGames = 0;
  let totalWins = 0;
  let totalLosses = 0;
  let totalDraws = 0;
  let allTimePeak = DEFAULT_INITIAL_RATING;

  for (const tc of TIME_CLASSES) {
    const bucket = timeControls[tc];
    totalGames += bucket.matchesCount;
    totalWins += bucket.wins;
    totalLosses += bucket.losses;
    totalDraws += bucket.draws;
    allTimePeak = Math.max(allTimePeak, bucket.peakRating);
  }

  const overallWinRate =
    totalGames > 0 ? Math.round((totalWins / totalGames) * 1000) / 10 : 0;

  const recentMatches: ProfileRecentMatch[] = recentMatchesRes.rows.map((row) => {
    const color = row.color as "w" | "b";
    return {
      gameId: row.game_id as string,
      endedAt:
        row.ended_at instanceof Date
          ? row.ended_at.toISOString()
          : String(row.ended_at),
      color,
      outcome: row.outcome as "win" | "loss" | "draw",
      result: row.result as string,
      termination: row.termination as string,
      mode: row.mode as string,
      rated: Boolean(row.rated),
      timeControl: row.time_control as string,
      timeClass: row.time_class as ProfileTimeClass,
      opponentId: (row.opponent_id as string | null) ?? null,
      opponentBotId: (row.opponent_bot_id as string | null) ?? null,
      opponentName: row.opponent_name as string,
      opponentRating:
        row.opponent_rating !== null && row.opponent_rating !== undefined
          ? Number(row.opponent_rating)
          : null,
      ratingDelta: Number(row.rating_delta ?? 0),
      accuracy: row.user_accuracy !== null ? Number(row.user_accuracy) : null,
      brilliantMoves: countUserBrilliantMoves(row.move_evaluations, color),
      plyCount: Number(row.ply_count ?? 0),
    };
  });

  const tournamentRows = tournamentsRes.rows.map((row) => ({
    id: row.id as string,
    name: row.name as string,
    format: row.format as string,
    timeControl: row.time_control as string,
    timeClass: row.time_class as ProfileTimeClass,
    startsAt:
      row.starts_at instanceof Date
        ? row.starts_at.toISOString()
        : String(row.starts_at),
    status: row.status as string,
    prizePool: Number(row.prize_pool ?? 0),
  }));

  const playedTournaments = tournamentRows.filter(
    (t) => t.status === "completed" || t.status === "live"
  );
  const completedTournaments = tournamentRows.filter((t) => t.status === "completed");
  const latestCompleted =
    completedTournaments.length > 0
      ? completedTournaments[completedTournaments.length - 1]
      : null;
  const nextEnrolled = isSelf
    ? tournamentRows.find((t) => t.status === "live") ??
      tournamentRows.find((t) => t.status === "upcoming") ??
      null
    : null;

  // Compute best win streak across player_games
  let bestGameWinStreak = 0;
  let runningStreak = 0;
  for (const row of outcomesOrderRes.rows) {
    if (row.outcome === "win") {
      runningStreak += 1;
      if (runningStreak > bestGameWinStreak) {
        bestGameWinStreak = runningStreak;
      }
    } else {
      runningStreak = 0;
    }
  }
  const bestWinStreak = Math.max(
    bestGameWinStreak,
    leagueOverview.careerStats?.bestWinStreak ?? 0
  );

  let totalBrilliantMoves = 0;
  for (const row of analysisRowsRes.rows) {
    totalBrilliantMoves += countUserBrilliantMoves(
      row.move_evaluations,
      row.color as "w" | "b"
    );
  }

  const m = milestoneAggRes.rows[0] ?? {};
  const checkmateWins = Number(m.checkmate_wins ?? 0);
  const bulletWins = Number(m.bullet_wins ?? 0);
  const maxBeatenRating = Number(m.max_beaten_rating ?? 0);
  const bestAccuracy = Number(m.best_accuracy ?? 0);
  const analyzedGames = Number(m.analyzed_games ?? 0);
  const botsBeatenDistinct = Number(m.bots_beaten_distinct ?? 0);

  const currentTierOrder = leagueOverview.currentTier?.order ?? 0;
  const peakTierOrder = leagueOverview.calibration.peakTierId
    ? getLeagueTier(leagueOverview.calibration.peakTierId).order
    : 0;
  const highestLeagueOrder = Math.max(currentTierOrder, peakTierOrder);

  const achievementItems: ProfileAchievement[] = [
    {
      id: "sniper",
      title: "Sniper",
      subtitle: "90%+ Accuracy",
      description: "Achieve 90% or higher accuracy in an analyzed match.",
      accent: "cyan",
      featured: true,
      unlocked: bestAccuracy >= 90,
      progress: Math.min(90, Math.round(bestAccuracy)),
      target: 90,
    },
    {
      id: "speed_demon",
      title: "Speed Demon",
      subtitle: "Bullet Winner",
      description: "Win a completed Bullet chess match.",
      accent: "amber",
      featured: true,
      unlocked: bulletWins >= 1,
      progress: Math.min(1, bulletWins),
      target: 1,
    },
    {
      id: "gm_scalp",
      title: "GM Scalp",
      subtitle: "Beat 1800+",
      description: "Defeat an opponent or chess bot rated 1,800 or higher.",
      accent: "emerald",
      featured: true,
      unlocked: maxBeatenRating >= 1800,
      progress: Math.min(1800, maxBeatenRating),
      target: 1800,
    },
    {
      id: "crusher",
      title: "Crusher",
      subtitle: "5 Win Streak",
      description: "Record a winning streak of 5 consecutive matches.",
      accent: "cyan",
      featured: true,
      unlocked: bestWinStreak >= 5,
      progress: Math.min(5, bestWinStreak),
      target: 5,
    },
    {
      id: "champion",
      title: "Champion",
      subtitle: "Gold+ Tier",
      description: "Reach Gold League or higher in competitive league play.",
      accent: "amber",
      featured: true,
      unlocked: highestLeagueOrder >= 3,
      progress: Math.min(3, highestLeagueOrder),
      target: 3,
    },
    {
      id: "centurion",
      title: "Centurion",
      subtitle: "1000+ Games",
      description: "Complete 1,000 games across all time controls.",
      accent: "emerald",
      featured: true,
      unlocked: totalGames >= 1000,
      progress: Math.min(1000, totalGames),
      target: 1000,
    },
    {
      id: "first_victory",
      title: "First Victory",
      subtitle: "Win 1 Match",
      description: "Secure your first win on ChessCoin.",
      accent: "emerald",
      featured: false,
      unlocked: totalWins >= 1,
      progress: Math.min(1, totalWins),
      target: 1,
    },
    {
      id: "brilliant_mind",
      title: "Brilliant Mind",
      subtitle: "Play !! Move",
      description: "Deliver a Brilliant (!!) move verified by Stockfish review.",
      accent: "cyan",
      featured: false,
      unlocked: totalBrilliantMoves >= 1,
      progress: Math.min(1, totalBrilliantMoves),
      target: 1,
    },
    {
      id: "checkmate_artist",
      title: "Checkmate Artist",
      subtitle: "Win by Mate",
      description: "Deliver checkmate to close out a match.",
      accent: "amber",
      featured: false,
      unlocked: checkmateWins >= 1,
      progress: Math.min(1, checkmateWins),
      target: 1,
    },
    {
      id: "bot_slayer",
      title: "Bot Slayer",
      subtitle: "Beat 3 Bots",
      description: "Defeat 3 different ChessCoin AI bots.",
      accent: "cyan",
      featured: false,
      unlocked: botsBeatenDistinct >= 3,
      progress: Math.min(3, botsBeatenDistinct),
      target: 3,
    },
    {
      id: "bullet_spark",
      title: "Bullet Spark",
      subtitle: "1400+ Bullet",
      description: "Reach a peak Bullet rating of 1,400 ELO.",
      accent: "cyan",
      featured: false,
      unlocked: timeControls.bullet.peakRating >= 1400,
      progress: Math.min(1400, timeControls.bullet.peakRating),
      target: 1400,
    },
    {
      id: "blitz_ace",
      title: "Blitz Ace",
      subtitle: "1400+ Blitz",
      description: "Reach a peak Blitz rating of 1,400 ELO.",
      accent: "amber",
      featured: false,
      unlocked: timeControls.blitz.peakRating >= 1400,
      progress: Math.min(1400, timeControls.blitz.peakRating),
      target: 1400,
    },
    {
      id: "rapid_master",
      title: "Rapid Master",
      subtitle: "1400+ Rapid",
      description: "Reach a peak Rapid rating of 1,400 ELO.",
      accent: "emerald",
      featured: false,
      unlocked: timeControls.rapid.peakRating >= 1400,
      progress: Math.min(1400, timeControls.rapid.peakRating),
      target: 1400,
    },
    {
      id: "classical_sage",
      title: "Classical Sage",
      subtitle: "1400+ Classical",
      description: "Reach a peak Classical rating of 1,400 ELO.",
      accent: "amber",
      featured: false,
      unlocked: timeControls.classical.peakRating >= 1400,
      progress: Math.min(1400, timeControls.classical.peakRating),
      target: 1400,
    },
    {
      id: "arena_entrant",
      title: "Arena Entrant",
      subtitle: "Join Tourney",
      description: "Register for a ChessCoin tournament.",
      accent: "amber",
      featured: false,
      unlocked: tournamentRows.length >= 1,
      progress: Math.min(1, tournamentRows.length),
      target: 1,
    },
    {
      id: "league_contender",
      title: "League Contender",
      subtitle: "Calibrate LR",
      description: "Complete your 5-game League calibration series.",
      accent: "cyan",
      featured: false,
      unlocked: leagueOverview.calibration.calibrated,
      progress: Math.min(
        leagueOverview.calibration.placementGamesRequired,
        leagueOverview.calibration.placementGamesPlayed
      ),
      target: leagueOverview.calibration.placementGamesRequired,
    },
    {
      id: "deep_analyst",
      title: "Deep Analyst",
      subtitle: "Analyze 5 Games",
      description: "Complete Stockfish post-game review on 5 matches.",
      accent: "cyan",
      featured: false,
      unlocked: analyzedGames >= 5,
      progress: Math.min(5, analyzedGames),
      target: 5,
    },
    {
      id: "veteran",
      title: "Veteran",
      subtitle: "50+ Games",
      description: "Play 50 completed games on ChessCoin.",
      accent: "emerald",
      featured: false,
      unlocked: totalGames >= 50,
      progress: Math.min(50, totalGames),
      target: 50,
    },
  ];

  const unlockedCount = achievementItems.filter((item) => item.unlocked).length;
  const totalCount = achievementItems.length;
  const achievementPct =
    totalCount > 0 ? Math.round((unlockedCount / totalCount) * 100) : 0;

  const rankRow = rankRes.rows[0] ?? {};

  return {
    isSelf,
    identity: {
      id: userRow.id,
      displayName: userRow.display_name,
      handle: userRow.handle,
      ...(isSelf ? { email: userRow.email } : {}),
      avatarPiece: userRow.avatar_piece,
      joinedAt:
        userRow.created_at instanceof Date
          ? userRow.created_at.toISOString()
          : String(userRow.created_at),
      globalRank: Number(rankRow.global_rank ?? 1),
      totalPlayers: Math.max(1, Number(rankRow.total_players ?? 1)),
    },
    summary: {
      totalGames,
      wins: totalWins,
      losses: totalLosses,
      draws: totalDraws,
      winRate: overallWinRate,
      allTimePeak,
    },
    timeControls,
    recentMatches,
    league: {
      calibrated: leagueOverview.calibration.calibrated,
      placementGamesPlayed: leagueOverview.calibration.placementGamesPlayed,
      placementGamesRequired: leagueOverview.calibration.placementGamesRequired,
      leagueRating: leagueOverview.calibration.leagueRating,
      seasonLabel: leagueOverview.season.label,
      seasonEndsAt: leagueOverview.season.endsAt,
      tierId: leagueOverview.currentTier?.id ?? null,
      leagueName:
        leagueOverview.summary?.leagueName ??
        leagueOverview.currentTier?.name ??
        null,
      cohortName: leagueOverview.summary?.cohortName ?? null,
      rank: leagueOverview.summary?.rank ?? null,
      totalPlayers: leagueOverview.summary?.totalPlayers ?? null,
      lp: leagueOverview.summary?.lp ?? null,
      promotionCutoffRank: leagueOverview.summary?.promotionCutoffRank ?? null,
      promotionCutoffLp: leagueOverview.summary?.promotionCutoffLp ?? null,
      relegationCutoffLp: leagueOverview.summary?.relegationCutoffLp ?? null,
      needsWeeklyMatchForCohort: leagueOverview.needsWeeklyMatchForCohort,
    },
    tournaments: {
      played: playedTournaments.length,
      wins: 0,
      podiums: 0,
      trophies: 0,
      totalPrizeEarnings: 0,
      latestCompleted,
      nextEnrolled,
    },
    achievements: {
      unlockedCount,
      totalCount,
      percentage: achievementPct,
      items: achievementItems,
    },
  };
}

export async function getFullPlayerProfileByUserId(
  userId: string
): Promise<FullPlayerProfileResponse> {
  const userRes = await query(
    `SELECT id, display_name, handle, email, avatar_piece, created_at
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [userId]
  );

  if (userRes.rows.length === 0) {
    throw new ArchiveServiceError("Player account not found", 404);
  }

  return buildFullProfileForUserRow(userRes.rows[0], true);
}

export async function getFullPlayerProfileByHandle(
  rawHandle: string,
  viewerUserId?: string
): Promise<FullPlayerProfileResponse> {
  const handle = rawHandle.replace(/^@/, "").trim();
  if (!handle) {
    throw new ArchiveServiceError("Player handle is required", 400);
  }

  const userRes = await query(
    `SELECT id, display_name, handle, email, avatar_piece, created_at
     FROM users
     WHERE LOWER(handle) = LOWER($1)
     LIMIT 1`,
    [handle]
  );

  if (userRes.rows.length === 0) {
    throw new ArchiveServiceError(`Player "${handle}" not found`, 404);
  }

  const row = userRes.rows[0];
  const isSelf = Boolean(viewerUserId && viewerUserId === row.id);
  return buildFullProfileForUserRow(row, isSelf);
}

export async function updateMyProfile(
  userId: string,
  input: UpdateProfileInput
) {
  const existingHandleRes = await query(
    `SELECT id
     FROM users
     WHERE LOWER(handle) = LOWER($1) AND id <> $2
     LIMIT 1`,
    [input.handle, userId]
  );

  if (existingHandleRes.rows.length > 0) {
    throw new ArchiveServiceError("Player handle is already taken", 409);
  }

  const updatedRes = await query(
    `UPDATE users
     SET display_name = $1,
         handle = $2,
         avatar_piece = $3,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $4
     RETURNING id, display_name, handle, email, avatar_piece, created_at`,
    [input.displayName, input.handle, input.avatarPiece, userId]
  );

  if (updatedRes.rows.length === 0) {
    throw new ArchiveServiceError("User account not found", 404);
  }

  const updated = updatedRes.rows[0] as {
    id: string;
    display_name: string;
    handle: string;
    email: string;
    avatar_piece: string;
    created_at: Date | string;
  };

  const token = signAuthToken({
    userId: updated.id,
    handle: updated.handle,
    email: updated.email,
    role: "player",
  });

  return {
    token,
    user: {
      id: updated.id,
      displayName: updated.display_name,
      handle: updated.handle,
      email: updated.email,
      avatarPiece: updated.avatar_piece,
      role: "player" as const,
      createdAt:
        updated.created_at instanceof Date
          ? updated.created_at.toISOString()
          : String(updated.created_at),
    },
  };
}
