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
    <header className="sticky top-0 z-30 bg-[#101214] border-b border-[#22272b] pt-safe">
      {/* Row 1: Brand + (Desktop Nav) + Quick Controls */}
      <div className="w-full max-w-[1920px] mx-auto h-12 px-3 sm:px-5 flex items-center gap-2 sm:gap-3">
        {/* Brand */}
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-accent-600 flex items-center justify-center font-bold text-white text-xs font-mono keep-white shrink-0">
            {workspaceName.charAt(0)}
          </div>
          <span className="font-bold text-sm tracking-tight text-white truncate max-w-[110px] sm:max-w-[140px]">
            {workspaceName}
          </span>
        </div>

        {/* Desktop Nav */}
        <nav className="hidden sm:flex items-center gap-0.5 min-w-0" aria-label="Sections">
          {sections.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onMouseEnter={() => prefetchRoute(to, isAdmin)}
              onFocus={() => prefetchRoute(to, isAdmin)}
              className={({ isActive }) => `flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                isActive ? 'bg-[#22272b] text-white' : 'text-slate-400 hover:text-slate-200 hover:bg-[#161a1d]'}`}>
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="flex-1" />

        {/* Mode Switcher: compact 1-tap pill on mobile, segmented 2-btn pill on desktop */}
        {isAdmin ? (
          <>
            <button
              type="button"
              disabled={switchingMode}
              onClick={toggleDemoMode}
              className={`sm:hidden inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[11px] font-semibold border transition-colors shrink-0 ${
                demoMode
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
              }`}
              title={demoMode ? 'Demo Mode active (tap to switch to Real)' : 'Real Mode active (tap to switch to Demo)'}
            >
              {demoMode ? <FlaskConical className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
              <span>{demoMode ? 'Demo' : 'Real'}</span>
            </button>

            <div
              className="hidden sm:inline-flex items-center rounded-full bg-[#161a1d] border border-[#2d343b] p-0.5 text-[11px] shrink-0"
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
          </>
        ) : demoMode ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full border shrink-0 text-amber-300 border-amber-500/40 bg-amber-950/50">
            <FlaskConical className="w-3 h-3" /> Demo
          </span>
        ) : null}

        {/* Theme Switcher Controls */}
        <div className="inline-flex items-center rounded-full bg-[#161a1d] border border-[#2d343b] p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = toggleLightDark();
              notify(`${next.mode === 'light' ? 'Light' : 'Dark'} mode · ${next.name}`);
            }}
            aria-label={mode === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
            title={mode === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
            className="w-7 h-7 sm:w-auto sm:h-auto sm:p-1.5 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-[#22272b] transition-colors"
          >
            {mode === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-accent-400" />}
          </button>
          <button
            type="button"
            onClick={() => setThemesOpen(true)}
            aria-label="Choose VS Code theme palette"
            title={`Theme: ${theme.name}`}
            className="inline-flex items-center justify-center gap-1.5 h-7 px-2 sm:py-1 rounded-full text-[11px] font-medium text-slate-300 hover:text-white hover:bg-[#22272b] transition-colors"
          >
            <span
              className="w-2.5 h-2.5 rounded-full ring-1 ring-white/25 shrink-0"
              style={{ backgroundColor: theme.palette.accent }}
            />
            <span className="hidden xl:inline max-w-[96px] truncate">{theme.name}</span>
            <Palette className="w-3.5 h-3.5 text-slate-400 xl:hidden" />
          </button>
        </div>

        {!isOnline && (
          <span title="Offline: changes will sync later"
            className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md border shrink-0 text-amber-400 border-amber-800/40 bg-amber-950/40">
            <WifiOff className="w-2.5 h-2.5" />
            <span className="hidden sm:inline">Offline</span>
          </span>
        )}

        {user && (
          <div className="relative shrink-0" ref={ref}>
            <button onClick={() => setMenu(!menu)} aria-label="Account menu" aria-expanded={menu} className="flex items-center gap-2 rounded-full sm:rounded-lg hover:bg-[#161a1d] p-0.5 sm:pr-2">
              <Avatar user={user} size="md" />
              <span className="hidden lg:block text-xs text-slate-200 max-w-[120px] truncate">{displayName(user)}</span>
            </button>
            {menu && (
              <div className="absolute right-0 mt-2 w-60 bg-[#161a1d] border border-[#22272b] rounded-xl shadow-xl shadow-black/40 py-1.5 z-50">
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

      {/* Row 2 (Mobile-Only): Spacious Full-Width Section Switcher Bar */}
      <nav
        aria-label="Mobile sections"
        className={`sm:hidden grid border-t border-[#22272b] bg-[#0d1117]/60 px-1.5 py-1 gap-1 ${
          sections.length >= 4 ? 'grid-cols-4' : 'grid-cols-3'
        }`}
      >
        {sections.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onTouchStart={() => prefetchRoute(to, isAdmin)}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 h-11 rounded-xl text-[11px] font-medium transition-colors ${
                isActive
                  ? 'bg-[#161a1d] text-white border border-[#2d343b] shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`
            }
          >
            <Icon className="w-4 h-4" />
            <span className="leading-none">{label}</span>
          </NavLink>
        ))}
      </nav>

      <ThemePickerModal isOpen={themesOpen} onClose={() => setThemesOpen(false)} />
    </header>
  );
};
