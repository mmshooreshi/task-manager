import React, { useState } from 'react';
import { 
  Check, Calendar, ChevronDown, ChevronRight, MoreHorizontal, 
  ChevronsUp, ChevronUp, Minus, Tag as TagIcon, CheckSquare 
} from 'lucide-react';
import { Task, Project, Subtask, Priority } from '../types';
import { useApp } from '../context/AppContext';
import { AvatarStack } from './Avatar';
import { assigneeIds, dueInfo, DUE_TONE } from '../lib/taskUtils';

interface TaskItemProps {
  task: Task;
  project?: Project;
  onToggle: (id: number) => void;
  onEdit: (task: Task) => void;
  onOpenActions: (task: Task) => void;
  onUpdateSubtasks?: (taskId: number, subtasks: Subtask[]) => void;
}

export const TaskItem: React.FC<TaskItemProps> = ({
  task,
  project,
  onToggle,
  onEdit,
  onOpenActions,
  onUpdateSubtasks,
}) => {
  const [expanded, setExpanded] = useState(false);
  const { usersById } = useApp();
  const due = dueInfo(task);
  const people = assigneeIds(task).map((id) => usersById.get(id));

  let subtasks: Subtask[] = [];
  try {
    if (task.subtasks_json) subtasks = JSON.parse(task.subtasks_json);
  } catch {}

  const completedCount = subtasks.filter((s) => s.is_completed).length;

  const handleSubtaskToggle = (subtaskId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onUpdateSubtasks) return;
    const updated = subtasks.map((s) =>
      s.id === subtaskId ? { ...s, is_completed: !s.is_completed } : s
    );
    onUpdateSubtasks(task.id, updated);
  };

  const renderPriorityIcon = (priority: Priority) => {
    switch (priority) {
      case 'urgent':
        return (
          <span title="Urgent">
            <ChevronsUp className="w-4 h-4 text-rose-500 stroke-[2.5]" />
          </span>
        );
      case 'high':
        return (
          <span title="High">
            <ChevronUp className="w-4 h-4 text-orange-400 stroke-[2.5]" />
          </span>
        );
      case 'medium':
        return (
          <span title="Medium">
            <Minus className="w-4 h-4 text-amber-400 stroke-[2.5]" />
          </span>
        );
      case 'low':
        return (
          <span title="Low">
            <ChevronDown className="w-4 h-4 text-slate-500 stroke-[2.5]" />
          </span>
        );
    }
  };


  const statusLabels: Record<string, { label: string; bg: string; text: string }> = {
    backlog: { label: 'Backlog', bg: 'bg-slate-800/80', text: 'text-slate-400' },
    todo: { label: 'To Do', bg: 'bg-blue-950/40', text: 'text-blue-400' },
    in_progress: { label: 'In Progress', bg: 'bg-amber-950/40', text: 'text-amber-400' },
    review: { label: 'Review', bg: 'bg-purple-950/40', text: 'text-purple-400' },
    done: { label: 'Done', bg: 'bg-emerald-950/40', text: 'text-emerald-400' },
  };

  const stConfig = statusLabels[task.status] || statusLabels.todo;

  return (
    <div
      className={`group relative rounded-xl border transition-all ${
        task.is_completed
          ? 'bg-[#121518]/60 border-[#22272b] opacity-60'
          : 'bg-[#1c2127] hover:bg-[#22272b] border-[#2d343b] shadow-sm'
      }`}
    >
      <div className="p-3 flex items-start gap-3">
        {/* Checkbox */}
        <button
          onClick={() => onToggle(task.id)}
          className={`relative before:absolute before:-inset-3 before:content-[""] w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
            task.is_completed
              ? 'bg-emerald-500 border-emerald-500 text-white'
              : 'border-slate-600 hover:border-accent-400 bg-slate-900'
          }`}
          aria-label={task.is_completed ? 'Mark incomplete' : 'Mark complete'}
        >
          {task.is_completed && <Check className="w-3 h-3 stroke-[3]" />}
        </button>

        {/* Content */}
        <div className="flex-1 min-w-0" onClick={() => onEdit(task)}>
          <div className="flex items-center gap-2 flex-wrap mb-1">
            {/* YouTrack Issue Key */}
            <span className="font-mono text-slate-500 font-medium text-xs tracking-tight">
              WAN-{task.id}
            </span>

            {/* Priority Icon */}
            {renderPriorityIcon(task.priority)}

            {/* Status Pill */}
            <span
              className={`text-[11px] font-medium px-2 py-0.5 rounded-md border border-slate-700/60 ${stConfig.bg} ${stConfig.text}`}
            >
              {stConfig.label}
            </span>

            {/* Project Pill */}
            {project && (
              <span
                className="text-[11px] font-medium px-2 py-0.5 rounded-md"
                style={{
                  backgroundColor: `${project.color}20`,
                  color: project.color,
                }}
              >
                {project.name}
              </span>
            )}
          </div>

          {/* Title */}
          <h4
            className={`text-[15px] sm:text-sm font-medium leading-snug break-words ${
              task.is_completed ? 'line-through text-slate-500' : 'text-slate-100'
            }`}
          >
            {task.title}
          </h4>

          {/* Metadata Row */}
          <div className="flex items-center gap-3 mt-2 text-xs text-slate-400 flex-wrap">
            {due && (
              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border ${DUE_TONE[due.tone]}`}>
                <Calendar className="w-3 h-3" />
                <span>{due.label}</span>
              </span>
            )}

            {subtasks.length > 0 && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded(!expanded);
                }}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-accent-400"
              >
                {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                <CheckSquare className="w-3 h-3 text-accent-400" />
                <span>
                  {completedCount}/{subtasks.length}
                </span>
              </button>
            )}

            {task.tags &&
              task.tags.split(',').filter(Boolean).map((t, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 bg-[#121518] border border-[#22272b] px-1.5 py-0.5 rounded text-[11px]"
                >
                  <TagIcon className="w-2.5 h-2.5 text-slate-500" />
                  {t.trim()}
                </span>
              ))}
          </div>
        </div>

        <div className="self-center shrink-0"><AvatarStack users={people} max={3} size="sm" /></div>

        {/* Options Button: Triggers unclipped ActionSheet */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            onOpenActions(task);
          }}
          className="p-2 -m-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/60 transition-colors shrink-0"
          title="Task options"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>

      {/* Expanded Checklist */}
      {expanded && subtasks.length > 0 && (
        <div className="bg-[#101214] border-t border-[#262c33] px-4 py-2.5 space-y-1.5 pl-11 rounded-b-xl">
          {subtasks.map((st) => (
            <div
              key={st.id}
              onClick={(e) => handleSubtaskToggle(st.id, e)}
              className="flex items-center gap-2.5 py-1 text-xs cursor-pointer"
            >
              <div
                className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                  st.is_completed ? 'bg-accent-600 border-accent-500 text-white' : 'border-slate-600'
                }`}
              >
                {st.is_completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
              </div>
              <span
                className={`truncate ${
                  st.is_completed ? 'line-through text-slate-500' : 'text-slate-300'
                }`}
              >
                {st.title}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
