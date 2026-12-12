import React, { useState, useEffect } from 'react';
import { 
  X, Plus, Trash2, Calendar, Folder, Check, 
  ChevronsUp, ChevronUp, Minus, ChevronDown 
} from 'lucide-react';
import { Task, Project, Priority, TaskStatus, Subtask } from '../types';
import { AssigneePicker } from './AssigneePicker';
import { assigneeIds } from '../lib/taskUtils';
import { useApp } from '../context/AppContext';

interface TaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (taskData: Partial<Task>) => void;
  onDelete?: (id: number) => void;
  initialTask?: Task | null;
  projects: Project[];
  defaultProjectId?: number | null;
  defaultStatus?: TaskStatus;
}

const priorities: { id: Priority; label: string; icon: any; color: string }[] = [
  { id: 'urgent', label: 'Urgent', icon: ChevronsUp, color: 'text-rose-500' },
  { id: 'high', label: 'High', icon: ChevronUp, color: 'text-orange-400' },
  { id: 'medium', label: 'Medium', icon: Minus, color: 'text-amber-400' },
  { id: 'low', label: 'Low', icon: ChevronDown, color: 'text-slate-400' },
];

const statuses: { id: TaskStatus; label: string }[] = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'To Do' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'review', label: 'In Review' },
  { id: 'done', label: 'Done' },
];

export const TaskModal: React.FC<TaskModalProps> = ({
  isOpen,
  onClose,
  onSave,
  onDelete,
  initialTask,
  projects,
  defaultProjectId,
  defaultStatus,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState<number | null>(null);
  const [priority, setPriority] = useState<Priority>('medium');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [dueDate, setDueDate] = useState('');
  const [tags, setTags] = useState('');
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [assignees, setAssignees] = useState<number[]>([]);
  const { user } = useApp();
  const editableProjects = projects.filter((p) => !p.my_role || p.my_role !== 'viewer');

  useEffect(() => {
    if (initialTask) {
      setTitle(initialTask.title);
      setDescription(initialTask.description || '');
      setProjectId(initialTask.project_id || null);
      setPriority(initialTask.priority || 'medium');
      setStatus(initialTask.status || 'todo');
      setDueDate(initialTask.due_date ? initialTask.due_date.split('T')[0] : '');
      setTags(initialTask.tags || '');
      setAssignees(assigneeIds(initialTask));
      try {
        setSubtasks(initialTask.subtasks_json ? JSON.parse(initialTask.subtasks_json) : []);
      } catch {
        setSubtasks([]);
      }
    } else {
      setTitle('');
      setDescription('');
      const fallback = projects.find((p) => p.my_role !== 'viewer');
      setProjectId(defaultProjectId || (fallback ? fallback.id : null));
      setAssignees(user ? [user.id] : []);
      setPriority('medium');
      setStatus(defaultStatus || 'todo');
      setDueDate('');
      setTags('');
      setSubtasks([]);
    }
  }, [initialTask?.id, isOpen]); // only reset when opened, not on every background sync

  if (!isOpen) return null;

  const handleAddSubtask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubtaskTitle.trim()) return;
    const newSt: Subtask = {
      id: Math.random().toString(36).substring(2, 9),
      title: newSubtaskTitle.trim(),
      is_completed: false,
    };
    setSubtasks([...subtasks, newSt]);
    setNewSubtaskTitle('');
  };

  const handleRemoveSubtask = (id: string) => {
    setSubtasks(subtasks.filter((s) => s.id !== id));
  };

  const handleToggleSubtask = (id: string) => {
    setSubtasks(
      subtasks.map((s) => (s.id === id ? { ...s, is_completed: !s.is_completed } : s))
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    onSave({
      id: initialTask ? initialTask.id : undefined,
      title: title.trim(),
      description: description.trim() || null,
      project_id: projectId,
      priority,
      status,
      is_completed: status === 'done',
      due_date: dueDate || null,
      tags: tags.trim() || '',
      subtasks_json: JSON.stringify(subtasks),
      assignee_ids: assignees,
      assignee_id: assignees[0] ?? null,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className="w-full sm:max-w-xl bg-[#161a1d] border border-slate-800 rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#22272b]">
          <div className="flex items-center gap-2">
            {initialTask && (
              <span className="font-mono text-cyan-400 font-bold text-xs bg-cyan-950/40 px-2 py-0.5 rounded border border-cyan-800/40">
                WAN-{initialTask.id}
              </span>
            )}
            <h2 className="text-sm font-semibold text-white">
              {initialTask ? 'Edit Issue' : 'Create Issue'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Title */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
              Summary
            </label>
            <input
              type="text"
              required
              autoFocus
              placeholder="What needs to be done?"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-[#101214] border border-[#2d343b] rounded-xl px-3.5 py-2.5 text-sm font-medium text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* Status & Priority Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Status */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="w-full bg-[#101214] border border-[#2d343b] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              >
                {statuses.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Priority */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                Priority
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {priorities.map((p) => {
                  const Icon = p.icon;
                  return (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => setPriority(p.id)}
                      className={`py-1.5 px-2 rounded-xl text-xs font-medium border flex items-center justify-center gap-1 transition-all ${
                        priority === p.id
                          ? 'bg-[#22272b] border-cyan-500 text-white font-semibold'
                          : 'bg-[#101214] border-[#2d343b] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${p.color}`} />
                      <span className="hidden xs:inline">{p.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
              Description
            </label>
            <textarea
              placeholder="Add acceptance criteria, technical details, or checklist notes..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full bg-[#101214] border border-[#2d343b] rounded-xl p-3 text-xs sm:text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500 resize-none font-sans"
            />
          </div>

          {/* Project & Due Date Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1 flex items-center gap-1">
                <Folder className="w-3.5 h-3.5" /> Project
              </label>
              <select
                value={projectId || ''}
                onChange={(e) => setProjectId(e.target.value ? Number(e.target.value) : null)}
                className="w-full bg-[#101214] border border-[#2d343b] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              >
                <option value="">Default (No Project)</option>
                {editableProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" /> Due Date
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full bg-[#101214] border border-[#2d343b] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Who's on it */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5">Who's on it</label>
            <AssigneePicker value={assignees} onChange={setAssignees} />
          </div>

          {/* Subtask Checklist (Trello-style) */}
          <div className="pt-2 border-t border-[#22272b]">
            <div className="flex items-center justify-between mb-2">
              <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Checklist ({subtasks.filter((s) => s.is_completed).length}/{subtasks.length})
              </label>
            </div>

            {subtasks.length > 0 && (
              <div className="space-y-1.5 mb-2.5 max-h-36 overflow-y-auto">
                {subtasks.map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#101214] border border-[#22272b]"
                  >
                    <div
                      onClick={() => handleToggleSubtask(st.id)}
                      className="flex items-center gap-2 flex-1 cursor-pointer min-w-0"
                    >
                      <div
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          st.is_completed ? 'bg-cyan-600 border-cyan-500 text-white' : 'border-slate-600'
                        }`}
                      >
                        {st.is_completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                      <span
                        className={`text-xs truncate ${
                          st.is_completed ? 'line-through text-slate-500' : 'text-slate-200'
                        }`}
                      >
                        {st.title}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveSubtask(st.id)}
                      className="text-slate-500 hover:text-rose-400 p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Add checklist item and press Enter..."
                value={newSubtaskTitle}
                onChange={(e) => setNewSubtaskTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSubtask(e);
                  }
                }}
                className="flex-1 bg-[#101214] border border-[#2d343b] rounded-xl px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={handleAddSubtask}
                className="p-1.5 bg-[#22272b] hover:bg-slate-700 text-slate-200 rounded-xl border border-slate-700"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </form>

        {/* Footer Actions */}
        <div className="flex items-center justify-between px-5 py-3.5 border-t border-[#22272b] bg-[#101214] pb-safe">
          {initialTask && onDelete ? (
            <button
              type="button"
              onClick={() => {
                onDelete(initialTask.id);
                onClose();
              }}
              className="text-rose-400 hover:text-rose-300 text-xs font-semibold flex items-center gap-1.5 py-1.5 px-2.5 rounded-lg hover:bg-rose-500/10"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="text-xs font-medium text-slate-400 hover:text-slate-200 px-3 py-1.5"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold px-4 py-2 rounded-xl shadow-sm active:scale-95 transition-transform"
            >
              {initialTask ? 'Save Changes' : 'Create Issue'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
