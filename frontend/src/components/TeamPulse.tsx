import React from 'react';
import { Task } from '../types';
import { useApp, displayName } from '../context/AppContext';
import { Avatar } from './Avatar';
import { assigneeIds } from '../lib/taskUtils';

/** Who's doing what: each person with what they're working on right now. Click to filter. */
export const TeamPulse: React.FC<{
  tasks: Task[];
  selected: number | null;
  onSelect: (id: number | null) => void;
  onOpenTask: (t: Task) => void;
}> = ({ tasks, selected, onSelect, onOpenTask }) => {
  const { users } = useApp();
  if (users.length < 2) return null;

  const rows = users.map((u) => {
    const mine = tasks.filter((t) => !t.is_completed && assigneeIds(t).includes(u.id));
    const doing = mine.filter((t) => t.status === 'in_progress');
    return { u, open: mine.length, doing };
  }).sort((a, b) => b.doing.length - a.doing.length || b.open - a.open);

  return (
    <div className="flex gap-2 overflow-x-auto scrollbar-none pb-2 mb-1" aria-label="Who's doing what">
      {rows.map(({ u, open, doing }) => {
        const active = selected === u.id;
        return (
          <div key={u.id}
            className={`shrink-0 flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-xl border transition-colors ${
              active ? 'border-cyan-500/70 bg-cyan-950/30' : 'border-[#22272b] bg-[#161a1d] hover:border-slate-600'}`}>
            <button onClick={() => onSelect(active ? null : u.id)} className="flex items-center gap-2" aria-pressed={active}
              title={active ? 'Show everyone' : `Show ${displayName(u)}'s tasks`}>
              <Avatar user={u} size="md" showPresence />
              <span className="text-left">
                <span className="block text-xs font-medium text-slate-100 leading-tight">{displayName(u)}</span>
                <span className="block text-[10px] text-slate-500 leading-tight">{open} open</span>
              </span>
            </button>
            {doing[0] ? (
              <button onClick={() => onOpenTask(doing[0])} className="ml-1 max-w-[180px] text-left border-l border-[#2d343b] pl-2" title={doing.map((t) => t.title).join('\n')}>
                <span className="block text-[10px] text-amber-300/90 leading-tight">working on{doing.length > 1 ? ` (${doing.length})` : ''}</span>
                <span className="block text-[11px] text-slate-300 truncate leading-tight">{doing[0].title}</span>
              </button>
            ) : u.status_text ? (
              <span className="ml-1 max-w-[160px] border-l border-[#2d343b] pl-2 text-[11px] text-slate-400 truncate">{u.status_text}</span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
};
