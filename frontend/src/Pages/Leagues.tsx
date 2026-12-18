import React, { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Menu, X } from "lucide-react";
import Sidebar from "@/components/Sidebar/Sidebar";
import { DivisionSpectrumCard } from "@/components/leagues/DivisionSpectrumCard";
import { LeagueHeroCard } from "@/components/leagues/LeagueHeroCard";
import { LeagueKpiGrid } from "@/components/leagues/LeagueKpiGrid";
import { LeagueStandingsTable } from "@/components/leagues/LeagueStandingsTable";
import {
  buildGoldLeagueStandings,
  GOLD_LEAGUE_SUMMARY,
} from "@/data/goldLeagueData";
import { useCurrentPlayer } from "@/hooks/useAuth";

export const LeaguesPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const { player } = useCurrentPlayer(location.state);
  const { displayName, avatarUrl, user } = player;

  const standings = useMemo(
    () => buildGoldLeagueStandings(displayName),
    [displayName]
  );

  const handleSidebarItemClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "leagues") return;
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  const handlePlayLeagueMatch = () => {
    navigate("/play?mode=blitz&tc=180%2B2", {
      state: {
        ...(location.state && typeof location.state === "object" ? location.state : {}),
        leagueMatch: true,
        leagueName: GOLD_LEAGUE_SUMMARY.leagueName,
      },
    });
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#07090e] font-sans text-white selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Desktop Sidebar */}
      <div className="hidden shrink-0 md:flex">
        <Sidebar
          activeItem="leagues"
          onItemClick={handleSidebarItemClick}
          user={user}
        />
      </div>

      {/* Mobile Drawer Backdrop */}
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm md:hidden animate-in fade-in duration-200"
        />
      )}

      {/* Mobile Drawer */}
      <div
        className={`fixed inset-y-0 left-0 z-50 transform transition-transform duration-300 ease-in-out md:hidden ${
          mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="relative h-full">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Close Sidebar"
            className="absolute top-4 right-3 z-50 cursor-pointer rounded-lg bg-zinc-800/80 p-1.5 text-zinc-400 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
          <Sidebar
            activeItem="leagues"
            onItemClick={(id) => {
              handleSidebarItemClick(id);
              setMobileSidebarOpen(false);
            }}
            user={user}
          />
        </div>
      </div>

      {/* Main Content */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-y-auto">
        {/* Atmospheric top glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-cyan-950/20 via-amber-950/5 to-transparent"
        />

        {/* Mobile Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-800/80 bg-[#080b11] px-4 py-3 md:hidden">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open Sidebar"
            className="cursor-pointer rounded-xl border border-zinc-800 bg-[#121622] p-2 text-zinc-300 hover:text-white"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-base font-bold tracking-wider text-white">
            CHESS<span className="text-cyan-400">COIN</span>
          </span>
          <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-[#00bcd4] text-xs font-bold text-zinc-950">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                className="h-full w-full object-cover"
              />
            ) : (
              displayName.charAt(0).toUpperCase()
            )}
          </div>
        </header>

        <main className="relative z-10 w-full space-y-5 p-4 sm:p-5 lg:px-6 lg:py-6">
          {/* Hero Banner */}
          <LeagueHeroCard
            leagueName={GOLD_LEAGUE_SUMMARY.leagueName}
            onPlayMatch={handlePlayLeagueMatch}
          />

          {/* Three KPI Cards */}
          <LeagueKpiGrid summary={GOLD_LEAGUE_SUMMARY} />

          {/* Division Cutoff Dynamic Spectrum */}
          <DivisionSpectrumCard summary={GOLD_LEAGUE_SUMMARY} />

          {/* League Standings Table + Pagination */}
          <LeagueStandingsTable
            players={standings}
            cohortName={GOLD_LEAGUE_SUMMARY.cohortName}
            currentUserAvatarUrl={avatarUrl}
          />
        </main>
      </div>
    </div>
  );
};

export default LeaguesPage;
