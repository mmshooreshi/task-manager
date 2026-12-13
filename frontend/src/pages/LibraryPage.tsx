import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, Upload, Folder, FolderOpen, Link2, LayoutGrid, List as ListIcon, X } from 'lucide-react';
import { LibraryFile } from '../types';
import { api } from '../services/api';
import { useCachedQuery } from '../services/cache';
import { useApp, displayName } from '../context/AppContext';
import { FileThumb } from '../components/FileThumb';
import { FileDetail } from '../components/FileDetail';
import { uploadNewFile } from '../components/FilePicker';
import { Avatar } from '../components/Avatar';
import { formatBytes } from '../lib/media';
import { timeAgo } from '../lib/taskUtils';
import { SkeletonCards, Spinner } from '../components/hub/ui';

const KIND_FILTERS: { id: string; label: string; kinds: string[] }[] = [
  { id: 'all', label: 'All', kinds: [] },
  { id: 'models', label: '3D models', kinds: ['stl', '3mf', 'obj'] },
  { id: 'cad', label: 'CAD', kinds: ['step', 'cad'] },
  { id: 'gcode', label: 'G-code', kinds: ['gcode'] },
  { id: 'profile', label: 'Profiles', kinds: ['profile'] },
  { id: 'image', label: 'Images', kinds: ['image'] },
  { id: 'doc', label: 'Docs', kinds: ['doc'] },
  { id: 'link', label: 'Links', kinds: ['link'] },
];

export const LibraryPage: React.FC = () => {
  const { usersById, canEdit } = useApp();
  const { data: filesData, setData: setFilesData, error, setError, validating, isInitialLoading: loading, refresh } =
    useCachedQuery<LibraryFile[]>('library:files', () => api.library.files(), { staleMs: 15_000, label: 'Updating library…' });
  const files = filesData ?? [];
  const setFiles = (updater: LibraryFile[] | ((prev: LibraryFile[]) => LibraryFile[])) => {
    if (typeof updater === 'function') setFilesData((prev) => updater(prev ?? []));
    else setFilesData(updater);
  };
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const [folder, setFolder] = useState<string | null>(null);
  const [layout, setLayout] = useState<'grid' | 'list'>(() => (localStorage.getItem('wandos_lib_layout') as 'grid' | 'list') || 'grid');
  const [openId, setOpenId] = useState<number | null>(null);
  const [uploading, setUploading] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => refresh(true), [refresh]);
  useEffect(() => { localStorage.setItem('wandos_lib_layout', layout); }, [layout]);

  const folders = useMemo(() => {
    const counts = new Map<string, number>();
    files.forEach((f) => { if (f.folder) counts.set(f.folder, (counts.get(f.folder) || 0) + 1); });
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [files]);

  const kinds = KIND_FILTERS.find((k) => k.id === kind)!.kinds;
  const shown = files.filter((f) =>
    (folder === null || f.folder === folder || f.folder.startsWith(folder + '/')) &&
    (kinds.length === 0 || kinds.includes(f.kind)) &&
    `${f.name} ${f.description || ''} ${f.tags} ${f.folder}`.toLowerCase().includes(q.toLowerCase()));

  const uploadAll = async (list: FileList | File[]) => {
    if (!canEdit) return;
    setError(null);
    for (const f of Array.from(list)) {
      setUploading((u) => [...u, f.name]);
      try {
        const created = await uploadNewFile(f, { folder: folder || '' });
        setFiles((l) => [created, ...l]);
      } catch (e: any) {
        setError(`${f.name}: ${e.message}`);
      }
      setUploading((u) => u.filter((n) => n !== f.name));
    }
  };

  return (
    <main className="flex-1 w-full max-w-[1920px] mx-auto px-3 sm:px-6 py-4 pb-24"
      onDragOver={(e) => { if (canEdit && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(false); }}
      onDrop={(e) => { e.preventDefault(); setDragOver(false); if (e.dataTransfer.files.length) uploadAll(e.dataTransfer.files); }}>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="flex items-center gap-2 mr-2">
          <h1 className="text-base font-bold text-white">Library</h1>
          {(loading || validating) && <Spinner className="w-3.5 h-3.5 text-accent-400" />}
        </div>
        <div className="relative flex-1 min-w-[180px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files, tags, folders" aria-label="Search files"
            className="w-full bg-[#161a1d] border border-[#22272b] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-500" />
        </div>
        <div className="flex items-center bg-[#161a1d] border border-[#22272b] rounded-lg p-0.5">
          <button onClick={() => setLayout('grid')} aria-pressed={layout === 'grid'} aria-label="Grid" className={`p-1.5 rounded-md ${layout === 'grid' ? 'bg-[#22272b] text-white' : 'text-slate-400'}`}><LayoutGrid className="w-3.5 h-3.5" /></button>
          <button onClick={() => setLayout('list')} aria-pressed={layout === 'list'} aria-label="List" className={`p-1.5 rounded-md ${layout === 'list' ? 'bg-[#22272b] text-white' : 'text-slate-400'}`}><ListIcon className="w-3.5 h-3.5" /></button>
        </div>
        <div className="flex-1" />
        {canEdit && (
          <>
            <button onClick={() => setLinkOpen(true)} className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-[#22272b] hover:bg-[#2d343b] text-slate-200"><Link2 className="w-3.5 h-3.5" /> Add link</button>
            <input ref={inputRef} type="file" multiple className="hidden" onChange={(e) => { if (e.target.files) uploadAll(e.target.files); e.target.value = ''; }} />
            <button onClick={() => inputRef.current?.click()} className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 text-white"><Upload className="w-3.5 h-3.5" /> Upload</button>
          </>
        )}
      </div>

      <div className="flex gap-1.5 overflow-x-auto scrollbar-none mb-3">
        {KIND_FILTERS.map((k) => (
          <button key={k.id} onClick={() => setKind(k.id)} aria-pressed={kind === k.id}
            className={`px-2.5 py-1 rounded-lg text-xs whitespace-nowrap border ${kind === k.id ? 'border-accent-500/60 bg-accent-950/30 text-white' : 'border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'}`}>
            {k.label}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="mb-3 text-xs text-rose-400">{error}</p>}
      {uploading.length > 0 && <p className="mb-3 text-xs text-accent-300">Uploading {uploading.join(', ')}…</p>}

      <div className="flex gap-4">
        {folders.length > 0 && (
          <nav className="hidden md:block w-48 shrink-0 space-y-0.5" aria-label="Folders">
            <button onClick={() => setFolder(null)} className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs ${folder === null ? 'bg-[#22272b] text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              <FolderOpen className="w-3.5 h-3.5" /> All files <span className="ml-auto text-slate-500">{files.length}</span>
            </button>
            {folders.map(([name, n]) => (
              <button key={name} onClick={() => setFolder(name)} title={name}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs ${folder === name ? 'bg-[#22272b] text-white' : 'text-slate-400 hover:text-slate-200'}`}
                style={{ paddingLeft: 8 + (name.split('/').length - 1) * 12 }}>
                <Folder className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{name.split('/').pop()}</span> <span className="ml-auto text-slate-500">{n}</span>
              </button>
            ))}
          </nav>
        )}

        <div className="flex-1 min-w-0">
          {folder && <p className="mb-2 text-xs text-slate-400 flex items-center gap-1.5"><Folder className="w-3.5 h-3.5" /> {folder} <button onClick={() => setFolder(null)} aria-label="Clear folder" className="p-0.5 hover:text-white"><X className="w-3 h-3" /></button></p>}
          {loading ? (
            <SkeletonCards count={8} />
          ) : shown.length === 0 ? (
            <div className={`p-10 text-center rounded-2xl border-2 border-dashed ${dragOver ? 'border-accent-500 bg-accent-950/20' : 'border-[#22272b]'}`}>
              <Upload className="w-6 h-6 text-slate-500 mx-auto mb-2" />
              <p className="text-sm text-slate-300">{files.length === 0 ? 'Your library is empty' : 'Nothing matches'}</p>
              {canEdit && <p className="text-xs text-slate-500 mt-1">Drop STL, 3MF, STEP, G-code, images or PDFs here. Bambu Studio 3MF files get their plate preview automatically.</p>}
            </div>
          ) : layout === 'grid' ? (
            <ul className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 rounded-2xl ${dragOver ? 'ring-2 ring-accent-500 ring-offset-4 ring-offset-[#0d1117]' : ''}`}>
              {shown.map((f) => (
                <li key={f.id}>
                  <button onClick={() => setOpenId(f.id)} className="w-full text-left bg-[#161a1d] border border-[#22272b] hover:border-slate-600 rounded-xl p-2 transition-colors group">
                    <FileThumb file={f} fluid canGenerate={canEdit} />
                    <p className="mt-2 text-xs font-medium text-slate-100 truncate">{f.name}</p>
                    <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                      <span className="font-mono text-slate-400">v{f.current?.version ?? '–'}</span>
                      {f.links.length > 0 && <span>· used {f.links.length}×</span>}
                      <span className="flex-1" />
                      <Avatar user={f.created_by ? usersById.get(f.created_by) : undefined} size="xs" />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="bg-[#161a1d] border border-[#22272b] rounded-xl divide-y divide-[#22272b]">
              {shown.map((f) => {
                const by = f.created_by ? usersById.get(f.created_by) : undefined;
                return (
                  <li key={f.id}>
                    <button onClick={() => setOpenId(f.id)} className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-[#1c2127]">
                      <FileThumb file={f} size={44} canGenerate={canEdit} />
                      <span className="flex-1 min-w-0">
                        <span className="block text-xs text-slate-100 truncate">{f.name}</span>
                        <span className="block text-xs text-slate-500 truncate">{f.folder || 'No folder'}{f.tags && ` · ${f.tags}`}</span>
                      </span>
                      <span className="hidden sm:block text-xs font-mono text-slate-400 w-10">v{f.current?.version ?? '–'}</span>
                      <span className="hidden md:block text-xs text-slate-500 w-16 text-right">{f.current ? formatBytes(f.current.size) : 'link'}</span>
                      <span className="hidden md:flex items-center gap-1.5 text-xs text-slate-400 w-28"><Avatar user={by} size="xs" /><span className="truncate">{displayName(by)}</span></span>
                      <span className="text-xs text-slate-500 w-16 text-right">{timeAgo(f.updated_at)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <FileDetail fileId={openId} onClose={() => setOpenId(null)} onChanged={(f) => {
        if (!f) setFiles((l) => l.filter((x) => x.id !== openId));
        else setFiles((l) => l.map((x) => (x.id === f.id ? f : x)));
      }} />
      {linkOpen && <AddLinkModal folder={folder} onClose={() => setLinkOpen(false)} onCreated={(f) => setFiles((l) => [f, ...l])} />}
    </main>
  );
};

const AddLinkModal: React.FC<{ folder: string | null; onClose: () => void; onCreated: (f: LibraryFile) => void }> = ({ folder, onClose, onCreated }) => {
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const form = new FormData();
    form.append('link_url', url.trim());
    if (name.trim()) form.append('name', name.trim());
    if (folder) form.append('folder', folder);
    try { onCreated(await api.library.create(form)); onClose(); } catch (err: any) { setError(err.message); }
  };
  const cls = 'w-full bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-500';
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 sm:p-4 anim-fade" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full sm:max-w-sm bg-[#161a1d] border border-[#22272b] rounded-t-2xl sm:rounded-2xl p-5 pb-safe space-y-3 anim-sheet">
        <h2 className="text-sm font-bold text-white">Add a link</h2>
        <p className="text-xs text-slate-500">For models that live elsewhere: MakerWorld, Printables, Onshape, a shared drive.</p>
        {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
        <input required type="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} className={cls} aria-label="URL" />
        <input placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} className={cls} aria-label="Name" />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="text-xs px-3 py-1.5 rounded-lg text-slate-300 hover:bg-[#22272b]">Cancel</button>
          <button type="submit" className="text-xs px-3 py-1.5 rounded-lg bg-accent-600 text-white">Add</button>
        </div>
      </form>
    </div>
  );
};
