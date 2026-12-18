import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus, Star, Trash2, Clock, Weight, CheckCircle2, AlertTriangle, XCircle, Loader2,
  Printer as PrinterIcon, RefreshCw, Cloud, Camera, Layers, LayoutGrid, List,
  ExternalLink, Copy, Check, FileCode2, Maximize2, X, Thermometer, CalendarRange, ArrowUpRight, Link2,
} from 'lucide-react';
import { LibraryFile, PrintLog, PrintOutcome, PrintPlanItem, PrintProfile, Printer, Task } from '../../types';
import { api } from '../../services/api';
import { clearAllClientCache, updateCache } from '../../services/cache';
import { useApp, displayName } from '../../context/AppContext';
import { useUndo } from '../../context/UndoContext';
import { getGroupColor } from './plannerGroups';
import { getLogMedia, scoreTitleMatch, summarizePlanLogs } from '../../lib/printLinkUtils';
import { isExpiringCloudImageUrl, useMediaToken } from '../../lib/media';
import { CachedImage } from '../CachedImage';
import { DualLogThumbs, HoverZoomThumb, VisualPlanPicker } from './VisualLinkPickers';
import { Avatar } from '../Avatar';
import { Markdown } from '../Markdown';
import { AttachedFiles, FilePicker } from '../FilePicker';
import { FileThumb } from '../FileThumb';
import { DateField } from '../DateField';
import { SelectMenu } from '../CustomControls';
import { card, inputCls, btnPrimary, btnGhost, Field, Modal, SettingsEditor, SETTING_KEYS, Spinner, tagChips } from './ui';

export const OUTCOMES: Record<PrintOutcome, { label: string; icon: React.ElementType; cls: string }> = {
  success: { label: 'Success', icon: CheckCircle2, cls: 'text-emerald-300 bg-emerald-950/40 border-emerald-800/50' },
  partial: { label: 'Partial', icon: AlertTriangle, cls: 'text-amber-300 bg-amber-950/40 border-amber-800/50' },
  failed: { label: 'Failed', icon: XCircle, cls: 'text-rose-300 bg-rose-950/40 border-rose-800/50' },
  in_progress: { label: 'Printing', icon: Loader2, cls: 'text-accent-300 bg-accent-950/40 border-accent-800/50' },
};

export const OutcomeBadge: React.FC<{ outcome: PrintOutcome }> = ({ outcome }) => {
  const o = OUTCOMES[outcome] || OUTCOMES.success;
  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-medium ${o.cls}`}>
      <o.icon className={`w-3 h-3 ${outcome === 'in_progress' ? 'animate-spin' : ''}`} />
      {o.label}
    </span>
  );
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

const fmtDuration = (m?: number | null) => {
  if (!m || m <= 0) return null;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h ? `${h}h ${rem}m` : `${rem}m`;
};

const fmtBedType = (raw?: string | null) => {
  if (!raw) return null;
  const map: Record<string, string> = {
    textured_plate: 'Textured PEI',
    cool_plate: 'Cool Plate',
    hot_plate: 'Smooth PEI / High Temp',
    eng_plate: 'Engineering Plate',
    supertack_plate: 'SuperTack Plate',
  };
  return map[raw] || raw.replace(/_/g, ' ');
};

interface AmsSpool {
  color: string;
  filamentId: string;
  type: string;
  weight?: number;
  amsId?: number;
  slotId?: number;
}

interface CloudInsights {
  designTitle?: string;
  instanceTitle?: string;
  coverUrl?: string;
  snapshotUrl?: string;
  plateIndex?: number;
  bedType?: string;
  deviceName?: string;
  deviceModel?: string;
  estimatedMin?: number;
  actualMin?: number;
  filamentLengthM?: number;
  amsSpools: AmsSpool[];
  configs: { name: string; url: string }[];
  mode?: string;
  clientType?: string;
  timelapse?: string;
  livePct?: number;
  liveLayer?: number;
  liveTotalLayers?: number;
  liveNozzle?: number;
  liveNozzleTarget?: number;
  liveBed?: number;
  liveRemainingMin?: number;
}

function extractInsights(log: PrintLog): CloudInsights {
  const ct = log.raw_cloud?.cloud_task || {};
  const mq = log.raw_cloud?.mqtt_final || log.raw_cloud?.mqtt_latest || {};
  const spools: AmsSpool[] = Array.isArray(ct.amsDetailMapping)
    ? ct.amsDetailMapping.map((item: any) => {
        const hex = String(item.sourceColor || item.targetColor || '').replace(/[^0-9a-fA-F]/g, '');
        return {
          color: hex.length >= 6 ? `#${hex.slice(0, 6)}` : '#64748b',
          filamentId: String(item.filamentId || '').trim(),
          type: String(item.filamentType || item.targetFilamentType || 'Filament').trim(),
          weight: typeof item.weight === 'number' ? Math.round(item.weight * 10) / 10 : undefined,
          amsId: typeof item.amsId === 'number' ? item.amsId : undefined,
          slotId: typeof item.slotId === 'number' ? item.slotId : undefined,
        };
      })
    : [];

  const configs: { name: string; url: string }[] = Array.isArray(ct.extention?.modelInfo?.configs)
    ? ct.extention.modelInfo.configs.filter((c: any) => c && c.name && c.url)
    : [];

  const estMin = typeof ct.costTime === 'number' && ct.costTime > 0 ? Math.round(ct.costTime / 60) : undefined;
  let actualMin: number | undefined;
  if (log.started_at && log.ended_at) {
    const diff = (new Date(log.ended_at).getTime() - new Date(log.started_at).getTime()) / 60000;
    if (diff >= 1) actualMin = Math.round(diff);
  }
  const lengthM = typeof ct.length === 'number' && ct.length > 0 ? Math.round((ct.length / 100) * 10) / 10 : undefined;
  const tlRaw = ct.timelapse ?? mq.ipcam?.timelapse ?? mq.timelapse;

  return {
    designTitle: ct.designTitle || undefined,
    instanceTitle: ct.instanceTitle || undefined,
    coverUrl: ct.cover || log.cover_url || undefined,
    snapshotUrl: ct.snapShot || undefined,
    plateIndex: typeof ct.plateIndex === 'number' && ct.plateIndex > 0 ? ct.plateIndex : undefined,
    bedType: fmtBedType(ct.bedType) || undefined,
    deviceName: ct.deviceName || undefined,
    deviceModel: ct.deviceModel || undefined,
    estimatedMin: estMin,
    actualMin,
    filamentLengthM: lengthM,
    amsSpools: spools,
    configs,
    mode: ct.mode || undefined,
    clientType: ct.createClientType || undefined,
    timelapse: tlRaw !== undefined && tlRaw !== null ? String(tlRaw) : undefined,
    livePct: typeof mq.mc_percent === 'number' ? mq.mc_percent : typeof log.settings?.progress_pct === 'number' ? Number(log.settings.progress_pct) : undefined,
    liveLayer: typeof mq.layer_num === 'number' ? mq.layer_num : typeof log.settings?.layer === 'number' ? Number(log.settings.layer) : undefined,
    liveTotalLayers: typeof mq.total_layer_num === 'number' ? mq.total_layer_num : typeof log.settings?.total_layers === 'number' ? Number(log.settings.total_layers) : undefined,
    liveNozzle: typeof mq.nozzle_temper === 'number' ? mq.nozzle_temper : typeof log.settings?.nozzle_temp === 'number' ? Number(log.settings.nozzle_temp) : undefined,
    liveNozzleTarget: typeof mq.nozzle_target_temper === 'number' ? mq.nozzle_target_temper : typeof log.settings?.nozzle_target === 'number' ? Number(log.settings.nozzle_target) : undefined,
    liveBed: typeof mq.bed_temper === 'number' ? mq.bed_temper : typeof log.settings?.bed_temp === 'number' ? Number(log.settings.bed_temp) : undefined,
    liveRemainingMin: typeof mq.mc_remaining_time === 'number' ? mq.mc_remaining_time : typeof log.settings?.remaining_min === 'number' ? Number(log.settings.remaining_min) : undefined,
  };
}

const SpoolDots: React.FC<{ spools: AmsSpool[] }> = ({ spools }) => {
  if (!spools.length) return null;
  return (
    <span className="inline-flex items-center gap-1" title={spools.map((s) => `${s.type}${s.weight ? ` (${s.weight}g)` : ''}`).join(', ')}>
      {spools.slice(0, 4).map((s, i) => (
        <span key={i} className="w-2.5 h-2.5 rounded-full border border-white/25 shrink-0" style={{ backgroundColor: s.color }} />
      ))}
    </span>
  );
};

export const PrintLogCard: React.FC<{
  log: PrintLog;
  planItem?: PrintPlanItem;
  onClick: () => void;
  compact?: boolean;
  layout?: 'list' | 'grid';
  selectable?: boolean;
  selected?: boolean;
}> = ({
  log, planItem, onClick, compact, layout = 'list', selectable = false, selected = false,
}) => {
  const { usersById } = useApp();
  const who = usersById.get(log.created_by || 0);
  const mediaToken = useMediaToken();
  const thumb = log.files.find((f) => f.current?.has_thumb || f.kind === 'image' || ['stl', '3mf', 'obj'].includes(f.kind)) || log.files[0];
  const info = useMemo(() => extractInsights(log), [log]);
  const media = useMemo(() => getLogMedia(log, mediaToken), [log, mediaToken]);
  const primaryImg = media.snapshotUrl || media.coverUrl;
  const fallbackIcon = (
    <span className="w-full h-full flex items-center justify-center text-slate-600 bg-[#101214]">
      <PrinterIcon className={compact ? 'w-4 h-4' : 'w-6 h-6'} />
    </span>
  );

  if (layout === 'grid' && !compact) {
    const isLive = log.outcome === 'in_progress';
    return (
      <button onClick={onClick} className={`rounded-xl border overflow-hidden text-left transition-all flex flex-col ${
        selected
          ? 'bg-accent-950/30 border-accent-400 ring-2 ring-accent-500/40'
          : isLive
          ? 'bg-gradient-to-br from-accent-950/35 via-[#161a1d] to-[#13171b] border-accent-500/50 shadow-md shadow-accent-950/30'
          : `${card} hover:border-slate-500`
      }`}>
        <div className="relative aspect-[16/10] w-full bg-[#101214] border-b border-[#22272b] overflow-hidden">
          {media.hasCover && media.hasSnapshot ? (
            <div className="w-full h-full grid grid-cols-2 gap-px bg-[#22272b]">
              <HoverZoomThumb
                src={media.coverUrl}
                alt={`${log.title} plate`}
                badge="Plate preview"
                label={`${log.title} — Plate thumbnail`}
                sizeClass="w-full h-full"
                roundedClass="rounded-none"
                className="border-0"
                fallback={fallbackIcon}
              />
              <HoverZoomThumb
                src={media.snapshotUrl}
                alt={`${log.title} last shot`}
                badge="Last camera shot"
                label={`${log.title} — Last camera shot`}
                sizeClass="w-full h-full"
                roundedClass="rounded-none"
                className="border-0"
                fallback={fallbackIcon}
              />
            </div>
          ) : thumb ? (
            <div className="w-full h-full flex items-center justify-center"><FileThumb file={thumb} size={120} /></div>
          ) : (media.hasCover || media.hasSnapshot) ? (
            <HoverZoomThumb
              src={primaryImg}
              alt={log.title}
              badge={media.hasSnapshot ? 'Last camera shot' : 'Plate preview'}
              label={log.title}
              sizeClass="w-full h-full"
              roundedClass="rounded-none"
              className="border-0"
              fallback={fallbackIcon}
            />
          ) : fallbackIcon}
          <div className="absolute top-2 right-2 pointer-events-none flex items-center gap-1.5">
            {selectable && (
              <span className={`w-5 h-5 rounded-md border flex items-center justify-center shadow ${
                selected ? 'bg-accent-600 border-accent-400 text-white' : 'bg-black/75 border-white/25 text-transparent'
              }`}>
                <Check className="w-3.5 h-3.5" />
              </span>
            )}
            <OutcomeBadge outcome={log.outcome} />
          </div>
          {isLive && info.livePct !== undefined && (
            <div className="absolute top-2 left-2 px-2 py-0.5 rounded-lg bg-black/85 border border-accent-500/40 text-xs font-black text-white tabular-nums pointer-events-none">
              {info.livePct}%
            </div>
          )}
          <div className="absolute bottom-2 left-2 flex items-center gap-1.5 pointer-events-none">
            {media.hasCover && media.hasSnapshot && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-sky-300 border border-white/10">
                <Layers className="w-2.5 h-2.5" /> Plate
              </span>
            )}
            {media.hasSnapshot && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-emerald-300 border border-white/10">
                <Camera className="w-2.5 h-2.5" /> Shot
              </span>
            )}
            {info.plateIndex && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-slate-200 border border-white/10">
                <Layers className="w-2.5 h-2.5" /> P{info.plateIndex}
              </span>
            )}
          </div>
          {info.amsSpools.length > 0 && (
            <div className="absolute bottom-2 right-2 px-1.5 py-1 rounded bg-black/75 border border-white/10 pointer-events-none">
              <SpoolDots spools={info.amsSpools} />
            </div>
          )}
        </div>
        <div className="p-3 flex-1 flex flex-col gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">{log.title}</p>
            {info.designTitle && info.designTitle !== log.title && (
              <p className="text-[11px] text-slate-400 truncate">{info.designTitle}{info.instanceTitle ? ` · ${info.instanceTitle}` : ''}</p>
            )}
            {planItem && (
              <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-accent-950/35 border border-accent-500/35 text-[10px] text-accent-300 max-w-full truncate">
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: getGroupColor(planItem.group_name) }} />
                <CalendarRange className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">Plan: {planItem.title}</span>
              </span>
            )}
          </div>
          {isLive && (info.livePct !== undefined || info.liveNozzle !== undefined || info.liveLayer !== undefined) && (
            <div className="space-y-1.5 p-2 rounded-lg bg-[#101214] border border-accent-500/25">
              {info.livePct !== undefined && (
                <div className="h-2 rounded-full bg-[#161a1d] overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-accent-600 to-emerald-400 rounded-full transition-all" style={{ width: `${info.livePct}%` }} />
                </div>
              )}
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold tabular-nums">
                {info.liveNozzle !== undefined && (
                  <span className="inline-flex items-center gap-1 text-orange-300">
                    <Thermometer className="w-3 h-3" /> {Math.round(info.liveNozzle)}°{info.liveNozzleTarget ? `/${Math.round(info.liveNozzleTarget)}°` : ''}
                  </span>
                )}
                {info.liveLayer !== undefined && (
                  <span className="inline-flex items-center gap-1 text-accent-300">
                    <Layers className="w-3 h-3" /> L{info.liveLayer}/{info.liveTotalLayers ?? '–'}
                  </span>
                )}
                {info.liveRemainingMin !== undefined && (
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <Clock className="w-3 h-3" /> {fmtDuration(info.liveRemainingMin)}
                  </span>
                )}
              </div>
            </div>
          )}
          <div className="mt-auto pt-1 flex items-center gap-2 flex-wrap text-xs text-slate-400">
            {log.printed_on && <span>{new Date(log.printed_on).toLocaleDateString()}</span>}
            {log.material && <span className="text-slate-300">{log.material}</span>}
            {fmtDuration(log.duration_min) && <span className="inline-flex items-center gap-0.5"><Clock className="w-3 h-3" />{fmtDuration(log.duration_min)}</span>}
            {log.filament_g ? <span className="inline-flex items-center gap-0.5"><Weight className="w-3 h-3" />{log.filament_g}g</span> : null}
          </div>
          {(log.rating || log.lessons) && (
            <div className="flex items-center gap-2 pt-0.5">
              {log.rating ? <Stars value={log.rating} /> : null}
              {log.lessons && <p className="text-[11px] text-slate-400 truncate flex-1">{log.lessons}</p>}
            </div>
          )}
        </div>
      </button>
    );
  }

  return (
    <button onClick={onClick} className={`${card} w-full text-left p-3 flex gap-3 items-center transition-colors ${
      selected ? '!border-accent-400 bg-accent-950/25 ring-1 ring-accent-500/40' : 'hover:border-slate-600'
    }`}>
      {selectable && (
        <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
          selected ? 'bg-accent-600 border-accent-400 text-white' : 'border-[#3a424b] bg-[#101214]'
        }`}>
          {selected && <Check className="w-3 h-3" />}
        </span>
      )}
      <DualLogThumbs log={log} size={compact ? 'xs' : 'sm'} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-white truncate flex-1">{log.title}</p>
          <SpoolDots spools={info.amsSpools} />
          <OutcomeBadge outcome={log.outcome} />
        </div>
        <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
          {log.printed_on && <span>{new Date(log.printed_on).toLocaleDateString()}</span>}
          {info.designTitle && info.designTitle !== log.title && <span className="text-slate-400 truncate max-w-[180px]">{info.designTitle}</span>}
          {log.material && <span>{log.material}</span>}
          {fmtDuration(log.duration_min) && <span className="inline-flex items-center gap-0.5"><Clock className="w-3 h-3" />{fmtDuration(log.duration_min)}</span>}
          {log.filament_g ? <span className="inline-flex items-center gap-0.5"><Weight className="w-3 h-3" />{log.filament_g} g</span> : null}
          {info.plateIndex && <span>Plate {info.plateIndex}</span>}
          {planItem && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-accent-950/35 border border-accent-500/35 text-[10px] text-accent-300 max-w-[170px] truncate">
              <CalendarRange className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">{planItem.title}</span>
            </span>
          )}
          {log.rating ? <Stars value={log.rating} /> : null}
        </p>
        {!compact && log.lessons && <p className="text-xs text-slate-400 mt-1 line-clamp-1">{log.lessons}</p>}
      </div>
      {who && <Avatar user={who} size="sm" />}
    </button>
  );
};

export const PrintLogsSection: React.FC<{
  logs: PrintLog[]; planItems?: PrintPlanItem[]; profiles: PrintProfile[]; printers: Printer[]; tasks: Task[];
  onChanged: () => void; onOpenFile: (id: number) => void;
  openLogId?: number | null; onOpenLog?: (id: number | null) => void;
  onOpenPlan?: (planId: number) => void;
}> = ({ logs, planItems = [], profiles, printers, tasks, onChanged, onOpenFile, openLogId, onOpenLog, onOpenPlan }) => {
  const { canEdit, usersById, user } = useApp();
  const { pushUndo } = useUndo();
  const [filter, setFilter] = useState<PrintOutcome | 'all'>('all');
  const [planFilter, setPlanFilter] = useState<'all' | 'linked' | 'unlinked'>('all');
  const [linkBusy, setLinkBusy] = useState(false);
  const [dateRange, setDateRange] = useState<'all' | 'today' | 'yesterday' | 'week' | 'month' | 'custom'>('all');
  const [customDate, setCustomDate] = useState('');
  const [q, setQ] = useState('');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [editing, setEditing] = useState<(Partial<PrintLog> & { file_ids?: number[] }) | null>(null);
  const [localView, setLocalView] = useState<number | null>(null);
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [hiddenIds, setHiddenIds] = useState<Set<number>>(new Set());
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; label: string } | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [syncDebugOpen, setSyncDebugOpen] = useState(false);
  const [debugStatuses, setDebugStatuses] = useState<Record<number, any>>({});
  const [retriggeringId, setRetriggeringId] = useState<number | null>(null);
  const [clearingCache, setClearingCache] = useState(false);

  const doClearLocalCache = async () => {
    if (clearingCache) return;
    setClearingCache(true);
    setError(null);
    try {
      clearAllClientCache();
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      const freshLogs = await api.hub.logs();
      updateCache<PrintLog[]>('hub:logs', () => freshLogs);
      updateCache<string>('hub:logs:cursor', () => new Date().toISOString());
      setSyncMsg(`Cleared local cache & reloaded ${freshLogs.length} print log(s)`);
      onChanged();
    } catch (e: any) {
      setError(e?.message || 'Failed to reload after clearing cache');
    } finally {
      setClearingCache(false);
    }
  };

  const loadDebugStatuses = async () => {
    const active = printers.filter((p) => p.connect_enabled || (p.connection_mode === 'cloud' && p.has_cloud_token));
    const entries = await Promise.all(
      active.map(async (p) => {
        try {
          return [p.id, await api.hub.printerStatus(p.id)] as const;
        } catch {
          return [p.id, null] as const;
        }
      })
    );
    const next: Record<number, any> = {};
    for (const [id, st] of entries) if (st) next[id] = st;
    setDebugStatuses(next);
  };

  const retriggerFromLogs = async (printerId: number, full = false) => {
    if (retriggeringId) return;
    setRetriggeringId(printerId);
    setError(null);
    try {
      const st = await api.hub.retriggerPrinter(printerId, full);
      setDebugStatuses((prev) => ({ ...prev, [printerId]: st }));
      updateCache('hub:logs:cursor', () => new Date(Date.now() - 120_000).toISOString());
      const cl = st.retrigger?.cloud;
      if (cl?.error) setError(`Cloud sync error: ${cl.error}`);
      else if (cl) setSyncMsg(`Retriggered · ${cl.created || 0} new, ${Math.max(0, (cl.updated || 0) - (cl.skipped || 0))} updated`);
      else setSyncMsg('Printer MQTT reconnected');
      onChanged();
    } catch (e: any) {
      setError(e?.message || 'Retrigger failed');
    } finally {
      setRetriggeringId(null);
    }
  };

  const visibleLogs = useMemo(() => {
    const seenLivePrinters = new Set<number>();
    return logs.filter((l) => {
      if (hiddenIds.has(l.id)) return false;
      if (l.outcome === 'in_progress' && l.printer_id) {
        if (seenLivePrinters.has(l.printer_id)) return false;
        seenLivePrinters.add(l.printer_id);
      }
      return true;
    });
  }, [logs, hiddenIds]);
  const viewId = openLogId !== undefined ? openLogId : localView;
  const setView = onOpenLog || setLocalView;
  const viewing = visibleLogs.find((l) => l.id === viewId) || null;
  const mediaToken = useMediaToken();
  const viewInfo = useMemo(() => (viewing ? extractInsights(viewing) : null), [viewing]);
  const viewMedia = useMemo(() => (viewing ? getLogMedia(viewing, mediaToken) : null), [viewing, mediaToken]);
  const hasCloudPrinter = printers.some((p) => p.connection_mode === 'cloud' && p.has_cloud_token);
  const needsInitialBackfill = printers.some(
    (p) => p.connection_mode === 'cloud' && p.has_cloud_token && p.backfill_complete === false
  );
  const autoBackfillTriggered = useRef(false);
  const manualCount = visibleLogs.filter((l) => !l.source || l.source === 'manual').length;

  const shown = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayIso = today.toISOString().slice(0, 10);
    const yest = new Date(today); yest.setDate(yest.getDate() - 1);
    const yestIso = yest.toISOString().slice(0, 10);
    const weekStart = new Date(today); weekStart.setDate(weekStart.getDate() - 6);
    const monthStart = new Date(today); monthStart.setDate(monthStart.getDate() - 29);

    return visibleLogs.filter((l) => {
      if (filter !== 'all' && l.outcome !== filter) return false;
      if (planFilter === 'linked' && !l.plan_item_id) return false;
      if (planFilter === 'unlinked' && l.plan_item_id) return false;
      if (dateRange !== 'all') {
        const dayStr = (l.printed_on || l.started_at || l.created_at || '').slice(0, 10);
        if (!dayStr) return false;
        if (dateRange === 'today' && dayStr !== todayIso) return false;
        if (dateRange === 'yesterday' && dayStr !== yestIso) return false;
        if (dateRange === 'custom' && customDate && dayStr !== customDate) return false;
        if (dateRange === 'week' && new Date(dayStr) < weekStart) return false;
        if (dateRange === 'month' && new Date(dayStr) < monthStart) return false;
      }
      const dt = l.raw_cloud?.cloud_task?.designTitle || '';
      return `${l.title} ${dt} ${l.material || ''} ${l.issues || ''} ${l.lessons || ''} ${l.tags}`
        .toLowerCase()
        .includes(q.toLowerCase());
    });
  }, [visibleLogs, filter, planFilter, dateRange, customDate, q]);

  const planById = useMemo(() => {
    const m = new Map<number, PrintPlanItem>();
    for (const p of planItems) m.set(p.id, p);
    return m;
  }, [planItems]);

  const logsByPlanId = useMemo(() => {
    const m = new Map<number, PrintLog[]>();
    for (const lg of logs) {
      if (!lg.plan_item_id) continue;
      const arr = m.get(lg.plan_item_id) || [];
      arr.push(lg);
      m.set(lg.plan_item_id, arr);
    }
    return m;
  }, [logs]);

  const linkLogToPlan = async (logId: number, planItemId: number | null) => {
    if (linkBusy) return;
    setLinkBusy(true);
    try {
      const updated = await api.hub.saveLog({ id: logId, plan_item_id: planItemId });
      updateCache<PrintLog[]>('hub:logs', (cur) => (cur ?? []).map((x) => (x.id === updated.id ? updated : x)));
      await onChanged();
    } finally {
      setLinkBusy(false);
    }
  };

  const createPlanFromLog = async (lg: PrintLog) => {
    if (linkBusy) return;
    setLinkBusy(true);
    try {
      const info = extractInsights(lg);
      const rawImg = info.coverUrl || info.snapshotUrl || null;
      const durableImg =
        rawImg && (lg.source === 'bambu_cloud' || isExpiringCloudImageUrl(rawImg))
          ? `/api/hub/logs/${lg.id}/photo/${info.coverUrl ? 'cover' : 'snapshot'}`
          : rawImg;
      const created = await api.hub.savePlanItem({
        title: lg.title,
        group_name: 'General',
        image_url: durableImg,
        scheduled_date: (lg.printed_on || lg.created_at).slice(0, 10),
        status: lg.outcome === 'success' ? 'printed' : lg.outcome === 'in_progress' ? 'printing' : 'planned',
        est_duration_min: lg.duration_min || info.estimatedMin || undefined,
        est_filament_g: lg.filament_g || undefined,
        material: lg.material || undefined,
        printer_id: lg.printer_id || undefined,
      });
      updateCache<PrintPlanItem[]>('hub:plan', (cur) => [created, ...(cur ?? [])]);
      const updated = await api.hub.saveLog({ id: lg.id, plan_item_id: created.id });
      updateCache<PrintLog[]>('hub:logs', (cur) => (cur ?? []).map((x) => (x.id === updated.id ? updated : x)));
      await onChanged();
    } finally {
      setLinkBusy(false);
    }
  };

  const analytics = useMemo(() => {
    const ok = shown.filter((l) => l.outcome === 'success').length;
    const fail = shown.filter((l) => l.outcome === 'failed').length;
    const part = shown.filter((l) => l.outcome === 'partial').length;
    const done = ok + fail + part;
    const totalMin = shown.reduce((s, l) => s + (l.duration_min || 0), 0);
    const totalG = shown.reduce((s, l) => s + (l.filament_g || 0), 0);
    const avgMin = shown.length ? Math.round(totalMin / shown.length) : 0;
    return {
      total: shown.length,
      ok, fail, part, done,
      rate: done ? Math.round((ok / done) * 100) : null,
      hours: (totalMin / 60).toFixed(1),
      grams: Math.round(totalG),
      avgMin,
    };
  }, [shown]);

  const doBulkLink = async (planItemId: number | null) => {
    const ids = Array.from(selectedIds);
    if (!ids.length || linkBusy) return;
    setLinkBusy(true);
    try {
      const updatedRows = await api.hub.bulkLinkLogs(ids, planItemId);
      const byId = new Map(updatedRows.map((x) => [x.id, x]));
      updateCache<PrintLog[]>('hub:logs', (cur) => (cur ?? []).map((x) => byId.get(x.id) || x));
      setSelectedIds(new Set());
      setSelectMode(false);
      await onChanged();
    } finally {
      setLinkBusy(false);
    }
  };

  const toggleSelectLog = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const doSync = async (full = false, silent = false) => {
    setSyncing(true);
    if (!silent) {
      setSyncMsg(null);
      setError(null);
    }
    try {
      const res = await api.hub.syncLogs(50, full);
      const skippedPart = res.skipped ? ` · ${res.skipped} unchanged kept` : '';
      setSyncMsg(`Synced${full ? ' full history' : ''}: ${res.created} new, ${res.updated - (res.skipped || 0)} updated${skippedPart}`);
      updateCache<Printer[]>('hub:printers', (cur) =>
        (cur ?? []).map((p) => (p.connection_mode === 'cloud' && p.has_cloud_token ? { ...p, backfill_complete: true } : p))
      );
      onChanged();
    } catch (e: any) {
      if (!silent) setError(e.message || 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  // One-time historical backfill when a cloud printer hasn't pulled full history yet; subsequent opens stay fast & delta-only.
  useEffect(() => {
    if (!canEdit || !needsInitialBackfill || autoBackfillTriggered.current || syncing) return;
    autoBackfillTriggered.current = true;
    void doSync(false, true);
  }, [canEdit, needsInitialBackfill]); // eslint-disable-line react-hooks/exhaustive-deps

  const doClearManual = async () => {
    if (!confirm(`Delete all ${manualCount} manual/seeded print log(s)? Synced Bambu prints will be kept.`)) return;
    const toHide = visibleLogs.filter((l) => !l.source || l.source === 'manual').map((l) => l.id);
    setClearing(true); setSyncMsg(null); setError(null);
    // Optimistically hide immediately so the UI feels instant.
    setHiddenIds((prev) => new Set([...prev, ...toHide]));
    try {
      const res = await api.hub.clearManualLogs();
      updateCache<PrintLog[]>('hub:logs', (list) => (list ?? []).filter((l) => !toHide.includes(l.id)));
      setSyncMsg(`Removed ${res.deleted} manual log(s).`);
      onChanged();
    } catch (e: any) {
      setHiddenIds((prev) => {
        const next = new Set(prev);
        toHide.forEach((id) => next.delete(id));
        return next;
      });
      setError(e.message || 'Clear failed');
    } finally {
      setClearing(false);
    }
  };

  const doDeleteOne = async (log: PrintLog) => {
    if (!confirm('Delete this print log?')) return;
    setDeleting(true); setError(null);
    setHiddenIds((prev) => new Set([...prev, log.id]));
    setView(null);
    try {
      await api.hub.deleteLog(log.id);
      updateCache<PrintLog[]>('hub:logs', (list) => (list ?? []).filter((l) => l.id !== log.id));
      onChanged();
      pushUndo({
        label: `Deleted print log "${log.title}"`,
        undo: async () => {
          const recreated = await api.hub.saveLog({
            title: log.title,
            printed_on: log.printed_on,
            printer_id: log.printer_id,
            outcome: log.outcome,
            rating: log.rating,
            filament_profile_id: log.filament_profile_id,
            process_profile_id: log.process_profile_id,
            material: log.material,
            duration_min: log.duration_min,
            filament_g: log.filament_g,
            settings: log.settings,
            issues: log.issues,
            lessons: log.lessons,
            tags: log.tags,
            task_id: log.task_id,
          });
          updateCache<PrintLog[]>('hub:logs', (list) => [recreated, ...(list ?? [])]);
          onChanged();
        },
      });
    } catch (e: any) {
      setHiddenIds((prev) => { const n = new Set(prev); n.delete(log.id); return n; });
      setError(e.message || 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  const copyRawJson = (data: Record<string, any>) => {
    navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  const profileName = (id?: number | null) => profiles.find((p) => p.id === id)?.name;
  const filaments = profiles.filter((p) => p.kind === 'filament');
  const processes = profiles.filter((p) => p.kind === 'process');

  const startNew = () => {
    setError(null);
    setEditing({ title: '', outcome: 'success', printed_on: new Date().toISOString().slice(0, 10), printer_id: printers[0]?.id ?? null, settings: {}, tags: '', file_ids: [], files: [] });
  };

  const save = async () => {
    if (!editing) return;
    setSaving(true); setError(null);
    try {
      const saved = await api.hub.saveLog({ ...editing, rating: editing.rating || null });
      setEditing(null);
      onChanged();
      setView(saved.id);
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const canDelete = (l: PrintLog) => canEdit && (l.created_by === user?.id || user?.role === 'admin');

  return (
    <div className="space-y-3">
      {/* Compact Analytics Strip */}
      {shown.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className={`${card} p-3`}>
            <div className="flex items-baseline justify-between">
              <p className="text-lg font-semibold text-white tabular-nums">{analytics.rate === null ? '–' : `${analytics.rate}%`}</p>
              <span className="text-[11px] text-slate-500">{analytics.ok} ok · {analytics.fail} fail</span>
            </div>
            <p className="text-[11px] text-slate-500 mb-1.5">Success rate</p>
            <div className="h-1.5 rounded-full bg-[#101214] overflow-hidden flex">
              {analytics.done > 0 && (
                <>
                  <div className="bg-emerald-500 h-full" style={{ width: `${(analytics.ok / analytics.done) * 100}%` }} />
                  <div className="bg-amber-500 h-full" style={{ width: `${(analytics.part / analytics.done) * 100}%` }} />
                  <div className="bg-rose-500 h-full" style={{ width: `${(analytics.fail / analytics.done) * 100}%` }} />
                </>
              )}
            </div>
          </div>
          <div className={`${card} p-3`}>
            <p className="text-lg font-semibold text-white tabular-nums">{analytics.hours}h</p>
            <p className="text-[11px] text-slate-500">Total print time</p>
          </div>
          <div className={`${card} p-3`}>
            <p className="text-lg font-semibold text-white tabular-nums">{analytics.grams >= 1000 ? `${(analytics.grams / 1000).toFixed(2)} kg` : `${analytics.grams} g`}</p>
            <p className="text-[11px] text-slate-500">Filament used</p>
          </div>
          <div className={`${card} p-3`}>
            <p className="text-lg font-semibold text-white tabular-nums">{fmtDuration(analytics.avgMin) || '–'}</p>
            <p className="text-[11px] text-slate-500">Avg. duration ({analytics.total} jobs)</p>
          </div>
        </div>
      )}

      {/* Day / Week quick filter */}
      <div className="flex flex-wrap items-center gap-1.5">
        {([
          ['all', 'All time'],
          ['today', 'Today'],
          ['yesterday', 'Yesterday'],
          ['week', 'Last 7d'],
          ['month', 'Last 30d'],
          ['custom', 'Pick day'],
        ] as const).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setDateRange(val)}
            className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
              dateRange === val
                ? 'border-accent-500/60 bg-accent-950/30 text-accent-200'
                : 'border-[#22272b] bg-[#101214] text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
        {dateRange === 'custom' && (
          <div className="w-56">
            <DateField value={customDate} onChange={setCustomDate} presets={false} ariaLabel="Filter by day" />
          </div>
        )}
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'success', 'partial', 'failed', 'in_progress'] as const).map((k) => (
          <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k}
            className={`px-2.5 py-1 rounded-lg text-xs border ${filter === k ? 'border-accent-500/60 bg-accent-950/30 text-white' : 'border-[#22272b] bg-[#161a1d] text-slate-400'}`}>
            {k === 'all' ? `All (${visibleLogs.length})` : `${OUTCOMES[k].label} (${visibleLogs.filter((l) => l.outcome === k).length})`}
          </button>
        ))}
        <div className="flex items-center bg-[#101214] border border-[#22272b] rounded-lg p-0.5 text-[11px]">
          {([['all', 'All'], ['linked', 'Planned'], ['unlinked', 'Unlinked']] as const).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setPlanFilter(val)}
              className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                planFilter === val ? 'bg-accent-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, model, lessons" aria-label="Search print log" className={`${inputCls} !w-48`} />
        <div className="inline-flex rounded-lg border border-[#22272b] bg-[#161a1d] p-0.5">
          <button onClick={() => setLayout('grid')} aria-label="Grid view" className={`p-1 rounded ${layout === 'grid' ? 'bg-[#2a3138] text-white' : 'text-slate-500 hover:text-slate-300'}`}><LayoutGrid className="w-3.5 h-3.5" /></button>
          <button onClick={() => setLayout('list')} aria-label="List view" className={`p-1 rounded ${layout === 'list' ? 'bg-[#2a3138] text-white' : 'text-slate-500 hover:text-slate-300'}`}><List className="w-3.5 h-3.5" /></button>
        </div>
        <span className="flex-1" />
        {canEdit && shown.length > 0 && planItems.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setSelectMode((v) => !v);
              setSelectedIds(new Set());
            }}
            className={`${btnGhost} ${selectMode ? '!border-accent-500/70 !text-accent-200 bg-accent-950/30' : ''}`}
            title="Select multiple prints (e.g. multiple plates) to link to a planned item"
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> {selectMode ? 'Cancel select' : 'Select plates'}
          </button>
        )}
        {canEdit && hasCloudPrinter && (
          <div className="inline-flex items-center gap-1">
            <button onClick={() => doSync(false)} disabled={syncing} className={btnGhost} title="Pull new/updated Bambu Cloud prints (auto-loads all history first time)">
              {syncing ? <Spinner /> : <RefreshCw className="w-3.5 h-3.5" />} {syncing ? 'Syncing…' : 'Sync Bambu history'}
            </button>
            <button
              type="button"
              onClick={() => doSync(true)}
              disabled={syncing}
              className={`${btnGhost} !px-2`}
              title="Reload complete Bambu Cloud print history"
            >
              All
            </button>
          </div>
        )}
        {printers.some((p) => p.connect_enabled || p.has_cloud_token) && (
          <button
            type="button"
            onClick={() => {
              const next = !syncDebugOpen;
              setSyncDebugOpen(next);
              if (next) void loadDebugStatuses();
            }}
            className={`${btnGhost} ${syncDebugOpen ? '!border-accent-500/70 !text-accent-200 bg-accent-950/30' : ''}`}
            title="Inspect printer MQTT & cloud sync health or retrigger"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" /> Sync status
          </button>
        )}
        <button
          type="button"
          onClick={doClearLocalCache}
          disabled={clearingCache}
          className={btnGhost}
          title="Clear local browser & image cache and reload fresh print logs from server"
        >
          {clearingCache ? <Spinner /> : <Trash2 className="w-3.5 h-3.5 text-slate-400" />} Clear cache
        </button>
        {user?.role === 'admin' && manualCount > 0 && (
          <button onClick={doClearManual} disabled={clearing} className={`${btnGhost} text-rose-400`}>
            {clearing ? <Spinner /> : <Trash2 className="w-3.5 h-3.5" />} {clearing ? 'Clearing…' : `Clear manual (${manualCount})`}
          </button>
        )}
        {canEdit && <button onClick={startNew} className={btnPrimary}><Plus className="w-3.5 h-3.5" /> Log a print</button>}
      </div>
      {syncDebugOpen && (
        <div className="p-3 rounded-xl bg-[#111519] border border-[#2a323a] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-white">Printer &amp; Log Sync Diagnostics</p>
            <button
              type="button"
              onClick={() => void loadDebugStatuses()}
              className="text-[11px] text-accent-300 hover:text-accent-200 inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> Check now
            </button>
          </div>
          {printers.filter((p) => p.connect_enabled || p.has_cloud_token).map((p) => {
            const st = debugStatuses[p.id];
            const sh = st?.sync_health;
            const gs = st?.status?.gcode_state;
            const reason = sh?.out_of_sync_reason;
            return (
              <div key={p.id} className="p-2.5 rounded-lg bg-[#161a1d] border border-[#22272b] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-medium text-white flex items-center gap-2 flex-wrap">
                    <span>{p.name}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded border ${
                      st?.connected ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300' : 'border-amber-500/40 bg-amber-950/30 text-amber-300'
                    }`}>
                      {st?.connected ? `MQTT connected${gs ? ` · ${gs}` : ''}` : 'MQTT offline'}
                    </span>
                    {sh && (
                      <span className="text-[11px] text-slate-400">
                        Active logs: {sh.active_log_count}
                      </span>
                    )}
                  </p>
                  {reason ? (
                    <p className="text-[11px] text-amber-300">{reason}</p>
                  ) : st ? (
                    <p className="text-[11px] text-slate-400">
                      {sh?.latest_log_title ? `Latest: ${sh.latest_log_title} (${sh.latest_log_outcome})` : 'In sync'}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500">Checking status…</p>
                  )}
                </div>
                {canEdit && (
                  <button
                    type="button"
                    disabled={retriggeringId === p.id}
                    onClick={() => retriggerFromLogs(p.id, false)}
                    className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-accent-600 hover:bg-accent-500 text-white text-[11px] font-semibold disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${retriggeringId === p.id ? 'animate-spin' : ''}`} />
                    {retriggeringId === p.id ? 'Retriggering…' : 'Retrigger'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {selectMode && (
        <div className="p-3 rounded-xl bg-[#12161a] border border-accent-500/45 flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-semibold text-white tabular-nums">
            {selectedIds.size} print{selectedIds.size === 1 ? '' : 's'} selected
          </span>
          <button
            type="button"
            onClick={() =>
              setSelectedIds(selectedIds.size === shown.length ? new Set() : new Set(shown.map((x) => x.id)))
            }
            className="px-2 py-1 rounded-md bg-[#161a1d] border border-[#2d343b] text-[11px] text-slate-300 hover:text-white"
          >
            {selectedIds.size === shown.length ? 'Clear all' : `Select all (${shown.length})`}
          </button>
          <div className="flex-1 min-w-[240px] max-w-md">
            <VisualPlanPicker
              plans={planItems}
              logsByPlanId={logsByPlanId}
              disabled={linkBusy || selectedIds.size === 0}
              onChange={(pid) => pid && doBulkLink(pid)}
              placeholder={selectedIds.size ? `Link ${selectedIds.size} selected print(s) to plan…` : 'Pick cards below to link…'}
            />
          </div>
          {selectedIds.size > 0 && (
            <button
              type="button"
              disabled={linkBusy}
              onClick={() => doBulkLink(null)}
              className="px-2.5 h-8 rounded-lg border border-rose-500/40 text-xs text-rose-300 hover:bg-rose-950/30"
            >
              Unlink selected
            </button>
          )}
        </div>
      )}
      {syncMsg && <p className="text-xs text-emerald-400">{syncMsg}</p>}
      {error && !editing && <p role="alert" className="text-xs text-rose-400">{error}</p>}

      {shown.length === 0 && (
        <p className={`${card} p-6 text-center text-xs text-slate-500`}>No prints logged yet. Log every print, especially the failures: that's where the lessons are.</p>
      )}

      {layout === 'grid' ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {shown.map((l) => (
            <PrintLogCard
              key={l.id}
              log={l}
              planItem={l.plan_item_id ? planById.get(l.plan_item_id) : undefined}
              layout="grid"
              selectable={selectMode}
              selected={selectedIds.has(l.id)}
              onClick={() => (selectMode ? toggleSelectLog(l.id) : setView(l.id))}
            />
          ))}
        </div>
      ) : (
        <ul className="space-y-2">
          {shown.map((l) => (
            <li key={l.id}>
              <PrintLogCard
                log={l}
                planItem={l.plan_item_id ? planById.get(l.plan_item_id) : undefined}
                layout="list"
                selectable={selectMode}
                selected={selectedIds.has(l.id)}
                onClick={() => (selectMode ? toggleSelectLog(l.id) : setView(l.id))}
              />
            </li>
          ))}
        </ul>
      )}

      {/* Detail Modal */}
      {viewing && viewInfo && !editing && (
        <Modal title={viewing.title} onClose={() => setView(null)} wide
          footer={canEdit ? <>
            {canDelete(viewing) && <button disabled={deleting} onClick={() => doDeleteOne(viewing)} className={`${btnGhost} text-rose-400`}>{deleting ? <Spinner /> : <Trash2 className="w-3.5 h-3.5" />} {deleting ? 'Deleting…' : 'Delete'}</button>}
            <span className="flex-1" />
            <button onClick={() => { setError(null); setEditing({ ...viewing, file_ids: viewing.files.map((f) => f.id) }); }} className={btnPrimary}>Edit & Add Notes</button>
          </> : undefined}>

          {/* Header badges */}
          <div className="flex items-center gap-2 flex-wrap">
            <OutcomeBadge outcome={viewing.outcome} />
            {(viewing.source === 'bambu_cloud' || viewing.source === 'bambu_mqtt') && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[#2d343b] bg-[#101214] text-[11px] text-slate-300">
                <Cloud className="w-3 h-3 text-accent-400" />
                {viewing.source === 'bambu_cloud' ? 'Bambu Cloud' : 'Live MQTT'}
              </span>
            )}
            {viewInfo.plateIndex && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[#2d343b] bg-[#101214] text-[11px] text-slate-300">
                <Layers className="w-3 h-3 text-slate-400" /> Plate {viewInfo.plateIndex}
              </span>
            )}
            {viewing.rating ? <Stars value={viewing.rating} /> : null}
            <span className="text-xs text-slate-400">
              {[
                viewInfo.designTitle && viewInfo.designTitle !== viewing.title ? `${viewInfo.designTitle}${viewInfo.instanceTitle ? ` (${viewInfo.instanceTitle})` : ''}` : null,
                viewInfo.deviceName || printers.find((p) => p.id === viewing.printer_id)?.name,
                viewing.created_by ? `logged by ${displayName(usersById.get(viewing.created_by))}` : 'auto-logged',
              ].filter(Boolean).join(' · ')}
            </span>
          </div>

          {/* Connected Planner Item Panel */}
          {(() => {
            const linkedPlan = viewing.plan_item_id ? planById.get(viewing.plan_item_id) : undefined;
            const siblingLogs = linkedPlan ? logs.filter((x) => x.plan_item_id === linkedPlan.id) : [];
            const ps = summarizePlanLogs(siblingLogs);
            const suggestions = !linkedPlan
              ? [...planItems]
                  .map((p) => ({ p, score: scoreTitleMatch(p.title, `${viewing.title} ${viewInfo.designTitle || ''}`) }))
                  .filter((x) => x.score > 0.25)
                  .sort((a, b) => b.score - a.score)
                  .slice(0, 3)
              : [];

            return (
              <div className="p-3 rounded-xl bg-[#101214] border border-[#22272b] space-y-2">
                {linkedPlan ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <HoverZoomThumb
                        src={linkedPlan.image_url}
                        sizeClass="w-11 h-11"
                        badge={linkedPlan.group_name}
                        label={linkedPlan.title}
                        fallback={<CalendarRange className="w-4 h-4 text-accent-400" />}
                      />
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-accent-400 flex items-center gap-1">
                          <Link2 className="w-3 h-3" /> Linked to Planner
                        </p>
                        <p className="text-xs font-semibold text-white truncate">{linkedPlan.title}</p>
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          {linkedPlan.group_name} · {linkedPlan.scheduled_date || 'Unscheduled queue'} · Printed {ps.succeeded}× ({ps.total} runs)
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onOpenPlan && (
                        <button
                          type="button"
                          onClick={() => {
                            setView(null);
                            onOpenPlan(linkedPlan.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-accent-600 hover:bg-accent-500 text-white text-xs font-semibold"
                          title="Open in Planner (closes this popup)"
                        >
                          Open in Planner <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <a
                        href={`/prints?tab=planner&planId=${linkedPlan.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#161a1d] border border-[#2d343b] text-slate-300 hover:text-accent-300 hover:border-accent-500/50"
                        title="Open planned item in new tab"
                        aria-label="Open planned item in new tab"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      {canEdit && (
                        <button
                          type="button"
                          disabled={linkBusy}
                          onClick={() => linkLogToPlan(viewing.id, null)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-950/30"
                          title="Unlink from planner item"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-slate-400 inline-flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-slate-500" />
                        Not connected to any planned print yet
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          disabled={linkBusy}
                          onClick={() => createPlanFromLog(viewing)}
                          className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-[#161a1d] border border-[#2d343b] hover:border-accent-500/60 text-[11px] font-medium text-slate-200"
                        >
                          <Plus className="w-3 h-3 text-accent-400" /> Save as Planned Item
                        </button>
                      )}
                    </div>
                    {canEdit && suggestions.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-slate-500">Suggested match:</span>
                        {suggestions.map(({ p }) => (
                          <button
                            key={p.id}
                            type="button"
                            disabled={linkBusy}
                            onClick={() => linkLogToPlan(viewing.id, p.id)}
                            className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-lg bg-accent-950/35 border border-accent-500/40 text-[11px] text-accent-200 hover:bg-accent-950/60"
                          >
                            <HoverZoomThumb
                              src={p.image_url}
                              sizeClass="w-6 h-6"
                              roundedClass="rounded"
                              badge={p.group_name}
                              label={p.title}
                              fallback={<Link2 className="w-3 h-3 text-accent-300" />}
                            />
                            <span className="truncate max-w-[180px]">{p.title}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {canEdit && planItems.length > 0 && (
                      <VisualPlanPicker
                        plans={planItems}
                        logsByPlanId={logsByPlanId}
                        referenceTitle={`${viewing.title} ${viewInfo.designTitle || ''}`}
                        disabled={linkBusy}
                        onChange={(pid) => pid && linkLogToPlan(viewing.id, pid)}
                        placeholder="Connect to planned print…"
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Side-by-side Image Gallery: Plate Render + Finish Camera Snapshot */}
          {(viewMedia?.coverUrl || viewMedia?.snapshotUrl) && (
            <div className={`grid gap-3 ${viewMedia.coverUrl && viewMedia.snapshotUrl ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
              {viewMedia.snapshotUrl && (
                <figure className="relative rounded-xl overflow-hidden bg-[#101214] border border-[#22272b] group">
                  <CachedImage
                    src={viewMedia.snapshotUrl}
                    alt="Finish camera snapshot"
                    className="w-full h-56 object-cover cursor-zoom-in"
                    fallback={<div className="h-32 flex items-center justify-center text-xs text-slate-500">Snapshot unavailable — click Sync Bambu history to retry.</div>}
                  />
                  <button
                    type="button"
                    onClick={() => setLightbox({ src: viewMedia.snapshotUrl!, label: `${viewing.title} — Finish snapshot` })}
                    className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                    aria-label="Zoom snapshot"
                  ><Maximize2 className="w-3.5 h-3.5" /></button>
                  <figcaption className="px-2.5 py-1.5 text-[11px] text-slate-400 flex items-center gap-1.5 border-t border-[#22272b]">
                    <Camera className="w-3 h-3 text-emerald-400" /> Finish camera snapshot
                  </figcaption>
                </figure>
              )}
              {viewMedia.coverUrl && (
                <figure className="relative rounded-xl overflow-hidden bg-[#101214] border border-[#22272b] group">
                  <CachedImage
                    src={viewMedia.coverUrl}
                    alt="Plate preview"
                    className="w-full h-56 object-contain p-2 cursor-zoom-in"
                    fallback={<div className="h-32 flex items-center justify-center text-xs text-slate-500">Plate preview unavailable — click Sync Bambu history to retry.</div>}
                  />
                  <button
                    type="button"
                    onClick={() => setLightbox({ src: viewMedia.coverUrl!, label: `${viewing.title} — Plate preview` })}
                    className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                    aria-label="Zoom preview"
                  ><Maximize2 className="w-3.5 h-3.5" /></button>
                  <figcaption className="px-2.5 py-1.5 text-[11px] text-slate-400 flex items-center gap-1.5 border-t border-[#22272b]">
                    <Layers className="w-3 h-3 text-accent-400" /> Slicer plate preview{viewInfo.plateIndex ? ` (Plate ${viewInfo.plateIndex})` : ''}
                  </figcaption>
                </figure>
              )}
            </div>
          )}

          {/* Specs Grid */}
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              ['Actual time', fmtDuration(viewInfo.actualMin || viewing.duration_min)],
              ['Est. time', fmtDuration(viewInfo.estimatedMin)],
              ['Filament', viewing.filament_g ? `${viewing.filament_g} g${viewInfo.filamentLengthM ? ` · ${viewInfo.filamentLengthM} m` : ''}` : null],
              ['Material', viewing.material],
              ['Bed plate', viewInfo.bedType],
              ['Printer', viewInfo.deviceModel ? `${viewInfo.deviceModel}${viewInfo.deviceName ? ` (${viewInfo.deviceName})` : ''}` : null],
              ['Started', viewing.started_at ? new Date(viewing.started_at).toLocaleString() : null],
              ['Ended', viewing.ended_at ? new Date(viewing.ended_at).toLocaleString() : null],
              ['Job mode', viewInfo.mode ? `${viewInfo.mode}${viewInfo.clientType ? ` · ${viewInfo.clientType}` : ''}` : null],
              ['Timelapse', viewInfo.timelapse],
              ['Task', tasks.find((t) => t.id === viewing.task_id)?.title],
              ['Filament preset', profileName(viewing.filament_profile_id)],
              ['Process preset', profileName(viewing.process_profile_id)],
            ].filter(([, v]) => v).map(([k, v]) => (
              <div key={k as string} className="p-2 rounded-lg bg-[#101214] border border-[#22272b]">
                <dt className="text-[11px] text-slate-500">{k}</dt>
                <dd className="text-xs text-slate-100 truncate" title={String(v)}>{v}</dd>
              </div>
            ))}
          </dl>

          {/* AMS Spools Used */}
          {viewInfo.amsSpools.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-400">AMS filaments used</p>
              <div className="flex flex-wrap gap-2">
                {viewInfo.amsSpools.map((s, i) => (
                  <div key={i} className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#101214] border border-[#22272b] text-xs">
                    <span className="w-4 h-4 rounded-full border border-white/25 shrink-0" style={{ backgroundColor: s.color }} />
                    <span className="text-white font-medium">{s.type}</span>
                    {s.filamentId && <span className="text-slate-500 font-mono text-[11px]">{s.filamentId}</span>}
                    {s.weight !== undefined && <span className="text-slate-300 tabular-nums">{s.weight} g</span>}
                    {s.amsId !== undefined && s.slotId !== undefined && (
                      <span className="text-slate-500 text-[11px]">AMS {s.amsId + 1} · Slot {s.slotId + 1}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Notes / Issues / Lessons */}
          {viewing.issues && <div><p className="text-xs font-semibold text-rose-300 mb-1">What went wrong</p><Markdown>{viewing.issues}</Markdown></div>}
          {viewing.lessons && <div className="p-3 rounded-xl bg-amber-950/20 border border-amber-800/30"><p className="text-xs font-semibold text-amber-300 mb-1">Lessons learned</p><Markdown>{viewing.lessons}</Markdown></div>}
          {viewing.files.length > 0 && <div><p className="text-xs font-semibold text-slate-400 mb-1.5">Files & photos</p><AttachedFiles files={viewing.files} onOpen={onOpenFile} size={72} /></div>}
          {tagChips(viewing.tags).length > 0 && <div className="flex flex-wrap gap-1.5">{tagChips(viewing.tags).map((t) => <span key={t} className="px-2 py-0.5 rounded-md bg-[#101214] border border-[#2d343b] text-xs text-slate-300">#{t}</span>)}</div>}

          {/* Slicer Config Files */}
          {viewInfo.configs.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-400">3MF slicer configs (signed links)</p>
              <div className="flex flex-wrap gap-1.5">
                {viewInfo.configs.map((c) => (
                  <a
                    key={c.name}
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#101214] border border-[#2d343b] hover:border-accent-500/60 text-[11px] text-slate-300 hover:text-white transition-colors"
                  >
                    <FileCode2 className="w-3 h-3 text-slate-400" />
                    {c.name}
                    <ExternalLink className="w-2.5 h-2.5 text-slate-500" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Raw JSON (collapsed, copyable) */}
          {viewing.has_raw_cloud && viewing.raw_cloud && (
            <details className="rounded-lg bg-[#101214] border border-[#22272b] p-2.5 text-xs">
              <summary className="cursor-pointer text-slate-300 font-medium flex items-center justify-between gap-2">
                <span>Raw Bambu Cloud / Telemetry JSON</span>
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); copyRawJson(viewing.raw_cloud!); }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#2d343b] text-[11px] text-slate-300 hover:text-white"
                >
                  {copiedJson ? <><Check className="w-3 h-3 text-emerald-400" /> Copied</> : <><Copy className="w-3 h-3" /> Copy</>}
                </button>
              </summary>
              <pre className="mt-2 max-h-72 overflow-auto text-[11px] text-slate-400 whitespace-pre-wrap break-all">{JSON.stringify(viewing.raw_cloud, null, 2)}</pre>
            </details>
          )}
        </Modal>
      )}

      {/* Fullscreen Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white"
            aria-label="Close image"
          ><X className="w-5 h-5" /></button>
          <img
            src={lightbox.src}
            alt={lightbox.label}
            className="max-w-full max-h-[90vh] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <p className="absolute bottom-4 left-1/2 -translate-x-1/2 text-xs text-slate-300 bg-black/60 px-3 py-1 rounded-full">{lightbox.label}</p>
        </div>
      )}

      {editing && (
        <Modal title={editing.id ? 'Edit print log' : 'Log a print'} onClose={() => setEditing(null)} wide
          footer={<><span className="flex-1" /><button disabled={saving} onClick={() => setEditing(null)} className={btnGhost}>Cancel</button><button disabled={saving} onClick={save} className={btnPrimary}>{saving ? <><Spinner /> Saving…</> : 'Save'}</button></>}>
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
            <Field label="Date"><DateField value={(editing.printed_on || '').slice(0, 10)} onChange={(v) => setEditing({ ...editing, printed_on: v || null })} presets={false} ariaLabel="Print date" /></Field>
            <Field label="Printer">
              <SelectMenu
                title="Printer"
                value={editing.printer_id ? String(editing.printer_id) : ''}
                onChange={(v) => setEditing({ ...editing, printer_id: v ? Number(v) : null })}
                options={[{ value: '', label: '—' }, ...printers.map((p) => ({ value: String(p.id), label: p.name }))]}
              />
            </Field>
            <Field label="Time (min)"><input type="number" min={0} className={inputCls} value={editing.duration_min ?? ''} onChange={(e) => setEditing({ ...editing, duration_min: e.target.value ? Number(e.target.value) : null })} /></Field>
            <Field label="Filament (g)"><input type="number" min={0} step="0.1" className={inputCls} value={editing.filament_g ?? ''} onChange={(e) => setEditing({ ...editing, filament_g: e.target.value ? Number(e.target.value) : null })} /></Field>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Filament preset">
              <SelectMenu
                title="Filament preset"
                value={editing.filament_profile_id ? String(editing.filament_profile_id) : ''}
                onChange={(v) => {
                  const id = v ? Number(v) : null;
                  const p = filaments.find((x) => x.id === id);
                  setEditing({ ...editing, filament_profile_id: id, material: editing.material || p?.material || null });
                }}
                options={[{ value: '', label: '—' }, ...filaments.map((p) => ({ value: String(p.id), label: p.name }))]}
              />
            </Field>
            <Field label="Process preset">
              <SelectMenu
                title="Process preset"
                value={editing.process_profile_id ? String(editing.process_profile_id) : ''}
                onChange={(v) => setEditing({ ...editing, process_profile_id: v ? Number(v) : null })}
                options={[{ value: '', label: '—' }, ...processes.map((p) => ({ value: String(p.id), label: p.name }))]}
              />
            </Field>
            <Field label="Material"><input className={inputCls} value={editing.material || ''} onChange={(e) => setEditing({ ...editing, material: e.target.value })} /></Field>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Planned print">
              <VisualPlanPicker
                plans={planItems}
                value={editing.plan_item_id ?? null}
                logsByPlanId={logsByPlanId}
                referenceTitle={editing.title}
                allowClear
                onChange={(pid) => setEditing({ ...editing, plan_item_id: pid })}
                placeholder="— Not linked —"
              />
            </Field>
            <Field label="Linked task">
              <SelectMenu
                title="Linked task"
                value={editing.task_id ? String(editing.task_id) : ''}
                onChange={(v) => setEditing({ ...editing, task_id: v ? Number(v) : null })}
                options={[{ value: '', label: '—' }, ...tasks.map((t) => ({ value: String(t.id), label: t.title }))]}
              />
            </Field>
          </div>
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
