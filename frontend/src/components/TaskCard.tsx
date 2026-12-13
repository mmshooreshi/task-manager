import React from 'react';
import { MoreHorizontal, CheckSquare, Calendar, MessageSquare, Check, Lock } from 'lucide-react';
import { Project, Task } from '../types';
import { useApp } from '../context/AppContext';
import { AvatarStack } from './Avatar';
import { assigneeIds, dueInfo, DUE_TONE, parseComments, parseSubtasks, PriorityIcon, tagList } from '../lib/taskUtils';

/** A board card: everything you need at a glance, details on click. */
export const TaskCard: React.FC<{
  task: Task;
  project?: Project;
  isDragging?: boolean;
  onOpen: () => void;
  onOpenActions: () => void;
  onToggle: () => void;
}> = ({ task, project, isDragging, onOpen, onOpenActions, onToggle }) => {
  const { usersById } = useApp();
  const subtasks = parseSubtasks(task);
  const done = subtasks.filter((s) => s.is_completed).length;
  const comments = parseComments(task).length;
  const due = dueInfo(task);
  const tags = tagList(task);
  const people = assigneeIds(task).map((id) => usersById.get(id));
  const editable = task.can_edit !== false;
  const working = task.status === 'in_progress' && people.length > 0;

  return (
    <div
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}
      tabIndex={0}
      role="button"
      aria-label={`Open ${task.title}`}
      className={`group relative bg-[#161a1d] hover:bg-[#1c2127] border rounded-lg p-3 transition-[border-color,background-color,transform] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
        editable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} ${
        isDragging ? 'shadow-xl shadow-black/40 ring-2 ring-accent-500/80 z-50 border-accent-500/50' : 'border-[#22272b] hover:border-[#2d343b] active:scale-[0.99]'}`}
    >
      <div className="flex items-center gap-1.5 mb-1.5 text-xs">
        <PriorityIcon priority={task.priority} />
        <span className="font-mono text-slate-500 font-medium">WAN-{task.id}</span>
        {project && (
          <span className="inline-flex items-center gap-1.5 truncate max-w-[120px] text-slate-400">
            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: project.color }} />
            <span className="truncate">{project.name}</span>
          </span>
        )}
        {!editable && <Lock className="w-3 h-3 text-slate-500" aria-label="Read only" />}
        <span className="flex-1" />
        <button
          onClick={(e) => { e.stopPropagation(); onOpenActions(); }}
          className="p-2 -m-2 rounded-lg text-slate-500 sm:opacity-60 group-hover:opacity-100 hover:text-white hover:bg-slate-700/60"
          aria-label="Task options"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>

      <p className={`text-sm sm:text-[13px] font-medium leading-snug break-words ${task.is_completed ? 'line-through text-slate-500' : 'text-slate-100'}`}>
        {task.title}
      </p>
      {task.description && (
        <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed whitespace-pre-line">{task.description}</p>
      )}

      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-2">
          {tags.slice(0, 4).map((t) => (
            <span key={t} className="px-1.5 py-0.5 rounded-md bg-[#101214] border border-[#2d343b] text-[11px] text-slate-300">#{t}</span>
          ))}
          {tags.length > 4 && <span className="text-[11px] text-slate-500">+{tags.length - 4}</span>}
        </div>
      )}

      {subtasks.length > 0 && (
        <div className="mt-2.5 flex items-center gap-2">
          <div className="flex-1 bg-[#101214] h-1.5 rounded-full overflow-hidden">
            <div className={`h-full transition-all ${done === subtasks.length ? 'bg-emerald-500' : 'bg-accent-500'}`}
              style={{ width: `${(done / subtasks.length) * 100}%` }} />
          </div>
          <span className="text-[11px] text-slate-400 tabular-nums flex items-center gap-1"><CheckSquare className="w-3 h-3" />{done}/{subtasks.length}</span>
        </div>
      )}

      <div className="flex items-center gap-2 mt-2.5 text-[11px] text-slate-400">
        {due && (
          <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border ${DUE_TONE[due.tone]}`}>
            <Calendar className="w-3 h-3" />{due.label}
          </span>
        )}
        {comments > 0 && <span className="inline-flex items-center gap-1"><MessageSquare className="w-3 h-3" />{comments}</span>}
        <span className="flex-1" />
        {working && <span className="text-amber-300/90 text-[11px] font-medium">working</span>}
        <AvatarStack users={people} max={3} size="sm" />
        {editable && (
          <button
            onClick={(e) => { e.stopPropagation(); onToggle(); }}
            className={`w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ${
              task.is_completed ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-600 hover:border-accent-400 bg-slate-900'}`}
            aria-label={task.is_completed ? 'Mark not done' : 'Mark done'}
          >
            {task.is_completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
          </button>
        )}
      </div>
    </div>
  );
};
