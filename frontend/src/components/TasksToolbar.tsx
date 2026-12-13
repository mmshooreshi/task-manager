import React, { useEffect, useRef, useState } from 'react';
import {
  Kanban, List, CalendarDays, UserCheck, Search, Plus, FolderKanban, Columns3, Check,
} from 'lucide-react';
import { Project, TaskStatus, ViewType } from '../types';

const VIEWS: { id: ViewType; label: string; icon: React.ElementType }[] = [
  { id: 'board', label: 'Board', icon: Kanban },
  { id: 'list', label: 'List', icon: List },
  { id: 'today', label: 'Today', icon: CalendarDays },
  { id: 'mine', label: 'Mine', icon: UserCheck },
];

const STATUS_ITEMS: { id: TaskStatus; label: string; dot: string }[] = [
  { id: 'backlog', label: 'Backlog', dot: 'bg-slate-400' },
  { id: 'todo', label: 'To Do', dot: 'bg-sky-400' },
  { id: 'in_progress', label: 'In Progress', dot: 'bg-amber-400' },
  { id: 'review', label: 'Review', dot: 'bg-purple-400' },
  { id: 'done', label: 'Done', dot: 'bg-emerald-400' },
];

export const TasksToolbar: React.FC<{
  currentView: ViewType;
  onViewChange: (v: ViewType) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenNewTask: () => void;
  canCreate: boolean;
  projects: Project[];
  allTaskCount: number;
  selectedProjectId: number | null;
  onSelectProject: (id: number | null) => void;
  onNewProject: () => void;
  visibleCols: TaskStatus[];
  onToggleCol: (col: TaskStatus) => void;
  showStatusBar: boolean;
  onToggleStatusBar: () => void;
}> = ({
  currentView,
  onViewChange,
  searchQuery,
  onSearchChange,
  onOpenNewTask,
  canCreate,
  projects,
  allTaskCount,
  selectedProjectId,
  onSelectProject,
  onNewProject,
  visibleCols,
  onToggleCol,
  showStatusBar,
  onToggleStatusBar,
}) => {
  const searchRef = useRef<HTMLInputElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [openMenu, setOpenMenu] = useState<'project' | 'columns' | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(target.tagName)) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, []);

  const activeProject = projects.find((p) => p.id === selectedProjectId) || null;
  const colsCustomized = visibleCols.length < STATUS_ITEMS.length || showStatusBar;

  return (
    <div className="shrink-0 flex items-center gap-1.5 sm:gap-2 mb-1.5 sm:mb-2 relative" ref={popRef}>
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
        <input ref={searchRef} value={searchQuery} onChange={(e) => onSearchChange(e.target.value)} placeholder="Search…"
          aria-label="Search tasks"
          className="w-full bg-[#161a1d] border border-[#22272b] rounded-lg pl-9 sm:pl-8 pr-3 h-9 sm:h-8 text-sm sm:text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-500" />
      </div>

      {/* Minimal Project Filter Icon + Popover */}
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => setOpenMenu((m) => (m === 'project' ? null : 'project'))}
          title={activeProject ? `Project: ${activeProject.name}` : 'Filter by project'}
          aria-label="Filter by project"
          aria-expanded={openMenu === 'project'}
          className={`relative inline-flex items-center justify-center gap-1.5 h-9 sm:h-8 rounded-lg border transition-colors ${
            activeProject
              ? 'px-2.5 border-accent-500/60 bg-accent-950/30 text-white'
              : 'w-9 sm:w-8 border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'
          }`}
        >
          {activeProject ? (
            <>
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: activeProject.color }} />
              <span className="text-xs font-medium max-w-[80px] truncate">{activeProject.name}</span>
            </>
          ) : (
            <FolderKanban className="w-4 h-4" />
          )}
        </button>

        {openMenu === 'project' && (
          <div className="absolute right-0 mt-1.5 w-52 rounded-xl border border-[#2d343b] bg-[#161a1d] shadow-xl shadow-black/40 p-1.5 z-40 space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onSelectProject(null);
                setOpenMenu(null);
              }}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 sm:py-1.5 rounded-lg text-xs transition-colors ${
                selectedProjectId === null ? 'bg-accent-950/35 text-accent-300 font-semibold' : 'text-slate-200 hover:bg-[#22272b]'
              }`}
            >
              <span>All Projects ({allTaskCount})</span>
              {selectedProjectId === null && <Check className="w-3.5 h-3.5" />}
            </button>
            {projects.map((proj) => {
              const active = selectedProjectId === proj.id;
              return (
                <button
                  key={proj.id}
                  type="button"
                  onClick={() => {
                    onSelectProject(active ? null : proj.id);
                    setOpenMenu(null);
                  }}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 sm:py-1.5 rounded-lg text-xs transition-colors ${
                    active ? 'bg-accent-950/35 text-accent-300 font-semibold' : 'text-slate-200 hover:bg-[#22272b]'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: proj.color }} />
                  <span className="flex-1 text-left truncate">{proj.name}</span>
                  {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
            <div className="border-t border-[#22272b] pt-1 mt-1">
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onNewProject();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 sm:py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-[#22272b]"
              >
                <Plus className="w-3.5 h-3.5 text-accent-400" /> New project
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Minimal Status Bar & Columns Selector Icon */}
      {currentView === 'board' && (
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'columns' ? null : 'columns'))}
            title="Show/hide statuses & jump bar"
            aria-label="Board columns & status bar"
            aria-expanded={openMenu === 'columns'}
            className={`relative w-9 sm:w-8 h-9 sm:h-8 inline-flex items-center justify-center rounded-lg border transition-colors ${
              colsCustomized
                ? 'border-accent-500/60 bg-accent-950/30 text-accent-300'
                : 'border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Columns3 className="w-4 h-4" />
          </button>

          {openMenu === 'columns' && (
            <div className="absolute right-0 mt-1.5 w-52 rounded-xl border border-[#2d343b] bg-[#161a1d] shadow-xl shadow-black/40 p-1.5 z-40 space-y-1">
              <button
                type="button"
                onClick={onToggleStatusBar}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 sm:py-1.5 rounded-lg text-xs text-slate-200 hover:bg-[#22272b]"
              >
                <span>Status quick bar</span>
                <span
                  className={`w-4 h-4 rounded border flex items-center justify-center ${
                    showStatusBar ? 'bg-accent-600 border-accent-500 text-white' : 'border-slate-600'
                  }`}
                >
                  {showStatusBar && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
              </button>
              <div className="border-t border-[#22272b] pt-1">
                <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Visible Columns
                </p>
                {STATUS_ITEMS.map((st) => {
                  const shown = visibleCols.includes(st.id);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => onToggleCol(st.id)}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-[#22272b]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                        {st.label}
                      </span>
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center ${
                          shown ? 'bg-accent-600 border-accent-500 text-white' : 'border-slate-600'
                        }`}
                      >
                        {shown && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex-1 hidden sm:block" />
      {canCreate && (
        <button onClick={onOpenNewTask} className="hidden sm:inline-flex items-center gap-1.5 bg-accent-600 hover:bg-accent-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg active:scale-95">
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" /> New task
        </button>
      )}
    </div>
  );
};
