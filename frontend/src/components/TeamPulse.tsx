import React from 'react';
import { Task } from '../types';
import { useApp, displayName } from '../context/AppContext';
import { Avatar } from './Avatar';
import { assigneeIds } from '../lib/taskUtils';

/** Borderless, continuously gliding teammate stream; tap filters by person without jumping to any task. */
export const TeamPulse: React.FC<{
  tasks: Task[];
  selected: number | null;
  onSelect: (id: number | null) => void;
  onOpenTask?: (t: Task) => void;
}> = ({ tasks, selected, onSelect }) => {
  const { users } = useApp();
  if (users.length < 2) return null;

  const rows = users
    .map((u) => {
      const mine = tasks.filter((t) => !t.is_completed && assigneeIds(t).includes(u.id));
      const doing = mine.filter((t) => t.status === 'in_progress');
      return { u, open: mine.length, doing };
    })
    .sort((a, b) => b.doing.length - a.doing.length || b.open - a.open);

  const durationSec = Math.max(14, rows.length * 5.5);

  const renderChip = (item: (typeof rows)[number], keyPrefix: string) => {
    const { u, open, doing } = item;
    const active = selected === u.id;
    const hint = doing[0]?.title || u.status_text || (open > 0 ? `${open} open` : '');
    return (
      <button
        key={`${keyPrefix}-${u.id}`}
        type="button"
        onClick={() => onSelect(active ? null : u.id)}
        aria-pressed={active}
        className={`shrink-0 inline-flex items-center gap-1.5 px-1.5 py-1 rounded-full transition-opacity ${
          active ? 'opacity-100' : 'opacity-85 hover:opacity-100'
        }`}
      >
        <span className={`rounded-full transition-all ${active ? 'ring-2 ring-accent-400 ring-offset-1 ring-offset-[#0d1117]' : ''}`}>
          <Avatar user={u} size="xs" showPresence />
        </span>
        <span className={`text-[11px] font-medium whitespace-nowrap ${active ? 'text-accent-300' : 'text-slate-200'}`}>
          {displayName(u)}
        </span>
        {hint && (
          <span className="text-[10px] text-slate-500 whitespace-nowrap max-w-[82px] truncate">
            · {hint}
          </span>
        )}
      </button>
    );
  };

  return (
    <div
      className="relative overflow-hidden -mx-3 px-3 sm:mx-0 sm:px-0 py-0.5 mb-1 shrink-0 select-none"
      style={{
        maskImage: 'linear-gradient(to right, transparent 0%, black 18px, black calc(100% - 18px), transparent 100%)',
        WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 18px, black calc(100% - 18px), transparent 100%)',
      }}
      aria-label="Teammates"
    >
      <div className="overflow-x-auto scrollbar-none overscroll-x-contain">
        <div
          className="team-marquee-track inline-flex items-center gap-3 w-max"
          style={{ animationDuration: `${durationSec}s` }}
        >
          {rows.map((r) => renderChip(r, 'a'))}
          {rows.map((r) => renderChip(r, 'b'))}
        </div>
      </div>
    </div>
  );
};
