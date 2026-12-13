import React, { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { CheckSquare, Printer, Boxes, Shield, WifiOff, LogOut, UserCog, FlaskConical, CheckCircle2, Sun, Moon, Palette } from 'lucide-react';
import { useApp, displayName } from '../context/AppContext';
import { useUndo } from '../context/UndoContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../services/api';
import { prefetchRoute } from '../services/prefetch';
import { Avatar } from './Avatar';
import { ThemePickerModal } from './ThemePickerModal';

export const SECTIONS = [
  { to: '/', label: 'Tasks', icon: CheckSquare, end: true },
  { to: '/prints', label: 'Prints', icon: Printer },
  { to: '/library', label: 'Library', icon: Boxes },
];

export const AppHeader: React.FC<{ isOnline: boolean; onOpenProfile: () => void; onLogout: () => void }> = ({
  isOnline, onOpenProfile, onLogout,
}) => {
  const { user, isAdmin, workspaceName, demoMode, applyModeSwitch } = useApp();
  const { notify } = useUndo();
  const { theme, mode, toggleLightDark } = useTheme();
  const [menu, setMenu] = useState(false);
  const [themesOpen, setThemesOpen] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const switchToMode = async (targetDemo: boolean) => {
    if (!isAdmin || switchingMode || targetDemo === demoMode) return;
    setSwitchingMode(true);
    try {
      const res = await api.admin.toggleDemo(targetDemo, true);
      await applyModeSwitch(res.demo_mode);
      setMenu(false);
      notify(res.demo_mode ? 'Switched to Demo Mode' : 'Switched to Real Mode');
    } finally {
      setSwitchingMode(false);
    }
  };

  const toggleDemoMode = () => switchToMode(!demoMode);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const sections = isAdmin ? [...SECTIONS, { to: '/admin', label: 'Admin', icon: Shield }] : SECTIONS;

  return (
    <header className="sticky top-0 z-30 bg-[#101214] border-b border-[#22272b] px-3 sm:px-5 pt-safe">
      <div className="w-full max-w-[1920px] mx-auto h-14 sm:h-12 flex items-center gap-2 sm:gap-3">
        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 rounded-lg bg-accent-600 flex items-center justify-center font-bold text-white text-xs font-mono">
            {workspaceName.charAt(0)}
          </div>
          <span className="font-bold text-sm tracking-tight text-white hidden md:inline">{workspaceName}</span>
        </div>

        <nav className="flex items-center gap-0.5 overflow-x-auto scrollbar-none min-w-0" aria-label="Sections">
          {sections.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onMouseEnter={() => prefetchRoute(to, isAdmin)}
              onFocus={() => prefetchRoute(to, isAdmin)}
              onTouchStart={() => prefetchRoute(to, isAdmin)}
              className={({ isActive }) => `flex items-center gap-1.5 h-10 sm:h-8 px-2.5 rounded-lg text-[13px] sm:text-xs font-medium whitespace-nowrap transition-colors ${
                isActive ? 'bg-[#22272b] text-white' : 'text-slate-400 hover:text-slate-200 hover:bg-[#161a1d]'}`}>
              <Icon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="flex-1" />

        {/* Quick Light/Dark Toggle + VS Code Palette Switcher */}
        <div className="inline-flex items-center rounded-full bg-[#161a1d] border border-[#2d343b] p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = toggleLightDark();
              notify(`${next.mode === 'light' ? 'Light' : 'Dark'} mode · ${next.name}`);
            }}
            aria-label={mode === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
            title={mode === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
            className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-[#22272b] transition-colors"
          >
            {mode === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-accent-400" />}
          </button>
          <button
            type="button"
            onClick={() => setThemesOpen(true)}
            aria-label="Choose VS Code theme palette"
            title={`Theme: ${theme.name}`}
            className="inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-full text-[11px] font-medium text-slate-300 hover:text-white hover:bg-[#22272b] transition-colors"
          >
            <span
              className="w-2.5 h-2.5 rounded-full ring-1 ring-white/25 shrink-0"
              style={{ backgroundColor: theme.palette.accent }}
            />
            <span className="hidden xl:inline max-w-[96px] truncate">{theme.name}</span>
            <Palette className="w-3 h-3 text-slate-400 xl:hidden" />
          </button>
        </div>

        {isAdmin ? (
          <div
            className="inline-flex items-center rounded-full bg-[#161a1d] border border-[#2d343b] p-0.5 text-[11px] shrink-0"
            role="group"
            aria-label="Workspace mode"
          >
            <button
              type="button"
              disabled={switchingMode}
              onClick={() => switchToMode(true)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full font-semibold transition-colors ${
                demoMode
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
              title="Demo Mode (sample/seeded sandbox)"
            >
              <FlaskConical className="w-3 h-3" />
              <span>Demo</span>
            </button>
            <button
              type="button"
              disabled={switchingMode}
              onClick={() => switchToMode(false)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full font-semibold transition-colors ${
                !demoMode
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
              title="Real Mode (live production data)"
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>Real</span>
            </button>
          </div>
        ) : demoMode ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full border shrink-0 text-amber-300 border-amber-500/40 bg-amber-950/50">
            <FlaskConical className="w-3 h-3" /> Demo
          </span>
        ) : null}

        {!isOnline && (
          <span title="Offline: changes will sync later"
            className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md border shrink-0 text-amber-400 border-amber-800/40 bg-amber-950/40">
            <WifiOff className="w-2.5 h-2.5" />
            <span className="hidden sm:inline">Offline</span>
          </span>
        )}

        {user && (
          <div className="relative" ref={ref}>
            <button onClick={() => setMenu(!menu)} aria-label="Account menu" aria-expanded={menu} className="flex items-center gap-2 rounded-lg hover:bg-[#161a1d] p-0.5 pr-2">
              <Avatar user={user} size="md" />
              <span className="hidden lg:block text-xs text-slate-200 max-w-[120px] truncate">{displayName(user)}</span>
            </button>
            {menu && (
              <div className="absolute right-0 mt-2 w-56 bg-[#161a1d] border border-[#22272b] rounded-xl shadow-xl shadow-black/40 py-1.5 z-50">
                <div className="px-3 py-2 border-b border-[#22272b]">
                  <p className="text-xs font-semibold text-white truncate">{displayName(user)}</p>
                  <p className="text-xs text-slate-400 truncate">{user.email} · {user.role}</p>
                  {user.status_text && <p className="text-xs text-slate-300 mt-1 truncate">{user.status_text}</p>}
                </div>
                <button onClick={() => { setMenu(false); onOpenProfile(); }} className="w-full text-left px-3 py-3 sm:py-2 text-sm sm:text-xs text-slate-200 hover:bg-[#22272b] flex items-center gap-2">
                  <UserCog className="w-3.5 h-3.5" /> Profile &amp; glyph
                </button>
                <button onClick={() => { setMenu(false); setThemesOpen(true); }} className="w-full text-left px-3 py-3 sm:py-2 text-sm sm:text-xs text-slate-200 hover:bg-[#22272b] flex items-center gap-2">
                  <Palette className="w-3.5 h-3.5 text-accent-400" />
                  <span className="flex-1">Themes &amp; palettes</span>
                  <span className="text-[10px] text-slate-400 truncate max-w-[78px]">{theme.name}</span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={toggleDemoMode}
                    disabled={switchingMode}
                    className="w-full text-left px-3 py-3 sm:py-2 text-sm sm:text-xs text-amber-300 hover:bg-[#22272b] flex items-center gap-2 disabled:opacity-50"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    {demoMode ? 'Switch to Real Mode' : 'Switch to Demo Mode'}
                  </button>
                )}
                <button onClick={() => { setMenu(false); onLogout(); }} className="w-full text-left px-3 py-3 sm:py-2 text-sm sm:text-xs text-rose-400 hover:bg-[#22272b] flex items-center gap-2">
                  <LogOut className="w-3.5 h-3.5" /> Sign out
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <ThemePickerModal isOpen={themesOpen} onClose={() => setThemesOpen(false)} />
    </header>
  );
};
