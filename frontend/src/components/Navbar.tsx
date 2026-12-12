import React, { useState } from 'react';
import { 
  Kanban, CheckSquare, Wifi, WifiOff, Search, 
  LogOut, Plus, LayoutGrid, List
} from 'lucide-react';
import { User, Project, ViewType } from '../types';

interface NavbarProps {
  user: User | null;
  isOnline: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenNewTask: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
  currentView: ViewType;
  onViewChange: (view: ViewType) => void;
  selectedProject: Project | null;
}

export const Navbar: React.FC<NavbarProps> = ({
  user,
  isOnline,
  searchQuery,
  onSearchChange,
  onOpenNewTask,
  onOpenAuth,
  onLogout,
  currentView,
  onViewChange,
  selectedProject,
}) => {
  const [showSearch, setShowSearch] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);

  return (
    <header className="sticky top-0 z-30 bg-[#101214] border-b border-[#22272b] px-3 sm:px-5 pt-safe">
      <div className="max-w-7xl mx-auto h-13 flex items-center justify-between gap-3 py-2">
        {/* Left: Brand + Project Switcher */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-cyan-600 flex items-center justify-center font-bold text-white text-xs font-mono shadow-sm">
              W
            </div>
            <span className="font-bold text-sm tracking-tight text-white hidden xs:inline">
              WANDOS
            </span>
          </div>

          {selectedProject && (
            <div className="hidden sm:flex items-center gap-1.5 pl-3 border-l border-slate-800 text-xs text-slate-300 font-medium">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: selectedProject.color }}
              />
              <span className="truncate max-w-[120px]">{selectedProject.name}</span>
            </div>
          )}

          {/* Online/Offline status */}
          <span
            className={`inline-flex items-center gap-1 text-[10px] font-mono font-medium px-2 py-0.5 rounded-full border ${
              isOnline
                ? 'bg-emerald-950/40 text-emerald-400 border-emerald-800/40'
                : 'bg-amber-950/40 text-amber-400 border-amber-800/40'
            }`}
          >
            {isOnline ? <Wifi className="w-2.5 h-2.5" /> : <WifiOff className="w-2.5 h-2.5" />}
            <span className="hidden sm:inline">{isOnline ? 'ONLINE' : 'OFFLINE'}</span>
          </span>
        </div>

        {/* View Switcher: Board (Trello) vs List (YouTrack) */}
        <div className="hidden sm:flex items-center bg-[#161a1d] p-1 rounded-xl border border-slate-800 text-xs">
          <button
            onClick={() => onViewChange('board')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg font-medium transition-colors ${
              currentView === 'board'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Kanban className="w-3.5 h-3.5" />
            <span>Board</span>
          </button>

          <button
            onClick={() => onViewChange('list')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg font-medium transition-colors ${
              currentView === 'list'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>Issues</span>
          </button>
        </div>

        {/* Center/Right: Search */}
        <div className={`flex-1 max-w-xs ${showSearch ? 'flex' : 'hidden md:flex'}`}>
          <div className="relative w-full">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filter tasks... (/) "
              className="w-full bg-[#1c2127] border border-[#2d343b] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setShowSearch(!showSearch)}
            className="md:hidden p-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"
          >
            <Search className="w-4 h-4" />
          </button>

          {/* Desktop New Issue Button */}
          <button
            onClick={onOpenNewTask}
            className="hidden sm:inline-flex items-center gap-1.5 bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-sm transition-colors active:scale-95"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>New Issue</span>
          </button>

          {/* User Profile */}
          {user ? (
            <div className="relative">
              <button
                onClick={() => setShowUserMenu(!showUserMenu)}
                className="w-7 h-7 rounded-lg bg-[#22272b] border border-slate-700 flex items-center justify-center text-slate-200 hover:border-cyan-500 text-xs font-bold font-mono uppercase"
              >
                {user.username.charAt(0)}
              </button>

              {showUserMenu && (
                <div className="absolute right-0 mt-2 w-48 bg-[#161a1d] border border-slate-800 rounded-xl shadow-2xl py-2 z-50">
                  <div className="px-3 py-2 border-b border-slate-800">
                    <p className="text-xs font-semibold text-white truncate">{user.username}</p>
                    <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
                  </div>
                  <button
                    onClick={() => {
                      setShowUserMenu(false);
                      onLogout();
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-rose-400 hover:bg-slate-800 flex items-center gap-2"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={onOpenAuth}
              className="text-xs text-cyan-400 hover:text-cyan-300 font-medium px-2.5 py-1 rounded-lg border border-cyan-500/30"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
