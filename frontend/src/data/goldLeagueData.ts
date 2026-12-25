import type {
  LeagueAccentColor,
  LeagueDivisionDto,
  LeagueStandingStatus,
  LeagueTierId,
} from "@/lib/leaguesApi";

export type RankTrend = "up" | "down" | "same";

export type StandingStatus = LeagueStandingStatus | "Safe (Gold)";

export interface LeaguePlayerRow {
  rank: number;
  trend: RankTrend;
  userId?: string;
  initials: string;
  name: string;
  handle?: string;
  titleBadge?: "NM" | "CM" | "FM";
  subtitle?: string;
  leagueRating: number;
  wins: number;
  losses: number;
  draws: number;
  lp: number;
  dailyDelta: number;
  dailyDeltaSuffix?: string;
  status: StandingStatus;
  isYou?: boolean;
  avatarTone?: "default" | "cyan" | "relegation";
}

export interface GoldLeagueSummary {
  tierId?: LeagueTierId;
  leagueName: string;
  badgeLabel?: string;
  seasonLabel: string;
  cohortName: string;
  totalPlayers: number;
  rank: number;
  topPercentile: number;
  promotionCutoffRank: number;
  relegationCutoffRank: number;
  promotionCutoffLp: number;
  relegationCutoffLp: number;
  lp: number;
  lpToday: number;
  weeklyMatches: number;
  wins: number;
  losses: number;
  draws: number;
  winStreak: number;
  leagueRating: number;
  nextTierName?: string | null;
  previousTierName?: string | null;
}

export interface LeagueDivisionTier {
  id: LeagueTierId;
  order: number;
  name: string;
  shortName: string;
  badgeLabel: string;
  lpRange: string;
  lrBracket: string;
  minSeedLr?: number;
  maxSeedLr?: number | null;
  cohortSize: number;
  promotionSlots: number;
  promotionRule: string;
  relegationRule: string;
  accentColor: LeagueAccentColor;
  allowInitialSeed: boolean;
  activePlayers?: number;
  isCurrent?: boolean;
}

export const LEAGUE_DIVISIONS: LeagueDivisionTier[] = [
  {
    id: "grandmaster",
    order: 6,
    name: "Grandmaster League",
    shortName: "Grandmaster",
    badgeLabel: "GM APEX",
    lpRange: "Apex Leaderboard",
    lrBracket: "1,700+ LR",
    minSeedLr: 1700,
    maxSeedLr: null,
    cohortSize: 50,
    promotionSlots: 0,
    promotionRule: "Top 3 earn Season ChessCoin Crown",
    relegationRule: "Bottom 10 demote to Master",
    accentColor: "emerald",
    allowInitialSeed: false,
  },
  {
    id: "master",
    order: 5,
    name: "Master League",
    shortName: "Master",
    badgeLabel: "MASTER",
    lpRange: "Weekly Leaderboard",
    lrBracket: "1,450 – 1,699 LR",
    minSeedLr: 1450,
    maxSeedLr: 1699,
    cohortSize: 50,
    promotionSlots: 10,
    promotionRule: "Top 10 promote to Grandmaster (1,650+ LR)",
    relegationRule: "Bottom 15 demote to Diamond",
    accentColor: "violet",
    allowInitialSeed: false,
  },
  {
    id: "diamond",
    order: 4,
    name: "Diamond League",
    shortName: "Diamond",
    badgeLabel: "DIAMOND",
    lpRange: "Weekly Leaderboard",
    lrBracket: "1,250 – 1,449 LR",
    minSeedLr: 1250,
    maxSeedLr: 1449,
    cohortSize: 100,
    promotionSlots: 15,
    promotionRule: "Top 15 promote to Master (1,400+ LR)",
    relegationRule: "Bottom 25 demote to Gold",
    accentColor: "cyan",
    allowInitialSeed: true,
  },
  {
    id: "gold",
    order: 3,
    name: "Gold League",
    shortName: "Gold",
    badgeLabel: "GOLD",
    lpRange: "Weekly Leaderboard",
    lrBracket: "1,100 – 1,249 LR",
    minSeedLr: 1100,
    maxSeedLr: 1249,
    cohortSize: 100,
    promotionSlots: 25,
    promotionRule: "Top 25 promote to Diamond",
    relegationRule: "Bottom 25 demote to Silver",
    accentColor: "gold",
    allowInitialSeed: true,
  },
  {
    id: "silver",
    order: 2,
    name: "Silver League",
    shortName: "Silver",
    badgeLabel: "SILVER",
    lpRange: "Weekly Leaderboard",
    lrBracket: "950 – 1,099 LR",
    minSeedLr: 950,
    maxSeedLr: 1099,
    cohortSize: 100,
    promotionSlots: 25,
    promotionRule: "Top 25 promote to Gold",
    relegationRule: "Bottom 20 demote to Bronze",
    accentColor: "slate",
    allowInitialSeed: true,
  },
  {
    id: "bronze",
    order: 1,
    name: "Bronze League",
    shortName: "Bronze",
    badgeLabel: "BRONZE",
    lpRange: "Entry Tier",
    lrBracket: "Below 950 LR",
    minSeedLr: 0,
    maxSeedLr: 949,
    cohortSize: 100,
    promotionSlots: 30,
    promotionRule: "Top 30 promote to Silver",
    relegationRule: "Entry floor (No demotion)",
    accentColor: "amber",
    allowInitialSeed: true,
  },
];

export function mapApiDivisionsToUi(
  apiDivisions?: LeagueDivisionDto[]
): LeagueDivisionTier[] {
  if (!apiDivisions || apiDivisions.length === 0) {
    return LEAGUE_DIVISIONS;
  }

  return [...apiDivisions]
    .sort((a, b) => b.order - a.order)
    .map((d) => ({
      id: d.id,
      order: d.order,
      name: d.name,
      shortName: d.shortName,
      badgeLabel: d.badgeLabel,
      lpRange: d.id === "grandmaster" ? "Apex Leaderboard" : d.id === "bronze" ? "Entry Tier" : "Weekly Leaderboard",
      lrBracket: d.lrBracketLabel,
      minSeedLr: d.minSeedLr,
      maxSeedLr: d.maxSeedLr,
      cohortSize: d.cohortSize,
      promotionSlots: d.promotionSlots,
      promotionRule: d.promotionRule,
      relegationRule: d.relegationRule,
      accentColor: d.accentColor,
      allowInitialSeed: d.allowInitialSeed,
      activePlayers: d.activePlayers,
      isCurrent: d.isCurrent,
    }));
}
