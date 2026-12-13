import React from 'react';
import { X } from 'lucide-react';

export const card = 'bg-[#161a1d] border border-[#22272b] rounded-lg';
export const inputCls = 'w-full bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-2.5 sm:py-2 text-sm sm:text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-500';
export const btnPrimary = 'inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 h-10 sm:h-8 rounded-lg bg-accent-600 justify-center hover:bg-accent-500 text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
export const btnGhost = 'inline-flex items-center gap-1.5 text-xs px-3 h-10 sm:h-8 rounded-lg text-slate-300 justify-center hover:bg-[#22272b] disabled:opacity-50 disabled:cursor-not-allowed transition-colors';

/** Crisp, smooth ring spinner that inherits current text color. */
export const Spinner: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    className={`animate-spin shrink-0 ${className}`}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.22" strokeWidth="3" />
    <path d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

/** Subtle skeleton grid shown during initial data fetches. */
export const SkeletonCards: React.FC<{ count?: number }> = ({ count = 6 }) => (
  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 animate-pulse" aria-label="Loading">
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className={`${card} p-4 space-y-3`}>
        <div className="h-24 rounded-lg bg-[#1e2328]" />
        <div className="h-3.5 w-2/3 rounded bg-[#1e2328]" />
        <div className="h-3 w-1/2 rounded bg-[#1e2328]" />
      </div>
    ))}
  </div>
);

export const Field: React.FC<{ label: string; children: React.ReactNode; hint?: string; className?: string }> = ({ label, children, hint, className = '' }) => (
  <label className={`block ${className}`}>
    <span className="block text-xs font-semibold text-slate-400 mb-1">{label}</span>
    {children}
    {hint && <span className="block text-xs text-slate-500 mt-1">{hint}</span>}
  </label>
);

export const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }> = ({
  title, onClose, children, footer, wide,
}) => (
  <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 sm:p-4" onClick={onClose}>
    <div role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}
      className={`w-full ${wide ? 'sm:max-w-3xl' : 'sm:max-w-xl'} bg-[#161a1d] border border-[#22272b] rounded-t-2xl sm:rounded-2xl max-h-[94dvh] flex flex-col anim-sheet shadow-xl shadow-black/40`}>
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#22272b]">
        <h2 className="text-sm font-semibold text-white">{title}</h2>
        <button onClick={onClose} aria-label="Close" className="p-2 -mr-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"><X className="w-5 h-5" /></button>
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">{children}</div>
      {footer && <div className="px-4 sm:px-5 pt-3 border-t border-[#22272b] flex items-center gap-2 pb-safe">{footer}</div>}
    </div>
  </div>
);

/** Editable key/value list with suggested keys. */
export const SettingsEditor: React.FC<{
  value: Record<string, string | number>;
  onChange: (v: Record<string, string | number>) => void;
  suggestions: { key: string; label: string; unit?: string }[];
}> = ({ value, onChange, suggestions }) => {
  const entries = Object.entries(value);
  const labelFor = (k: string) => suggestions.find((s) => s.key === k);
  const unused = suggestions.filter((s) => !(s.key in value));
  const set = (k: string, v: string) => {
    const num = v.trim() !== '' && !isNaN(Number(v)) ? Number(v) : v;
    onChange({ ...value, [k]: num });
  };
  return (
    <div className="space-y-1.5">
      {entries.map(([k, v]) => {
        const meta = labelFor(k);
        return (
          <div key={k} className="flex items-center gap-2">
            <span className="w-44 text-xs text-slate-300 truncate" title={k}>{meta?.label || k}</span>
            <input value={String(v)} onChange={(e) => set(k, e.target.value)} className={`${inputCls} flex-1`} aria-label={meta?.label || k} />
            <span className="w-10 text-xs text-slate-500">{meta?.unit}</span>
            <button type="button" onClick={() => { const n = { ...value }; delete n[k]; onChange(n); }} className="p-1 text-slate-500 hover:text-rose-400" aria-label={`Remove ${k}`}><X className="w-3.5 h-3.5" /></button>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-1.5 pt-1">
        {unused.map((s) => (
          <button key={s.key} type="button" onClick={() => onChange({ ...value, [s.key]: '' })}
            className="text-xs px-2 py-0.5 rounded-md border border-dashed border-[#2d343b] text-slate-400 hover:text-accent-300 hover:border-accent-500/50">+ {s.label}</button>
        ))}
        <button type="button" onClick={() => { const k = window.prompt('Setting name (e.g. retraction_length)'); if (k?.trim()) onChange({ ...value, [k.trim()]: '' }); }}
          className="text-xs px-2 py-0.5 rounded-md border border-dashed border-[#2d343b] text-slate-400 hover:text-accent-300">+ Custom…</button>
      </div>
    </div>
  );
};

export const SETTING_KEYS: Record<string, { key: string; label: string; unit?: string }[]> = {
  filament: [
    { key: 'nozzle_temp', label: 'Nozzle temp', unit: '°C' },
    { key: 'nozzle_temp_initial', label: 'Nozzle temp, first layer', unit: '°C' },
    { key: 'bed_temp', label: 'Bed temp', unit: '°C' },
    { key: 'flow_ratio', label: 'Flow ratio' },
    { key: 'pressure_advance', label: 'Pressure advance (K)' },
    { key: 'max_volumetric_speed', label: 'Max volumetric speed', unit: 'mm³/s' },
    { key: 'fan_min', label: 'Part fan min', unit: '%' },
    { key: 'fan_max', label: 'Part fan max', unit: '%' },
    { key: 'drying', label: 'Drying', unit: '' },
  ],
  process: [
    { key: 'layer_height', label: 'Layer height', unit: 'mm' },
    { key: 'initial_layer_height', label: 'First layer height', unit: 'mm' },
    { key: 'wall_loops', label: 'Walls' },
    { key: 'top_shell_layers', label: 'Top layers' },
    { key: 'bottom_shell_layers', label: 'Bottom layers' },
    { key: 'sparse_infill_density', label: 'Infill density', unit: '%' },
    { key: 'sparse_infill_pattern', label: 'Infill pattern' },
    { key: 'support', label: 'Supports' },
    { key: 'brim', label: 'Brim' },
    { key: 'outer_wall_speed', label: 'Outer wall speed', unit: 'mm/s' },
    { key: 'seam_position', label: 'Seam' },
  ],
  machine: [
    { key: 'nozzle_type', label: 'Nozzle type' },
    { key: 'plate', label: 'Build plate' },
    { key: 'firmware', label: 'Firmware' },
    { key: 'ams_slots', label: 'AMS slots' },
  ],
  log: [
    { key: 'layer_height', label: 'Layer height', unit: 'mm' },
    { key: 'nozzle_temp', label: 'Nozzle temp', unit: '°C' },
    { key: 'bed_temp', label: 'Bed temp', unit: '°C' },
    { key: 'speed', label: 'Speed mode' },
    { key: 'support', label: 'Supports' },
    { key: 'plate', label: 'Build plate' },
  ],
};

export function tagChips(tags: string) {
  return tags.split(',').map((t) => t.trim()).filter(Boolean);
}
