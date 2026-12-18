import React, { useEffect, useState } from 'react';
import { Printer as PrinterIcon, Wifi, WifiOff, Thermometer, Layers, Timer, Settings2, Plus, Trash2, Cloud, CheckCircle2, RefreshCw, AlertTriangle } from 'lucide-react';
import { BambuCloudDevice, Printer, PrinterStatus } from '../../types';
import { api } from '../../services/api';
import { readCache, writeCache } from '../../services/cache';
import { useApp } from '../../context/AppContext';
import { useUndo } from '../../context/UndoContext';
import { SelectMenu } from '../CustomControls';
import { card, inputCls, btnPrimary, btnGhost, Field, Modal, Spinner } from './ui';

const STATE_LABEL: Record<string, { label: string; cls: string }> = {
  RUNNING: { label: 'Printing', cls: 'text-accent-300 bg-accent-500/15 border-accent-500/30' },
  PREPARE: { label: 'Preparing', cls: 'text-accent-300 bg-accent-500/15 border-accent-500/30' },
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

function fmtPulseAge(epochSec?: number | null): string | null {
  if (!epochSec) return null;
  const d = Math.max(0, Math.round(Date.now() / 1000 - epochSec));
  if (d < 10) return 'just now';
  if (d < 60) return `${d}s ago`;
  const m = Math.floor(d / 60);
  return m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ago`;
}

/** Live card for one printer; adapts polling frequency based on print state & visibility. */
export const PrinterCard: React.FC<{ printer: Printer; onConfigure?: () => void }> = ({ printer, onConfigure }) => {
  const { notify } = useUndo();
  const cacheKey = `hub:printer-status:${printer.id}`;
  const [st, setSt] = useState<PrinterStatus | null>(() => readCache<PrinterStatus>(cacheKey)?.data ?? null);
  const [retriggering, setRetriggering] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  useEffect(() => {
    const cached = readCache<PrinterStatus>(cacheKey)?.data ?? null;
    if (cached) setSt(cached);
    if (!printer.connect_enabled) {
      // Just ensure one status snapshot if none cached yet
      if (!cached) {
        api.hub.printerStatus(printer.id).then((s) => { writeCache(cacheKey, s); setSt(s); }).catch(() => {});
      }
      return;
    }
    let alive = true;
    let timerId: number | null = null;
    const poll = () => {
      const doFetch = async () => {
        if (!alive) return;
        let nextDelay = 22_000;
        if (document.visibilityState === 'visible') {
          try {
            const s = await api.hub.printerStatus(printer.id);
            writeCache(cacheKey, s);
            if (alive) setSt(s);
            const gs = s?.status?.gcode_state;
            if (gs === 'RUNNING' || gs === 'PREPARE' || gs === 'PAUSE') {
              nextDelay = 7_500;
            }
          } catch {
            nextDelay = 30_000;
          }
        }
        if (alive) timerId = window.setTimeout(doFetch, nextDelay);
      };
      void doFetch();
    };
    poll();
    return () => {
      alive = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [printer.id, printer.connect_enabled, cacheKey]);

  const s = st?.status;
  const state = s?.gcode_state ? STATE_LABEL[s.gcode_state] || { label: s.gcode_state, cls: 'text-slate-300 border-slate-600' } : null;
  const printing = s?.gcode_state === 'RUNNING' || s?.gcode_state === 'PAUSE' || s?.gcode_state === 'PREPARE';
  const isActivelyPrinting = s?.gcode_state === 'RUNNING' || s?.gcode_state === 'PREPARE';
  const pct = Math.min(100, Math.max(0, s?.mc_percent ?? 0));
  const pulseAge = fmtPulseAge(st?.last_update);
  const outOfSync = st?.sync_health?.out_of_sync_reason;

  const doRetrigger = async () => {
    if (retriggering) return;
    setRetriggering(true);
    try {
      const next = await api.hub.retriggerPrinter(printer.id, false);
      writeCache(cacheKey, next);
      setSt(next);
      const cl = next.retrigger?.cloud;
      if (cl?.error) notify(`Cloud sync error: ${cl.error}`);
      else if (cl) notify(`Synced · ${cl.created || 0} new, ${Math.max(0, (cl.updated || 0) - (cl.skipped || 0))} updated`);
      else notify('Printer telemetry refreshed');
    } catch (e: any) {
      notify(e?.message || 'Retrigger failed');
    } finally {
      setRetriggering(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#22272b] bg-[#161a1d] p-4 space-y-3">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg border border-[#22272b] bg-[#101214] flex items-center justify-center shrink-0 text-slate-300">
          <PrinterIcon className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-white truncate">{printer.name}</p>
          <p className="text-xs text-slate-400">Bambu Lab {printer.model}</p>
        </div>
        {state && (
          <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border ${state.cls}`}>
            <span className="relative flex w-1.5 h-1.5 shrink-0">
              {isActivelyPrinting && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />}
              <span
                className={`relative inline-flex w-1.5 h-1.5 rounded-full ${
                  isActivelyPrinting
                    ? 'bg-emerald-400'
                    : s?.gcode_state === 'PAUSE'
                    ? 'bg-amber-400'
                    : s?.gcode_state === 'FAILED'
                    ? 'bg-rose-400'
                    : 'bg-slate-400'
                }`}
              />
            </span>
            {state.label}
          </span>
        )}
        {st?.enabled ? (
          st.connected ? <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-label="Connected" /> : <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-label="Not connected" />
        ) : null}
        <button
          type="button"
          onClick={doRetrigger}
          disabled={retriggering}
          title="Reconnect & resync printer"
          className="p-1.5 rounded-lg text-slate-400 hover:text-accent-300 hover:bg-[#22272b] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${retriggering ? 'animate-spin' : ''}`} />
        </button>
        {onConfigure && (
          <button onClick={onConfigure} aria-label="Printer settings" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]">
            <Settings2 className="w-4 h-4" />
          </button>
        )}
      </div>

      {!st?.enabled && (
        <p className="text-xs text-slate-500">Live connection is off.</p>
      )}
      {st?.enabled && st.error && <p className="text-xs text-amber-300">{st.error}</p>}
      {st?.enabled && !st.error && !s && <p className="text-xs text-slate-500">Connecting…</p>}

      {s && (
        <div className="space-y-2.5">
          {printing && (
            <div className="space-y-1.5 pt-1 border-t border-[#22272b]">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-xs font-medium text-slate-100 truncate">{s.subtask_name || 'Current print'}</p>
                <span className="text-sm font-semibold text-white tabular-nums shrink-0">{pct}%</span>
              </div>

              <div className="h-1.5 rounded-full bg-[#101214] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    s.gcode_state === 'PAUSE' ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <Layers className="w-3 h-3 text-slate-500" />
                  {s.layer_num ?? '–'} / {s.total_layer_num ?? '–'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Timer className="w-3 h-3 text-slate-500" />
                  {fmtMinutes(s.mc_remaining_time)}
                </span>
              </div>
            </div>
          )}

          {/* Clean Compact Telemetry Row */}
          <div className="grid grid-cols-3 divide-x divide-[#22272b] rounded-lg border border-[#22272b] bg-[#101214] text-xs">
            <div className="px-2.5 py-2">
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <Thermometer className="w-3 h-3" /> Nozzle
              </p>
              <p className="font-semibold text-white tabular-nums mt-0.5">
                {s.nozzle_temper != null ? `${Math.round(s.nozzle_temper)}°` : '–'}
                {s.nozzle_target_temper ? (
                  <span className="text-[11px] font-normal text-slate-500"> / {Math.round(s.nozzle_target_temper)}°</span>
                ) : null}
              </p>
            </div>
            <div className="px-2.5 py-2">
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <Thermometer className="w-3 h-3" /> Bed
              </p>
              <p className="font-semibold text-white tabular-nums mt-0.5">
                {s.bed_temper != null ? `${Math.round(s.bed_temper)}°` : '–'}
                {s.bed_target_temper ? (
                  <span className="text-[11px] font-normal text-slate-500"> / {Math.round(s.bed_target_temper)}°</span>
                ) : null}
              </p>
            </div>
            <div className="px-2.5 py-2">
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <Thermometer className="w-3 h-3" /> Chamber
              </p>
              <p className="font-semibold text-white tabular-nums mt-0.5">
                {s.chamber_temper != null ? `${Math.round(s.chamber_temper)}°` : '–'}
              </p>
            </div>
          </div>

          {s.ams.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {s.ams.map((t) => (
                <span key={`${t.unit}-${t.slot}`} className="inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-md bg-[#101214] border border-[#22272b] text-slate-300"
                  title={`AMS ${Number(t.unit) + 1} slot ${Number(t.slot) + 1}`}>
                  <span className="w-2.5 h-2.5 rounded-full border border-white/25" style={{ backgroundColor: t.color || '#555' }} />
                  <span>{t.name}</span>
                  {t.remain !== null && t.remain >= 0 && <span className="text-slate-500 tabular-nums">{t.remain}%</span>}
                </span>
              ))}
            </div>
          )}
          {(s.hms_count ?? 0) > 0 && <p className="text-xs text-amber-300">{s.hms_count} printer notice{s.hms_count === 1 ? '' : 's'}.</p>}

          {/* Sync Status & One-Click Debug / Retrigger */}
          <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setShowDebug((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border transition-colors ${
                outOfSync
                  ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                  : 'bg-[#101214] border-[#22272b] text-slate-400 hover:text-slate-200'
              }`}
            >
              {outOfSync ? <AlertTriangle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
              <span>{outOfSync ? 'Out of sync (click to debug)' : `In sync${pulseAge ? ` · ${pulseAge}` : ''}`}</span>
            </button>
            <button
              type="button"
              onClick={doRetrigger}
              disabled={retriggering}
              className="text-accent-300 hover:text-accent-200 font-medium inline-flex items-center gap-1 disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${retriggering ? 'animate-spin' : ''}`} />
              {retriggering ? 'Retriggering…' : 'Retrigger sync'}
            </button>
          </div>

          {(showDebug || outOfSync) && st?.sync_health && (
            <div className="p-2.5 rounded-lg bg-[#101214] border border-[#22272b] text-[11px] space-y-1 text-slate-300">
              {outOfSync && <p className="text-amber-300 font-medium">{outOfSync}</p>}
              <p className="text-slate-400">
                Mode: <b className="text-slate-200 uppercase">{st.sync_health.mode}</b> · Active logs: <b className="text-slate-200">{st.sync_health.active_log_count}</b> · Last pulse: <b className="text-slate-200">{pulseAge || 'none'}</b>
              </p>
              {st.sync_health.latest_log_title && (
                <p className="text-slate-400 truncate">
                  Latest log: <span className="text-slate-200">{st.sync_health.latest_log_title}</span> ({st.sync_health.latest_log_outcome})
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

type EditingPrinter = Partial<Printer> & { access_code?: string; cloud_token?: string };

export const PrintersSection: React.FC<{ printers: Printer[]; onChanged: () => void }> = ({ printers, onChanged }) => {
  const { isAdmin } = useApp();
  const [editing, setEditing] = useState<EditingPrinter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Bambu Cloud sign-in helper state (ephemeral, never persisted)
  const [bambuEmail, setBambuEmail] = useState('');
  const [bambuPass, setBambuPass] = useState('');
  const [bambuCode, setBambuCode] = useState('');
  const [bambuStep, setBambuStep] = useState<'idle' | 'verify_code' | 'tfa' | 'done'>('idle');
  const [bambuTfaKey, setBambuTfaKey] = useState<string | undefined>(undefined);
  const [bambuMsg, setBambuMsg] = useState<string | null>(null);
  const [bambuLoading, setBambuLoading] = useState(false);
  const [bambuDevices, setBambuDevices] = useState<BambuCloudDevice[]>([]);

  const resetBambuAuth = () => {
    setBambuEmail('');
    setBambuPass('');
    setBambuCode('');
    setBambuStep('idle');
    setBambuTfaKey(undefined);
    setBambuMsg(null);
    setBambuLoading(false);
    setBambuDevices([]);
  };

  const openEditor = (p: EditingPrinter) => {
    setError(null);
    resetBambuAuth();
    setEditing(p);
  };

  const signInBambu = async () => {
    if (!editing) return;
    setError(null);
    setBambuMsg(null);
    setBambuLoading(true);
    try {
      const res = await api.hub.bambuLogin({
        email: bambuEmail,
        password: bambuPass,
        region: editing.cloud_region || 'global',
        code: bambuStep === 'verify_code' || bambuStep === 'tfa' ? bambuCode : undefined,
        tfa_key: bambuStep === 'tfa' ? bambuTfaKey : undefined,
      });
      if (res.status === 'verify_code') {
        setBambuStep('verify_code');
        setBambuMsg(res.message || 'Check your email for a 6-digit verification code.');
      } else if (res.status === 'tfa') {
        setBambuStep('tfa');
        setBambuTfaKey(res.tfa_key);
        setBambuMsg(res.message || 'Enter your authenticator code.');
      } else if (res.status === 'ok' && res.token) {
        setBambuStep('done');
        setBambuPass('');
        setBambuCode('');
        const devs = res.devices || [];
        setBambuDevices(devs);
        const first = devs.length === 1 ? devs[0] : undefined;
        setEditing((cur) => cur ? {
          ...cur,
          cloud_token: res.token,
          cloud_user_id: res.user_id || cur.cloud_user_id,
          serial: cur.serial || first?.serial || cur.serial,
          connect_enabled: true,
        } : cur);
        setBambuMsg('Signed in to Bambu Cloud. Click Save below to connect.');
      }
    } catch (e: any) {
      setError(e.message || 'Bambu Cloud sign-in failed');
    } finally {
      setBambuLoading(false);
    }
  };

  const save = async () => {
    if (!editing) return;
    setSaving(true); setError(null);
    try { await api.hub.savePrinter(editing); setEditing(null); onChanged(); } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const removePrinter = async (id: number) => {
    if (!window.confirm('Remove this printer? Print logs keep their history.')) return;
    setDeleting(true); setError(null);
    try { await api.hub.deletePrinter(id); setEditing(null); onChanged(); }
    catch (e: any) { setError(e.message); }
    finally { setDeleting(false); }
  };

  const mode = editing?.connection_mode || 'cloud';

  return (
    <div className="space-y-3">
      <div className="grid md:grid-cols-2 gap-3">
        {printers.map((p) => (
          <PrinterCard key={p.id} printer={p} onConfigure={isAdmin ? () => openEditor({ ...p, access_code: '', cloud_token: '' }) : undefined} />
        ))}
        {printers.length === 0 && <p className="text-xs text-slate-500">No printers yet.</p>}
      </div>
      {isAdmin && (
        <button
          onClick={() => openEditor({ name: 'P2S', model: 'P2S', connection_mode: 'cloud', cloud_region: 'global', connect_enabled: true, access_code: '', cloud_token: '' })}
          className={btnPrimary}
        >
          <Plus className="w-3.5 h-3.5" /> Add printer
        </button>
      )}

      <div className={`${card} p-4 text-xs text-slate-300 space-y-2`}>
        <p className="font-semibold text-white">Connecting a Bambu Lab printer for live status</p>
        <ul className="list-disc pl-5 space-y-1 text-slate-400">
          <li><b className="text-slate-200">Bambu Cloud (recommended):</b> Works from cloud hosting (Render / Vercel) and keeps Bambu Handy &amp; Bambu Studio cloud working normally. Sign in with your Bambu account in printer settings to obtain a read-only token.</li>
          <li><b className="text-slate-200">LAN Only:</b> Direct local MQTT connection over port 8883. Only works when the backend server is on the same Wi-Fi/LAN as the printer, and requires enabling LAN Only Mode on the printer screen.</li>
        </ul>
        <p className="text-slate-500">Both modes are strictly read-only (progress, temperatures, AMS). This app never starts, stops, or moves the printer, and your Bambu password is never stored.</p>
      </div>

      {editing && (
        <Modal title={editing.id ? `Printer: ${editing.name}` : 'Add printer'} onClose={() => setEditing(null)}
          footer={<>
            {editing.id && <button disabled={deleting || saving} onClick={() => removePrinter(editing.id!)} className={`${btnGhost} text-rose-400`}>{deleting ? <Spinner /> : <Trash2 className="w-3.5 h-3.5" />} {deleting ? 'Removing…' : 'Remove'}</button>}
            <span className="flex-1" />
            <button disabled={saving || deleting} onClick={() => setEditing(null)} className={btnGhost}>Cancel</button>
            <button disabled={saving || deleting} onClick={save} className={btnPrimary}>{saving ? <><Spinner /> Saving…</> : 'Save'}</button>
          </>}>
          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}

          <div className="flex gap-2">
            {([
              ['cloud', 'Bambu Cloud', Cloud],
              ['lan', 'LAN Only', Wifi],
            ] as const).map(([val, label, Icon]) => (
              <button
                key={val}
                type="button"
                onClick={() => setEditing({ ...editing, connection_mode: val })}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium border transition ${
                  mode === val
                    ? 'bg-accent-500/15 border-accent-500/50 text-accent-200'
                    : 'bg-[#101214] border-[#2d343b] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Name"><input className={inputCls} value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
            <Field label="Model"><input className={inputCls} value={editing.model || ''} onChange={(e) => setEditing({ ...editing, model: e.target.value })} /></Field>
            {mode === 'lan' ? (
              <Field label="IP address"><input className={inputCls} placeholder="192.168.1.50" value={editing.host || ''} onChange={(e) => setEditing({ ...editing, host: e.target.value })} /></Field>
            ) : (
              <Field label="Region">
                <SelectMenu
                  title="Cloud region"
                  value={editing.cloud_region || 'global'}
                  onChange={(v) => setEditing({ ...editing, cloud_region: v as 'global' | 'cn' })}
                  options={[
                    { value: 'global', label: 'Global (US / EU / Rest of World)' },
                    { value: 'cn', label: 'China Mainland' },
                  ]}
                />
              </Field>
            )}
            <Field label="Serial number"><input className={inputCls} placeholder="e.g. 22E8BJ661902095" value={editing.serial || ''} onChange={(e) => setEditing({ ...editing, serial: e.target.value })} /></Field>
          </div>

          {mode === 'lan' ? (
            <Field label="Access code" hint={editing.has_access_code ? 'Saved. Leave empty to keep it.' : 'Shown on the printer when LAN Only is on.'}>
              <input className={inputCls} type="password" autoComplete="off" value={editing.access_code || ''} onChange={(e) => setEditing({ ...editing, access_code: e.target.value })} />
            </Field>
          ) : (
            <div className="rounded-lg bg-[#101214] border border-[#2d343b] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Bambu Cloud Account</span>
                {(editing.has_cloud_token || editing.cloud_token) && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {editing.cloud_token ? 'Token ready' : 'Token saved'}
                  </span>
                )}
              </div>

              {bambuMsg && <p className="text-xs text-emerald-300">{bambuMsg}</p>}

              {bambuDevices.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] text-slate-400">Select a printer from your account:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {bambuDevices.map((d) => (
                      <button
                        key={d.serial}
                        type="button"
                        onClick={() => setEditing({ ...editing, serial: d.serial, name: editing.name || d.name, model: d.model || editing.model })}
                        className={`text-xs px-2 py-1 rounded border ${
                          editing.serial === d.serial
                            ? 'bg-accent-500/20 border-accent-500/50 text-accent-200'
                            : 'bg-[#171b1f] border-[#2d343b] text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {d.name} ({d.serial})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {bambuStep !== 'done' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input className={inputCls} type="email" placeholder="Bambu email" value={bambuEmail} onChange={(e) => setBambuEmail(e.target.value)} />
                    <input className={inputCls} type="password" placeholder="Bambu password" value={bambuPass} onChange={(e) => setBambuPass(e.target.value)} />
                  </div>
                  {(bambuStep === 'verify_code' || bambuStep === 'tfa') && (
                    <input
                      className={inputCls}
                      placeholder={bambuStep === 'tfa' ? 'Authenticator 6-digit code' : 'Email 6-digit verification code'}
                      value={bambuCode}
                      onChange={(e) => setBambuCode(e.target.value)}
                    />
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">Password is only used once to fetch a token and is never saved.</span>
                    <button
                      type="button"
                      disabled={bambuLoading || !bambuEmail || !bambuPass || ((bambuStep === 'verify_code' || bambuStep === 'tfa') && !bambuCode)}
                      onClick={signInBambu}
                      className={`${btnPrimary} shrink-0 disabled:opacity-50`}
                    >
                      {bambuLoading ? 'Signing in…' : bambuStep === 'verify_code' || bambuStep === 'tfa' ? 'Verify code' : 'Sign in'}
                    </button>
                  </div>
                </div>
              )}

              <details className="text-[11px] text-slate-500">
                <summary className="cursor-pointer hover:text-slate-300">Advanced: paste Bambu Cloud token manually</summary>
                <div className="mt-2 space-y-2">
                  <input
                    className={inputCls}
                    type="password"
                    autoComplete="off"
                    placeholder={editing.has_cloud_token ? 'Leave empty to keep saved token' : 'Paste Bambu accessToken JWT'}
                    value={editing.cloud_token || ''}
                    onChange={(e) => setEditing({ ...editing, cloud_token: e.target.value })}
                  />
                  <input
                    className={inputCls}
                    placeholder="Bambu User ID (optional, auto-detected from token)"
                    value={editing.cloud_user_id || ''}
                    onChange={(e) => setEditing({ ...editing, cloud_user_id: e.target.value })}
                  />
                </div>
              </details>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-200">
            <input type="checkbox" className="accent-accent-500" checked={!!editing.connect_enabled} onChange={(e) => setEditing({ ...editing, connect_enabled: e.target.checked })} />
            Show live status (read-only)
          </label>
          <Field label="Notes"><textarea className={inputCls} rows={3} value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} placeholder="Nozzle installed, plate, maintenance dates…" /></Field>
        </Modal>
      )}
    </div>
  );
};
