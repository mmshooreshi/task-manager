import React, { useEffect, useState } from 'react';
import { X, Pencil, Check, Calendar, Send, Folder, UserRound, Lock } from 'lucide-react';
import { Project, Subtask, Task, TaskStatus } from '../types';
import { api } from '../services/api';
import { useApp, displayName } from '../context/AppContext';
import { Avatar } from './Avatar';
import { SelectMenu } from './CustomControls';
import { TaskFiles } from './TaskFiles';
import {
  assigneeIds, dueInfo, DUE_TONE, parseComments, parseSubtasks, PriorityIcon, STATUS_META, tagList, timeAgo,
} from '../lib/taskUtils';

/** Quick-look panel: read a task fully without opening the editor. */
export const TaskDrawer: React.FC<{
  task: Task | null;
  project?: Project;
  onClose: () => void;
  onEdit: (t: Task) => void;
  onToggle: (id: number) => void;
  onMoveStatus: (id: number, s: TaskStatus) => void;
  onUpdateSubtasks: (id: number, s: Subtask[]) => void;
  onTaskUpdated: (t: Task) => void;
}> = ({ task, project, onClose, onEdit, onToggle, onMoveStatus, onUpdateSubtasks, onTaskUpdated }) => {
  const { usersById, user } = useApp();
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setComment('');
    setError(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [task?.id, onClose]);

  if (!task) return null;
  const editable = task.can_edit !== false;
  const subtasks = parseSubtasks(task);
  const comments = parseComments(task);
  const due = dueInfo(task);
  const people = assigneeIds(task).map((id) => usersById.get(id));
  const creator = task.user_id ? usersById.get(task.user_id) : undefined;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) return;
    setSending(true);
    setError(null);
    try {
      const updated = await api.addComment(task.id, comment.trim());
      onTaskUpdated(updated);
      setComment('');
    } catch (err: any) {
      setError(navigator.onLine ? err.message : 'Comments need a connection.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-label={`Task WAN-${task.id}`}>
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <aside className="relative w-full sm:max-w-md h-full bg-[#161a1d] border-l border-[#22272b] flex flex-col shadow-xl shadow-black/40 anim-drawer">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-[#22272b]">
          <span className="font-mono text-accent-400 font-semibold text-xs">WAN-{task.id}</span>
          {project && (
            <span className="inline-flex items-center gap-1 text-xs text-slate-300 px-1.5 py-0.5 rounded-md" style={{ backgroundColor: `${project.color}22` }}>
              <Folder className="w-3 h-3" style={{ color: project.color }} />{project.name}
            </span>
          )}
          {!editable && <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Lock className="w-3 h-3" />read only</span>}
          <span className="flex-1" />
          {editable && (
            <button onClick={() => onEdit(task)} className="inline-flex items-center gap-1 text-xs text-slate-200 px-2 py-1 rounded-lg hover:bg-[#22272b]">
              <Pencil className="w-3.5 h-3.5" /> Edit
            </button>
          )}
          <button onClick={onClose} aria-label="Close" className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          <div>
            <h2 className={`text-base font-semibold leading-snug ${task.is_completed ? 'line-through text-slate-500' : 'text-white'}`}>{task.title}</h2>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
              {editable ? (
                <div className="w-36">
                  <SelectMenu
                    compact
                    title="Move status"
                    ariaLabel="Status"
                    value={task.status}
                    onChange={(v) => onMoveStatus(task.id, v as TaskStatus)}
                    options={Object.entries(STATUS_META).map(([id, m]) => ({
                      value: id,
                      label: m.label,
                    }))}
                  />
                </div>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-slate-300"><span className={`w-2 h-2 rounded-full ${STATUS_META[task.status].dot}`} />{STATUS_META[task.status].label}</span>
              )}
              <PriorityIcon priority={task.priority} withLabel />
              {due && (
                <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-xs ${DUE_TONE[due.tone]}`}>
                  <Calendar className="w-3 h-3" />{due.label}{task.due_time ? ` ${task.due_time}` : ''}
                </span>
              )}
            </div>
          </div>

          <section>
            <h3 className="text-xs font-semibold text-slate-400 mb-2">People</h3>
            {people.length === 0 ? (
              <p className="text-xs text-slate-500 flex items-center gap-1.5"><UserRound className="w-3.5 h-3.5" /> Nobody yet{editable && ' · use Edit to assign'}</p>
            ) : (
              <ul className="space-y-1.5">
                {people.map((u, i) => (
                  <li key={u?.id ?? i} className="flex items-center gap-2">
                    <Avatar user={u} size="md" showPresence />
                    <div className="min-w-0">
                      <p className="text-xs text-slate-100">{displayName(u)}{u?.id === user?.id && <span className="text-slate-500"> (you)</span>}</p>
                      {u?.status_text && <p className="text-xs text-slate-500 truncate">{u.status_text}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {creator && <p className="text-xs text-slate-500 mt-2">Created by {displayName(creator)} {task.created_at && `· ${timeAgo(task.created_at)}`}</p>}
          </section>

          {tagList(task).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tagList(task).map((t) => <span key={t} className="px-2 py-0.5 rounded-md bg-[#101214] border border-[#2d343b] text-xs text-slate-300">#{t}</span>)}
            </div>
          )}

          {task.description && (
            <section>
              <h3 className="text-xs font-semibold text-slate-400 mb-1.5">Details</h3>
              <p className="text-sm text-slate-200 whitespace-pre-line leading-relaxed">{task.description}</p>
            </section>
          )}

          {subtasks.length > 0 && (
            <section>
              <h3 className="text-xs font-semibold text-slate-400 mb-1.5">
                Checklist <span className="text-slate-500 normal-case">{subtasks.filter((s) => s.is_completed).length}/{subtasks.length}</span>
              </h3>
              <ul className="space-y-1">
                {subtasks.map((st) => (
                  <li key={st.id}>
                    <button disabled={!editable}
                      onClick={() => onUpdateSubtasks(task.id, subtasks.map((s) => (s.id === st.id ? { ...s, is_completed: !s.is_completed } : s)))}
                      className="w-full flex items-center gap-2.5 py-1 text-left text-sm disabled:cursor-default">
                      <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${st.is_completed ? 'bg-accent-600 border-accent-500 text-white' : 'border-slate-600'}`}>
                        {st.is_completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </span>
                      <span className={st.is_completed ? 'line-through text-slate-500' : 'text-slate-200'}>{st.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <TaskFiles taskId={task.id} editable={editable} />

          <section>
            <h3 className="text-xs font-semibold text-slate-400 mb-2">Comments</h3>
            {comments.length === 0 && <p className="text-xs text-slate-500">No comments yet.</p>}
            <ul className="space-y-3">
              {comments.map((c) => {
                const author = usersById.get(c.user_id) || { avatar_emoji: c.avatar_emoji, avatar_color: c.avatar_color, username: c.username } as any;
                return (
                  <li key={c.id} className="flex gap-2.5">
                    <Avatar user={author} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-slate-400"><b className="text-slate-200 font-medium">{displayName(author)}</b> · {timeAgo(c.created_at)}</p>
                      <p className="text-sm text-slate-200 whitespace-pre-line break-words">{c.text}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <form onSubmit={send} className="border-t border-[#22272b] p-3 pb-safe flex items-end gap-2">
          <Avatar user={user} size="sm" />
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={1} placeholder="Write a comment…"
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(e); }}
            className="flex-1 resize-none bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-accent-500" aria-label="Comment" />
          <button type="submit" disabled={sending || !comment.trim()} aria-label="Send comment" className="p-2 rounded-lg bg-accent-600 text-white disabled:opacity-40"><Send className="w-4 h-4" /></button>
        </form>
        {error && <p className="px-4 pb-2 text-xs text-rose-400">{error}</p>}
        {editable && (
          <div className="px-4 pb-3 -mt-1">
            <button onClick={() => onToggle(task.id)} className={`w-full text-xs font-semibold py-2 rounded-lg ${task.is_completed ? 'bg-[#22272b] text-slate-200' : 'bg-emerald-600 hover:bg-emerald-500 text-white'}`}>
              {task.is_completed ? 'Reopen task' : 'Mark done'}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
