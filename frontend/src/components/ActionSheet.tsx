import React from 'react';
import { X, Edit3, Trash2, CheckCircle2, ArrowRightCircle, Copy } from 'lucide-react';
import { Task, TaskStatus } from '../types';

interface ActionSheetProps {
  task: Task | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (task: Task) => void;
  onDelete: (taskId: number) => void;
  onToggleComplete: (taskId: number) => void;
  onMoveStatus: (taskId: number, newStatus: TaskStatus) => void;
}

const statusOptions: { id: TaskStatus; label: string }[] = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'To Do' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'review', label: 'In Review' },
  { id: 'done', label: 'Done' },
];

export const ActionSheet: React.FC<ActionSheetProps> = ({
  task,
  isOpen,
  onClose,
  onEdit,
  onDelete,
  onToggleComplete,
  onMoveStatus,
}) => {
  if (!isOpen || !task) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm animate-in fade-in duration-150">
      {/* Click outside backdrop */}
      <div className="absolute inset-0" onClick={onClose} />

      {/* Sheet Container */}
      <div
        className="relative z-10 w-full sm:max-w-md bg-[#161a1d] border border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl p-5 pb-safe animate-in slide-in-from-bottom duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle for mobile */}
        <div className="sm:hidden w-10 h-1 bg-slate-700 rounded-full mx-auto mb-4" />

        {/* Task Title Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="min-w-0">
            <span className="text-[11px] font-mono text-cyan-400 font-bold tracking-wider">
              WAN-{task.id}
            </span>
            <h3 className="text-sm font-semibold text-slate-100 truncate mt-0.5">
              {task.title}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {task.can_edit === false && (
          <p className="py-4 text-xs text-slate-400">You can read and comment on this task, but not change it. Ask the project owner for editor access.</p>
        )}
        {task.can_edit !== false && <>
        {/* Move Column Section */}
        <div className="py-3 border-b border-slate-800">
          <label className="block text-[11px] font-medium text-slate-400 mb-2 flex items-center gap-1.5">
            <ArrowRightCircle className="w-3.5 h-3.5 text-cyan-400" /> Move to status:
          </label>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {statusOptions.map((opt) => (
              <button
                key={opt.id}
                onClick={() => {
                  onMoveStatus(task.id, opt.id);
                  onClose();
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  task.status === opt.id
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-semibold'
                    : 'bg-[#22272b] hover:bg-slate-800 text-slate-300 border border-slate-700/60'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Primary Actions List */}
        <div className="py-2 space-y-1">
          <button
            onClick={() => {
              onEdit(task);
              onClose();
            }}
            className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-800/80 transition-colors"
          >
            <Edit3 className="w-4 h-4 text-slate-400" />
            <span>Edit details & checklist</span>
          </button>

          <button
            onClick={() => {
              onToggleComplete(task.id);
              onClose();
            }}
            className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-xs font-medium text-slate-200 hover:bg-slate-800/80 transition-colors"
          >
            <CheckCircle2
              className={`w-4 h-4 ${task.is_completed ? 'text-emerald-400' : 'text-slate-400'}`}
            />
            <span>{task.is_completed ? 'Mark as Incomplete' : 'Mark as Done'}</span>
          </button>

          <button
            onClick={() => {
              if (window.confirm(`Delete "${task.title}"? This can't be undone.`)) {
                onDelete(task.id);
                onClose();
              }
            }}
            className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-xs font-medium text-rose-400 hover:bg-rose-500/10 transition-colors"
          >
            <Trash2 className="w-4 h-4 text-rose-400" />
            <span>Delete task</span>
          </button>
        </div>
        </>}
      </div>
    </div>
  );
};
