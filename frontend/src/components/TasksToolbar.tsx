import React, { useEffect, useRef } from 'react';
import { Kanban, List, CalendarDays, UserCheck, Search, Plus } from 'lucide-react';
import { ViewType } from '../types';

const VIEWS: { id: ViewType; label: string; icon: React.ElementType }[] = [
  { id: 'board', label: 'Board', icon: Kanban },
  { id: 'list', label: 'List', icon: List },
  { id: 'today', label: 'Today', icon: CalendarDays },
  { id: 'mine', label: 'Mine', icon: UserCheck },
];

export const TasksToolbar: React.FC<{
  currentView: ViewType;
  onViewChange: (v: ViewType) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenNewTask: () => void;
  canCreate: boolean;
}> = ({ currentView, onViewChange, searchQuery, onSearchChange, onOpenNewTask, canCreate }) => {
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(target.tagName)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex items-center gap-2 mb-3">
      <div className="hidden sm:flex items-center bg-[#161a1d] p-1 rounded-xl border border-[#22272b] text-xs" role="tablist" aria-label="Views">
        {VIEWS.map(({ id, label, icon: Icon }) => (
          <button key={id} role="tab" aria-selected={currentView === id} onClick={() => onViewChange(id)}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg font-medium transition-colors ${
              currentView === id ? 'bg-accent-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>
      <div className="relative flex-1 sm:max-w-sm">
        <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input ref={searchRef} value={searchQuery} onChange={(e) => onSearchChange(e.target.value)} placeholder="Search tasks, tags, people…  ( / )"
          aria-label="Search tasks"
          className="w-full bg-[#161a1d] border border-[#22272b] rounded-lg pl-9 sm:pl-8 pr-3 h-10 sm:h-8 text-sm sm:text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-500" />
      </div>
      <div className="flex-1 hidden sm:block" />
      {canCreate && (
        <button onClick={onOpenNewTask} className="hidden sm:inline-flex items-center gap-1.5 bg-accent-600 hover:bg-accent-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg active:scale-95">
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" /> New task
        </button>
      )}
    </div>
  );
};
