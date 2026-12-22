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
  cohortSize: number;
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
    lpRange: "Apex Cohort",
    lrBracket: "1,700+ LR",
    cohortSize: 50,
    promotionRule: "Top 3 earn Season ChessCoin Crown",
    relegationRule: "Bottom 10 relegate to Master",
    accentColor: "emerald",
    allowInitialSeed: false,
  },
  {
    id: "master",
    order: 5,
    name: "Master League",
    shortName: "Master",
    badgeLabel: "MASTER",
    lpRange: "Weekly Cohort",
    lrBracket: "1,450 – 1,699 LR",
    cohortSize: 50,
    promotionRule: "Top 10 promote to Grandmaster (1,650+ LR)",
    relegationRule: "Bottom 15 relegate to Diamond",
    accentColor: "violet",
    allowInitialSeed: false,
  },
  {
    id: "diamond",
    order: 4,
    name: "Diamond League",
    shortName: "Diamond",
    badgeLabel: "DIAMOND",
    lpRange: "Weekly Cohort",
    lrBracket: "1,250 – 1,449 LR",
    cohortSize: 100,
    promotionRule: "Top 15 promote to Master (1,400+ LR)",
    relegationRule: "Bottom 25 relegate to Gold",
    accentColor: "cyan",
    allowInitialSeed: true,
  },
  {
    id: "gold",
    order: 3,
    name: "Gold League",
    shortName: "Gold",
    badgeLabel: "GOLD",
    lpRange: "Weekly Cohort",
    lrBracket: "1,100 – 1,249 LR",
    cohortSize: 100,
    promotionRule: "Top 25 promote to Diamond",
    relegationRule: "Bottom 25 relegate to Silver",
    accentColor: "gold",
    allowInitialSeed: true,
  },
  {
    id: "silver",
    order: 2,
    name: "Silver League",
    shortName: "Silver",
    badgeLabel: "SILVER",
    lpRange: "Weekly Cohort",
    lrBracket: "950 – 1,099 LR",
    cohortSize: 100,
    promotionRule: "Top 25 promote to Gold",
    relegationRule: "Bottom 20 relegate to Bronze",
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
    cohortSize: 100,
    promotionRule: "Top 30 promote to Silver",
    relegationRule: "Entry floor (No relegation)",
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
      lpRange: d.id === "grandmaster" ? "Apex Cohort" : d.id === "bronze" ? "Entry Tier" : "Weekly Cohort",
      lrBracket: d.lrBracketLabel,
      cohortSize: d.cohortSize,
      promotionRule: d.promotionRule,
      relegationRule: d.relegationRule,
      accentColor: d.accentColor,
      allowInitialSeed: d.allowInitialSeed,
      activePlayers: d.activePlayers,
      isCurrent: d.isCurrent,
    }));
}
