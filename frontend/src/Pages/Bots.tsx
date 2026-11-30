import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Award,
  Crown,
  Flame,
  Laugh,
  Menu,
  Play,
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

const TIER_ICONS: Record<ChessBot["tier"], React.ComponentType<{ className?: string }>> = {
  beginner: Flame,
  intermediate: Laugh,
  advanced: Sparkles,
  master: Crown,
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

    navigate("/board", {
      state: {
        ...(state || {}),
        botId: bot.id,
        playerColor: resolvedColor,
      },
    });
  };

  return (
    <div className="flex h-screen w-full bg-[#090b0f] text-white overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-200 font-sans">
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
        {/* Top Atmospheric Teal Aura matching ChessCoin Play / Leaderboard */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_60%_50%_at_30%_0%,rgba(0,188,212,0.11),transparent_75%)]"
        />

        {/* Mobile Header */}
        <header className="flex md:hidden items-center justify-between px-4 py-3 border-b border-white/[0.06] bg-[#080b11] sticky top-0 z-30">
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

        <div className="p-4 sm:p-5 lg:px-6 lg:py-6 max-w-[1720px] w-full space-y-6 relative z-10">
          {/* Page Header */}
          <header className="space-y-1.5">
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white uppercase">
              PLAY BOTS
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl leading-relaxed">
              Select a bot tier to challenge Stockfish personalities, choose your color, or scout opening tendencies before entering the board.
            </p>
          </header>

          {/* Main 8 + 4 Grid (Aligned with Play / Tournaments / Dashboard) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* LEFT COLUMN: 2x2 Bot Cards + Scouting Report */}
            <div className="xl:col-span-8 space-y-6">
              {/* 2x2 Bot Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {CHESS_BOTS.map((bot, index) => {
                  const isSelected = selectedBot.id === bot.id;
                  return (
                    <div
                      key={bot.id}
                      onClick={() => setSelectedBot(bot)}
                      className={`rounded-2xl p-5 flex flex-col justify-between transition-all duration-200 cursor-pointer relative overflow-hidden ${
                        isSelected
                          ? "bg-gradient-to-b from-[#11242b] via-[#131820] to-[#12141a] border border-[#00bcd4]/45 shadow-[0_0_32px_-12px_rgba(0,188,212,0.28)]"
                          : "bg-[#12141a] border border-white/[0.07] hover:border-white/[0.14] hover:bg-[#151820]"
                      }`}
                    >
                      <div>
                        {/* Top Icon + Subtle Tier Marker */}
                        <div className="flex items-center justify-between gap-3">
                          <BotAvatar
                            bot={bot}
                            size="md"
                            isActive={isSelected}
                            showEmblem={false}
                          />
                          <span className="text-[10px] font-mono font-semibold uppercase tracking-widest text-zinc-500">
                            Tier 0{index + 1} • {bot.tierLabel}
                          </span>
                        </div>

                        {/* Title + Inline Specialty Tag (ChessCoin Play Card Pattern) */}
                        <div className="mt-4 flex items-baseline gap-2.5 flex-wrap">
                          <h2 className="text-xl font-bold text-white tracking-tight">
                            {bot.name}
                          </h2>
                          <span
                            className={`text-[11px] font-bold uppercase tracking-wider ${bot.badgeTextClass}`}
                          >
                            {bot.title}
                          </span>
                        </div>

                        {/* Concise Description */}
                        <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed line-clamp-2 min-h-[2.25rem]">
                          {bot.bio}
                        </p>

                        {/* 3 Compact Metric Chips */}
                        <div className="mt-4 grid grid-cols-3 gap-2">
                          <div
                            className={`rounded-lg px-2 py-1.5 border text-center transition ${
                              isSelected
                                ? "bg-[#00bcd4]/15 border-[#00bcd4]/40 text-cyan-300"
                                : "bg-[#181b23] border-white/[0.05] text-zinc-200"
                            }`}
                          >
                            <span className="font-mono text-xs font-bold">{bot.rating}</span>
                            <span className="text-[10px] text-zinc-400 ml-1">ELO</span>
                          </div>

                          <div className="rounded-lg px-2 py-1.5 bg-[#181b23] border border-white/[0.05] text-center">
                            <span className="font-mono text-xs font-bold text-emerald-400">
                              {bot.expectedAccuracy.replace(" – ", "–")}
                            </span>
                          </div>

                          <div className="rounded-lg px-2 py-1.5 bg-[#181b23] border border-white/[0.05] text-center">
                            <span className="font-mono text-xs font-bold text-zinc-200">
                              Lvl {bot.engine.skillLevel}
                            </span>
                            <span className="text-[10px] text-zinc-500">/20</span>
                          </div>
                        </div>
                      </div>

                      {/* Full-width Play CTA Button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleChallengeBot(bot);
                        }}
                        className={`mt-4 w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer ${
                          isSelected
                            ? "bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 shadow-[0_0_20px_rgba(0,188,212,0.3)]"
                            : "bg-[#1c1f27] hover:bg-[#252933] border border-white/[0.06] text-zinc-200 hover:text-white"
                        }`}
                      >
                        <Play
                          className={`w-3.5 h-3.5 ${
                            isSelected ? "fill-zinc-950" : "fill-current opacity-80"
                          }`}
                        />
                        <span>Challenge {bot.name}</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Bottom Wide Card: Selected Bot Scouting & Repertoire */}
              <section className="rounded-2xl bg-[#12141a] border border-white/[0.07] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Target className="h-4 w-4 text-cyan-400" />
                    <h2 className="text-sm font-bold text-white tracking-wide">
                      Scouting Report — {selectedBot.name}
                    </h2>
                  </div>
                  <span className="text-xs font-medium text-cyan-400">
                    {selectedBot.handle} • {selectedBot.tierLabel} Tier
                  </span>
                </div>

                {/* Pre-Match Quote + Style Tags */}
                <div className="rounded-xl bg-[#161920] border border-white/[0.05] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Sparkles className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5" />
                    <p className="text-xs text-zinc-300 italic leading-relaxed">
                      &ldquo;{selectedBot.dialogue.onStart[0]}&rdquo;
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 shrink-0">
                    {selectedBot.styleTags.map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#101217] border border-white/[0.06] text-zinc-300"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Signature Openings List */}
                <div className="space-y-2">
                  {selectedBot.signatureOpenings.map((opening, idx) => (
                    <div
                      key={opening}
                      className="rounded-xl bg-[#161920] border border-white/[0.05] px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-6 h-6 rounded-lg bg-[#1d212b] border border-white/[0.06] flex items-center justify-center font-mono text-[11px] font-bold text-cyan-400 shrink-0">
                          0{idx + 1}
                        </span>
                        <span className="font-semibold text-zinc-100 truncate">
                          {opening}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 shrink-0">
                        {idx === 0 ? "Primary Line" : idx === 1 ? "Counterplay" : "Variation"}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {/* RIGHT COLUMN: Match Desk + Bot Ladder (Matches Play.png Right Sidebar) */}
            <div className="xl:col-span-4 space-y-6">
              {/* Top Card: Match Desk */}
              <div className="rounded-2xl bg-[#12141a] border border-white/[0.07] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Swords className="h-4 w-4 text-cyan-400" />
                    <h2 className="text-sm font-bold text-white">Match Desk</h2>
                  </div>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/10 border border-emerald-500/25 text-emerald-400">
                    Stockfish Ready
                  </span>
                </div>

                {/* Selected Opponent Summary */}
                <div className="rounded-xl bg-[#161920] border border-white/[0.05] p-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <BotAvatar
                      bot={selectedBot}
                      size="sm"
                      isActive
                      showEmblem={false}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate">
                        {selectedBot.name}
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        {selectedBot.tierLabel} • {selectedBot.rating} ELO
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded-lg bg-[#101217] border border-white/[0.06] font-mono text-[11px] font-bold text-cyan-300 shrink-0">
                    D{selectedBot.engine.depth}
                  </span>
                </div>

                {/* Color Choice */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      Play As
                    </span>
                    <span className="text-[11px] font-semibold text-cyan-400">
                      {COLOR_LABELS[colorChoice]}
                    </span>
                  </div>
                  <ColorSelector
                    value={colorChoice}
                    onChange={setColorChoice}
                    fullWidth
                    buttonRadiusClass="rounded-lg"
                    className="p-1 rounded-xl bg-[#0d0f14] border border-white/[0.06]"
                  />
                </div>

                {/* Engine Telemetry */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-[#161920] border border-white/[0.05] p-3">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
                      Skill Level
                    </span>
                    <span className="font-mono text-sm font-bold text-white mt-0.5 block">
                      {selectedBot.engine.skillLevel} / 20
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#161920] border border-white/[0.05] p-3">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
                      Search Depth
                    </span>
                    <span className="font-mono text-sm font-bold text-white mt-0.5 block">
                      Depth {selectedBot.engine.depth}
                    </span>
                  </div>
                </div>

                {/* Launch Match Button */}
                <button
                  type="button"
                  onClick={() => handleChallengeBot(selectedBot)}
                  className="w-full py-3 px-4 rounded-xl bg-[#00bcd4] hover:bg-[#22d3ee] text-zinc-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(0,188,212,0.28)] active:scale-[0.98] transition cursor-pointer"
                >
                  <Swords className="w-4 h-4 stroke-[2.3]" />
                  <span>
                    Start Match ({COLOR_LABELS[colorChoice]})
                  </span>
                </button>
              </div>

              {/* Bottom Card: Bot Ladder (Mirrors YOUR STATS in Play.png) */}
              <div className="rounded-2xl bg-[#12141a] border border-white/[0.07] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    BOT LADDER
                  </h2>
                  <Award className="h-4 w-4 text-cyan-400" />
                </div>

                <div className="space-y-2">
                  {CHESS_BOTS.map((bot) => {
                    const isSelected = selectedBot.id === bot.id;
                    const TierIcon = TIER_ICONS[bot.tier];
                    return (
                      <button
                        key={bot.id}
                        type="button"
                        onClick={() => setSelectedBot(bot)}
                        className={`w-full rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 transition cursor-pointer text-left border ${
                          isSelected
                            ? "bg-[#12262e] border-[#00bcd4]/50 shadow-[0_0_16px_rgba(0,188,212,0.12)]"
                            : "bg-[#161920] border-white/[0.05] hover:border-white/[0.12] hover:bg-[#1a1d25]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <TierIcon
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isSelected ? "text-cyan-400" : bot.badgeTextClass
                            }`}
                          />
                          <span className="text-xs font-bold text-white truncate">
                            {bot.name}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`font-mono text-xs font-bold ${
                              isSelected ? "text-cyan-300" : "text-zinc-200"
                            }`}
                          >
                            {bot.rating}
                          </span>
                          <span className="text-[10px] font-semibold text-zinc-400">
                            {bot.tierLabel}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BotsPage;
