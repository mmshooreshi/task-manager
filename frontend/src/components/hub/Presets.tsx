import React, { useState } from 'react';
import { Plus, Star, Copy, Trash2, Droplets, SlidersHorizontal, Cpu } from 'lucide-react';
import { LibraryFile, PrintProfile, ProfileKind } from '../../types';
import { api } from '../../services/api';
import { useApp, displayName } from '../../context/AppContext';
import { Markdown } from '../Markdown';
import { AttachedFiles, FilePicker } from '../FilePicker';
import { card, inputCls, btnPrimary, btnGhost, Field, Modal, SettingsEditor, SETTING_KEYS, Spinner, tagChips } from './ui';

const KINDS: { id: ProfileKind; label: string; icon: React.ElementType; hint: string }[] = [
  { id: 'filament', label: 'Filament', icon: Droplets, hint: 'Temps, flow, pressure advance per spool type' },
  { id: 'process', label: 'Process / slicing', icon: SlidersHorizontal, hint: 'Layer height, walls, infill, supports' },
  { id: 'machine', label: 'Machine', icon: Cpu, hint: 'Nozzle, plate, firmware setup' },
];
const MATERIALS = ['PLA', 'PLA Matte', 'PLA-CF', 'PETG', 'PETG-HF', 'ABS', 'ASA', 'TPU', 'PA', 'PA-CF', 'PC', 'PVA', 'Support'];

export const PresetsSection: React.FC<{ profiles: PrintProfile[]; onChanged: () => void; onOpenFile: (id: number) => void }> = ({ profiles, onChanged, onOpenFile }) => {
  const { canEdit, usersById, user } = useApp();
  const [kind, setKind] = useState<ProfileKind | 'all'>('all');
  const [editing, setEditing] = useState<(Partial<PrintProfile> & { file_ids?: number[] }) | null>(null);
  const [viewing, setViewing] = useState<PrintProfile | null>(null);
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [q, setQ] = useState('');

  const shown = profiles.filter((p) => (kind === 'all' || p.kind === kind) &&
    `${p.name} ${p.material || ''} ${p.brand || ''} ${p.tags}`.toLowerCase().includes(q.toLowerCase()));

  const save = async () => {
    if (!editing) return;
    setSaving(true); setError(null);
    try {
      const saved = await api.hub.saveProfile(editing);
      setEditing(null);
      setViewing(saved);
      onChanged();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {(['all', ...KINDS.map((k) => k.id)] as const).map((k) => (
          <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k}
            className={`px-2.5 py-1 rounded-lg text-xs border ${kind === k ? 'border-accent-500/60 bg-accent-950/30 text-white' : 'border-[#22272b] bg-[#161a1d] text-slate-400'}`}>
            {k === 'all' ? 'All presets' : KINDS.find((x) => x.id === k)!.label}
          </button>
        ))}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter" aria-label="Filter presets" className={`${inputCls} !w-40`} />
        <span className="flex-1" />
        {canEdit && <button onClick={() => { setError(null); setEditing({ kind: kind === 'all' ? 'filament' : kind, settings: {}, nozzle: '0.4', tags: '' }); }} className={btnPrimary}><Plus className="w-3.5 h-3.5" /> New preset</button>}
      </div>

      {shown.length === 0 && <p className={`${card} p-6 text-center text-xs text-slate-500`}>No presets yet. Save the settings that work for each filament and print type so nobody has to rediscover them.</p>}
      <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {shown.map((p) => {
          const K = KINDS.find((k) => k.id === p.kind) || KINDS[0];
          const top = Object.entries(p.settings).slice(0, 4);
          return (
            <li key={p.id}>
              <button onClick={() => setViewing(p)} className={`${card} w-full text-left p-4 hover:border-slate-600 h-full`}>
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl flex items-center justify-center border border-white/10 shrink-0" style={{ backgroundColor: p.color || '#22272b' }}>
                    <K.icon className="w-4 h-4 text-white drop-shadow" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white truncate">{p.name}</p>
                    <p className="text-xs text-slate-500 truncate">{[K.label, p.material, p.brand, p.nozzle && `${p.nozzle} mm`].filter(Boolean).join(' · ')}</p>
                  </div>
                  {p.is_favorite && <Star className="w-4 h-4 text-amber-400 fill-amber-400" aria-label="Favorite" />}
                </div>
                {top.length > 0 && (
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 mt-3 text-xs">
                    {top.map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-2 min-w-0"><dt className="text-slate-500 truncate">{SETTING_KEYS[p.kind]?.find((s) => s.key === k)?.label || k}</dt><dd className="text-slate-200 tabular-nums">{String(v)}</dd></div>
                    ))}
                  </dl>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {viewing && !editing && (
        <Modal title={viewing.name} onClose={() => setViewing(null)}
          footer={canEdit ? <>
            {(viewing.created_by === user?.id || user?.role === 'admin') && <button disabled={deleting} onClick={async () => { if (!confirm(`Delete "${viewing.name}"?`)) return; setDeleting(true); await api.hub.deleteProfile(viewing.id).then(() => { setViewing(null); onChanged(); }).catch((e) => alert(e.message)).finally(() => setDeleting(false)); }} className={`${btnGhost} text-rose-400`}>{deleting ? <Spinner /> : <Trash2 className="w-3.5 h-3.5" />} {deleting ? 'Deleting…' : 'Delete'}</button>}
            <span className="flex-1" />
            <button disabled={duplicating} onClick={async () => { setDuplicating(true); try { const d = await api.hub.duplicateProfile(viewing.id); onChanged(); setViewing(d); } finally { setDuplicating(false); } }} className={btnGhost}>{duplicating ? <Spinner /> : <Copy className="w-3.5 h-3.5" />} {duplicating ? 'Copying…' : 'Duplicate'}</button>
            <button onClick={() => { setError(null); setEditing({ ...viewing, file_ids: viewing.files.map((f) => f.id) }); }} className={btnPrimary}>Edit</button>
          </> : undefined}>
          <p className="text-xs text-slate-400">{[KINDS.find((k) => k.id === viewing.kind)?.label, viewing.material, viewing.brand, viewing.nozzle && `${viewing.nozzle} mm nozzle`, viewing.plate].filter(Boolean).join(' · ')}</p>
          {Object.keys(viewing.settings).length > 0 && (
            <table className="w-full text-xs">
              <tbody>
                {Object.entries(viewing.settings).map(([k, v]) => {
                  const m = SETTING_KEYS[viewing.kind]?.find((s) => s.key === k);
                  return <tr key={k} className="border-b border-[#22272b]"><td className="py-1.5 text-slate-400">{m?.label || k}</td><td className="py-1.5 text-slate-100 text-right tabular-nums">{String(v)} {m?.unit}</td></tr>;
                })}
              </tbody>
            </table>
          )}
          {viewing.notes && <Markdown>{viewing.notes}</Markdown>}
          {tagChips(viewing.tags).length > 0 && <div className="flex flex-wrap gap-1.5">{tagChips(viewing.tags).map((t) => <span key={t} className="px-2 py-0.5 rounded-md bg-[#101214] border border-[#2d343b] text-xs text-slate-300">#{t}</span>)}</div>}
          {viewing.files.length > 0 && <div><p className="text-xs font-semibold text-slate-400 mb-1.5">Files</p><AttachedFiles files={viewing.files} onOpen={onOpenFile} /></div>}
          <p className="text-xs text-slate-500">Last edited by {displayName(usersById.get(viewing.updated_by || viewing.created_by || 0))}</p>
        </Modal>
      )}

      {editing && (
        <Modal title={editing.id ? `Edit ${editing.name}` : 'New preset'} onClose={() => setEditing(null)} wide
          footer={<><span className="flex-1" /><button disabled={saving} onClick={() => setEditing(null)} className={btnGhost}>Cancel</button><button disabled={saving} onClick={save} className={btnPrimary}>{saving ? <><Spinner /> Saving…</> : 'Save preset'}</button></>}>
          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
          <div className="grid grid-cols-3 gap-2">
            {KINDS.map((k) => (
              <button key={k.id} type="button" onClick={() => setEditing({ ...editing, kind: k.id })} aria-pressed={editing.kind === k.id}
                className={`p-2.5 rounded-xl border text-left ${editing.kind === k.id ? 'border-accent-500/60 bg-accent-950/30' : 'border-[#2d343b] bg-[#101214]'}`}>
                <k.icon className="w-4 h-4 text-accent-300" />
                <p className="text-xs text-white mt-1">{k.label}</p>
                <p className="text-[11px] text-slate-500">{k.hint}</p>
              </button>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Name"><input autoFocus className={inputCls} value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Bambu PETG HF, black, fast" /></Field>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Field label="Material">
                <input list="materials" className={inputCls} value={editing.material || ''} onChange={(e) => setEditing({ ...editing, material: e.target.value })} />
                <datalist id="materials">{MATERIALS.map((m) => <option key={m} value={m} />)}</datalist>
              </Field>
              <Field label="Color"><input type="color" className="h-[34px] w-12 rounded-lg bg-[#101214] border border-[#2d343b]" value={editing.color || '#22b8cf'} onChange={(e) => setEditing({ ...editing, color: e.target.value })} /></Field>
            </div>
            <Field label="Brand"><input className={inputCls} value={editing.brand || ''} onChange={(e) => setEditing({ ...editing, brand: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Nozzle (mm)"><input list="nozzles" className={inputCls} value={editing.nozzle || ''} onChange={(e) => setEditing({ ...editing, nozzle: e.target.value })} /><datalist id="nozzles">{['0.2', '0.4', '0.6', '0.8'].map((n) => <option key={n} value={n} />)}</datalist></Field>
              <Field label="Plate"><input className={inputCls} value={editing.plate || ''} onChange={(e) => setEditing({ ...editing, plate: e.target.value })} placeholder="Textured PEI" /></Field>
            </div>
          </div>
          <Field label="Settings"><SettingsEditor value={editing.settings || {}} onChange={(s) => setEditing({ ...editing, settings: s })} suggestions={SETTING_KEYS[editing.kind || 'filament']} /></Field>
          <Field label="Notes (markdown)" hint="What it's good for, gotchas, how you tuned it.">
            <textarea className={inputCls} rows={5} value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
          </Field>
          <div className="grid sm:grid-cols-2 gap-3 items-end">
            <Field label="Tags"><input className={inputCls} value={editing.tags || ''} onChange={(e) => setEditing({ ...editing, tags: e.target.value })} placeholder="functional, outdoor" /></Field>
            <label className="flex items-center gap-2 text-xs text-slate-200 pb-2"><input type="checkbox" className="accent-amber-400" checked={!!editing.is_favorite} onChange={(e) => setEditing({ ...editing, is_favorite: e.target.checked })} /> Favorite (pinned first)</label>
          </div>
          <Field label="Files" hint="Attach exported Bambu Studio presets (.json) or a project 3MF.">
            <AttachedFiles files={(editing.files || []).filter((f) => (editing.file_ids || []).includes(f.id))} onOpen={onOpenFile} onEdit={() => setPicker(true)} />
          </Field>
          <FilePicker open={picker} selected={editing.file_ids || []} onClose={() => setPicker(false)}
            onChange={(ids, files: LibraryFile[]) => setEditing({ ...editing, file_ids: ids, files })} />
        </Modal>
      )}
    </div>
  );
};
