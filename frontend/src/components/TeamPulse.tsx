import React, { useEffect, useMemo, useRef } from 'react';
import { Task } from '../types';
import { useApp, displayName } from '../context/AppContext';
import { Avatar } from './Avatar';
import { assigneeIds } from '../lib/taskUtils';

/** Sleek infinite-loop teammate strip: auto-glides seamlessly & swipes endlessly in either direction without hitting an end. */
export const TeamPulse: React.FC<{
  tasks: Task[];
  selected: number | null;
  onSelect: (id: number | null) => void;
  onOpenTask?: (t: Task) => void;
}> = ({ tasks, selected, onSelect }) => {
  const { users } = useApp();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const segWidthRef = useRef(0);
  const interactingRef = useRef(false);
  const resumeAtRef = useRef(0);
  const fracRef = useRef(0);

  const rows = useMemo(() => {
    if (users.length < 2) return [];
    return users
      .map((u) => {
        const mine = tasks.filter((t) => !t.is_completed && assigneeIds(t).includes(u.id));
        const doing = mine.filter((t) => t.status === 'in_progress');
        return { u, open: mine.length, doing };
      })
      .sort((a, b) => b.doing.length - a.doing.length || b.open - a.open);
  }, [users, tasks]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || rows.length === 0) return;

    const measure = () => {
      const seg = el.scrollWidth / 4;
      if (seg > 0) {
        const prev = segWidthRef.current;
        segWidthRef.current = seg;
        if (prev === 0 || el.scrollLeft < seg * 0.25) {
          el.scrollLeft = seg * 1.5;
        }
      }
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(48, now - lastTs);
      lastTs = now;

      const seg = segWidthRef.current;
      const canScroll = el.scrollWidth > el.clientWidth + 4;
      if (!reducedMotion && canScroll && seg > 0 && !interactingRef.current && now >= resumeAtRef.current) {
        // Gentle ~24px/s glide using sub-pixel accumulator so high-refresh screens stay silk-smooth
        fracRef.current += (dt / 1000) * 24;
        if (fracRef.current >= 1) {
          const step = Math.floor(fracRef.current);
          fracRef.current -= step;
          el.scrollLeft += step;
          const upBound = Math.min(seg * 2.5, el.scrollWidth - el.clientWidth - 4);
          if (el.scrollLeft >= upBound) {
            el.scrollLeft -= seg;
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [rows.length]);

  if (rows.length === 0) return null;

  const handleScroll = () => {
    const el = scrollerRef.current;
    const seg = segWidthRef.current;
    if (!el || seg <= 0 || el.scrollWidth <= el.clientWidth + 4) return;
    const upBound = Math.min(seg * 2.5, el.scrollWidth - el.clientWidth - 4);
    if (el.scrollLeft < seg * 0.5) {
      el.scrollLeft += seg;
    } else if (el.scrollLeft > upBound) {
      el.scrollLeft -= seg;
    }
  };

  const pause = () => {
    interactingRef.current = true;
  };
  const scheduleResume = (delayMs = 950) => {
    interactingRef.current = false;
    resumeAtRef.current = performance.now() + delayMs;
  };

  const renderChip = (item: (typeof rows)[number], keyPrefix: string) => {
    const { u, doing } = item;
    const active = selected === u.id;
    const activeNote = doing[0]?.title || u.status_text || '';
    const isBusy = doing.length > 0;

    return (
      <button
        key={`${keyPrefix}-${u.id}`}
        type="button"
        onClick={() => onSelect(active ? null : u.id)}
        aria-pressed={active}
        className={`shrink-0 inline-flex items-center gap-2 px-2.5 py-1 rounded-full transition-colors ${
          active
            ? 'bg-accent-950/35 ring-1 ring-accent-500/50 text-white'
            : 'hover:bg-[#161a1d]/80 text-slate-200'
        }`}
      >
        <span
          className={`relative rounded-full transition-all ${
            active
              ? 'ring-2 ring-accent-400 ring-offset-1 ring-offset-[#0d1117]'
              : isBusy
              ? 'ring-1 ring-amber-400/50 ring-offset-1 ring-offset-[#0d1117]'
              : ''
          }`}
        >
          <Avatar user={u} size="xs" showPresence />
        </span>

        <span className="flex items-center gap-1.5 min-w-0">
          <span className={`text-[11px] font-medium whitespace-nowrap ${active ? 'text-accent-300 font-semibold' : 'text-slate-200'}`}>
            {displayName(u)}
          </span>
          {activeNote && (
            <span className="text-[10px] text-slate-400 whitespace-nowrap max-w-[78px] truncate">
              · {activeNote}
            </span>
          )}
        </span>
      </button>
    );
  };

  return (
    <div className="shrink-0 -mx-3 sm:-mx-6 mb-1 select-none">
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        onTouchStart={pause}
        onTouchEnd={() => scheduleResume(1000)}
        onMouseEnter={pause}
        onMouseLeave={() => scheduleResume(500)}
        onWheel={() => {
          resumeAtRef.current = performance.now() + 1200;
        }}
        className="flex items-center overflow-x-auto scrollbar-none py-1.5 px-2"
        aria-label="Teammates"
      >
        <div className="inline-flex items-center gap-1.5 w-max pr-1.5">
          {rows.map((r) => renderChip(r, 'a'))}
          {rows.map((r) => renderChip(r, 'b'))}
          {rows.map((r) => renderChip(r, 'c'))}
          {rows.map((r) => renderChip(r, 'd'))}
        </div>
      </div>
    </div>
  );
};
