import React, { useEffect, useRef, useState } from 'react';
import { X, Download, Upload, RotateCcw, Trash2, ExternalLink, History, Pencil, Check, Link2 } from 'lucide-react';
import { LibraryFile } from '../types';
import { api } from '../services/api';
import { fetchWithCache, readCache, writeCache } from '../services/cache';
import { useApp, displayName } from '../context/AppContext';
import { Avatar } from './Avatar';
import { FileThumb } from './FileThumb';
import { ModelViewer } from './ModelViewer';
import { downloadUrl, formatBytes, getMediaToken, VIEWABLE_3D } from '../lib/media';
import { timeAgo } from '../lib/taskUtils';

const LINK_LABEL: Record<string, string> = { task: 'Task', procedure: 'Procedure', profile: 'Preset', print_log: 'Print log' };
const input = 'w-full bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-500';

/** Everything about one library file: big preview, versions, details, where it's used. */
export const FileDetail: React.FC<{
  fileId: number | null;
  onClose: () => void;
  onChanged?: (f: LibraryFile | null) => void;
}> = ({ fileId, onClose, onChanged }) => {
  const { usersById, canEdit, user, isAdmin } = useApp();
  const [file, setFile] = useState<LibraryFile | null>(null);
  const [viewVersion, setViewVersion] = useState<number | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [meta, setMeta] = useState({ name: '', folder: '', tags: '', description: '' });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!fileId) return;
    const key = `library:file:${fileId}`;
    const listCached = readCache<LibraryFile[]>('library:files')?.data?.find((f) => f.id === fileId) || null;
    const cached = readCache<LibraryFile>(key)?.data || listCached;
    setFile(cached);
    setViewVersion(cached?.current?.id ?? null);
    setError(null);
    setEditing(false);
    fetchWithCache(key, () => api.library.file(fileId), { staleMs: 10_000, background: Boolean(cached) })
      .then((f) => { setFile(f); setViewVersion(f.current?.id ?? null); })
      .catch((e) => { if (!cached) setError(e.message); });
    getMediaToken().then(setToken).catch(() => {});
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fileId, onClose]);

  if (!fileId) return null;
  const update = (f: LibraryFile) => { writeCache(`library:file:${f.id}`, f); setFile(f); onChanged?.(f); };
  const shown = file?.versions?.find((v) => v.id === viewVersion) || file?.current || null;
  const owner = file?.created_by === user?.id || isAdmin;

  const uploadVersion = async (f: File) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append('file', f);
    if (note.trim()) form.append('note', note.trim());
    try {
      const r = await api.library.addVersion(file.id, form);
      update(r);
      setViewVersion(r.current?.id ?? null);
      setNote('');
    } catch (e: any) { setError(e.message); }
    setBusy(false);
  };

  const saveMeta = async () => {
    if (!file) return;
    try { update(await api.library.update(file.id, meta)); setEditing(false); } catch (e: any) { setError(e.message); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-black/70 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-label={file?.name || 'File'} onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl bg-[#161a1d] sm:border border-[#22272b] sm:rounded-2xl flex flex-col max-h-full sm:max-h-[92dvh] shadow-xl shadow-black/40">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#22272b]">
          {file && <FileThumb file={file} size={36} />}
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-white truncate">{file?.name || 'Loading…'}</h2>
            {file && <p className="text-xs text-slate-500 truncate">{file.folder ? `${file.folder} · ` : ''}{file.version_count} version{file.version_count === 1 ? '' : 's'}</p>}
          </div>
          {file && canEdit && !editing && (
            <button onClick={() => { setMeta({ name: file.name, folder: file.folder, tags: file.tags, description: file.description || '' }); setEditing(true); }}
              className="inline-flex items-center gap-1 text-xs text-slate-300 px-2 py-1 rounded-lg hover:bg-[#22272b]"><Pencil className="w-3.5 h-3.5" /> Edit</button>
          )}
          <button onClick={onClose} aria-label="Close" className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"><X className="w-5 h-5" /></button>
        </div>
        {error && <p role="alert" className="px-4 pt-2 text-xs text-rose-400">{error}</p>}

        {file && (
          <div className="flex-1 overflow-y-auto grid lg:grid-cols-[1fr_320px]">
            <div className="p-4 space-y-3">
              {file.link_url && !shown && (
                <a href={file.link_url} target="_blank" rel="noreferrer noopener" className="flex items-center gap-2 p-4 rounded-xl border border-[#2d343b] text-sm text-accent-300 hover:bg-[#101214]">
                  <Link2 className="w-4 h-4" /> {file.link_url} <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              {shown && VIEWABLE_3D.has(file.kind) && <ModelViewer versionId={shown.id} kind={file.kind} className="h-[46dvh] min-h-[280px]" />}
              {shown && file.kind === 'image' && token && (
                <img src={downloadUrl(shown.id, token, true)} alt={file.name} className="max-h-[50dvh] mx-auto rounded-xl" />
              )}
              {shown && !VIEWABLE_3D.has(file.kind) && file.kind !== 'image' && (
                <div className="flex flex-col items-center justify-center gap-3 py-10 rounded-xl border border-dashed border-[#2d343b]">
                  <FileThumb file={file} size={120} />
                  <p className="text-xs text-slate-400">{file.kind === 'step' || file.kind === 'cad' ? 'CAD files open in your CAD tool.' : 'No in-browser preview for this type.'}</p>
                </div>
              )}
              {shown && token && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <a href={downloadUrl(shown.id, token)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 text-white font-medium">
                    <Download className="w-3.5 h-3.5" /> Download v{shown.version}
                  </a>
                  <span className="text-slate-400">{shown.filename} · {formatBytes(shown.size)}</span>
                  {shown.id !== file.current?.id && <span className="text-amber-300">viewing an older version</span>}
                </div>
              )}

              {editing ? (
                <div className="space-y-2 pt-2">
                  <input className={input} value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} placeholder="Name" aria-label="Name" />
                  <div className="grid grid-cols-2 gap-2">
                    <input className={input} value={meta.folder} onChange={(e) => setMeta({ ...meta, folder: e.target.value })} placeholder="Folder, e.g. shop/clips" aria-label="Folder" />
                    <input className={input} value={meta.tags} onChange={(e) => setMeta({ ...meta, tags: e.target.value })} placeholder="Tags, comma separated" aria-label="Tags" />
                  </div>
                  <textarea className={input} rows={3} value={meta.description} onChange={(e) => setMeta({ ...meta, description: e.target.value })} placeholder="Notes: print orientation, supports, what it's for…" aria-label="Description" />
                  <div className="flex justify-end gap-2">
                    <button onClick={() => setEditing(false)} className="text-xs px-3 py-1.5 rounded-lg text-slate-300 hover:bg-[#22272b]">Cancel</button>
                    <button onClick={saveMeta} className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-accent-600 text-white"><Check className="w-3.5 h-3.5" /> Save</button>
                  </div>
                </div>
              ) : (
                <div className="pt-1 space-y-2">
                  {file.description && <p className="text-sm text-slate-300 whitespace-pre-line">{file.description}</p>}
                  {file.tags && <div className="flex flex-wrap gap-1.5">{file.tags.split(',').map((t) => t.trim()).filter(Boolean).map((t) => (
                    <span key={t} className="px-2 py-0.5 rounded-md bg-[#101214] border border-[#2d343b] text-xs text-slate-300">#{t}</span>))}</div>}
                </div>
              )}

              {file.links.length > 0 && (
                <div className="pt-2">
                  <p className="text-xs font-semibold text-slate-400 mb-1.5">Used in</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {file.links.map((l) => (
                      <li key={`${l.target_type}-${l.target_id}`} className="text-xs px-2 py-1 rounded-lg bg-[#101214] border border-[#2d343b] text-slate-300">
                        <span className="text-slate-500">{LINK_LABEL[l.target_type]}:</span> {l.label || `#${l.target_id}`}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <aside className="border-t lg:border-t-0 lg:border-l border-[#22272b] p-4 space-y-3">
              <h3 className="text-xs font-semibold text-slate-400 flex items-center gap-1.5"><History className="w-3.5 h-3.5" /> Versions</h3>
              {canEdit && (
                <div className="space-y-2 p-3 rounded-xl bg-[#101214] border border-[#22272b]">
                  <input className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed? (optional)" aria-label="Version note" />
                  <input ref={uploadRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadVersion(f); e.target.value = ''; }} />
                  <button disabled={busy} onClick={() => uploadRef.current?.click()} className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg bg-[#22272b] hover:bg-[#2d343b] text-slate-100 disabled:opacity-50">
                    <Upload className="w-3.5 h-3.5" /> {busy ? 'Uploading…' : 'Upload new version'}
                  </button>
                </div>
              )}
              <ol className="space-y-1">
                {(file.versions || []).map((v) => {
                  const by = v.uploaded_by ? usersById.get(v.uploaded_by) : undefined;
                  const isCurrent = v.id === file.current?.id;
                  return (
                    <li key={v.id}>
                      <div onClick={() => setViewVersion(v.id)} role="button" tabIndex={0}
                        onKeyDown={(e) => { if (e.key === 'Enter') setViewVersion(v.id); }}
                        className={`p-2.5 rounded-lg border cursor-pointer ${viewVersion === v.id ? 'border-accent-500/60 bg-accent-950/20' : 'border-transparent hover:bg-[#101214]'}`}>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-white">v{v.version}</span>
                          {isCurrent && <span className="text-[11px] px-1.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">current</span>}
                          <span className="flex-1" />
                          <span className="text-[11px] text-slate-500">{timeAgo(v.created_at)}</span>
                        </div>
                        {v.note && <p className="text-xs text-slate-300 mt-1">{v.note}</p>}
                        <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-slate-500">
                          <Avatar user={by} size="xs" /> {displayName(by)} · {formatBytes(v.size)}
                          <span className="flex-1" />
                          {canEdit && !isCurrent && (
                            <button onClick={async (e) => { e.stopPropagation(); try { update(await api.library.restore(file.id, v.id)); } catch (err: any) { setError(err.message); } }}
                              className="inline-flex items-center gap-1 text-slate-300 hover:text-accent-300" title="Make this the current version"><RotateCcw className="w-3 h-3" /> Use</button>
                          )}
                          {owner && !isCurrent && (
                            <button onClick={async (e) => {
                              e.stopPropagation();
                              if (!window.confirm(`Delete v${v.version}? This can't be undone.`)) return;
                              try { await api.library.deleteVersion(file.id, v.id); update(await api.library.file(file.id)); } catch (err: any) { setError(err.message); }
                            }} className="text-slate-500 hover:text-rose-400" aria-label={`Delete v${v.version}`}><Trash2 className="w-3 h-3" /></button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {owner && (
                <button onClick={async () => {
                  if (!window.confirm(`Delete "${file.name}" and all ${file.version_count} versions? This can't be undone.`)) return;
                  try { await api.library.remove(file.id); onChanged?.(null); onClose(); } catch (e: any) { setError(e.message); }
                }} className="w-full inline-flex items-center justify-center gap-1.5 text-xs px-3 py-2 rounded-lg text-rose-400 hover:bg-rose-950/30">
                  <Trash2 className="w-3.5 h-3.5" /> Delete file
                </button>
              )}
            </aside>
          </div>
        )}
      </div>
    </div>
  );
};
