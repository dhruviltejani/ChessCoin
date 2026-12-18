export type RankTrend = "up" | "down" | "same";

export type StandingStatus = "Promote" | "Promoting" | "Safe (Gold)" | "Relegation";

export interface LeaguePlayerRow {
  rank: number;
  trend: RankTrend;
  initials: string;
  name: string;
  titleBadge?: "NM" | "CM" | "FM";
  subtitle?: string;
  rating: number;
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
  leagueName: string;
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
  competitiveElo: number;
}

export interface LeagueDivisionTier {
  id: string;
  name: string;
  lpRange: string;
  eloBracket: string;
  cohortSize: number;
  promotionRule: string;
  relegationRule: string;
  accentColor: "zinc" | "slate" | "amber" | "cyan" | "violet";
  isCurrent?: boolean;
}

export const GOLD_LEAGUE_SUMMARY: GoldLeagueSummary = {
  leagueName: "Gold League",
  seasonLabel: "Season 3",
  cohortName: "Cohort A",
  totalPlayers: 100,
  rank: 18,
  topPercentile: 18,
  promotionCutoffRank: 25,
  relegationCutoffRank: 75,
  promotionCutoffLp: 790,
  relegationCutoffLp: 500,
  lp: 842,
  lpToday: 42,
  weeklyMatches: 20,
  wins: 14,
  losses: 4,
  draws: 2,
  winStreak: 3,
  competitiveElo: 1584,
};

export const LEAGUE_DIVISIONS: LeagueDivisionTier[] = [
  {
    id: "bronze",
    name: "Bronze League",
    lpRange: "0 – 399 LP",
    eloBracket: "800 – 1,199 ELO",
    cohortSize: 100,
    promotionRule: "Top 30 promote to Silver",
    relegationRule: "Entry floor (No relegation)",
    accentColor: "zinc",
  },
  {
    id: "silver",
    name: "Silver League",
    lpRange: "400 – 699 LP",
    eloBracket: "1,200 – 1,399 ELO",
    cohortSize: 100,
    promotionRule: "Top 25 promote to Gold",
    relegationRule: "Bottom 20 relegate to Bronze",
    accentColor: "slate",
  },
  {
    id: "gold",
    name: "Gold League",
    lpRange: "500 – 1,120+ LP",
    eloBracket: "1,350 – 1,750 ELO",
    cohortSize: 100,
    promotionRule: "Top 25 (> 790 LP) promote to Diamond",
    relegationRule: "Bottom 25 (< 500 LP) relegate to Silver",
    accentColor: "amber",
    isCurrent: true,
  },
  {
    id: "diamond",
    name: "Diamond League",
    lpRange: "900 – 1,599 LP",
    eloBracket: "1,750 – 2,099 ELO",
    cohortSize: 100,
    promotionRule: "Top 15 promote to Master",
    relegationRule: "Bottom 25 relegate to Gold",
    accentColor: "cyan",
  },
  {
    id: "master",
    name: "Master League",
    lpRange: "1,500+ LP",
    eloBracket: "2,100+ ELO",
    cohortSize: 50,
    promotionRule: "Top 3 earn Season ChessCoin Crown",
    relegationRule: "Bottom 15 relegate to Diamond",
    accentColor: "violet",
  },
];

const ANCHOR_ROWS: Record<number, LeaguePlayerRow> = {
  1: {
    rank: 1,
    trend: "up",
    initials: "KK",
    name: "KnightKing",
    titleBadge: "NM",
    rating: 1724,
    wins: 18,
    losses: 2,
    draws: 0,
    lp: 1120,
    dailyDelta: 38,
    status: "Promote",
  },
  2: {
    rank: 2,
    trend: "up",
    initials: "VF",
    name: "Vishy_Fan99",
    titleBadge: "CM",
    rating: 1688,
    wins: 17,
    losses: 3,
    draws: 1,
    lp: 1040,
    dailyDelta: 24,
    status: "Promote",
    avatarTone: "cyan",
  },
  3: {
    rank: 3,
    trend: "same",
    initials: "SM",
    name: "SicilianMaster",
    rating: 1612,
    wins: 15,
    losses: 4,
    draws: 1,
    lp: 980,
    dailyDelta: 18,
    status: "Promote",
  },
  4: {
    rank: 4,
    trend: "down",
    initials: "QG",
    name: "QueenGambitPro",
    rating: 1598,
    wins: 16,
    losses: 5,
    draws: 1,
    lp: 965,
    dailyDelta: 12,
    status: "Promote",
  },
  17: {
    rank: 17,
    trend: "up",
    initials: "PS",
    name: "PawnStormer",
    subtitle: "Active 30m ago",
    rating: 1540,
    wins: 14,
    losses: 6,
    draws: 0,
    lp: 855,
    dailyDelta: 22,
    status: "Promote",
  },
  18: {
    rank: 18,
    trend: "up",
    initials: "D",
    name: "Dhruvil",
    subtitle: "Active Now • 3-Win Streak",
    rating: 1584,
    wins: 14,
    losses: 4,
    draws: 2,
    lp: 842,
    dailyDelta: 42,
    dailyDeltaSuffix: "today",
    status: "Promoting",
    isYou: true,
    avatarTone: "cyan",
  },
  19: {
    rank: 19,
    trend: "down",
    initials: "EG",
    name: "EndgameGod",
    rating: 1515,
    wins: 13,
    losses: 5,
    draws: 2,
    lp: 830,
    dailyDelta: 14,
    status: "Promote",
  },
  26: {
    rank: 26,
    trend: "same",
    initials: "RT",
    name: "RookTactician",
    rating: 1480,
    wins: 12,
    losses: 7,
    draws: 1,
    lp: 784,
    dailyDelta: -6,
    status: "Safe (Gold)",
  },
  27: {
    rank: 27,
    trend: "up",
    initials: "CK",
    name: "CheckmateKing",
    rating: 1495,
    wins: 11,
    losses: 8,
    draws: 1,
    lp: 775,
    dailyDelta: 10,
    status: "Safe (Gold)",
  },
  76: {
    rank: 76,
    trend: "down",
    initials: "BB",
    name: "BishopBlunder",
    rating: 1390,
    wins: 6,
    losses: 12,
    draws: 2,
    lp: 490,
    dailyDelta: -15,
    status: "Relegation",
    avatarTone: "relegation",
  },
  77: {
    rank: 77,
    trend: "down",
    initials: "BK",
    name: "BlitzKnight",
    rating: 1345,
    wins: 5,
    losses: 14,
    draws: 1,
    lp: 480,
    dailyDelta: -20,
    status: "Relegation",
    avatarTone: "relegation",
  },
};

const GENERATED_HANDLES: string[] = [
  "CaroKannClub",
  "RuyLopezAce",
  "ForkFinder",
  "PinMatrix",
  "DiscoveredMate",
  "TempoHunter",
  "OutpostControl",
  "OpenFileRook",
  "DarkSquareFox",
  "LucenaBridge",
  "PhilidorWall",
  "FianchettoRex",
  "BenoniBlade",
  "GrunfeldGrid",
  "NimzoKnight",
  "FrenchCounter",
  "CatalanCraft",
  "BerlinDefense",
  "ZugzwangZero",
  "TacticalPulse",
  "CenterStorm",
  "MinorExchange",
  "PassedPawn99",
  "IsolatedQueen",
  "DoubleBishop",
  "KingSafetyFirst",
  "CastledEarly",
  "BackRankAlert",
  "SmotheredMate",
  "SkewerStrike",
  "BatteryAttack",
  "SeventhRank",
  "AlekhineGun",
  "MiddlegameIQ",
  "OpeningTheory",
  "EndgameStudy",
  "RapidReflex",
  "BlitzWizard",
  "BulletSpark",
  "ClassicGrinder",
  "TripledPawns",
  "WeakSquare",
  "Prophylaxis9",
  "SpaceAdvantage",
  "PawnBreakX",
  "Sacrifice4Win",
  "ExchangeUp",
  "OppositeBishops",
  "RookLift77",
  "QueenTrade",
  "KnightOutpost",
  "SquareRule",
  "OppositionKing",
  "PerpetualSave",
  "CounterplayPro",
  "FlankAdvance",
  "GiuocoPiano",
  "ScotchGambit",
  "ViennaSharp",
  "LondonSystem",
  "SlavSolid",
  "RetiFlex",
  "EnglishLine",
  "DutchStonewall",
  "KingsIndian",
  "PircDefense",
  "ModernSetup",
  "ScandiPop",
  "PetroffMirror",
  "EvansGambit",
  "BirdOpening",
  "NimzoLarsen",
  "Trompowsky",
  "TorreAttack",
  "ColleZukertort",
  "Stonewall99",
  "BenkoGambit",
  "BudapestTrap",
  "AlbinCounter",
  "ChigorinLine",
  "TarraschClub",
  "BogoIndian",
  "OldIndian",
  "CzechBenoni",
  "ClosedSicilian",
  "NajdorfEdge",
  "DragonBreath",
  "Sveshnikov",
  "KanSicilian",
  "TaimanovSpin",
  "RichterRauzer",
  "MorraGambit",
  "AlapinClean",
];

function computeInitials(name: string): string {
  const parts = name
    .replace(/[^a-zA-Z0-9\s_]/g, " ")
    .split(/[\s_]+/)
    .filter(Boolean);

  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }

  const capitals = name.match(/[A-Z]/g);
  if (capitals && capitals.length >= 2) {
    return `${capitals[0]}${capitals[1]}`.toUpperCase();
  }

  return name.slice(0, 2).toUpperCase();
}

function interpolateLp(rank: number): number {
  if (rank >= 5 && rank <= 16) {
    // Smoothly descend from 952 down to 864
    return Math.round(952 - ((rank - 5) / 11) * 88);
  }
  if (rank >= 20 && rank <= 25) {
    // Smoothly descend from 824 down to 794 (above 790 cutoff)
    return Math.round(824 - ((rank - 20) / 5) * 30);
  }
  if (rank >= 28 && rank <= 75) {
    // Smoothly descend from 766 down to 504 (above 500 cutoff)
    return Math.round(766 - ((rank - 28) / 47) * 262);
  }
  // Ranks 78 through 100 descend from 472 down to 318
  return Math.round(472 - ((rank - 78) / 22) * 154);
}

function buildGeneratedRow(rank: number, handleIndex: number): LeaguePlayerRow {
  const name = GENERATED_HANDLES[handleIndex % GENERATED_HANDLES.length];
  const lp = interpolateLp(rank);
  const status: StandingStatus =
    rank <= 25 ? "Promote" : rank <= 75 ? "Safe (Gold)" : "Relegation";
  const trends: RankTrend[] = ["up", "same", "down"];
  const trend = trends[(rank * 7 + 3) % 3];

  const totalMatches = 18 + (rank % 5);
  const wins =
    rank <= 25
      ? Math.max(11, 16 - Math.floor((rank - 1) / 4))
      : rank <= 75
        ? Math.max(7, 12 - Math.floor((rank - 26) / 9))
        : Math.max(3, 6 - Math.floor((rank - 76) / 7));
  const draws = rank % 3;
  const losses = Math.max(1, totalMatches - wins - draws);

  const rating =
    rank <= 25
      ? 1585 - (rank - 5) * 3
      : rank <= 75
        ? 1488 - Math.floor((rank - 28) * 1.9)
        : 1378 - (rank - 78) * 5;

  const deltaMagnitude = 4 + ((rank * 5) % 19);
  const dailyDelta =
    status === "Promote"
      ? deltaMagnitude
      : status === "Relegation"
        ? -deltaMagnitude
        : rank % 3 === 0
          ? -Math.min(12, deltaMagnitude)
          : deltaMagnitude;

  return {
    rank,
    trend,
    initials: computeInitials(name),
    name,
    rating,
    wins,
    losses,
    draws,
    lp,
    dailyDelta,
    status,
    avatarTone: status === "Relegation" ? "relegation" : "default",
  };
}

/**
 * Build the complete 100-player Cohort A standings list for Gold League Season 3,
 * substituting the active signed-in player's display name for rank #18 when available.
 */
export function buildGoldLeagueStandings(currentPlayerName?: string): LeaguePlayerRow[] {
  const cleanName =
    currentPlayerName && currentPlayerName.trim() && currentPlayerName.trim() !== "Player"
      ? currentPlayerName.trim()
      : "Dhruvil";
  const youInitials = cleanName.slice(0, 1).toUpperCase() || "D";

  const rows: LeaguePlayerRow[] = [];
  let handleCursor = 0;

  for (let rank = 1; rank <= 100; rank += 1) {
    const anchor = ANCHOR_ROWS[rank];
    if (anchor) {
      if (anchor.isYou) {
        rows.push({
          ...anchor,
          name: cleanName,
          initials: youInitials,
        });
      } else {
        rows.push(anchor);
      }
    } else {
      rows.push(buildGeneratedRow(rank, handleCursor));
      handleCursor += 1;
    }
  }

  return rows;
}
