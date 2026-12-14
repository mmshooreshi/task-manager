import React from 'react';
import { ChevronsUp, ChevronUp, Minus, ChevronDown } from 'lucide-react';
import { Comment, Priority, Subtask, Task, TaskStatus } from '../types';

export function parseSubtasks(t: Task): Subtask[] {
  try { return t.subtasks_json ? JSON.parse(t.subtasks_json) : []; } catch { return []; }
}

export function parseComments(t: Task): Comment[] {
  try { return t.comments_json ? JSON.parse(t.comments_json) : []; } catch { return []; }
}

export function tagList(t: Task): string[] {
  return (t.tags || '').split(',').map((s) => s.trim()).filter(Boolean);
}

export function assigneeIds(t: Task): number[] {
  if (t.assignee_ids && t.assignee_ids.length) return t.assignee_ids;
  return t.assignee_id ? [t.assignee_id] : [];
}

/** Deterministic sort inside a Kanban column matching backend tie-breakers. */
export function compareColumnTasks(a: Task, b: Task): number {
  const ord = (a.order_index ?? 0) - (b.order_index ?? 0);
  if (ord !== 0) return ord;
  const dueCmp = (a.due_date || '9999').localeCompare(b.due_date || '9999');
  if (dueCmp !== 0) return dueCmp;
  return b.id - a.id;
}

export const STATUS_META: Record<TaskStatus, { label: string; dot: string }> = {
  backlog: { label: 'Backlog', dot: 'bg-slate-500' },
  todo: { label: 'To do', dot: 'bg-blue-500' },
  in_progress: { label: 'In progress', dot: 'bg-amber-500' },
  review: { label: 'Review', dot: 'bg-purple-500' },
  done: { label: 'Done', dot: 'bg-emerald-500' },
};

const PRIORITY_META: Record<Priority, { label: string; icon: React.ElementType; cls: string }> = {
  urgent: { label: 'Urgent', icon: ChevronsUp, cls: 'text-rose-500' },
  high: { label: 'High', icon: ChevronUp, cls: 'text-orange-400' },
  medium: { label: 'Medium', icon: Minus, cls: 'text-amber-400' },
  low: { label: 'Low', icon: ChevronDown, cls: 'text-slate-500' },
};

export const PriorityIcon: React.FC<{ priority: Priority; withLabel?: boolean }> = ({ priority, withLabel }) => {
  const m = PRIORITY_META[priority] || PRIORITY_META.medium;
  const Icon = m.icon;
  return (
    <span title={`${m.label} priority`} className={`inline-flex items-center gap-1 ${m.cls}`}>
      <Icon className="w-3.5 h-3.5 stroke-[2.5]" />
      {withLabel && <span className="text-xs">{m.label}</span>}
    </span>
  );
};

function localISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Friendly due label + tone: overdue / today / tomorrow / weekday / date. */
export function dueInfo(t: Task): { label: string; tone: 'overdue' | 'today' | 'soon' | 'later' } | null {
  if (!t.due_date) return null;
  const due = t.due_date.split('T')[0];
  const now = new Date();
  const today = localISO(now);
  const tomorrow = localISO(new Date(now.getTime() + 86400000));
  const inAWeek = localISO(new Date(now.getTime() + 6 * 86400000));
  const d = new Date(due + 'T00:00:00');
  if (!t.is_completed && due < today) {
    const days = Math.round((new Date(today + 'T00:00:00').getTime() - d.getTime()) / 86400000);
    return { label: days === 1 ? 'Yesterday' : `${days}d overdue`, tone: 'overdue' };
  }
  if (due === today) return { label: 'Today', tone: 'today' };
  if (due === tomorrow) return { label: 'Tomorrow', tone: 'soon' };
  if (due <= inAWeek) return { label: d.toLocaleDateString(undefined, { weekday: 'short' }), tone: 'soon' };
  return { label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), tone: 'later' };
}

export const DUE_TONE: Record<string, string> = {
  overdue: 'text-rose-300 bg-rose-500/15 border-rose-500/30',
  today: 'text-amber-200 bg-amber-500/15 border-amber-500/30',
  soon: 'text-accent-200 bg-accent-500/10 border-accent-500/20',
  later: 'text-slate-400 bg-transparent border-[#2d343b]',
};

export function timeAgo(iso?: string | null) {
  if (!iso) return '';
  const t = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z').getTime();
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
