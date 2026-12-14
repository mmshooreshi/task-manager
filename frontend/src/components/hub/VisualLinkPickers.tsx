import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  CalendarRange,
  Check,
  ChevronDown,
  Clock,
  Layers,
  Link2,
  Printer as PrinterIcon,
  Search,
  Weight,
  X,
} from 'lucide-react';
import { PrintLog, PrintPlanItem } from '../../types';
import { CachedImage } from '../CachedImage';
import { FileThumb } from '../FileThumb';
import { useMediaToken } from '../../lib/media';
import { getLogMedia, scoreTitleMatch, summarizePlanLogs } from '../../lib/printLinkUtils';
import { getGroupColor } from './plannerGroups';

function fmtMin(min?: number | null): string | null {
  if (!min || min <= 0) return null;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

interface HoverPreviewState {
  src: string;
  label?: string;
  badge?: string;
  rect: DOMRect;
}

/** Floating viewport-clamped image magnifier rendered via portal so overflow-y containers never clip it. */
const HoverPreviewPortal: React.FC<{ state: HoverPreviewState | null }> = ({ state }) => {
  if (!state || typeof document === 'undefined') return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const boxW = Math.min(280, vw - 24);
  const boxH = Math.min(280, vh - 24);

  // Prefer placing to the right of target, else left, else centered above/below
  let left = state.rect.right + 12;
  if (left + boxW > vw - 12) {
    left = state.rect.left - boxW - 12;
  }
  if (left < 12) {
    left = Math.max(12, Math.min(vw - boxW - 12, state.rect.left + state.rect.width / 2 - boxW / 2));
  }

  let top = state.rect.top + state.rect.height / 2 - boxH / 2;
  if (top + boxH > vh - 12) top = vh - boxH - 12;
  if (top < 12) top = 12;

  return createPortal(
    <div
      className="fixed z-[160] pointer-events-none rounded-2xl bg-[#0d1013]/95 backdrop-blur-md border border-[#323a42] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-100"
      style={{ left, top, width: boxW }}
    >
      <div className="relative bg-[#090b0d] flex items-center justify-center max-h-60 overflow-hidden">
        <CachedImage
          src={state.src}
          alt={state.label || ''}
          className="w-full max-h-60 object-contain"
        />
        {state.badge && (
          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/80 border border-white/15 text-[10px] font-semibold text-white">
            {state.badge}
          </span>
        )}
      </div>
      {state.label && (
        <div className="px-2.5 py-1.5 border-t border-[#22272b] bg-[#13171b]">
          <p className="text-xs font-medium text-slate-100 line-clamp-2">{state.label}</p>
        </div>
      )}
    </div>,
    document.body
  );
};

interface HoverZoomThumbProps {
  src?: string | null;
  alt?: string;
  label?: string;
  badge?: string;
  sizeClass?: string;
  roundedClass?: string;
  cornerTag?: React.ReactNode;
  fallback?: React.ReactNode;
  className?: string;
  delayMs?: number;
}

/** Thumbnail box that pops up a sharp zoomed preview only after dwelling with the pointer. */
export const HoverZoomThumb: React.FC<HoverZoomThumbProps> = ({
  src,
  alt = '',
  label,
  badge,
  sizeClass = 'w-11 h-11',
  roundedClass = 'rounded-lg',
  cornerTag,
  fallback,
  className = '',
  delayMs = 450,
}) => {
  const [hover, setHover] = useState<HoverPreviewState | null>(null);
  const [imgBroken, setImgBroken] = useState(false);
  const targetRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    clearTimer();
    setImgBroken(false);
    setHover(null);
    return clearTimer;
  }, [src]);

  const activeSrc = src && !imgBroken ? src : null;

  return (
    <>
      <span
        ref={targetRef}
        onMouseEnter={() => {
          if (!activeSrc) return;
          clearTimer();
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            if (!targetRef.current) return;
            setHover({
              src: activeSrc,
              label,
              badge,
              rect: targetRef.current.getBoundingClientRect(),
            });
          }, delayMs);
        }}
        onMouseLeave={() => {
          clearTimer();
          setHover(null);
        }}
        onMouseDown={() => {
          clearTimer();
          setHover(null);
        }}
        className={`relative inline-flex items-center justify-center shrink-0 overflow-hidden bg-[#101214] border border-[#2a3138] transition-transform ${
          activeSrc ? 'cursor-zoom-in hover:border-accent-400/70' : ''
        } ${sizeClass} ${roundedClass} ${className}`}
      >
        {activeSrc ? (
          <CachedImage
            src={activeSrc}
            alt={alt}
            className="w-full h-full object-cover"
            onError={() => {
              setImgBroken(true);
              setHover(null);
            }}
          />
        ) : (
          fallback || <PrinterIcon className="w-4 h-4 text-slate-600" />
        )}
        {cornerTag && (
          <span className="absolute bottom-0.5 right-0.5 px-1 py-px rounded bg-black/80 text-[9px] font-semibold text-slate-200 leading-none pointer-events-none border border-white/10">
            {cornerTag}
          </span>
        )}
      </span>
      <HoverPreviewPortal state={hover} />
    </>
  );
};

/** Dual thumbnail pair showing BOTH plate render (cover) and last camera shot side by side with hover-to-zoom. */
export const DualLogThumbs: React.FC<{
  log: PrintLog;
  size?: 'xs' | 'sm' | 'md';
}> = ({ log, size = 'sm' }) => {
  const mediaToken = useMediaToken();
  const { coverUrl, snapshotUrl, hasCover, hasSnapshot } = useMemo(
    () => getLogMedia(log, mediaToken),
    [log, mediaToken]
  );
  const thumbFile = useMemo(
    () =>
      (log.files || []).find(
        (f) => f.current?.has_thumb || f.kind === 'image' || ['stl', '3mf', 'obj'].includes(f.kind)
      ) || log.files?.[0],
    [log.files]
  );

  const dims =
    size === 'xs'
      ? 'w-9 h-9'
      : size === 'sm'
      ? 'w-11 h-11'
      : 'w-14 h-12';

  // If neither cloud photo exists, render uploaded file thumb (if any) or placeholder icon
  if (!hasCover && !hasSnapshot) {
    if (thumbFile) {
      return <FileThumb file={thumbFile} size={size === 'xs' ? 36 : size === 'sm' ? 44 : 52} />;
    }
    return (
      <span
        className={`${dims} rounded-lg bg-[#101214] border border-[#22272b] flex items-center justify-center text-slate-500 shrink-0`}
        aria-hidden
      >
        <PrinterIcon className="w-4 h-4" />
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      <HoverZoomThumb
        src={coverUrl}
        sizeClass={dims}
        badge="Plate preview"
        label={`${log.title} — Plate thumbnail`}
        fallback={<Layers className="w-3.5 h-3.5 text-slate-600" />}
      />
      <HoverZoomThumb
        src={snapshotUrl}
        sizeClass={dims}
        badge="Last camera shot"
        label={`${log.title} — Last camera shot`}
        fallback={<Camera className="w-3.5 h-3.5 text-slate-600" />}
      />
    </span>
  );
};

interface VisualLogPickerProps {
  logs: PrintLog[];
  referenceTitle?: string;
  onSelect?: (logId: number) => void;
  onSelectMany?: (logIds: number[]) => void;
  disabled?: boolean;
  placeholder?: string;
}

/** Searchable multi-select visual Print Log picker with dual plate+camera thumbnails and hover-to-zoom previews. */
export const VisualLogPicker: React.FC<VisualLogPickerProps> = ({
  logs,
  referenceTitle,
  onSelect,
  onSelectMany,
  disabled,
  placeholder = 'Connect existing print logs…',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs
      .filter((lg) => {
        if (!q) return true;
        const ct = (lg.raw_cloud?.cloud_task as Record<string, unknown> | undefined) || {};
        const designTitle = typeof ct.designTitle === 'string' ? ct.designTitle : '';
        return (
          lg.title.toLowerCase().includes(q) ||
          designTitle.toLowerCase().includes(q) ||
          (lg.material || '').toLowerCase().includes(q)
        );
      })
      .map((lg) => ({
        lg,
        score: scoreTitleMatch(lg.title, referenceTitle),
      }))
      .sort((a, b) => b.score - a.score);
  }, [logs, query, referenceTitle]);

  const toggleId = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const commitSelected = () => {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    setOpen(false);
    setQuery('');
    setSelectedIds(new Set());
    if (onSelectMany) {
      onSelectMany(ids);
    } else if (onSelect) {
      ids.forEach((id) => onSelect(id));
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#161a1d] border border-[#2d343b] hover:border-accent-500/60 text-left flex items-center justify-between gap-2 transition-colors disabled:opacity-50"
      >
        <span className="inline-flex items-center gap-2 text-xs text-slate-300 min-w-0">
          <Link2 className="w-3.5 h-3.5 text-accent-400 shrink-0" />
          <span className="truncate">{placeholder}</span>
          <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">({logs.length})</span>
        </span>
        <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="mt-1.5 rounded-xl bg-[#121518] border border-[#2d343b] shadow-2xl overflow-hidden">
          <div className="p-2 border-b border-[#22272b] flex items-center gap-2 bg-[#161a1d]">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search print log title or filament…"
              className="flex-1 bg-transparent text-xs text-white placeholder:text-slate-500 outline-none"
            />
            {sorted.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    selectedIds.size === sorted.length ? new Set() : new Set(sorted.map(({ lg }) => lg.id))
                  )
                }
                className="px-2 py-0.5 rounded bg-[#101214] border border-[#2d343b] text-[10px] text-slate-300 hover:text-white shrink-0"
              >
                {selectedIds.size === sorted.length ? 'Unselect' : `Select ${sorted.length}`}
              </button>
            )}
            {query && (
              <button type="button" onClick={() => setQuery('')} className="text-slate-500 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[#1f2428]">
            {sorted.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-500">No matching print logs</p>
            ) : (
              sorted.map(({ lg, score }) => {
                const dur = fmtMin(lg.duration_min);
                const checked = selectedIds.has(lg.id);
                return (
                  <div
                    key={lg.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleId(lg.id)}
                    onKeyDown={(e) => {
                      if (e.key === ' ' || e.key === 'Enter') {
                        e.preventDefault();
                        toggleId(lg.id);
                      }
                    }}
                    className={`w-full px-2.5 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                      checked ? 'bg-accent-950/35' : 'hover:bg-[#1c2126]'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                        checked
                          ? 'bg-accent-600 border-accent-500 text-white'
                          : 'border-[#3a424b] bg-[#101214]'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" />}
                    </span>
                    <DualLogThumbs log={lg} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-semibold text-white truncate flex-1">{lg.title}</p>
                        {score >= 0.35 && (
                          <span className="px-1.5 py-0.5 rounded bg-accent-950/50 border border-accent-500/40 text-[10px] font-medium text-accent-300 shrink-0">
                            Match
                          </span>
                        )}
                        {lg.plan_item_id && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-950/40 border border-amber-500/35 text-[10px] text-amber-300 shrink-0">
                            Relink
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 tabular-nums mt-0.5 flex items-center gap-2 flex-wrap">
                        <span className={lg.outcome === 'failed' ? 'text-rose-300' : lg.outcome === 'partial' ? 'text-amber-300' : 'text-emerald-300'}>
                          {lg.outcome}
                        </span>
                        <span>{lg.printed_on || lg.created_at.slice(0, 10)}</span>
                        {dur && <span className="inline-flex items-center gap-0.5"><Clock className="w-3 h-3" />{dur}</span>}
                        {lg.filament_g ? <span className="inline-flex items-center gap-0.5"><Weight className="w-3 h-3" />{lg.filament_g}g</span> : null}
                      </p>
                    </div>
                    {onSelect && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelect(lg.id);
                        }}
                        className="px-2 py-1 rounded-md bg-[#161a1d] border border-[#2d343b] hover:border-accent-500/60 text-[11px] font-medium text-slate-200 hover:text-white shrink-0"
                        title="Link this print right away"
                      >
                        Link
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
          {selectedIds.size > 0 && (
            <div className="p-2 border-t border-[#22272b] bg-[#161a1d] flex items-center justify-between gap-2">
              <span className="text-xs text-slate-300 font-medium tabular-nums">
                {selectedIds.size} plate{selectedIds.size === 1 ? '' : 's'} selected
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="px-2.5 h-7 rounded-lg text-xs text-slate-400 hover:text-white"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={commitSelected}
                  className="px-3 h-7 rounded-lg bg-accent-600 hover:bg-accent-500 text-white text-xs font-semibold disabled:opacity-50"
                >
                  Link {selectedIds.size} print{selectedIds.size === 1 ? '' : 's'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface VisualPlanPickerProps {
  plans: PrintPlanItem[];
  value?: number | null;
  logsByPlanId?: Map<number, PrintLog[]>;
  referenceTitle?: string;
  onChange: (planId: number | null) => void;
  allowClear?: boolean;
  disabled?: boolean;
  placeholder?: string;
}

/** Searchable visual Planned Print picker with cover thumbnail + hover-to-zoom preview + print counts. */
export const VisualPlanPicker: React.FC<VisualPlanPickerProps> = ({
  plans,
  value,
  logsByPlanId,
  referenceTitle,
  onChange,
  allowClear = false,
  disabled = false,
  placeholder = 'Connect to planned print…',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const selected = useMemo(() => plans.find((p) => p.id === value), [plans, value]);

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return plans
      .filter((p) => {
        if (!q) return true;
        return (
          p.title.toLowerCase().includes(q) ||
          (p.group_name || '').toLowerCase().includes(q) ||
          (p.material || '').toLowerCase().includes(q)
        );
      })
      .map((p) => ({
        p,
        score: scoreTitleMatch(p.title, referenceTitle),
      }))
      .sort((a, b) => b.score - a.score);
  }, [plans, query, referenceTitle]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-[#161a1d] border border-[#2d343b] hover:border-accent-500/60 text-left flex items-center justify-between gap-2 transition-colors disabled:opacity-50"
      >
        {selected ? (
          <span className="flex items-center gap-2 min-w-0 flex-1">
            <HoverZoomThumb
              src={selected.image_url}
              sizeClass="w-8 h-8"
              badge="Planned print"
              label={selected.title}
              fallback={<CalendarRange className="w-3.5 h-3.5 text-accent-400" />}
            />
            <span className="min-w-0 flex-1">
              <span className="text-xs font-semibold text-white truncate block">{selected.title}</span>
              <span className="text-[10px] text-slate-400 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: getGroupColor(selected.group_name) }} />
                {selected.group_name} · {selected.scheduled_date || 'Queue'}
              </span>
            </span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-2 text-xs text-slate-300 min-w-0">
            <CalendarRange className="w-3.5 h-3.5 text-accent-400 shrink-0" />
            <span className="truncate">{placeholder}</span>
          </span>
        )}
        <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="mt-1.5 rounded-xl bg-[#121518] border border-[#2d343b] shadow-2xl overflow-hidden">
          <div className="p-2 border-b border-[#22272b] flex items-center gap-2 bg-[#161a1d]">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search planned print, group, or material…"
              className="flex-1 bg-transparent text-xs text-white placeholder:text-slate-500 outline-none"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} className="text-slate-500 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[#1f2428]">
            {allowClear && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setQuery('');
                  onChange(null);
                }}
                className="w-full px-3 py-2 flex items-center justify-between text-xs text-slate-400 hover:bg-[#1c2126]"
              >
                <span>— Not linked —</span>
                {value == null && <Check className="w-3.5 h-3.5 text-accent-400" />}
              </button>
            )}
            {sorted.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-500">No matching planned prints</p>
            ) : (
              sorted.map(({ p, score }) => {
                const ps = summarizePlanLogs(logsByPlanId?.get(p.id) || []);
                const isSelected = p.id === value;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setQuery('');
                      onChange(p.id);
                    }}
                    className={`w-full px-2.5 py-2 flex items-center gap-2.5 text-left hover:bg-[#1c2126] transition-colors ${
                      isSelected ? 'bg-accent-950/25' : ''
                    }`}
                  >
                    <HoverZoomThumb
                      src={p.image_url}
                      sizeClass="w-11 h-11"
                      badge={p.group_name}
                      label={p.title}
                      fallback={<CalendarRange className="w-4 h-4 text-slate-500" />}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-semibold text-white truncate flex-1">{p.title}</p>
                        {score >= 0.35 && (
                          <span className="px-1.5 py-0.5 rounded bg-accent-950/50 border border-accent-500/40 text-[10px] font-medium text-accent-300 shrink-0">
                            Match
                          </span>
                        )}
                        {isSelected && <Check className="w-3.5 h-3.5 text-accent-400 shrink-0" />}
                      </div>
                      <p className="text-[11px] text-slate-400 tabular-nums mt-0.5 flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: getGroupColor(p.group_name) }} />
                          {p.group_name}
                        </span>
                        <span>{p.scheduled_date || 'Queue'}</span>
                        {ps.total > 0 && (
                          <span className="text-emerald-300 font-medium">Printed {ps.succeeded}×</span>
                        )}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
