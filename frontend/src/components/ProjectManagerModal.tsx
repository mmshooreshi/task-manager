import React, { useState } from 'react';
import { X, Folder, Plus, Edit3, Trash2, Check } from 'lucide-react';
import { Project } from '../types';
import { ConfirmModal } from './ConfirmModal';

interface ProjectManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  projects: Project[];
  onCreateProject: (data: Partial<Project>) => void;
  onUpdateProject: (id: number, data: Partial<Project>) => void;
  onDeleteProject: (id: number) => void;
}

const COLOR_PALETTES = [
  '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', 
  '#ec4899', '#f43f5e', '#f97316', '#f59e0b', 
  '#10b981', '#14b8a6', '#64748b', '#a855f7'
];

export const ProjectManagerModal: React.FC<ProjectManagerModalProps> = ({
  isOpen,
  onClose,
  projects,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
}) => {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLOR_PALETTES[0]);
  const [isCreating, setIsCreating] = useState(false);
  const [deletingProject, setDeletingProject] = useState<Project | null>(null);

  if (!isOpen) return null;

  const startCreate = () => {
    setEditingId(null);
    setName('');
    setColor(COLOR_PALETTES[Math.floor(Math.random() * COLOR_PALETTES.length)]);
    setIsCreating(true);
  };

  const startEdit = (p: Project) => {
    setIsCreating(false);
    setEditingId(p.id);
    setName(p.name);
    setColor(p.color);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (isCreating) {
      onCreateProject({
        name: name.trim(),
        color,
        icon: 'folder',
      });
      setIsCreating(false);
      setName('');
    } else if (editingId !== null) {
      onUpdateProject(editingId, {
        name: name.trim(),
        color,
      });
      setEditingId(null);
      setName('');
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
        <div className="absolute inset-0" onClick={onClose} />
        <div
          className="relative z-10 w-full sm:max-w-md bg-[#161a1d] border border-slate-800 rounded-t-3xl sm:rounded-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-200"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#22272b]">
            <div className="flex items-center gap-2">
              <Folder className="w-5 h-5 text-cyan-400" />
              <h2 className="text-sm font-bold text-white">Manage Projects</h2>
            </div>
            <button
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Create or Edit Form */}
            {(isCreating || editingId !== null) && (
              <form onSubmit={handleSave} className="p-3.5 bg-[#101214] border border-cyan-500/40 rounded-xl space-y-3 animate-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-cyan-400">
                    {isCreating ? 'Create New Project' : 'Edit Project'}
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreating(false);
                      setEditingId(null);
                    }}
                    className="text-slate-400 hover:text-white text-xs"
                  >
                    Cancel
                  </button>
                </div>

                <div>
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="Project name..."
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full bg-[#161a1d] border border-[#2d343b] rounded-xl px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block mb-1.5">Color Palette</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {COLOR_PALETTES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setColor(c)}
                        className={`w-6 h-6 rounded-full transition-transform active:scale-90 flex items-center justify-center ${
                          color === c ? 'ring-2 ring-white scale-110 shadow-sm' : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: c }}
                      >
                        {color === c && <Check className="w-3 h-3 text-white stroke-[3]" />}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs py-2 rounded-xl transition-transform active:scale-95"
                >
                  {isCreating ? 'Create Project' : 'Save Changes'}
                </button>
              </form>
            )}

            {/* Project List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Your Projects ({projects.length})
                </span>
                {!isCreating && editingId === null && (
                  <button
                    type="button"
                    onClick={startCreate}
                    className="flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300 font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Project
                  </button>
                )}
              </div>

              {projects.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-4">No custom projects yet.</p>
              ) : (
                projects.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-[#101214] border border-[#22272b] hover:border-slate-700 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0 shadow-sm"
                        style={{ backgroundColor: p.color }}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{p.name}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(p)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-400 hover:bg-[#161a1d] transition-colors"
                        title="Edit project"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingProject(p)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-[#161a1d] transition-colors"
                        title="Delete project"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="p-4 border-t border-[#22272b] bg-[#101214] flex justify-end pb-safe">
            <button
              type="button"
              onClick={onClose}
              className="bg-[#22272b] hover:bg-slate-700 text-slate-200 text-xs font-semibold px-4 py-2 rounded-xl"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={Boolean(deletingProject)}
        title="Delete Project?"
        message={`Are you sure you want to delete "${deletingProject?.name}"? Tasks inside it will be moved to default Inbox.`}
        confirmLabel="Delete"
        onConfirm={() => {
          if (deletingProject) {
            onDeleteProject(deletingProject.id);
            setDeletingProject(null);
          }
        }}
        onCancel={() => setDeletingProject(null)}
      />
    </>
  );
};
