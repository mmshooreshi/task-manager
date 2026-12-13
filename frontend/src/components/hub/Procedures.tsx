import React, { useEffect, useState } from 'react';
import { Plus, History, Trash2, BookOpen, ArrowLeft, Eye, Pencil, Compass, Crosshair, Wrench, Layers, Stethoscope, ShieldCheck } from 'lucide-react';
import { LibraryFile, Procedure } from '../../types';
import { api } from '../../services/api';
import { fetchWithCache, readCache } from '../../services/cache';
import { useApp, displayName } from '../../context/AppContext';
import { Markdown } from '../Markdown';
import { AttachedFiles, FilePicker } from '../FilePicker';
import { SelectMenu } from '../CustomControls';
import { card, inputCls, btnPrimary, btnGhost, Field, Modal, Spinner, tagChips } from './ui';

export const CATEGORIES: { id: string; label: string; icon: React.ElementType }[] = [
  { id: 'workflow', label: 'Workflow', icon: Compass },
  { id: 'calibration', label: 'Calibration', icon: Crosshair },
  { id: 'maintenance', label: 'Maintenance', icon: Wrench },
  { id: 'material', label: 'Materials', icon: Layers },
  { id: 'troubleshooting', label: 'Troubleshooting', icon: Stethoscope },
  { id: 'safety', label: 'Safety', icon: ShieldCheck },
];

const TEMPLATES: Record<string, { title: string; body: string }> = {
  workflow: {
    title: 'Print job: ',
    body: `## Goal\nWhat are we printing and why.\n\n## Files & presets\n- Model: (attach from library)\n- Filament preset:\n- Process preset:\n\n## Steps\n1. Check the plate is clean (IPA / dish soap for textured PEI)\n2. Load filament in AMS slot ...\n3. Slice in Bambu Studio with the presets above\n4. Send to P2S, watch the first layer\n\n## Checks\n- [ ] First layer looks even\n- [ ] No stringing / warping\n\n## Notes\n`,
  },
  calibration: {
    title: 'Calibrate: ',
    body: `## When to run\nNew filament brand, after a nozzle swap, or when quality drops.\n\n## Steps\n1. Dry the filament if needed\n2. Run flow dynamics (pressure advance) calibration in Bambu Studio\n3. Run flow rate calibration (coarse, then fine)\n4. Save the result as a filament preset here\n\n## Results\n| Filament | PA (K) | Flow ratio | Date |\n|---|---|---|---|\n|  |  |  |  |\n`,
  },
  maintenance: {
    title: 'Maintenance: ',
    body: `## Interval\nEvery ... print hours / monthly.\n\n## Tools\n- Hex keys, IPA, lubricant\n\n## Steps\n1. Power off and let the hotend cool\n2. ...\n\n## Log\n- YYYY-MM-DD: done by ...\n`,
  },
  material: {
    title: 'Material guide: ',
    body: `## Overview\nStrengths, weaknesses, typical uses.\n\n## Settings that work\n- Nozzle: ... °C\n- Bed: ... °C\n- Drying: ... °C for ... h\n- Cooling / chamber:\n\n## Gotchas\n- \n`,
  },
  troubleshooting: {
    title: 'Fix: ',
    body: `## Symptom\nWhat you see (photo helps).\n\n## Likely causes\n1. \n\n## Fix\n1. \n\n## HMS / error codes\n`,
  },
  safety: {
    title: 'Safety: ',
    body: `## Risk\n\n## Rules\n- \n\n## In case of\n`,
  },
};

export const ProceduresSection: React.FC<{ procedures: Procedure[]; onChanged: () => void; onOpenFile: (id: number) => void }> = ({ procedures, onChanged, onOpenFile }) => {
  const { canEdit, usersById, user } = useApp();
  const [cat, setCat] = useState<string>('all');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [doc, setDoc] = useState<Procedure | null>(null);
  const [editing, setEditing] = useState<(Partial<Procedure> & { file_ids?: number[] }) | null>(null);
  const [preview, setPreview] = useState(false);
  const [picker, setPicker] = useState(false);
  const [oldRev, setOldRev] = useState<{ title: string; body: string; revision: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [loadingDoc, setLoadingDoc] = useState(false);

  useEffect(() => {
    if (openId == null) { setDoc(null); return; }
    const key = `hub:procedure:${openId}`;
    const cached = readCache<Procedure>(key)?.data || procedures.find((p) => p.id === openId) || null;
    if (cached) {
      setDoc(cached);
      setLoadingDoc(false);
    } else {
      setLoadingDoc(true);
    }
    let alive = true;
    fetchWithCache(key, () => api.hub.procedure(openId), { staleMs: 10_000, background: Boolean(cached) })
      .then((d) => { if (alive) setDoc(d); })
      .catch(() => { if (alive && !cached) setOpenId(null); })
      .finally(() => { if (alive) setLoadingDoc(false); });
    return () => { alive = false; };
  }, [openId, procedures]);

  const shown = procedures.filter((p) => (cat === 'all' || p.category === cat) &&
    `${p.title} ${p.summary || ''} ${p.tags} ${p.body}`.toLowerCase().includes(q.toLowerCase()));

  const startNew = (category: string) => {
    const t = TEMPLATES[category] || TEMPLATES.workflow;
    setError(null); setPreview(false);
    setEditing({ category, title: t.title, body: t.body, tags: '', summary: '', file_ids: [], files: [] });
  };

  const save = async () => {
    if (!editing) return;
    setSaving(true); setError(null);
    try {
      const saved = await api.hub.saveProcedure(editing);
      setEditing(null);
      onChanged();
      setOpenId(saved.id);
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  if (openId != null && !doc && loadingDoc) {
    return <div className={`${card} p-8 flex items-center justify-center gap-2 text-xs text-slate-400`}><Spinner className="w-4 h-4 text-accent-400" /> Loading procedure…</div>;
  }

  if (doc && !editing) {
    const c = CATEGORIES.find((x) => x.id === doc.category);
    return (
      <article className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={() => setOpenId(null)} className={btnGhost}><ArrowLeft className="w-3.5 h-3.5" /> All procedures</button>
          <span className="flex-1" />
          {canEdit && <>
            {(doc.created_by === user?.id || user?.role === 'admin') && <button disabled={deleting} onClick={async () => { if (!confirm(`Delete "${doc.title}"?`)) return; setDeleting(true); try { await api.hub.deleteProcedure(doc.id); setOpenId(null); onChanged(); } finally { setDeleting(false); } }} className={`${btnGhost} text-rose-400`}>{deleting ? <Spinner /> : <Trash2 className="w-3.5 h-3.5" />} {deleting ? 'Deleting…' : 'Delete'}</button>}
            <button onClick={() => { setError(null); setPreview(false); setEditing({ ...doc, file_ids: doc.files.map((f) => f.id) }); }} className={btnPrimary}><Pencil className="w-3.5 h-3.5" /> Edit</button>
          </>}
        </div>
        <div className="grid lg:grid-cols-[1fr_240px] gap-3">
          <div className={`${card} p-5 sm:p-6 min-w-0`}>
            <p className="text-xs text-accent-300 font-medium inline-flex items-center gap-1.5">{c && <c.icon className="w-3.5 h-3.5" />} {c?.label}</p>
            <h2 className="text-xl font-semibold text-white mt-1">{doc.title}</h2>
            {doc.summary && <p className="text-sm text-slate-400 mt-1">{doc.summary}</p>}
            <div className="mt-4"><Markdown>{doc.body}</Markdown></div>
          </div>
          <aside className="space-y-3">
            {doc.files.length > 0 && <div className={`${card} p-3`}><p className="text-xs font-semibold text-slate-400 mb-2">Files</p><AttachedFiles files={doc.files} onOpen={onOpenFile} /></div>}
            {tagChips(doc.tags).length > 0 && <div className={`${card} p-3 flex flex-wrap gap-1.5`}>{tagChips(doc.tags).map((t) => <span key={t} className="px-2 py-0.5 rounded-md bg-[#101214] border border-[#2d343b] text-xs text-slate-300">#{t}</span>)}</div>}
            <div className={`${card} p-3`}>
              <p className="text-xs font-semibold text-slate-400 mb-2 flex items-center gap-1.5"><History className="w-3.5 h-3.5" /> History</p>
              <ul className="space-y-1.5 text-xs">
                <li className="text-slate-200">v{doc.revision} · current · {displayName(usersById.get(doc.updated_by || doc.created_by || 0))}<br /><span className="text-slate-500">{new Date(doc.updated_at).toLocaleString()}</span></li>
                {(doc.revisions || []).filter((r) => r.revision !== doc.revision).map((r) => (
                  <li key={r.revision}>
                    <button onClick={async () => setOldRev(await api.hub.revision(doc.id, r.revision))} className="text-left text-slate-400 hover:text-accent-300">
                      v{r.revision} · {displayName(usersById.get(r.edited_by || 0))}<br /><span className="text-slate-500">{new Date(r.created_at).toLocaleString()}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
        {oldRev && (
          <Modal title={`${oldRev.title} (v${oldRev.revision})`} onClose={() => setOldRev(null)} wide
            footer={canEdit ? <><span className="flex-1" /><button onClick={() => { setEditing({ ...doc, title: oldRev.title, body: oldRev.body, file_ids: doc.files.map((f) => f.id) }); setOldRev(null); }} className={btnPrimary}>Restore this version</button></> : undefined}>
            <Markdown>{oldRev.body}</Markdown>
          </Modal>
        )}
      </article>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {[{ id: 'all', label: 'All', icon: BookOpen }, ...CATEGORIES].map((c) => {
          const Icon = c.icon;
          return (
            <button key={c.id} onClick={() => setCat(c.id)} aria-pressed={cat === c.id}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition-colors ${cat === c.id ? 'border-accent-500/60 bg-accent-950/30 text-white' : 'border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'}`}>
              <Icon className="w-3.5 h-3.5 opacity-75" /> {c.label}
            </button>
          );
        })}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search procedures" aria-label="Search procedures" className={`${inputCls} !w-48`} />
        <span className="flex-1" />
        {canEdit && <button onClick={() => startNew(cat === 'all' ? 'workflow' : cat)} className={btnPrimary}><Plus className="w-3.5 h-3.5" /> New procedure</button>}
      </div>

      {shown.length === 0 && (
        <div className={`${card} p-6 text-center`}>
          <BookOpen className="w-6 h-6 text-slate-600 mx-auto" />
          <p className="text-xs text-slate-500 mt-2">No procedures here yet. Start from a template:</p>
          {canEdit && <div className="flex flex-wrap justify-center gap-2 mt-3">{CATEGORIES.map((c) => <button key={c.id} onClick={() => startNew(c.id)} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border border-[#2d343b] text-slate-300 hover:border-accent-500/60"><c.icon className="w-3.5 h-3.5" /> {c.label}</button>)}</div>}
        </div>
      )}
      <ul className="grid sm:grid-cols-2 gap-3">
        {shown.map((p) => {
          const c = CATEGORIES.find((x) => x.id === p.category);
          const Icon = c?.icon || BookOpen;
          return (
            <li key={p.id}>
              <button onClick={() => setOpenId(p.id)} className={`${card} w-full h-full text-left p-4 hover:border-slate-600 transition-colors`}>
                <div className="flex items-start gap-3">
                  <span className="w-8 h-8 rounded-lg bg-[#101214] border border-[#22272b] flex items-center justify-center text-slate-400 shrink-0 mt-0.5" aria-hidden>
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white">{p.title}</p>
                    <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">{p.summary || p.body.replace(/[#*`>|-]/g, '').slice(0, 140)}</p>
                    <p className="text-xs text-slate-500 mt-2">{c?.label} · v{p.revision} · {displayName(usersById.get(p.updated_by || p.created_by || 0))} · {new Date(p.updated_at).toLocaleDateString()}{p.files.length ? ` · ${p.files.length} file${p.files.length > 1 ? 's' : ''}` : ''}</p>
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>

      {editing && (
        <Modal title={editing.id ? `Edit: ${editing.title}` : 'New procedure'} onClose={() => setEditing(null)} wide
          footer={<>
            <button onClick={() => setPreview(!preview)} className={btnGhost}>{preview ? <><Pencil className="w-3.5 h-3.5" /> Write</> : <><Eye className="w-3.5 h-3.5" /> Preview</>}</button>
            <span className="flex-1" />
            {editing.id && <span className="text-xs text-slate-500">Saving keeps v{editing.revision} in history</span>}
            <button onClick={() => setEditing(null)} className={btnGhost}>Cancel</button>
            <button onClick={save} className={btnPrimary}>Save</button>
          </>}>
          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
          <div className="grid sm:grid-cols-[1fr_180px] gap-3">
            <Field label="Title"><input autoFocus className={inputCls} value={editing.title || ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></Field>
            <Field label="Category">
              <SelectMenu
                title="Category"
                value={editing.category || 'workflow'}
                onChange={(v) => setEditing({ ...editing, category: v })}
                options={CATEGORIES.map((c) => ({ value: c.id, label: c.label }))}
              />
            </Field>
          </div>
          <Field label="Summary"><input className={inputCls} value={editing.summary || ''} onChange={(e) => setEditing({ ...editing, summary: e.target.value })} placeholder="One line people see in the list" /></Field>
          <Field label="Steps & notes (markdown)" hint="Headings, numbered steps, checklists (- [ ]), and tables all work.">
            {preview
              ? <div className="min-h-[300px] p-3 rounded-lg bg-[#101214] border border-[#2d343b]"><Markdown>{editing.body || ''}</Markdown></div>
              : <textarea className={`${inputCls} font-mono leading-relaxed`} rows={16} value={editing.body || ''} onChange={(e) => setEditing({ ...editing, body: e.target.value })} />}
          </Field>
          <Field label="Tags"><input className={inputCls} value={editing.tags || ''} onChange={(e) => setEditing({ ...editing, tags: e.target.value })} placeholder="p2s, ams, petg" /></Field>
          <Field label="Files" hint="Models, project 3MFs, exported presets, photos.">
            <AttachedFiles files={(editing.files || []).filter((f) => (editing.file_ids || []).includes(f.id))} onOpen={onOpenFile} onEdit={() => setPicker(true)} />
          </Field>
          <FilePicker open={picker} selected={editing.file_ids || []} onClose={() => setPicker(false)}
            onChange={(ids, files: LibraryFile[]) => setEditing({ ...editing, file_ids: ids, files })} />
        </Modal>
      )}
    </div>
  );
};
