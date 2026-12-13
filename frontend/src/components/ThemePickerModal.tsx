import React, { useEffect, useState } from 'react';
import { Check, Moon, Palette, Sparkles, Sun, X } from 'lucide-react';
import { THEMES, ThemeDefinition, ThemeId, ThemeMode } from '../lib/themes';
import { useTheme } from '../context/ThemeContext';
import { useUndo } from '../context/UndoContext';

const ThemePreviewCard: React.FC<{
  t: ThemeDefinition;
  active: boolean;
  onSelect: () => void;
}> = ({ t, active, onSelect }) => {
  const p = t.palette;
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group text-left rounded-2xl border p-2.5 transition-all active:scale-[0.98] ${
        active
          ? 'border-accent-500 ring-2 ring-accent-500/35 bg-[#22272b]'
          : 'border-[#22272b] bg-[#101214] hover:border-slate-500'
      }`}
    >
      {/* Miniature UI / VS Code preview */}
      <div
        className="rounded-xl border overflow-hidden mb-2.5 shadow-sm"
        style={{ backgroundColor: p.canvas, borderColor: p.border }}
      >
        <div
          className="h-5 px-2 flex items-center gap-1 border-b"
          style={{ backgroundColor: p.chrome, borderColor: p.border }}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-rose-400/90" />
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400/90" />
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/90" />
          <span
            className="ml-auto w-7 h-2 rounded-full"
            style={{ backgroundColor: p.accent }}
          />
        </div>
        <div className="p-2 grid grid-cols-3 gap-1.5">
          <div
            className="col-span-2 rounded-md border p-1.5 space-y-1"
            style={{ backgroundColor: p.surface, borderColor: p.border }}
          >
            <div className="h-1.5 w-3/4 rounded-full" style={{ backgroundColor: p.fg, opacity: 0.85 }} />
            <div className="h-1.5 w-1/2 rounded-full" style={{ backgroundColor: p.fgMuted, opacity: 0.65 }} />
          </div>
          <div
            className="rounded-md border p-1.5 flex flex-col justify-between"
            style={{ backgroundColor: p.elevated, borderColor: p.borderStrong }}
          >
            <span className="w-3 h-3 rounded" style={{ backgroundColor: p.accent }} />
            <div className="h-1 w-full rounded-full" style={{ backgroundColor: p.fgSubtle, opacity: 0.6 }} />
          </div>
        </div>
      </div>

      {/* Labels & swatch */}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-white truncate">{t.name}</span>
            {t.badge && (
              <span className="text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#22272b] text-slate-300 shrink-0">
                {t.badge}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 truncate mt-0.5">{t.subtitle}</p>
        </div>
        <span
          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
            active
              ? 'bg-accent-600 border-accent-500 text-white keep-white'
              : 'border-[#2d343b] bg-[#161a1d] text-transparent group-hover:border-slate-500'
          }`}
        >
          <Check className="w-3 h-3" />
        </span>
      </div>
    </button>
  );
};

export const ThemePickerModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({
  isOpen,
  onClose,
}) => {
  const { themeId, theme, mode, setTheme, toggleLightDark } = useTheme();
  const { notify } = useUndo();
  const [filter, setFilter] = useState<'all' | ThemeMode>('all');

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const shown = THEMES.filter((t) => filter === 'all' || t.mode === filter);

  const pick = (id: ThemeId, name: string) => {
    setTheme(id);
    notify(`Theme: ${name}`);
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/65 sm:p-4 anim-fade"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Theme & Eye Care"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-[#161a1d] border border-[#22272b] rounded-t-2xl sm:rounded-2xl max-h-[90dvh] flex flex-col shadow-2xl shadow-black/40 anim-sheet"
      >
        {/* Header */}
        <div className="flex items-center gap-2.5 px-4 sm:px-5 py-3.5 border-b border-[#22272b]">
          <div className="w-8 h-8 rounded-xl bg-accent-600/20 border border-accent-500/30 flex items-center justify-center text-accent-400 shrink-0">
            <Palette className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-white truncate">Themes &amp; Eye-Care Palettes</h2>
            <p className="text-[11px] text-slate-400 truncate">
              Active: <b className="text-slate-200">{theme.name}</b> ({mode === 'dark' ? 'Dark' : 'Light'})
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = toggleLightDark();
              notify(`Switched to ${next.name}`);
            }}
            className="inline-flex items-center gap-1.5 px-3 h-8 rounded-xl bg-[#101214] border border-[#2d343b] hover:border-slate-500 text-xs font-medium text-slate-200 shrink-0"
          >
            {mode === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-accent-400" />}
            <span>{mode === 'dark' ? 'Light mode' : 'Dark mode'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 -mr-1 rounded-xl text-slate-400 hover:text-white hover:bg-[#22272b]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode filter pills */}
        <div className="flex items-center gap-2 px-4 sm:px-5 py-2.5 border-b border-[#22272b] bg-[#101214]">
          {([
            { id: 'all', label: 'All palettes', icon: Sparkles },
            { id: 'dark', label: 'Dark themes', icon: Moon },
            { id: 'light', label: 'Light themes', icon: Sun },
          ] as const).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors border ${
                filter === id
                  ? 'bg-accent-600 border-accent-500 text-white keep-white'
                  : 'bg-[#161a1d] border-[#22272b] text-slate-300 hover:border-slate-500'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Theme grid */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 pb-safe">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {shown.map((t) => (
              <ThemePreviewCard
                key={t.id}
                t={t}
                active={t.id === themeId}
                onSelect={() => pick(t.id, t.name)}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
