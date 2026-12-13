import React from 'react';
import { Task } from '../types';
import { useApp, displayName } from '../context/AppContext';
import { Avatar } from './Avatar';
import { assigneeIds } from '../lib/taskUtils';

/** Who's doing what: ultra-compact single-line teammate chips with free horizontal glide. */
export const TeamPulse: React.FC<{
  tasks: Task[];
  selected: number | null;
  onSelect: (id: number | null) => void;
  onOpenTask: (t: Task) => void;
}> = ({ tasks, selected, onSelect, onOpenTask }) => {
  const { users } = useApp();
  if (users.length < 2) return null;

  const rows = users
    .map((u) => {
      const mine = tasks.filter((t) => !t.is_completed && assigneeIds(t).includes(u.id));
      const doing = mine.filter((t) => t.status === 'in_progress');
      return { u, open: mine.length, doing };
    })
    .sort((a, b) => b.doing.length - a.doing.length || b.open - a.open);

  return (
    <div
      className="flex items-center gap-1.5 overflow-x-auto scrollbar-none -mx-3 px-3 sm:mx-0 sm:px-0 pb-1.5 mb-1 overscroll-x-contain"
      style={{ WebkitOverflowScrolling: 'touch' }}
      aria-label="Who's doing what"
    >
      {rows.map(({ u, open, doing }) => {
        const active = selected === u.id;
        const snippet = doing[0]?.title || u.status_text || '';
        return (
          <div
            key={u.id}
            className={`shrink-0 inline-flex items-center gap-1.5 pl-1 pr-2 h-8 rounded-full border transition-colors ${
              active
                ? 'border-accent-500/70 bg-accent-950/35 text-white'
                : 'border-[#22272b] bg-[#161a1d] hover:border-slate-600'
            }`}
          >
            <button
              type="button"
              onClick={() => onSelect(active ? null : u.id)}
              className="inline-flex items-center gap-1.5 min-w-0"
              aria-pressed={active}
              title={active ? 'Show everyone' : `Filter by ${displayName(u)} (${open} open)`}
            >
              <Avatar user={u} size="xs" showPresence />
              <span className="text-[11px] font-medium text-slate-100 whitespace-nowrap max-w-[74px] truncate">
                {displayName(u)}
              </span>
              <span className="text-[10px] leading-none text-slate-400 bg-[#101214] border border-[#22272b] px-1.5 py-0.5 rounded-full tabular-nums">
                {open}
              </span>
            </button>
            {snippet && (
              <button
                type="button"
                onClick={() => (doing[0] ? onOpenTask(doing[0]) : onSelect(active ? null : u.id))}
                className="border-l border-[#2d343b] pl-1.5 text-[10px] text-amber-300/90 max-w-[72px] truncate leading-none hover:underline"
                title={doing[0] ? `Working on: ${doing[0].title}` : snippet}
              >
                {snippet}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
};
