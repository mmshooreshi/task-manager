import React, { useState } from 'react';
import { Plus, Star, Trash2, Clock, Weight, CheckCircle2, AlertTriangle, XCircle, Loader2, Printer as PrinterIcon, RefreshCw, Cloud } from 'lucide-react';
import { LibraryFile, PrintLog, PrintOutcome, PrintProfile, Printer, Task } from '../../types';
import { api } from '../../services/api';
import { useApp, displayName } from '../../context/AppContext';
import { Avatar } from '../Avatar';
import { Markdown } from '../Markdown';
import { AttachedFiles, FilePicker } from '../FilePicker';
import { FileThumb } from '../FileThumb';
import { card, inputCls, btnPrimary, btnGhost, Field, Modal, SettingsEditor, SETTING_KEYS, tagChips } from './ui';

export const OUTCOMES: Record<PrintOutcome, { label: string; icon: React.ElementType; cls: string }> = {
  success: { label: 'Success', icon: CheckCircle2, cls: 'text-emerald-300 bg-emerald-950/40 border-emerald-800/50' },
  partial: { label: 'Partial', icon: AlertTriangle, cls: 'text-amber-300 bg-amber-950/40 border-amber-800/50' },
  failed: { label: 'Failed', icon: XCircle, cls: 'text-rose-300 bg-rose-950/40 border-rose-800/50' },
  in_progress: { label: 'Printing', icon: Loader2, cls: 'text-accent-300 bg-accent-950/40 border-accent-800/50' },
};

export const OutcomeBadge: React.FC<{ outcome: PrintOutcome }> = ({ outcome }) => {
  const o = OUTCOMES[outcome] || OUTCOMES.success;
  return <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-medium ${o.cls}`}><o.icon className="w-3 h-3" />{o.label}</span>;
};

const Stars: React.FC<{ value?: number | null; onChange?: (v: number) => void }> = ({ value, onChange }) => (
  <span className="inline-flex" role={onChange ? 'radiogroup' : undefined} aria-label="Rating">
    {[1, 2, 3, 4, 5].map((n) => {
      const on = (value || 0) >= n;
      const s = <Star className={`w-3.5 h-3.5 ${on ? 'text-amber-400 fill-amber-400' : 'text-slate-600'}`} />;
      return onChange
        ? <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} stars`} onClick={() => onChange(value === n ? 0 : n)} className="p-0.5">{s}</button>
        : <span key={n}>{s}</span>;
    })}
  </span>
);

const fmtDuration = (m?: number | null) => (m ? `${Math.floor(m / 60)}h ${m % 60}m` : null);

export const PrintLogCard: React.FC<{ log: PrintLog; onClick: () => void; compact?: boolean }> = ({ log, onClick, compact }) => {
  const { usersById } = useApp();
  const who = usersById.get(log.created_by || 0);
  const thumb = log.files.find((f) => f.current?.has_thumb || f.kind === 'image' || ['stl', '3mf', 'obj'].includes(f.kind)) || log.files[0];
  return (
    <button onClick={onClick} className={`${card} w-full text-left p-3 hover:border-slate-600 flex gap-3`}>
      {thumb ? <FileThumb file={thumb} size={compact ? 44 : 64} /> : log.cover_url ? <img src={log.cover_url} alt="" className={`${compact ? 'w-11 h-11' : 'w-14 h-14'} rounded-lg bg-[#101214] border border-[#22272b] object-cover shrink-0`} /> : <span className={`${compact ? 'w-11 h-11' : 'w-14 h-14'} rounded-lg bg-[#101214] border border-[#22272b] flex items-center justify-center text-slate-400 shrink-0`} aria-hidden><PrinterIcon className={compact ? 'w-4 h-4' : 'w-5 h-5'} /></span>}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-white truncate flex-1">{log.title}</p>
          <OutcomeBadge outcome={log.outcome} />
        </div>
        <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
          {log.printed_on && <span>{new Date(log.printed_on).toLocaleDateString()}</span>}
          {log.material && <span>{log.material}</span>}
          {fmtDuration(log.duration_min) && <span className="inline-flex items-center gap-0.5"><Clock className="w-3 h-3" />{fmtDuration(log.duration_min)}</span>}
          {log.filament_g ? <span className="inline-flex items-center gap-0.5"><Weight className="w-3 h-3" />{log.filament_g} g</span> : null}
          {log.rating ? <Stars value={log.rating} /> : null}
        </p>
        {!compact && log.lessons && <p className="text-xs text-slate-400 mt-1.5 line-clamp-2">{log.lessons}</p>}
      </div>
      {who && <Avatar user={who} size="sm" />}
    </button>
  );
};

export const PrintLogsSection: React.FC<{
  logs: PrintLog[]; profiles: PrintProfile[]; printers: Printer[]; tasks: Task[];
  onChanged: () => void; onOpenFile: (id: number) => void;
  openLogId?: number | null; onOpenLog?: (id: number | null) => void;
}> = ({ logs, profiles, printers, tasks, onChanged, onOpenFile, openLogId, onOpenLog }) => {
  const { canEdit, usersById, user } = useApp();
  const [filter, setFilter] = useState<PrintOutcome | 'all'>('all');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<(Partial<PrintLog> & { file_ids?: number[] }) | null>(null);
  const [localView, setLocalView] = useState<number | null>(null);
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const viewId = openLogId !== undefined ? openLogId : localView;
  const setView = onOpenLog || setLocalView;
  const viewing = logs.find((l) => l.id === viewId) || null;
  const hasCloudPrinter = printers.some((p) => p.connection_mode === 'cloud' && p.has_cloud_token);
  const manualCount = logs.filter((l) => !l.source || l.source === 'manual').length;

  const doSync = async () => {
    setSyncing(true); setSyncMsg(null); setError(null);
    try {
      const res = await api.hub.syncLogs(50);
      setSyncMsg(`Synced: ${res.created} new, ${res.updated} updated`);
      onChanged();
    } catch (e: any) {
      setError(e.message || 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const doClearManual = async () => {
    if (!confirm(`Delete all ${manualCount} manual/seeded print log(s)? Synced Bambu prints will be kept.`)) return;
    setSyncMsg(null); setError(null);
    try {
      const res = await api.hub.clearManualLogs();
      setSyncMsg(`Removed ${res.deleted} manual log(s).`);
      onChanged();
    } catch (e: any) {
      setError(e.message || 'Clear failed');
    }
  };

  const shown = logs.filter((l) => (filter === 'all' || l.outcome === filter) &&
    `${l.title} ${l.material || ''} ${l.issues || ''} ${l.lessons || ''} ${l.tags}`.toLowerCase().includes(q.toLowerCase()));
  const profileName = (id?: number | null) => profiles.find((p) => p.id === id)?.name;
  const filaments = profiles.filter((p) => p.kind === 'filament');
  const processes = profiles.filter((p) => p.kind === 'process');

  const startNew = () => {
    setError(null);
    setEditing({ title: '', outcome: 'success', printed_on: new Date().toISOString().slice(0, 10), printer_id: printers[0]?.id ?? null, settings: {}, tags: '', file_ids: [], files: [] });
  };

  const save = async () => {
    if (!editing) return;
    try {
      const saved = await api.hub.saveLog({ ...editing, rating: editing.rating || null });
      setEditing(null);
      onChanged();
      setView(saved.id);
    } catch (e: any) { setError(e.message); }
  };

  const canDelete = (l: PrintLog) => canEdit && (l.created_by === user?.id || user?.role === 'admin');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'success', 'partial', 'failed', 'in_progress'] as const).map((k) => (
          <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k}
            className={`px-2.5 py-1 rounded-lg text-xs border ${filter === k ? 'border-accent-500/60 bg-accent-950/30 text-white' : 'border-[#22272b] bg-[#161a1d] text-slate-400'}`}>
            {k === 'all' ? `All (${logs.length})` : `${OUTCOMES[k].label} (${logs.filter((l) => l.outcome === k).length})`}
          </button>
        ))}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search lessons, issues" aria-label="Search print log" className={`${inputCls} !w-48`} />
        <span className="flex-1" />
        {canEdit && hasCloudPrinter && (
          <button onClick={doSync} disabled={syncing} className={btnGhost}>
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} /> {syncing ? 'Syncing…' : 'Sync Bambu history'}
          </button>
        )}
        {user?.role === 'admin' && manualCount > 0 && (
          <button onClick={doClearManual} className={`${btnGhost} text-rose-400`}>
            <Trash2 className="w-3.5 h-3.5" /> Clear manual ({manualCount})
          </button>
        )}
        {canEdit && <button onClick={startNew} className={btnPrimary}><Plus className="w-3.5 h-3.5" /> Log a print</button>}
      </div>
      {syncMsg && <p className="text-xs text-emerald-400">{syncMsg}</p>}
      {error && !editing && <p role="alert" className="text-xs text-rose-400">{error}</p>}

      {shown.length === 0 && <p className={`${card} p-6 text-center text-xs text-slate-500`}>No prints logged yet. Log every print, especially the failures: that's where the lessons are.</p>}
      <ul className="space-y-2">{shown.map((l) => <li key={l.id}><PrintLogCard log={l} onClick={() => setView(l.id)} /></li>)}</ul>

      {viewing && !editing && (
        <Modal title={viewing.title} onClose={() => setView(null)} wide
          footer={canEdit ? <>
            {canDelete(viewing) && <button onClick={async () => { if (!confirm('Delete this print log?')) return; await api.hub.deleteLog(viewing.id); setView(null); onChanged(); }} className={`${btnGhost} text-rose-400`}><Trash2 className="w-3.5 h-3.5" /> Delete</button>}
            <span className="flex-1" />
            <button onClick={() => { setError(null); setEditing({ ...viewing, file_ids: viewing.files.map((f) => f.id) }); }} className={btnPrimary}>Edit</button>
          </> : undefined}>
          <div className="flex items-center gap-2 flex-wrap">
            <OutcomeBadge outcome={viewing.outcome} />
            {(viewing.source === 'bambu_cloud' || viewing.source === 'bambu_mqtt') && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[#2d343b] bg-[#101214] text-[11px] text-slate-300">
                <Cloud className="w-3 h-3 text-accent-400" />
                {viewing.source === 'bambu_cloud' ? 'Bambu Cloud' : 'Live MQTT'}
              </span>
            )}
            {viewing.rating ? <Stars value={viewing.rating} /> : null}
            <span className="text-xs text-slate-400">{[viewing.printed_on && new Date(viewing.printed_on).toLocaleDateString(), printers.find((p) => p.id === viewing.printer_id)?.name, viewing.created_by ? `logged by ${displayName(usersById.get(viewing.created_by))}` : 'auto-logged'].filter(Boolean).join(' · ')}</span>
          </div>
          {viewing.cover_url && (
            <img src={viewing.cover_url} alt={viewing.title} className="w-full max-h-56 object-contain rounded-xl bg-[#101214] border border-[#22272b]" />
          )}
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              ['Material', viewing.material],
              ['Time', fmtDuration(viewing.duration_min)],
              ['Filament', viewing.filament_g ? `${viewing.filament_g} g` : null],
              ['Started', viewing.started_at ? new Date(viewing.started_at).toLocaleString() : null],
              ['Ended', viewing.ended_at ? new Date(viewing.ended_at).toLocaleString() : null],
              ['Task', tasks.find((t) => t.id === viewing.task_id)?.title],
              ['Filament preset', profileName(viewing.filament_profile_id)],
              ['Process preset', profileName(viewing.process_profile_id)],
            ].filter(([, v]) => v).map(([k, v]) => (
              <div key={k as string} className="p-2 rounded-lg bg-[#101214] border border-[#22272b]"><dt className="text-[11px] text-slate-500">{k}</dt><dd className="text-xs text-slate-100 truncate">{v}</dd></div>
            ))}
          </dl>
          {viewing.has_raw_cloud && viewing.raw_cloud && (
            <details className="rounded-lg bg-[#101214] border border-[#22272b] p-2.5 text-xs">
              <summary className="cursor-pointer text-slate-300 font-medium">Raw Bambu Cloud / Telemetry JSON</summary>
              <pre className="mt-2 max-h-72 overflow-auto text-[11px] text-slate-400 whitespace-pre-wrap break-all">{JSON.stringify(viewing.raw_cloud, null, 2)}</pre>
            </details>
          )}
          {Object.keys(viewing.settings).length > 0 && (
            <div><p className="text-xs font-semibold text-slate-400 mb-1">Settings changed for this print</p>
              <div className="flex flex-wrap gap-1.5">{Object.entries(viewing.settings).map(([k, v]) => <span key={k} className="px-2 py-0.5 rounded-md bg-[#101214] border border-[#2d343b] text-xs text-slate-300">{SETTING_KEYS.log?.find((s) => s.key === k)?.label || k}: <b className="text-white">{String(v)}</b></span>)}</div></div>
          )}
          {viewing.issues && <div><p className="text-xs font-semibold text-rose-300 mb-1">What went wrong</p><Markdown>{viewing.issues}</Markdown></div>}
          {viewing.lessons && <div className="p-3 rounded-xl bg-amber-950/20 border border-amber-800/30"><p className="text-xs font-semibold text-amber-300 mb-1">💡 Lessons learned</p><Markdown>{viewing.lessons}</Markdown></div>}
          {viewing.files.length > 0 && <div><p className="text-xs font-semibold text-slate-400 mb-1.5">Files & photos</p><AttachedFiles files={viewing.files} onOpen={onOpenFile} size={72} /></div>}
          {tagChips(viewing.tags).length > 0 && <div className="flex flex-wrap gap-1.5">{tagChips(viewing.tags).map((t) => <span key={t} className="px-2 py-0.5 rounded-md bg-[#101214] border border-[#2d343b] text-xs text-slate-300">#{t}</span>)}</div>}
        </Modal>
      )}

      {editing && (
        <Modal title={editing.id ? 'Edit print log' : 'Log a print'} onClose={() => setEditing(null)} wide
          footer={<><span className="flex-1" /><button onClick={() => setEditing(null)} className={btnGhost}>Cancel</button><button onClick={save} className={btnPrimary}>Save</button></>}>
          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
          <Field label="What did you print?"><input autoFocus className={inputCls} value={editing.title || ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} placeholder="e.g. Enclosure lid v3, PETG" /></Field>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(OUTCOMES) as PrintOutcome[]).map((k) => {
              const o = OUTCOMES[k];
              return (
                <button key={k} type="button" onClick={() => setEditing({ ...editing, outcome: k })} aria-pressed={editing.outcome === k}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs ${editing.outcome === k ? o.cls : 'border-[#2d343b] text-slate-400'}`}>
                  <o.icon className="w-3.5 h-3.5" />{o.label}
                </button>
              );
            })}
            <span className="flex-1" />
            <Stars value={editing.rating} onChange={(v) => setEditing({ ...editing, rating: v })} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Date"><input type="date" className={inputCls} value={(editing.printed_on || '').slice(0, 10)} onChange={(e) => setEditing({ ...editing, printed_on: e.target.value || null })} /></Field>
            <Field label="Printer">
              <select className={inputCls} value={editing.printer_id ?? ''} onChange={(e) => setEditing({ ...editing, printer_id: e.target.value ? Number(e.target.value) : null })}>
                <option value="">—</option>{printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Time (min)"><input type="number" min={0} className={inputCls} value={editing.duration_min ?? ''} onChange={(e) => setEditing({ ...editing, duration_min: e.target.value ? Number(e.target.value) : null })} /></Field>
            <Field label="Filament (g)"><input type="number" min={0} step="0.1" className={inputCls} value={editing.filament_g ?? ''} onChange={(e) => setEditing({ ...editing, filament_g: e.target.value ? Number(e.target.value) : null })} /></Field>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Filament preset">
              <select className={inputCls} value={editing.filament_profile_id ?? ''} onChange={(e) => {
                const id = e.target.value ? Number(e.target.value) : null;
                const p = filaments.find((x) => x.id === id);
                setEditing({ ...editing, filament_profile_id: id, material: editing.material || p?.material || null });
              }}>
                <option value="">—</option>{filaments.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Process preset">
              <select className={inputCls} value={editing.process_profile_id ?? ''} onChange={(e) => setEditing({ ...editing, process_profile_id: e.target.value ? Number(e.target.value) : null })}>
                <option value="">—</option>{processes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Material"><input className={inputCls} value={editing.material || ''} onChange={(e) => setEditing({ ...editing, material: e.target.value })} /></Field>
          </div>
          <Field label="Linked task">
            <select className={inputCls} value={editing.task_id ?? ''} onChange={(e) => setEditing({ ...editing, task_id: e.target.value ? Number(e.target.value) : null })}>
              <option value="">—</option>{tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
          </Field>
          <Field label="Settings you changed for this print"><SettingsEditor value={editing.settings || {}} onChange={(s) => setEditing({ ...editing, settings: s })} suggestions={SETTING_KEYS.log || []} /></Field>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="What went wrong"><textarea className={inputCls} rows={4} value={editing.issues || ''} onChange={(e) => setEditing({ ...editing, issues: e.target.value })} placeholder="Warping on corners, stringing between parts…" /></Field>
            <Field label="Lessons learned"><textarea className={inputCls} rows={4} value={editing.lessons || ''} onChange={(e) => setEditing({ ...editing, lessons: e.target.value })} placeholder="Next time: brim 5 mm, dry PETG 4h at 65 °C…" /></Field>
          </div>
          <Field label="Tags"><input className={inputCls} value={editing.tags || ''} onChange={(e) => setEditing({ ...editing, tags: e.target.value })} /></Field>
          <Field label="Files & photos" hint="Attach the model, the sliced 3MF, and photos of the result.">
            <AttachedFiles files={(editing.files || []).filter((f) => (editing.file_ids || []).includes(f.id))} onOpen={onOpenFile} onEdit={() => setPicker(true)} />
          </Field>
          <FilePicker open={picker} selected={editing.file_ids || []} onClose={() => setPicker(false)}
            onChange={(ids, files: LibraryFile[]) => setEditing({ ...editing, file_ids: ids, files })} />
        </Modal>
      )}
    </div>
  );
};
