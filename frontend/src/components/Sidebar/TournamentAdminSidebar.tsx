import React from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { LogOut, PlusCircle, Scale, Trophy } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";

export interface TournamentAdminSidebarProps {
  onNavigate?: () => void;
  className?: string;
}

interface AdminNavItem {
  id: "create" | "manage" | "rule";
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    id: "create",
    label: "Create Tournament",
    to: "/admin/tournaments/create",
    icon: PlusCircle,
  },
  {
    id: "manage",
    label: "Manage Tournaments",
    to: "/admin/tournaments/manage",
    icon: Trophy,
  },
  {
    id: "rule",
    label: "Rule",
    to: "/admin/tournaments/rule",
    icon: Scale,
  },
];

export const TournamentAdminSidebar: React.FC<TournamentAdminSidebarProps> = ({
  onNavigate,
  className = "",
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const displayName = user?.displayName || "Dhruvil";
  const cleanHandle = (user?.handle || "dhruvil").replace(/^@/, "");

  const isCreateActive = location.pathname.startsWith("/admin/tournaments/create");
  const isRuleActive = location.pathname.startsWith("/admin/tournaments/rule");
  const activeId: AdminNavItem["id"] = isCreateActive
    ? "create"
    : isRuleActive
    ? "rule"
    : "manage";

  const handleSignOut = () => {
    logout();
    onNavigate?.();
    navigate("/signin", {
      replace: true,
      state: { message: "You have signed out." },
    });
  };

  return (
    <aside
      className={`w-60 sm:w-64 h-screen bg-[#080b11] border-r border-zinc-800/70 flex flex-col justify-between p-4 shrink-0 select-none ${className}`}
    >
      <div className="flex flex-col flex-1">
        {/* Brand Header */}
        <Link
          to="/admin/tournaments/manage"
          onClick={() => onNavigate?.()}
          className="flex items-center gap-3 px-2 py-2 mb-6 group"
        >
          <div className="w-10 h-10 rounded-xl bg-[#10232e] border border-cyan-500/25 flex items-center justify-center shadow-md shadow-cyan-500/10 shrink-0 group-hover:border-cyan-400/50 transition-colors">
            <Trophy className="h-5 w-5 text-cyan-400" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-white font-bold tracking-tight text-lg leading-tight">
              ChessCoin
            </span>
            <span className="text-[11px] font-medium text-zinc-400 leading-tight mt-0.5">
              Tournament Admin
            </span>
          </div>
        </Link>

        {/* Navigation Links */}
        <nav aria-label="Tournament Admin Navigation" className="space-y-1.5">
          {ADMIN_NAV_ITEMS.map((item) => {
            const isActive = activeId === item.id;
            const Icon = item.icon;
            return (
              <Link
                key={item.id}
                to={item.to}
                onClick={() => onNavigate?.()}
                className={`relative w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-all overflow-hidden ${
                  isActive
                    ? "bg-[#102631] text-cyan-400 font-semibold shadow-sm"
                    : "text-zinc-300 font-medium hover:text-white hover:bg-zinc-800/40"
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-0 bottom-0 w-[3px] bg-cyan-400"
                  />
                )}
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? "text-cyan-400 stroke-[2.2]" : "text-zinc-400"
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Bottom Admin Profile Card */}
      <div className="mt-auto pt-3 border-t border-zinc-800/70">
        <div className="p-2.5 rounded-2xl bg-[#111520] border border-zinc-800/80 flex items-center justify-between gap-2 shadow-inner">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#0e2d3b] to-[#1a2234] border border-cyan-500/35 flex items-center justify-center text-cyan-300 shrink-0 font-bold text-sm shadow-sm overflow-hidden">
              {user?.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={displayName}
                  className="w-full h-full rounded-full object-cover"
                />
              ) : (
                <span>{displayName.charAt(0).toUpperCase()}</span>
              )}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-semibold text-white truncate leading-tight">
                {displayName}
              </span>
              <span className="text-[11px] text-zinc-400 truncate leading-tight mt-0.5">
                @{cleanHandle} - Admin Profile
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            title="Sign Out"
            aria-label="Sign Out"
            className="p-1.5 rounded-xl text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer shrink-0"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};

export default TournamentAdminSidebar;
