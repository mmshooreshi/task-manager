import React, { useEffect, useState } from 'react';
import { LibraryFile } from '../types';
import { api } from '../services/api';
import { AttachedFiles, FilePicker } from './FilePicker';
import { FileDetail } from './FileDetail';

/** Library files linked to a task: small previews, click to explore, picker to link more. */
export const TaskFiles: React.FC<{ taskId: number; editable: boolean }> = ({ taskId, editable }) => {
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [picker, setPicker] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => api.library.linked('task', taskId).then(setFiles).catch(() => setFiles([]));
  useEffect(() => { setError(null); load(); }, [taskId]); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = async (ids: number[]) => {
    const before = new Set(files.map((f) => f.id));
    const after = new Set(ids);
    try {
      await Promise.all([
        ...ids.filter((id) => !before.has(id)).map((id) => api.library.link(id, 'task', taskId)),
        ...[...before].filter((id) => !after.has(id)).map((id) => api.library.unlink(id, 'task', taskId)),
      ]);
    } catch (e: any) { setError(e.message); }
    load();
  };

  if (!files.length && !editable) return null;
  return (
    <section>
      <h3 className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2">Files</h3>
      {files.length === 0 && <p className="text-xs text-slate-500 mb-2">No files linked. Link STLs, 3MFs, photos or docs from the library.</p>}
      <AttachedFiles files={files} onOpen={setOpenId} onEdit={editable ? () => setPicker(true) : undefined} size={64} />
      {error && <p role="alert" className="text-xs text-rose-400 mt-1">{error}</p>}
      <FilePicker open={picker} selected={files.map((f) => f.id)} onClose={() => setPicker(false)} onChange={(ids) => apply(ids)} />
      <FileDetail fileId={openId} onClose={() => setOpenId(null)} onChanged={() => load()} />
    </section>
  );
};
