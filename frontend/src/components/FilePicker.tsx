import React, { useEffect, useRef, useState } from 'react';
import { X, Search, Upload, Check } from 'lucide-react';
import { LibraryFile } from '../types';
import { api } from '../services/api';
import { FileThumb } from './FileThumb';
import { useApp } from '../context/AppContext';

export async function uploadNewFile(file: File, extra: Record<string, string> = {}) {
  const form = new FormData();
  form.append('file', file);
  Object.entries(extra).forEach(([k, v]) => v && form.append(k, v));
  return api.library.create(form);
}

/** Choose library files to attach (or upload a new one on the spot). */
export const FilePicker: React.FC<{
  open: boolean;
  selected: number[];
  onClose: () => void;
  onChange: (ids: number[], files: LibraryFile[]) => void;
}> = ({ open, selected, onClose, onChange }) => {
  const { canEdit } = useApp();
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<number[]>(selected);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setPicked(selected);
    api.library.files().then(setFiles).catch(() => {});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  const shown = files.filter((f) => `${f.name} ${f.folder} ${f.tags}`.toLowerCase().includes(q.toLowerCase()));
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/70 sm:p-4 anim-fade" onClick={onClose}>
      <div role="dialog" aria-label="Attach files" onClick={(e) => e.stopPropagation()} className="w-full sm:max-w-lg bg-[#161a1d] border border-[#22272b] rounded-t-2xl sm:rounded-2xl flex flex-col max-h-[88dvh] sm:max-h-[80dvh] pb-[env(safe-area-inset-bottom)] anim-sheet">
        <div className="flex items-center gap-2 p-3 border-b border-[#22272b]">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a file" aria-label="Find a file"
              className="w-full bg-[#101214] border border-[#2d343b] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-accent-500" />
          </div>
          {canEdit && (
            <>
              <input ref={ref} type="file" className="hidden" onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                setBusy(true);
                try { const created = await uploadNewFile(f); setFiles((l) => [created, ...l]); setPicked((p) => [...p, created.id]); } catch (err: any) { alert(err.message); }
                setBusy(false);
              }} />
              <button disabled={busy} onClick={() => ref.current?.click()} className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-[#22272b] text-slate-200 disabled:opacity-50">
                <Upload className="w-3.5 h-3.5" />{busy ? '…' : 'Upload'}
              </button>
            </>
          )}
          <button onClick={onClose} aria-label="Close" className="p-1 text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
        </div>
        <ul className="flex-1 overflow-y-auto p-2 space-y-1">
          {shown.length === 0 && <li className="p-6 text-center text-xs text-slate-500">No files yet. Upload one, or add them in the Library.</li>}
          {shown.map((f) => (
            <li key={f.id}>
              <button onClick={() => toggle(f.id)} aria-pressed={picked.includes(f.id)}
                className={`w-full flex items-center gap-3 p-2 rounded-lg text-left ${picked.includes(f.id) ? 'bg-accent-950/30 ring-1 ring-accent-500/50' : 'hover:bg-[#101214]'}`}>
                <FileThumb file={f} size={44} />
                <span className="flex-1 min-w-0">
                  <span className="block text-xs text-slate-100 truncate">{f.name}</span>
                  <span className="block text-xs text-slate-500 truncate">{f.folder || 'No folder'} · v{f.current?.version ?? '–'}</span>
                </span>
                {picked.includes(f.id) && <Check className="w-4 h-4 text-accent-400" />}
              </button>
            </li>
          ))}
        </ul>
        <div className="p-3 border-t border-[#22272b] flex justify-end gap-2">
          <button onClick={onClose} className="text-xs px-3 py-1.5 rounded-lg text-slate-300 hover:bg-[#22272b]">Cancel</button>
          <button onClick={() => { onChange(picked, files.filter((f) => picked.includes(f.id))); onClose(); }} className="text-xs px-3 py-1.5 rounded-lg bg-accent-600 text-white font-medium">
            Attach {picked.length > 0 ? `(${picked.length})` : ''}
          </button>
        </div>
      </div>
    </div>
  );
};

/** Row of small previews for files attached to something; click opens the file. */
export const AttachedFiles: React.FC<{
  files: LibraryFile[];
  onOpen: (id: number) => void;
  onEdit?: () => void;
  size?: number;
}> = ({ files, onOpen, onEdit, size = 56 }) => (
  <div className="flex flex-wrap gap-2 items-center">
    {files.map((f) => (
      <button key={f.id} onClick={() => onOpen(f.id)} title={`${f.name} (v${f.current?.version ?? '–'})`} className="group text-left">
        <FileThumb file={f} size={size} className="group-hover:border-accent-500/60 transition-colors" />
        <span className="block text-[11px] text-slate-400 truncate mt-0.5" style={{ maxWidth: size }}>{f.name}</span>
      </button>
    ))}
    {onEdit && (
      <button onClick={onEdit} className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#2d343b] text-slate-500 hover:text-accent-300 hover:border-accent-500/50 text-[11px]"
        style={{ width: size, height: size }}>
        + Attach
      </button>
    )}
  </div>
);
