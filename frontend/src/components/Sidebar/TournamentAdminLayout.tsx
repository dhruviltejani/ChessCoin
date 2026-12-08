import React, { useState } from "react";
import { Menu, Trophy, X } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import TournamentAdminSidebar from "../Sidebar/TournamentAdminSidebar";

interface TournamentAdminLayoutProps {
  children: React.ReactNode;
}

export const TournamentAdminLayout: React.FC<TournamentAdminLayoutProps> = ({
  children,
}) => {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { user } = useAuth();
  const displayName = user?.displayName || "Dhruvil";

  return (
    <div className="flex h-screen w-full bg-[#07090e] text-white overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-200 font-sans">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex shrink-0">
        <TournamentAdminSidebar />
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
          <TournamentAdminSidebar onNavigate={() => setMobileSidebarOpen(false)} />
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto relative">
        {/* Ambient radial glows */}
        <div className="pointer-events-none fixed inset-0 md:left-64 overflow-hidden z-0">
          <div className="absolute top-[-10%] left-[25%] h-80 w-80 rounded-full bg-cyan-500/10 blur-[120px]" />
          <div className="absolute bottom-[-10%] left-[35%] h-80 w-80 rounded-full bg-amber-500/8 blur-[130px]" />
        </div>

        {/* Mobile Top Navbar */}
        <header className="flex md:hidden items-center justify-between px-4 py-3 border-b border-zinc-800/80 bg-[#080b11] sticky top-0 z-30">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open Sidebar"
            className="p-2 rounded-xl border border-zinc-800 bg-[#121622] text-zinc-300 hover:text-white cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-cyan-400" />
            <span className="font-bold text-white tracking-tight text-sm">
              ChessCoin <span className="text-cyan-400 font-medium">Admin</span>
            </span>
          </div>
          <div className="w-8 h-8 rounded-full bg-[#102631] border border-cyan-500/35 flex items-center justify-center text-cyan-300 font-bold text-xs">
            {displayName.charAt(0).toUpperCase()}
          </div>
        </header>

        {/* Page Container */}
        <main className="relative z-10 flex-1 p-5 sm:p-8 lg:px-12 lg:py-10 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};

export default TournamentAdminLayout;
