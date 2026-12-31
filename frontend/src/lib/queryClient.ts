import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

export const queryKeys = {
  dashboardStats: (userId: string) => ["dashboardStats", userId] as const,
  gameHistory: (
    userId: string,
    filters: { month?: string; timeClass?: string; limit?: number }
  ) => ["gameHistory", userId, filters] as const,
  tournaments: (viewerKey: string) => ["tournaments", viewerKey] as const,
  adminTournaments: () => ["adminTournaments"] as const,
  globalRefundRule: () => ["globalRefundRule"] as const,
  tournamentRefundPreview: (tournamentId: string) =>
    ["tournamentRefundPreview", tournamentId] as const,
  myRatings: (userId: string) => ["myRatings", userId] as const,
  myLeague: (userId: string) => ["myLeague", userId] as const,
  leagueDivisions: () => ["leagueDivisions"] as const,
  leagueTierStandings: (tierId: string) => ["leagueTierStandings", tierId] as const,
  activePvpGame: (userId: string) => ["activePvpGame", userId] as const,
  livePvpGame: (gameId: string) => ["livePvpGame", gameId] as const,
  gameDetail: (gameId: string) => ["gameDetail", gameId] as const,
  explorerPosition: (fen: string) => ["explorerPosition", fen] as const,
  myProfile: (userId: string) => ["myProfile", userId] as const,
  publicProfile: (handle: string) => ["publicProfile", handle.toLowerCase()] as const,
  inbox: (userId: string, category: string) => ["inbox", userId, category] as const,
  friendsOverview: (userId: string) => ["friendsOverview", userId] as const,
  friendsSearch: (userId: string, query: string) =>
    ["friendsSearch", userId, query.trim().toLowerCase()] as const,
  conversations: (userId: string, filter: string) =>
    ["conversations", userId, filter] as const,
  conversationMessages: (userId: string, conversationId: string) =>
    ["conversationMessages", userId, conversationId] as const,
  playerArchives: (handle: string) => ["playerArchives", handle] as const,
  playerMonthlyArchive: (handle: string, year: string, month: string) =>
    ["playerMonthlyArchive", handle, year, month] as const,
};
