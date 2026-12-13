import React, { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  CheckSquare, Printer, Boxes, Shield, WifiOff, LogOut, UserCog,
  FlaskConical, CheckCircle2, Sun, Moon, Palette, ChevronRight, Bell, BellRing, Layers,
} from 'lucide-react';
import { useApp, displayName } from '../context/AppContext';
import { useUndo } from '../context/UndoContext';
import { useTheme } from '../context/ThemeContext';
import { THEMES } from '../lib/themes';
import { usePushNotifications } from '../lib/pushNotifications';
import { api } from '../services/api';
import { prefetchRoute } from '../services/prefetch';
import { Avatar } from './Avatar';
import { LivePrinterPill } from './LivePrinterPill';
import { ThemePickerModal } from './ThemePickerModal';

export const SECTIONS = [
  { to: '/', label: 'Tasks', icon: CheckSquare, end: true },
  { to: '/prints', label: 'Prints', icon: Printer },
  { to: '/library', label: 'Library', icon: Boxes },
];

const QUICK_THEME_IDS = ['github-dark', 'tokyo-night', 'catppuccin-mocha', 'gruvbox-dark', 'solarized-light', 'catppuccin-latte'];

export const AppHeader: React.FC<{ isOnline: boolean; onOpenProfile: () => void; onLogout: () => void }> = ({
  isOnline, onOpenProfile, onLogout,
}) => {
  const { user, isAdmin, demoMode, applyModeSwitch } = useApp();
  const { notify } = useUndo();
  const { themeId, theme, mode, setTheme, toggleLightDark } = useTheme();
  const push = usePushNotifications();
  const [pushBusy, setPushBusy] = useState(false);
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
      notify(res.demo_mode ? 'Demo Mode' : 'Real Mode');
    } finally {
      setSwitchingMode(false);
    }
  };

  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setMenu(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const sections = isAdmin ? [...SECTIONS, { to: '/admin', label: 'Admin', icon: Shield }] : SECTIONS;
  const quickThemes = THEMES.filter((t) => QUICK_THEME_IDS.includes(t.id));

  return (
    <header className="sticky top-0 z-30 bg-[#101214] border-b border-[#22272b] pt-safe">
      <div className="w-full max-w-[1920px] mx-auto h-12 px-2.5 sm:px-5 flex items-center gap-1.5 sm:gap-2">
        <nav className="flex items-center gap-0.5 overflow-x-auto scrollbar-none min-w-0" aria-label="Sections">
          {sections.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onMouseEnter={() => prefetchRoute(to, isAdmin)}
              onFocus={() => prefetchRoute(to, isAdmin)}
              onTouchStart={() => prefetchRoute(to, isAdmin)}
              className={({ isActive }) =>
                `flex items-center gap-1 sm:gap-1.5 h-8 px-2 sm:px-2.5 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                  isActive ? 'bg-[#22272b] text-white' : 'text-slate-400 hover:text-slate-200 hover:bg-[#161a1d]'
                }`
              }
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="flex-1" />

        {!isOnline && (
          <span
            title="Offline"
            className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md border shrink-0 text-amber-400 border-amber-800/40 bg-amber-950/40"
          >
            <WifiOff className="w-3 h-3" />
          </span>
        )}

        <LivePrinterPill />

        {user && (
          <div className="relative shrink-0" ref={ref}>
            <button
              onClick={() => setMenu((v) => !v)}
              aria-label="Account & settings pane"
              aria-expanded={menu}
              className="relative flex items-center gap-2 rounded-full sm:rounded-lg hover:bg-[#161a1d] p-0.5 sm:pr-2"
            >
              <Avatar user={user} size="md" />
              {demoMode && (
                <span
                  className="sm:hidden absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-[#101214]"
                  title="Demo Mode"
                />
              )}
              <span className="hidden lg:block text-xs text-slate-200 max-w-[110px] truncate">{displayName(user)}</span>
            </button>

            {/* Profile & Preferences Pane */}
            {menu && (
              <div className="fixed sm:absolute right-2.5 left-2.5 sm:left-auto sm:right-0 top-14 sm:top-full sm:mt-2 sm:w-72 bg-[#161a1d] border border-[#2d343b] rounded-2xl shadow-xl shadow-black/50 p-3 z-50 space-y-3">
                {/* Identity */}
                <div className="flex items-center gap-2.5 pb-2.5 border-b border-[#22272b]">
                  <Avatar user={user} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white truncate">{displayName(user)}</p>
                    <p className="text-[11px] text-slate-400 truncate">@{user.username} · {user.role}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setMenu(false); onOpenProfile(); }}
                    className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-[#22272b] hover:bg-[#2d343b] text-[11px] font-medium text-slate-200 shrink-0"
                  >
                    <UserCog className="w-3 h-3" /> Edit
                  </button>
                </div>

                {/* Demo vs Real Mode */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Workspace data</span>
                    {!isAdmin && (
                      <span className={demoMode ? 'text-amber-300 font-medium' : 'text-emerald-300 font-medium'}>
                        {demoMode ? 'Demo' : 'Real'}
                      </span>
                    )}
                  </div>
                  {isAdmin && (
                    <div className="grid grid-cols-2 gap-1 bg-[#101214] p-1 rounded-xl border border-[#22272b] text-xs">
                      <button
                        type="button"
                        disabled={switchingMode}
                        onClick={() => switchToMode(true)}
                        className={`inline-flex items-center justify-center gap-1.5 h-8 rounded-lg font-medium transition-colors ${
                          demoMode
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            : 'text-slate-400 hover:text-slate-200 border border-transparent'
                        }`}
                      >
                        <FlaskConical className="w-3.5 h-3.5" /> Demo
                      </button>
                      <button
                        type="button"
                        disabled={switchingMode}
                        onClick={() => switchToMode(false)}
                        className={`inline-flex items-center justify-center gap-1.5 h-8 rounded-lg font-medium transition-colors ${
                          !demoMode
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'text-slate-400 hover:text-slate-200 border border-transparent'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Real
                      </button>
                    </div>
                  )}
                </div>

                {/* Theme / Light & Dark + VS Code Palettes */}
                <div className="space-y-2 pt-2 border-t border-[#22272b]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-400">Theme · <b className="text-slate-200 font-medium">{theme.name}</b></span>
                    <button
                      type="button"
                      onClick={() => toggleLightDark()}
                      className="inline-flex items-center gap-1 px-2 h-7 rounded-lg bg-[#101214] border border-[#2d343b] hover:border-slate-500 text-[11px] text-slate-200"
                    >
                      {mode === 'dark' ? <Sun className="w-3 h-3 text-amber-400" /> : <Moon className="w-3 h-3 text-accent-400" />}
                      {mode === 'dark' ? 'Light' : 'Dark'}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {quickThemes.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTheme(t.id)}
                        title={t.name}
                        className={`flex-1 h-7 rounded-lg border flex items-center justify-center transition-transform active:scale-95 ${
                          themeId === t.id ? 'border-accent-500 ring-1 ring-accent-500/40' : 'border-[#2d343b]'
                        }`}
                        style={{ backgroundColor: t.palette.canvas }}
                      >
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: t.palette.accent }} />
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => { setMenu(false); setThemesOpen(true); }}
                    className="w-full h-8 px-2.5 rounded-lg bg-[#101214] hover:bg-[#22272b] border border-[#22272b] text-xs text-slate-200 flex items-center justify-between"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Palette className="w-3.5 h-3.5 text-accent-400" /> All {THEMES.length} palettes
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                </div>

                {/* Push Notifications + Per-Layer Testing */}
                <div className="space-y-2 pt-2 border-t border-[#22272b]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-400 inline-flex items-center gap-1.5">
                      {push.prefs.enabled ? <BellRing className="w-3.5 h-3.5 text-emerald-400" /> : <Bell className="w-3.5 h-3.5 text-slate-500" />}
                      Notifications
                    </span>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={async () => {
                        setPushBusy(true);
                        try {
                          if (push.prefs.enabled) {
                            await push.disable();
                            notify('Alerts disabled');
                          } else {
                            const r = await push.enable();
                            notify(
                              r.ok
                                ? r.mode === 'webpush'
                                  ? 'Web Push enabled'
                                  : r.mode === 'inapp'
                                  ? 'Live in-app alerts ON'
                                  : 'Foreground alerts enabled'
                                : (r.message || 'Blocked')
                            );
                          }
                        } finally {
                          setPushBusy(false);
                        }
                      }}
                      className={`px-2.5 h-7 rounded-lg border text-[11px] font-medium transition-colors ${
                        push.prefs.enabled
                          ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                          : 'bg-[#101214] border-[#2d343b] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {push.prefs.enabled ? 'On' : 'Enable'}
                    </button>
                  </div>

                  {push.env.needsHomeScreenForLockPush && (
                    <p className="text-[10px] leading-snug text-slate-500">
                      For iPhone lock-screen push: open in Safari → Share → <b className="text-slate-300 font-medium">Add to Home Screen</b>.
                    </p>
                  )}

                  {push.prefs.enabled && (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => push.update({ notifyEveryLayer: !push.prefs.notifyEveryLayer })}
                        className={`w-full h-8 px-2.5 rounded-lg border text-[11px] flex items-center justify-between transition-colors ${
                          push.prefs.notifyEveryLayer
                            ? 'bg-accent-950/35 border-accent-500/50 text-accent-300'
                            : 'bg-[#101214] border-[#22272b] text-slate-300'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-accent-400" />
                          Notify every layer (test)
                        </span>
                        <span className="font-semibold">{push.prefs.notifyEveryLayer ? 'ON' : 'OFF'}</span>
                      </button>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await push.test(false);
                            if (res.sent > 0) notify('Web Push sent');
                            else if (!res.localShown) notify('Check notification permission');
                          }}
                          className="h-7 rounded-lg bg-[#101214] hover:bg-[#22272b] border border-[#22272b] text-[11px] text-slate-300"
                        >
                          Test push
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await push.test(true);
                            if (res.sent > 0) notify(`Layer ${res.layer ?? ''} push sent`.trim());
                            else if (!res.localShown) notify('Check permission');
                          }}
                          className="h-7 rounded-lg bg-[#101214] hover:bg-[#22272b] border border-[#22272b] text-[11px] text-slate-300"
                        >
                          Test layer
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-[#22272b]">
                  <button
                    onClick={() => { setMenu(false); onLogout(); }}
                    className="w-full h-8 px-2.5 rounded-lg text-xs text-rose-400 hover:bg-rose-950/30 flex items-center gap-2 font-medium"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign out
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      <ThemePickerModal isOpen={themesOpen} onClose={() => setThemesOpen(false)} />
    </header>
  );
};
