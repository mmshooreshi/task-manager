import React, { useEffect, useState } from 'react';
import { Printer as PrinterIcon, Wifi, WifiOff, Thermometer, Layers, Timer, Settings2, Plus, Trash2 } from 'lucide-react';
import { Printer, PrinterStatus } from '../../types';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import { card, inputCls, btnPrimary, btnGhost, Field, Modal } from './ui';

const STATE_LABEL: Record<string, { label: string; cls: string }> = {
  RUNNING: { label: 'Printing', cls: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/30' },
  PREPARE: { label: 'Preparing', cls: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/30' },
  PAUSE: { label: 'Paused', cls: 'text-amber-200 bg-amber-500/15 border-amber-500/30' },
  FINISH: { label: 'Finished', cls: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30' },
  FAILED: { label: 'Failed', cls: 'text-rose-300 bg-rose-500/15 border-rose-500/30' },
  IDLE: { label: 'Idle', cls: 'text-slate-300 bg-slate-500/15 border-slate-500/30' },
};

function fmtMinutes(m?: number) {
  if (m === undefined || m === null) return '–';
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

/** Live card for one printer; polls while on screen. */
export const PrinterCard: React.FC<{ printer: Printer; onConfigure?: () => void }> = ({ printer, onConfigure }) => {
  const [st, setSt] = useState<PrinterStatus | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () => { if (document.visibilityState === 'visible') api.hub.printerStatus(printer.id).then((s) => alive && setSt(s)).catch(() => {}); };
    tick();
    const t = window.setInterval(tick, 5000);
    return () => { alive = false; window.clearInterval(t); };
  }, [printer.id]);

  const s = st?.status;
  const state = s?.gcode_state ? STATE_LABEL[s.gcode_state] || { label: s.gcode_state, cls: 'text-slate-300 border-slate-600' } : null;
  const printing = s?.gcode_state === 'RUNNING' || s?.gcode_state === 'PAUSE' || s?.gcode_state === 'PREPARE';

  return (
    <div className={`${card} p-4`}>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#101214] border border-[#2d343b] flex items-center justify-center"><PrinterIcon className="w-5 h-5 text-slate-300" /></div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-white truncate">{printer.name}</p>
          <p className="text-[11px] text-slate-500">Bambu Lab {printer.model}</p>
        </div>
        {state && <span className={`text-[11px] px-2 py-0.5 rounded-full border ${state.cls}`}>{state.label}</span>}
        {st?.enabled ? (
          st.connected ? <Wifi className="w-4 h-4 text-emerald-400" aria-label="Connected" /> : <WifiOff className="w-4 h-4 text-amber-400" aria-label="Not connected" />
        ) : null}
        {onConfigure && <button onClick={onConfigure} aria-label="Printer settings" className="p-1 text-slate-500 hover:text-white"><Settings2 className="w-4 h-4" /></button>}
      </div>

      {!st?.enabled && (
        <p className="mt-3 text-xs text-slate-500">Live status is off. {onConfigure ? 'Open settings to connect it over your network.' : 'An admin can connect it.'}</p>
      )}
      {st?.enabled && st.error && <p className="mt-3 text-xs text-amber-300">{st.error}</p>}
      {st?.enabled && !st.error && !s && <p className="mt-3 text-xs text-slate-500">Connecting…</p>}

      {s && (
        <div className="mt-3 space-y-3">
          {printing && (
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-slate-200 truncate pr-2">{s.subtask_name || 'Current print'}</span>
                <span className="text-slate-300 tabular-nums">{s.mc_percent ?? 0}%</span>
              </div>
              <div className="h-2 rounded-full bg-[#101214] overflow-hidden"><div className="h-full bg-cyan-500 transition-all" style={{ width: `${s.mc_percent ?? 0}%` }} /></div>
              <div className="flex gap-4 mt-1.5 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1"><Timer className="w-3 h-3" />{fmtMinutes(s.mc_remaining_time)} left</span>
                <span className="inline-flex items-center gap-1"><Layers className="w-3 h-3" />layer {s.layer_num ?? '–'}/{s.total_layer_num ?? '–'}</span>
              </div>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ['Nozzle', s.nozzle_temper, s.nozzle_target_temper],
              ['Bed', s.bed_temper, s.bed_target_temper],
              ['Chamber', s.chamber_temper, undefined],
            ].map(([label, cur, target]) => (
              <div key={label as string} className="rounded-lg bg-[#101214] border border-[#22272b] py-1.5">
                <p className="text-[10px] text-slate-500 flex items-center justify-center gap-1"><Thermometer className="w-3 h-3" />{label}</p>
                <p className="text-xs text-slate-100 tabular-nums">{cur !== undefined && cur !== null ? `${Math.round(cur as number)}°` : '–'}
                  {target ? <span className="text-slate-500"> / {Math.round(target as number)}°</span> : null}</p>
              </div>
            ))}
          </div>
          {s.ams.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {s.ams.map((t) => (
                <span key={`${t.unit}-${t.slot}`} className="inline-flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-lg bg-[#101214] border border-[#22272b] text-slate-300"
                  title={`AMS ${Number(t.unit) + 1} slot ${Number(t.slot) + 1}`}>
                  <span className="w-3 h-3 rounded-full border border-white/20" style={{ backgroundColor: t.color || '#555' }} />
                  {t.name}{t.remain !== null && t.remain >= 0 && <span className="text-slate-500">{t.remain}%</span>}
                </span>
              ))}
            </div>
          )}
          {(s.hms_count ?? 0) > 0 && <p className="text-[11px] text-amber-300">{s.hms_count} printer notice{s.hms_count === 1 ? '' : 's'}: check the screen.</p>}
        </div>
      )}
    </div>
  );
};

export const PrintersSection: React.FC<{ printers: Printer[]; onChanged: () => void }> = ({ printers, onChanged }) => {
  const { isAdmin } = useApp();
  const [editing, setEditing] = useState<(Partial<Printer> & { access_code?: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!editing) return;
    try { await api.hub.savePrinter(editing); setEditing(null); onChanged(); } catch (e: any) { setError(e.message); }
  };

  return (
    <div className="space-y-3">
      <div className="grid md:grid-cols-2 gap-3">
        {printers.map((p) => <PrinterCard key={p.id} printer={p} onConfigure={isAdmin ? () => { setError(null); setEditing({ ...p, access_code: '' }); } : undefined} />)}
        {printers.length === 0 && <p className="text-xs text-slate-500">No printers yet.</p>}
      </div>
      {isAdmin && <button onClick={() => { setError(null); setEditing({ name: 'P2S', model: 'P2S', connect_enabled: false, access_code: '' }); }} className={btnPrimary}><Plus className="w-3.5 h-3.5" /> Add printer</button>}

      <div className={`${card} p-4 text-xs text-slate-300 space-y-2`}>
        <p className="font-semibold text-white">Connecting a Bambu Lab P2S for live status</p>
        <ol className="list-decimal pl-5 space-y-1 text-slate-400">
          <li>On the printer screen, open Settings, turn on <b className="text-slate-200">LAN Only</b> mode and note the <b className="text-slate-200">Access Code</b> and IP address.</li>
          <li>The serial number is under Settings &gt; Device (or on the sticker on the back).</li>
          <li>Enter them here and switch on live status. The server running this app must be on the same network as the printer.</li>
        </ol>
        <p className="text-slate-500">This only reads status (progress, temperatures, AMS). It never starts, stops or moves anything, so Developer Mode isn't needed. Note that LAN Only disconnects the printer from Bambu Cloud and the Handy app; Bambu Studio still works on the same network.</p>
      </div>

      {editing && (
        <Modal title={editing.id ? `Printer: ${editing.name}` : 'Add printer'} onClose={() => setEditing(null)}
          footer={<>
            {editing.id && <button onClick={async () => { if (window.confirm('Remove this printer? Print logs keep their history.')) { await api.hub.deletePrinter(editing.id!); setEditing(null); onChanged(); } }} className={`${btnGhost} text-rose-400`}><Trash2 className="w-3.5 h-3.5" /> Remove</button>}
            <span className="flex-1" />
            <button onClick={() => setEditing(null)} className={btnGhost}>Cancel</button>
            <button onClick={save} className={btnPrimary}>Save</button>
          </>}>
          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name"><input className={inputCls} value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
            <Field label="Model"><input className={inputCls} value={editing.model || ''} onChange={(e) => setEditing({ ...editing, model: e.target.value })} /></Field>
            <Field label="IP address"><input className={inputCls} placeholder="192.168.1.50" value={editing.host || ''} onChange={(e) => setEditing({ ...editing, host: e.target.value })} /></Field>
            <Field label="Serial number"><input className={inputCls} value={editing.serial || ''} onChange={(e) => setEditing({ ...editing, serial: e.target.value })} /></Field>
          </div>
          <Field label="Access code" hint={editing.has_access_code ? 'Saved. Leave empty to keep it.' : 'Shown on the printer when LAN Only is on.'}>
            <input className={inputCls} type="password" autoComplete="off" value={editing.access_code || ''} onChange={(e) => setEditing({ ...editing, access_code: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-xs text-slate-200">
            <input type="checkbox" className="accent-cyan-500" checked={!!editing.connect_enabled} onChange={(e) => setEditing({ ...editing, connect_enabled: e.target.checked })} />
            Show live status (read-only)
          </label>
          <Field label="Notes"><textarea className={inputCls} rows={3} value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} placeholder="Nozzle installed, plate, maintenance dates…" /></Field>
        </Modal>
      )}
    </div>
  );
};
