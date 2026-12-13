import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Minus, Plus, Search, X } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  dot?: string;
}

export const SelectMenu: React.FC<{
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  title?: string;
  ariaLabel?: string;
  className?: string;
  compact?: boolean;
  disabled?: boolean;
}> = ({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  title,
  ariaLabel,
  className = '',
  compact = false,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; flip: boolean }>({
    top: 0,
    left: 0,
    width: 220,
    flip: false,
  });
  const btnRef = useRef<HTMLButtonElement>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value),
    [options, value]
  );

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(s) ||
        (o.hint && o.hint.toLowerCase().includes(s))
    );
  }, [options, q]);

  const openMenu = () => {
    if (disabled) return;
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - r.bottom;
      const flip = spaceBelow < 240 && r.top > 240;
      setCoords({
        top: flip ? r.top - 6 : r.bottom + 6,
        left: Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - Math.max(r.width, 220) - 8)),
        width: Math.max(r.width, 200),
        flip,
      });
    }
    setQ('');
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const pick = (val: string) => {
    onChange(val);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={openMenu}
        aria-label={ariaLabel || title || placeholder}
        aria-expanded={open}
        className={`w-full flex items-center gap-2 text-left bg-[#101214] border border-[#2d343b] hover:border-slate-500 focus:outline-none focus:border-accent-500 rounded-lg transition-colors disabled:opacity-45 ${
          compact ? 'px-2.5 py-1.5 text-xs min-h-[34px]' : 'px-3 py-2.5 sm:py-2 text-sm sm:text-xs min-h-[42px] sm:min-h-[34px]'
        } ${className}`}
      >
        {selected?.dot && (
          <span
            className="w-2.5 h-2.5 rounded-full border border-white/25 shrink-0"
            style={{ backgroundColor: selected.dot }}
          />
        )}
        <span className={`flex-1 truncate ${selected ? 'text-white' : 'text-slate-500'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end sm:block bg-black/55 sm:bg-transparent"
            onClick={() => setOpen(false)}
          >
            {/* Mobile Bottom Sheet + Desktop Floating Popover */}
            <div
              onClick={(e) => e.stopPropagation()}
              style={
                window.innerWidth >= 640
                  ? {
                      position: 'fixed',
                      top: coords.flip ? undefined : coords.top,
                      bottom: coords.flip ? window.innerHeight - coords.top : undefined,
                      left: coords.left,
                      width: coords.width,
                    }
                  : undefined
              }
              className="w-full sm:w-auto bg-[#161a1d] border-t sm:border border-[#2d343b] rounded-t-2xl sm:rounded-xl shadow-2xl shadow-black/70 overflow-hidden flex flex-col max-h-[75dvh] sm:max-h-72 anim-sheet"
            >
              <div className="flex sm:hidden items-center justify-between px-4 py-3 border-b border-[#22272b]">
                <span className="text-sm font-semibold text-white">{title || ariaLabel || placeholder}</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {options.length >= 7 && (
                <div className="p-2 border-b border-[#22272b] bg-[#101214]">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      autoFocus={window.innerWidth >= 640}
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Filter…"
                      className="w-full bg-[#161a1d] border border-[#2d343b] rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-500"
                    />
                  </div>
                </div>
              )}

              <div className="overflow-y-auto overscroll-contain p-1.5 space-y-0.5 pb-safe">
                {filtered.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-4">No matches</p>
                ) : (
                  filtered.map((opt) => {
                    const active = opt.value === value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => pick(opt.value)}
                        className={`w-full flex items-center gap-2.5 px-3 py-3 sm:py-2 rounded-lg text-left transition-colors ${
                          active
                            ? 'bg-accent-600/20 text-white'
                            : 'text-slate-200 hover:bg-[#22272b]'
                        }`}
                      >
                        {opt.dot && (
                          <span
                            className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                            style={{ backgroundColor: opt.dot }}
                          />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-sm sm:text-xs font-medium truncate">{opt.label}</p>
                          {opt.hint && (
                            <p className="text-[11px] text-slate-400 truncate">{opt.hint}</p>
                          )}
                        </div>
                        {active && <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-accent-400 shrink-0" />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export const TouchSlider: React.FC<{
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  presets?: { label: string; value: number }[];
  ariaLabel?: string;
}> = ({ value, min, max, step = 0.05, onChange, presets, ariaLabel = 'Slider' }) => {
  const trackRef = useRef<HTMLDivElement>(null);

  const snap = (raw: number) => {
    const clamped = Math.min(max, Math.max(min, raw));
    const snapped = Math.round(clamped / step) * step;
    return Number(snapped.toFixed(4));
  };

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onChange(snap(min + ratio * (max - min)));
  };

  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChange(snap(value - step))}
          aria-label="Decrease"
          className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg bg-[#101214] border border-[#2d343b] hover:border-slate-500 text-slate-200 flex items-center justify-center active:scale-90 transition-transform shrink-0"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <div
          ref={trackRef}
          role="slider"
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
              e.preventDefault();
              onChange(snap(value - step));
            } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
              e.preventDefault();
              onChange(snap(value + step));
            }
          }}
          onPointerDown={(e) => {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            updateFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (e.buttons > 0) updateFromClientX(e.clientX);
          }}
          className="relative flex-1 h-9 sm:h-7 flex items-center cursor-pointer touch-none select-none"
        >
          <div className="w-full h-2.5 rounded-full bg-[#101214] border border-[#2d343b] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-accent-600 to-accent-400 rounded-full"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div
            className="absolute w-5 h-5 rounded-full bg-white border-2 border-accent-500 shadow-md shadow-black/50 -translate-x-1/2 pointer-events-none"
            style={{ left: `${pct}%` }}
          />
        </div>

        <button
          type="button"
          onClick={() => onChange(snap(value + step))}
          aria-label="Increase"
          className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg bg-[#101214] border border-[#2d343b] hover:border-slate-500 text-slate-200 flex items-center justify-center active:scale-90 transition-transform shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {presets && presets.length > 0 && (
        <div className="grid grid-cols-5 gap-1">
          {presets.map((p) => {
            const active = Math.abs(value - p.value) < step / 2;
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => onChange(p.value)}
                className={`py-1.5 sm:py-1 rounded-lg text-xs font-medium border transition-colors ${
                  active
                    ? 'border-accent-500/70 bg-accent-950/40 text-white'
                    : 'border-[#22272b] bg-[#101214] text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
