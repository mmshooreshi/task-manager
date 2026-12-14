import React, { useState } from 'react';
import { Check, ChevronDown, ChevronUp, GripVertical, Pencil, Plus, X } from 'lucide-react';
import { Subtask } from '../types';

interface ChecklistEditorProps {
  items: Subtask[];
  onChange: (next: Subtask[]) => void;
  editable?: boolean;
  compact?: boolean;
  showProgress?: boolean;
  maxListHeightClass?: string;
}

/** Shared editable, drag-and-drop & arrow-reorderable checklist component. */
export const ChecklistEditor: React.FC<ChecklistEditorProps> = ({
  items,
  onChange,
  editable = true,
  compact = false,
  showProgress = false,
  maxListHeightClass = '',
}) => {
  const [newTitle, setNewTitle] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  const doneCount = items.filter((s) => s.is_completed).length;

  const toggleItem = (id: string) => {
    if (!editable) return;
    onChange(items.map((s) => (s.id === id ? { ...s, is_completed: !s.is_completed } : s)));
  };

  const addItem = () => {
    const t = newTitle.trim();
    if (!t || !editable) return;
    const nextItem: Subtask = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      title: t,
      is_completed: false,
    };
    onChange([...items, nextItem]);
    setNewTitle('');
  };

  const removeItem = (id: string) => {
    if (!editable) return;
    if (editingId === id) setEditingId(null);
    onChange(items.filter((s) => s.id !== id));
  };

  const startEdit = (st: Subtask) => {
    if (!editable) return;
    setEditingId(st.id);
    setDraftTitle(st.title);
  };

  const commitEdit = (id: string) => {
    const trimmed = draftTitle.trim();
    setEditingId(null);
    if (!trimmed) return;
    const cur = items.find((s) => s.id === id);
    if (cur && cur.title === trimmed) return;
    onChange(items.map((s) => (s.id === id ? { ...s, title: trimmed } : s)));
  };

  const moveIndex = (from: number, to: number) => {
    if (!editable || from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };

  return (
    <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
      {showProgress && items.length > 0 && (
        <div className="flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-[#101214] overflow-hidden border border-[#22272b]">
            <div
              className={`h-full transition-all ${doneCount === items.length ? 'bg-emerald-500' : 'bg-accent-500'}`}
              style={{ width: `${(doneCount / items.length) * 100}%` }}
            />
          </div>
          <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
            {doneCount}/{items.length}
          </span>
        </div>
      )}

      {items.length > 0 && (
        <div className={`space-y-1.5 ${maxListHeightClass ? `${maxListHeightClass} overflow-y-auto pr-0.5` : ''}`}>
          {items.map((st, idx) => {
            const isEditing = editingId === st.id;
            const isDropTarget = dragIdx !== null && overIdx === idx && dragIdx !== idx;
            return (
              <div
                key={st.id}
                draggable={editable && !isEditing && items.length > 1}
                onDragStart={(e) => {
                  setDragIdx(idx);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', st.id);
                }}
                onDragOver={(e) => {
                  if (dragIdx === null) return;
                  e.preventDefault();
                  if (overIdx !== idx) setOverIdx(idx);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIdx !== null) moveIndex(dragIdx, idx);
                  setDragIdx(null);
                  setOverIdx(null);
                }}
                onDragEnd={() => {
                  setDragIdx(null);
                  setOverIdx(null);
                }}
                className={`group flex items-center gap-1.5 rounded-lg bg-[#101214] border transition-colors ${
                  compact ? 'px-2 py-1.5' : 'px-2 py-2'
                } ${
                  isDropTarget
                    ? 'border-accent-400 bg-accent-950/25'
                    : dragIdx === idx
                    ? 'opacity-50 border-slate-600'
                    : 'border-[#22272b] hover:border-[#2e353d]'
                }`}
              >
                {editable && items.length > 1 && (
                  <span
                    className="text-slate-600 hover:text-slate-300 cursor-grab active:cursor-grabbing shrink-0 touch-none"
                    title="Drag to reorder"
                  >
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>
                )}

                <button
                  type="button"
                  disabled={!editable}
                  onClick={() => toggleItem(st.id)}
                  aria-label={st.is_completed ? `Uncheck ${st.title}` : `Check ${st.title}`}
                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors disabled:cursor-default ${
                    st.is_completed
                      ? 'bg-accent-600 border-accent-500 text-white'
                      : 'border-slate-600 hover:border-slate-400'
                  }`}
                >
                  {st.is_completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </button>

                {isEditing ? (
                  <input
                    autoFocus
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onBlur={() => commitEdit(st.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        commitEdit(st.id);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        setEditingId(null);
                      }
                    }}
                    className="flex-1 min-w-0 bg-[#161a1d] border border-accent-500/70 rounded px-2 py-0.5 text-xs text-white focus:outline-none"
                  />
                ) : (
                  <span
                    onClick={() => (editable ? startEdit(st) : undefined)}
                    title={editable ? 'Click to edit text' : undefined}
                    className={`flex-1 min-w-0 break-words leading-snug ${compact ? 'text-xs' : 'text-[13px]'} ${
                      st.is_completed ? 'line-through text-slate-500' : 'text-slate-200'
                    } ${editable ? 'cursor-text hover:text-white' : ''}`}
                  >
                    {st.title}
                  </span>
                )}

                {editable && !isEditing && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    {items.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveIndex(idx, idx - 1)}
                          title="Move up"
                          aria-label="Move item up"
                          className="p-1 rounded text-slate-500 hover:text-slate-200 disabled:opacity-25 disabled:pointer-events-none"
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === items.length - 1}
                          onClick={() => moveIndex(idx, idx + 1)}
                          title="Move down"
                          aria-label="Move item down"
                          className="p-1 rounded text-slate-500 hover:text-slate-200 disabled:opacity-25 disabled:pointer-events-none"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => startEdit(st)}
                      title="Edit item"
                      aria-label="Edit checklist item"
                      className="p-1 rounded text-slate-500 hover:text-accent-300"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeItem(st.id)}
                      title="Remove item"
                      aria-label="Remove checklist item"
                      className="p-1 rounded text-slate-500 hover:text-rose-400"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editable && (
        <div className="flex items-center gap-2">
          <input
            type="text"
            placeholder="Add checklist item and press Enter..."
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                addItem();
              }
            }}
            className={`flex-1 bg-[#101214] border border-[#2d343b] rounded-xl px-3 ${
              compact ? 'py-1 text-xs' : 'py-1.5 text-xs'
            } text-white placeholder-slate-500 focus:outline-none focus:border-accent-500`}
          />
          <button
            type="button"
            onClick={addItem}
            title="Add checklist item"
            aria-label="Add checklist item"
            className="p-1.5 bg-[#22272b] hover:bg-slate-700 text-slate-200 rounded-xl border border-slate-700"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
