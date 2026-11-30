import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Bot,
  Cpu,
  Menu,
  Sparkles,
  Swords,
  Target,
  X,
} from "lucide-react";
import Sidebar from "../components/Sidebar/Sidebar";
import BotAvatar from "../components/chess/BotAvatar";
import ColorSelector, { type ColorChoice } from "../components/chess/ColorSelector";
import { CHESS_BOTS, type ChessBot } from "../data/chessBots";
import { getStoredUser } from "../lib/auth";

const COLOR_LABELS: Record<ColorChoice, string> = {
  w: "White",
  random: "Random",
  b: "Black",
};

export const BotsPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [selectedBot, setSelectedBot] = useState<ChessBot>(CHESS_BOTS[0]);
  const [colorChoice, setColorChoice] = useState<ColorChoice>("w");

  const state = location.state as {
    user?: { displayName?: string; handle?: string; email?: string; avatarUrl?: string };
    displayName?: string;
    registeredHandle?: string;
  } | null;

  const storedUser = getStoredUser();
  const displayName =
    state?.user?.displayName || state?.displayName || storedUser?.displayName || "Dhruvil";
  const rawHandle =
    state?.user?.handle || state?.registeredHandle || storedUser?.handle || "dhruvil";
  const handle = rawHandle.startsWith("@") ? rawHandle : `@${rawHandle}`;
  const avatarUrl = state?.user?.avatarUrl || storedUser?.avatarUrl;

  const user = {
    name: displayName,
    handle,
    avatarUrl,
  };

  const handleSidebarItemClick = (id: string) => {
    const target = id.toLowerCase();
    if (target === "bots") return;
    if (target === "home") {
      navigate("/dashboard", { state: location.state });
      return;
    }
    navigate(`/${target}`, { state: location.state });
  };

  const handleChallengeBot = (bot: ChessBot) => {
    const resolvedColor: "w" | "b" =
      colorChoice === "random" ? (Math.random() < 0.5 ? "w" : "b") : colorChoice;

    navigate("/play", {
      state: {
        ...(state || {}),
        botId: bot.id,
        playerColor: resolvedColor,
      },
    });
  };

  return (
    <div className="flex h-screen w-full bg-[#07090e] text-white overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-200 font-sans">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex shrink-0">
        <Sidebar
          activeItem="bots"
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
        className={`fixed inset-y-0 left-0 z-50 transform md:hidden transition-transform duration-300 ease-in-out ${
          mobileSidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="relative h-full">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Close Sidebar"
            className="absolute top-4 right-3 text-zinc-400 hover:text-white z-50 p-1.5 rounded-lg bg-zinc-800/80 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          <Sidebar
            activeItem="bots"
            onItemClick={(id) => {
              handleSidebarItemClick(id);
              setMobileSidebarOpen(false);
            }}
            user={user}
          />
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto relative">
        {/* Subtle Top Atmospheric Glow */}
        <div className="pointer-events-none absolute top-0 left-1/4 h-56 w-96 rounded-full bg-cyan-500/[0.06] blur-[110px]" />

        {/* Mobile Header */}
        <header className="flex md:hidden items-center justify-between px-4 py-3 border-b border-zinc-800/80 bg-[#080b11] sticky top-0 z-30">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open Sidebar"
            className="p-2 rounded-xl border border-zinc-800 bg-[#121622] text-zinc-300 hover:text-white cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-bold text-white tracking-wider text-base">
            CHESS<span className="text-cyan-400">COIN</span>
          </span>
          <div className="w-8 h-8 rounded-full bg-[#00bcd4] flex items-center justify-center text-zinc-950 font-bold text-xs overflow-hidden">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                className="w-full h-full object-cover"
              />
            ) : (
              displayName.charAt(0).toUpperCase()
            )}
          </div>
        </header>

        <div className="p-4 sm:p-6 lg:p-7 max-w-[1400px] w-full mx-auto space-y-6 relative z-10">
          {/* Page Header */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-cyan-400 shadow-sm shadow-cyan-400" />
                <span className="text-[11px] font-bold tracking-widest text-cyan-400 uppercase">
                  CHESSCOIN BOT ARENA
                </span>
              </div>
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-white">
                PLAY BOTS
              </h1>
              <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl leading-relaxed">
                Test your skills across four personality tiers — from chaotic beginner aggression to World Champion calculation powered by Stockfish.
              </p>
            </div>

            {/* Color Selection Segmented Bar */}
            <ColorSelector
              value={colorChoice}
              onChange={setColorChoice}
              showLabel
              className="p-1.5 rounded-2xl bg-[#0c101a]/95 border border-zinc-800/80 shadow-lg self-start lg:self-auto"
            />
          </div>

          {/* Main Grid: 4 Bots + Selected Bot Spotlight */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Bot Cards Column */}
            <div className="xl:col-span-8 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bot className="h-4 w-4 text-cyan-400" />
                  <h2 className="text-xs sm:text-sm font-bold tracking-wider text-white uppercase">
                    SELECT OPPONENT TIER
                  </h2>
                </div>
                <span className="text-[11px] font-medium text-zinc-400">
                  4 Stockfish Personalities
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {CHESS_BOTS.map((bot, index) => {
                  const isSelected = selectedBot.id === bot.id;
                  return (
                    <div
                      key={bot.id}
                      onClick={() => setSelectedBot(bot)}
                      className={`rounded-2xl border p-5 flex flex-col justify-between transition-all duration-200 cursor-pointer relative overflow-hidden ${
                        isSelected
                          ? "bg-[#0e1522] border-cyan-400/70 shadow-xl shadow-cyan-500/10"
                          : "bg-[#0c101a]/90 border-zinc-800/80 hover:border-zinc-700/80 hover:bg-[#101624]/90 shadow-lg"
                      }`}
                    >
                      {isSelected && (
                        <div className="pointer-events-none absolute -right-12 -top-12 w-40 h-40 rounded-full bg-cyan-500/10 blur-[65px]" />
                      )}

                      <div className="relative z-10">
                        {/* Top Row: Tier + Level */}
                        <div className="flex items-center justify-between gap-2 mb-4">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${bot.badgeBgClass} ${bot.badgeTextClass}`}
                          >
                            Tier {index + 1} • {bot.tierLabel}
                          </span>
                          <span className="text-xs font-mono font-bold text-zinc-200 bg-[#080b11] border border-zinc-800/80 px-2.5 py-0.5 rounded-lg">
                            ELO {bot.rating}
                          </span>
                        </div>

                        {/* Identity */}
                        <div className="flex items-center gap-3.5">
                          <BotAvatar bot={bot} size="lg" />
                          <div className="min-w-0">
                            <h3 className="text-base sm:text-lg font-bold text-white tracking-wide truncate">
                              {bot.name}
                            </h3>
                            <p className="text-xs text-zinc-400 truncate">
                              {bot.title} • {bot.handle}
                            </p>
                          </div>
                        </div>

                        <p className="mt-3.5 text-xs text-zinc-400 leading-relaxed">
                          {bot.bio}
                        </p>

                        {/* Style Tags */}
                        <div className="flex flex-wrap gap-1.5 mt-3.5">
                          {bot.styleTags.map((tag) => (
                            <span
                              key={tag}
                              className="px-2.5 py-0.5 rounded-lg text-[10px] font-semibold bg-[#080b11] border border-zinc-800/80 text-zinc-300"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Footer */}
                      <div className="relative z-10 mt-5 pt-3.5 border-t border-zinc-800/70 flex items-center justify-between gap-3">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
                            Accuracy
                          </span>
                          <span className="text-xs font-bold text-emerald-400 font-mono">
                            {bot.expectedAccuracy}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleChallengeBot(bot);
                          }}
                          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 active:scale-[0.98] transition cursor-pointer ${
                            isSelected
                              ? "bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 shadow-md shadow-cyan-500/20"
                              : "border border-zinc-700/80 bg-zinc-800/40 hover:bg-zinc-800 hover:border-cyan-500/40 text-zinc-200 hover:text-white"
                          }`}
                        >
                          <Swords className="w-3.5 h-3.5 stroke-[2.2]" />
                          <span>Challenge</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right Spotlight Panel */}
            <div className="xl:col-span-4 rounded-2xl sm:rounded-3xl bg-[#0c101a]/95 border border-zinc-800/80 p-5 shadow-xl space-y-5 sticky top-6 overflow-hidden">
              <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-cyan-500/10 blur-[70px]" />

              <div className="relative z-10 flex items-center justify-between border-b border-zinc-800/80 pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <BotAvatar bot={selectedBot} size="md" />
                  <div className="min-w-0">
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider block ${selectedBot.badgeTextClass}`}
                    >
                      {selectedBot.tierLabel} Opponent
                    </span>
                    <h3 className="text-lg font-black text-white leading-tight truncate">
                      {selectedBot.name}
                    </h3>
                    <span className="text-[11px] text-zinc-400 block truncate">
                      {selectedBot.title}
                    </span>
                  </div>
                </div>
                <div className="text-right shrink-0 pl-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
                    ELO
                  </span>
                  <span className="font-mono text-xl font-black text-cyan-400">
                    {selectedBot.rating}
                  </span>
                </div>
              </div>

              {/* Quote Bubble */}
              <div className="relative z-10 p-3.5 rounded-xl bg-[#080b11] border border-zinc-800/80 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-cyan-400">
                  <Sparkles className="w-3 h-3" />
                  <span>Pre-Match Banter</span>
                </div>
                <p className="text-xs text-zinc-300 italic leading-relaxed">
                  &ldquo;{selectedBot.dialogue.onStart[0]}&rdquo;
                </p>
              </div>

              {/* Engine Specs */}
              <div className="relative z-10 space-y-2.5">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Bot Engine Profile</span>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-[#080b11] border border-zinc-800/80">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                      Stockfish Skill
                    </span>
                    <span className="font-black text-base text-white font-mono mt-1 block">
                      Lvl {selectedBot.engine.skillLevel} / 20
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#080b11] border border-zinc-800/80">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                      Search Depth
                    </span>
                    <span className="font-black text-base text-white font-mono mt-1 block">
                      Depth {selectedBot.engine.depth}
                    </span>
                  </div>
                </div>
              </div>

              {/* Signature Openings */}
              <div className="relative z-10 space-y-2">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  <Target className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Signature Repertoire</span>
                </div>
                <ul className="space-y-1.5">
                  {selectedBot.signatureOpenings.map((op) => (
                    <li
                      key={op}
                      className="px-3.5 py-2.5 rounded-xl bg-[#080b11] border border-zinc-800/80 text-xs text-zinc-300 font-medium flex items-center justify-between"
                    >
                      <span>{op}</span>
                      <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-sm shadow-cyan-400/50" />
                    </li>
                  ))}
                </ul>
              </div>

              {/* Primary CTA */}
              <button
                type="button"
                onClick={() => handleChallengeBot(selectedBot)}
                className="relative z-10 w-full py-3 px-4 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/20 active:scale-[0.98] transition cursor-pointer"
              >
                <Swords className="w-4 h-4 stroke-[2.3]" />
                <span>
                  Play vs {selectedBot.name} ({COLOR_LABELS[colorChoice]})
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BotsPage;
