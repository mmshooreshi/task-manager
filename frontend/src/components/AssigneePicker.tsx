import React from 'react';
import { Check } from 'lucide-react';
import { useApp, displayName } from '../context/AppContext';
import { Avatar } from './Avatar';

/** Tap people to assign them; first picked is the lead. */
export const AssigneePicker: React.FC<{ value: number[]; onChange: (ids: number[]) => void }> = ({ value, onChange }) => {
  const { users, user } = useApp();
  const sorted = [...users].sort((a, b) => (a.id === user?.id ? -1 : b.id === user?.id ? 1 : 0));
  const toggle = (id: number) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div className="flex flex-wrap gap-1.5">
      {sorted.map((u) => {
        const on = value.includes(u.id);
        return (
          <button key={u.id} type="button" onClick={() => toggle(u.id)} aria-pressed={on}
            className={`inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full border text-xs transition-colors ${
              on ? 'border-accent-500/70 bg-accent-950/40 text-white' : 'border-[#2d343b] bg-[#101214] text-slate-400 hover:text-slate-200'}`}>
            <Avatar user={u} size="xs" />
            {displayName(u)}{u.id === user?.id && ' (me)'}
            {on && <Check className="w-3 h-3 text-accent-400" />}
          </button>
        );
      })}
    </div>
  );
};
