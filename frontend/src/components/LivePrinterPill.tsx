import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, ArrowUpRight, Printer as PrinterIcon, Layers, RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Printer, PrinterStatus } from '../types';
import { api } from '../services/api';
import { fetchWithCache, readCache, updateCache, writeCache } from '../services/cache';
import {
  enablePushNotifications,
  getPushPrefs,
  hasWebPushEndpoint,
  showLocalNotification,
  subscribeInAppAlerts,
  usePushNotifications,
} from '../lib/pushNotifications';
import { useUndo } from '../context/UndoContext';

function fmtLeft(m?: number | null): string {
  if (m == null) return '–';
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

function fmtAge(epochSec?: number | null): string | null {
  if (!epochSec) return null;
  const diff = Math.max(0, Math.round(Date.now() / 1000 - epochSec));
  if (diff < 10) return 'just now';
  if (diff < 60) return `${diff}s ago`;
  const m = Math.floor(diff / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

export const LivePrinterPill: React.FC = () => {
  const nav = useNavigate();
  const { notify } = useUndo();
  const push = usePushNotifications();
  const [printers, setPrinters] = useState<Printer[]>(() => readCache<Printer[]>('hub:printers')?.data ?? []);
  const primary = printers.find((p) => p.connect_enabled) || printers[0] || null;

  const [st, setSt] = useState<PrinterStatus | null>(() =>
    primary ? readCache<PrinterStatus>(`hub:printer-status:${primary.id}`)?.data ?? null : null
  );
  const [open, setOpen] = useState(false);
  const [retriggering, setRetriggering] = useState(false);
  const [, setClockTick] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const t = window.setInterval(() => setClockTick((n) => n + 1), 5000);
    return () => window.clearInterval(t);
  }, [open]);
  const lastLayerRef = useRef<number | null>(null);
  const lastStateRef = useRef<string | null>(null);

  useEffect(() => {
    return subscribeInAppAlerts((title, body) => {
      notify(body ? `${title} · ${body}` : title);
    });
  }, [notify]);

  useEffect(() => {
    let alive = true;
    fetchWithCache('hub:printers', () => api.hub.printers(), {
      staleMs: 120_000,
      background: true,
      quiet: true,
    })
      .then((list) => {
        if (alive) setPrinters(list);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!primary) return;
    const key = `hub:printer-status:${primary.id}`;
    const cached = readCache<PrinterStatus>(key)?.data ?? null;
    if (cached) setSt(cached);

    if (!primary.connect_enabled) return;

    let alive = true;
    let timer: number | null = null;

    const tick = async () => {
      if (!alive) return;
      let delay = 25_000;
      if (document.visibilityState === 'visible') {
        try {
          const next = await api.hub.printerStatus(primary.id);
          writeCache(key, next);
          if (alive) setSt(next);
          const curStatus = next?.status;
          const gs = curStatus?.gcode_state || '';
          const curLayer = curStatus?.layer_num;
          const pPrefs = getPushPrefs();

          // Local notification fallback when VAPID Web Push endpoint isn't active (e.g. HTTP LAN)
          if (pPrefs.enabled && !hasWebPushEndpoint() && curStatus) {
            if (pPrefs.notifyEveryLayer && (gs === 'RUNNING' || gs === 'PREPARE') && typeof curLayer === 'number' && curLayer > 0) {
              if (lastLayerRef.current !== null && curLayer !== lastLayerRef.current) {
                const total = curStatus.total_layer_num;
                const lStr = total ? `Layer ${curLayer}/${total}` : `Layer ${curLayer}`;
                void showLocalNotification(
                  `🧱 ${lStr} · ${primary.name}`,
                  `${curStatus.subtask_name || 'Printing'} · ${curStatus.mc_percent ?? 0}%`,
                  `wandos-layer-${primary.id}-${curLayer}`
                );
              }
              lastLayerRef.current = curLayer;
            }
            if (pPrefs.notifyPrintEvents && lastStateRef.current && gs && gs !== lastStateRef.current) {
              if (gs === 'FINISH') void showLocalNotification(`✅ Print Complete · ${primary.name}`, curStatus.subtask_name || 'Done');
              else if (gs === 'FAILED') void showLocalNotification(`⚠️ Print Stopped · ${primary.name}`, curStatus.subtask_name || 'Stopped');
            }
          } else if (typeof curLayer === 'number') {
            lastLayerRef.current = curLayer;
          }
          if (gs) lastStateRef.current = gs;

          if (gs === 'RUNNING' || gs === 'PREPARE') delay = pPrefs.enabled && pPrefs.notifyEveryLayer ? 3_000 : 8_000;
        } catch {
          delay = 30_000;
        }
      }
      if (alive) timer = window.setTimeout(tick, delay);
    };
    void tick();

    return () => {
      alive = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [primary?.id, primary?.connect_enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!primary) return null;

  const s = st?.status;
  const gs = s?.gcode_state || '';
  const pct = s?.mc_percent != null ? Math.min(100, Math.max(0, s.mc_percent)) : null;
  const isLive = gs === 'RUNNING' || gs === 'PREPARE';
  const ageLabel = fmtAge(st?.last_update);
  const staleSec = st?.last_update ? Math.round(Date.now() / 1000 - st.last_update) : null;
  const outOfSyncReason =
    st?.sync_health?.out_of_sync_reason ||
    (primary.connect_enabled && st?.connected && staleSec !== null && staleSec > 180
      ? `Telemetry unchanged for ${Math.floor(staleSec / 60)}m`
      : null);

  const handleRetrigger = async () => {
    if (retriggering) return;
    setRetriggering(true);
    try {
      const next = await api.hub.retriggerPrinter(primary.id, false);
      writeCache(`hub:printer-status:${primary.id}`, next);
      setSt(next);
      // Clear cached log cursor so PrintLogs merges fresh updates immediately
      updateCache('hub:logs:cursor', () => new Date(Date.now() - 120_000).toISOString());
      const cl = next.retrigger?.cloud;
      if (cl?.error) {
        notify(`Cloud sync error: ${cl.error}`);
      } else if (cl) {
        const netUpd = (cl.updated || 0) - (cl.skipped || 0);
        notify(`Synced · ${cl.created || 0} new, ${Math.max(0, netUpd)} updated`);
      } else {
        notify('Printer connection refreshed');
      }
    } catch (e: any) {
      notify(e?.message || 'Retrigger failed');
    } finally {
      setRetriggering(false);
    }
  };

  let dotCls = 'bg-slate-500';
  let pillLabel = 'Idle';
  let pillTone = 'border-[#22272b] bg-[#161a1d] text-slate-300';

  if (!primary.connect_enabled) {
    pillLabel = 'Off';
    pillTone = 'border-[#22272b] bg-[#161a1d] text-slate-500';
  } else if (st && !st.connected) {
    dotCls = 'bg-amber-400';
    pillLabel = 'Offline';
    pillTone = 'border-amber-500/35 bg-amber-950/30 text-amber-300';
  } else if (gs === 'RUNNING' || gs === 'PREPARE') {
    dotCls = 'bg-emerald-400';
    pillLabel = pct !== null ? `Printing · ${pct}%` : 'Printing';
    pillTone = 'border-emerald-500/40 bg-emerald-950/35 text-emerald-300';
  } else if (gs === 'PAUSE') {
    dotCls = 'bg-amber-400';
    pillLabel = pct !== null ? `Paused · ${pct}%` : 'Paused';
    pillTone = 'border-amber-500/45 bg-amber-950/40 text-amber-300';
  } else if (gs === 'FAILED') {
    dotCls = 'bg-rose-400';
    pillLabel = 'Stopped';
    pillTone = 'border-rose-500/40 bg-rose-950/35 text-rose-300';
  }

  return (
    <div className="relative shrink-0" ref={boxRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Printer status: ${pillLabel}`}
        className={`relative inline-flex items-center gap-1.5 h-7 px-2 sm:px-2.5 rounded-full border text-[11px] font-medium whitespace-nowrap transition-colors hover:border-slate-500 ${pillTone}`}
      >
        <span className="relative flex w-2 h-2 shrink-0">
          {isLive && <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${dotCls}`} />}
          <span className={`relative inline-flex rounded-full w-2 h-2 ${dotCls}`} />
        </span>
        <span className="tabular-nums">{pillLabel}</span>
        {outOfSyncReason && primary.connect_enabled && (
          <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-3 left-3 sm:left-auto sm:right-0 top-14 sm:top-full sm:mt-2 sm:w-72 bg-[#161a1d] border border-[#2d343b] rounded-xl shadow-xl shadow-black/50 p-3 z-50 space-y-2.5">
          <div className="flex items-center gap-2">
            <PrinterIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white truncate">{primary.name}</p>
              <p className="text-[11px] text-slate-400 truncate">Bambu Lab {primary.model}</p>
            </div>
            <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border ${pillTone}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
              {gs === 'RUNNING' ? 'Printing' : gs === 'PAUSE' ? 'Paused' : gs === 'FAILED' ? 'Stopped' : st?.connected ? 'Idle' : 'Offline'}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
              className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-[#22272b]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {!primary.connect_enabled ? (
            <p className="text-xs text-slate-500">Live connection disabled.</p>
          ) : st?.error ? (
            <p className="text-xs text-amber-300">{st.error}</p>
          ) : !s ? (
            <p className="text-xs text-slate-500">Waiting for telemetry…</p>
          ) : (
            <>
              {(gs === 'RUNNING' || gs === 'PREPARE' || gs === 'PAUSE') && (
                <div className="space-y-1.5 pt-1 border-t border-[#22272b]">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-100 truncate">{s.subtask_name || 'Active print'}</span>
                    <span className="font-semibold text-white tabular-nums shrink-0">{pct ?? 0}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#101214] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        gs === 'PAUSE' ? 'bg-amber-400' : 'bg-emerald-400'
                      }`}
                      style={{ width: `${pct ?? 0}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                    <span>Layer {s.layer_num ?? '–'}/{s.total_layer_num ?? '–'}</span>
                    <span>{fmtLeft(s.mc_remaining_time)} left</span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-300 pt-1.5 border-t border-[#22272b] tabular-nums">
                <span>Nozzle {s.nozzle_temper != null ? `${Math.round(s.nozzle_temper)}°` : '–'}</span>
                <span>Bed {s.bed_temper != null ? `${Math.round(s.bed_temper)}°` : '–'}</span>
                <span>Chamber {s.chamber_temper != null ? `${Math.round(s.chamber_temper)}°` : '–'}</span>
              </div>
            </>
          )}

          {/* Sync Health & 1-Click Retrigger */}
          <div className={`p-2 rounded-lg border text-[11px] flex items-center justify-between gap-2 ${
            outOfSyncReason
              ? 'bg-amber-950/30 border-amber-500/35 text-amber-200'
              : 'bg-[#101214] border-[#22272b] text-slate-400'
          }`}>
            <div className="min-w-0 flex-1">
              <p className="inline-flex items-center gap-1 font-medium truncate">
                {outOfSyncReason ? (
                  <><AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" /> Out of sync</>
                ) : (
                  <><CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" /> Live{ageLabel ? ` · ${ageLabel}` : ''}</>
                )}
              </p>
              {outOfSyncReason && (
                <p className="text-[10px] text-amber-300/90 leading-snug mt-0.5">{outOfSyncReason}</p>
              )}
            </div>
            <button
              type="button"
              disabled={retriggering}
              onClick={handleRetrigger}
              className="inline-flex items-center gap-1 px-2 h-7 rounded-md bg-[#161a1d] hover:bg-[#22272b] border border-[#2d343b] text-[11px] font-medium text-slate-200 shrink-0 disabled:opacity-50"
              title="Reconnect MQTT & resync Bambu history"
            >
              <RefreshCw className={`w-3 h-3 text-accent-400 ${retriggering ? 'animate-spin' : ''}`} />
              {retriggering ? 'Syncing…' : 'Resync'}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                if (!push.prefs.enabled) {
                  const res = await enablePushNotifications();
                  if (!res.ok) {
                    notify(res.message || 'Permission needed');
                    return;
                  }
                }
                const next = !push.prefs.notifyEveryLayer;
                await push.update({ notifyEveryLayer: next });
                notify(next ? 'Per-layer alerts ON (test)' : 'Per-layer alerts OFF');
              }}
              className={`flex-1 h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center justify-between transition-colors ${
                push.prefs.enabled && push.prefs.notifyEveryLayer
                  ? 'bg-accent-950/40 border-accent-500/50 text-accent-300'
                  : 'bg-[#101214] border-[#22272b] text-slate-300 hover:border-slate-500'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-accent-400" />
                Layer alerts
              </span>
              <span>{push.prefs.enabled && push.prefs.notifyEveryLayer ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!push.prefs.enabled) await enablePushNotifications();
                const res = await push.test(true);
                if (res.sent > 0) notify(`Layer ${res.layer ?? ''} push sent`.trim());
                else if (!res.localShown) notify('Alerts enabled');
              }}
              className="h-8 px-2.5 rounded-lg bg-[#101214] hover:bg-[#22272b] border border-[#22272b] text-[11px] text-slate-300"
              title="Send test layer notification"
            >
              Test
            </button>
          </div>
          {push.env.needsHomeScreenForLockPush && (
            <p className="text-[10px] leading-snug text-slate-500">
              iPhone lock-screen push: Safari → Share → <b className="text-slate-300 font-medium">Add to Home Screen</b>
            </p>
          )}

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              nav('/prints?tab=printers');
            }}
            className="w-full h-8 rounded-lg bg-[#101214] hover:bg-[#22272b] border border-[#22272b] text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-1"
          >
            <span>Printers</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
