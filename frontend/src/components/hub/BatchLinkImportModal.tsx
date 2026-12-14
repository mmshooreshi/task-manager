import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles, Trash2, AlertTriangle, Check, CalendarPlus, Upload, Layers,
  AppWindow, ClipboardPaste, RefreshCw, ChevronDown, ChevronUp, Crop, X,
} from 'lucide-react';
import { FetchedLinkMeta, FilamentSpool, PlanStatus, PrintPlanItem } from '../../types';
import { api } from '../../services/api';
import { updateCache } from '../../services/cache';
import {
  ClipboardImageCandidate,
  compressImageBlobToDataUrl,
  extractDroppedAsset,
  extractClipboardHtmlAndPlain,
  formatStrategyLabel,
  isLikelyImageUrl,
  openModelPopup,
  parseGrabPayload,
  parseSmartContent,
  probeClipboardForImage,
  smartPasteFromClipboard,
} from '../../lib/linkImportHelper';
import { ImageCropModal } from '../ImageCropModal';
import { CachedImage } from '../CachedImage';
import { warmImageUrls } from '../../lib/imageCache';
import { DateField } from '../DateField';
import { SelectMenu } from '../CustomControls';
import { btnGhost, btnPrimary, inputCls, Modal, Spinner } from './ui';
import { fmtDuration } from './PlanItemModal';
import { DEFAULT_GROUP_PRESETS, ensureGroupInStore, getGroupColor } from './plannerGroups';

const MATERIAL_CHIPS = ['PLA', 'PLA+', 'PETG', 'PETG-CF', 'ASA', 'TPU', 'PA-CF'];
const DUR_CHIPS = [30, 60, 120, 240];
const GRAM_CHIPS = [25, 50, 100, 250];

interface DraftRow {
  key: string;
  source_url: string;
  title: string;
  slugTitle: string | null;
  group_name: string;
  status: PlanStatus;
  image_url: string | null;
  image_candidates: string[];
  scheduled_date: string;
  est_duration_min: number | null;
  est_filament_g: number | null;
  material: string;
  spool_id: number | null;
  notes: string;
  warning: string | null;
  blocked?: boolean;
  strategy?: string;
  retrying?: boolean;
  pasteOpen?: boolean;
  pasteDraft?: string;
  dragOver?: boolean;
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

function addDaysIso(startIso: string, offset: number): string {
  const base = startIso ? new Date(`${startIso}T12:00:00`) : new Date();
  base.setHours(12, 0, 0, 0);
  base.setDate(base.getDate() + offset);
  return base.toISOString().slice(0, 10);
}

export const BatchLinkImportModal: React.FC<{
  isOpen: boolean;
  initialText?: string;
  groups: string[];
  spools: FilamentSpool[];
  defaultDate?: string;
  onClose: () => void;
  onImported: () => void;
}> = ({ isOpen, initialText = '', groups, spools, defaultDate = '', onClose, onImported }) => {
  const [rawText, setRawText] = useState(initialText);
  const [defaultGroup, setDefaultGroup] = useState('General');
  const [startDate, setStartDate] = useState(defaultDate);
  const [spreadMode, setSpreadMode] = useState<'backlog' | 'same' | 'sequential'>('same');
  const [dragActive, setDragActive] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [clipPrompt, setClipPrompt] = useState<{ rowKey: string; candidate: ClipboardImageCandidate } | null>(null);
  const [cropTarget, setCropTarget] = useState<{ rowKey: string; url: string } | null>(null);
  const lastPopupKeyRef = useRef<string | null>(null);
  const dismissedClipRef = useRef<Set<string>>(new Set());
  const rowsRef = useRef<DraftRow[]>([]);
  rowsRef.current = rows;

  useEffect(() => {
    if (!isOpen) return;
    const handleGrab = async (payload: any, ch?: BroadcastChannel) => {
      ch?.postMessage({ type: 'wandos:grab_ack' });
      const key =
        lastPopupKeyRef.current ||
        rowsRef.current.find((r) => r.blocked || !r.image_url)?.key ||
        rowsRef.current[0]?.key;
      if (!key) return;
      const parsed = await parseGrabPayload(payload);
      applyMetaToRow(key, parsed);
      updateRow(key, { pasteOpen: false, warning: null, blocked: false });
    };
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'wandos:grab' && ev.data.payload) {
        void handleGrab(ev.data.payload);
      }
    };
    const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('wandos_grab') : null;
    if (bc) {
      bc.onmessage = (ev) => {
        if (ev.data?.type === 'wandos:grab' && ev.data.payload) {
          void handleGrab(ev.data.payload, bc);
        }
      };
    }
    window.addEventListener('message', onMsg);
    return () => {
      window.removeEventListener('message', onMsg);
      bc?.close();
    };
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isOpen) {
      setRawText(initialText);
      setStartDate(defaultDate);
      setError(null);
      setClipPrompt(null);
      setCropTarget(null);
      lastPopupKeyRef.current = null;
      if (initialText.trim()) {
        // Auto-fetch if opened by dropping links onto the planner
        runFetch(initialText);
      } else {
        setRows([]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialText]);

  // Smart clipboard watch when returning from a Popup window during batch staging
  useEffect(() => {
    if (!isOpen || rows.length === 0) return;
    const onFocus = async () => {
      const c = await probeClipboardForImage();
      if (!c || dismissedClipRef.current.has(c.imageUrl)) return;
      const target =
        rows.find((x) => x.key === lastPopupKeyRef.current) ||
        rows.find((x) => !x.image_url) ||
        rows[0];
      if (!target || target.image_url === c.imageUrl) return;
      setClipPrompt({ rowKey: target.key, candidate: c });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [isOpen, rows]);

  const detectedUrls = useMemo(() => {
    const matches = rawText.match(URL_RE) || [];
    return Array.from(new Set(matches.map((u) => u.replace(/[.,;:]+$/, '')))).slice(0, 20);
  }, [rawText]);

  const runFetch = async (textOverride?: string) => {
    const text = (textOverride ?? rawText).trim();
    if (!text) return;
    setFetching(true);
    setError(null);
    try {
      const res = await api.hub.batchFetchPlanUrls(text);
      const today = startDate || new Date().toISOString().slice(0, 10);
      const next: DraftRow[] = (res.items || []).map((m: FetchedLinkMeta, i: number) => ({
        key: `${i}-${m.source_url}`,
        source_url: m.source_url,
        title: m.title || 'Untitled print',
        slugTitle: m.blocked || m.strategy === 'url_slug' ? m.title || null : null,
        group_name: defaultGroup || 'General',
        status: 'planned',
        image_url: m.image_url || m.images?.[0] || null,
        image_candidates: m.images || [],
        scheduled_date:
          spreadMode === 'backlog'
            ? ''
            : spreadMode === 'sequential'
            ? addDaysIso(today, i)
            : startDate || '',
        est_duration_min: m.est_duration_min,
        est_filament_g: m.est_filament_g,
        material: m.material || 'PLA',
        spool_id: null,
        notes: m.description ? m.description.slice(0, 220) : '',
        warning: m.warning,
        blocked: m.blocked,
        strategy: m.strategy,
        pasteOpen: Boolean(m.blocked),
      }));
      setRows(next);
      warmImageUrls(next.flatMap((r) => [r.image_url, ...r.image_candidates.slice(0, 6)]));
    } catch (e: any) {
      setError(e.message || 'Failed to fetch links');
    } finally {
      setFetching(false);
    }
  };

  const skipFetchStageDirectly = () => {
    if (detectedUrls.length === 0) return;
    const today = startDate || new Date().toISOString().slice(0, 10);
    const next: DraftRow[] = detectedUrls.map((url, i) => {
      const guessed = decodeURIComponent(url.split('/').filter(Boolean).pop() || 'Print')
        .replace(/^\d+[-_]+/, '')
        .replace(/[-_]+\d+$/, '')
        .replace(/[-_]+/g, ' ')
        .trim();
      return {
        key: `${i}-${url}`,
        source_url: url,
        title: guessed ? guessed.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Untitled print',
        slugTitle: guessed || null,
        group_name: defaultGroup || 'General',
        status: 'planned',
        image_url: null,
        image_candidates: [],
        scheduled_date:
          spreadMode === 'backlog'
            ? ''
            : spreadMode === 'sequential'
            ? addDaysIso(today, i)
            : startDate || '',
        est_duration_min: null,
        est_filament_g: null,
        material: 'PLA',
        spool_id: null,
        notes: '',
        warning: 'Manual staging — open in popup or smart-paste anytime.',
        strategy: 'url_slug',
        pasteOpen: true,
      };
    });
    setRows(next);
  };

  if (!isOpen) return null;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const uri = e.dataTransfer.getData('text/uri-list') || '';
    const plain = e.dataTransfer.getData('text/plain') || '';
    const dropped = [uri, plain].filter(Boolean).join('\n');
    if (dropped.trim()) {
      setRawText((prev) => (prev.trim() ? `${prev.trim()}\n${dropped.trim()}` : dropped.trim()));
    }
  };

  const updateRow = (key: string, patch: Partial<DraftRow>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const applyMetaToRow = (key: string, meta: Partial<FetchedLinkMeta>) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.key !== key) return r;
        const merged = Array.from(
          new Set([...(meta.images || []), ...(meta.image_url ? [meta.image_url] : []), ...r.image_candidates])
        ).slice(0, 16);
        warmImageUrls(merged);
        const replaceTitle = !r.title.trim() || r.title === 'Untitled print' || (r.slugTitle !== null && r.title === r.slugTitle);
        return {
          ...r,
          title: replaceTitle ? (meta.title || r.title) : r.title,
          image_url: meta.image_url || r.image_url || merged[0] || null,
          image_candidates: merged,
          est_duration_min: r.est_duration_min ?? meta.est_duration_min ?? null,
          est_filament_g: r.est_filament_g ?? meta.est_filament_g ?? null,
          material: meta.material || r.material,
          notes: r.notes.trim() ? r.notes : meta.description ? meta.description.slice(0, 220) : r.notes,
          warning: meta.warning ?? null,
          blocked: meta.blocked ?? false,
          strategy: meta.strategy || r.strategy,
          retrying: false,
        };
      })
    );
  };

  const retryRowFetch = async (row: DraftRow) => {
    updateRow(row.key, { retrying: true, warning: null });
    try {
      const meta = await api.hub.fetchPlanUrl(row.source_url);
      applyMetaToRow(row.key, meta);
      if (meta.blocked) updateRow(row.key, { pasteOpen: true });
    } catch (e: any) {
      updateRow(row.key, { retrying: false, warning: e.message || 'Retry failed' });
    }
  };

  const smartPasteRow = async (row: DraftRow) => {
    updateRow(row.key, { retrying: true });
    try {
      const res = await smartPasteFromClipboard(row.source_url);
      if (res.error) {
        updateRow(row.key, { retrying: false, warning: res.error, pasteOpen: true });
        return;
      }
      if (res.imageUrl) {
        setClipPrompt({
          rowKey: row.key,
          candidate: {
            kind: res.imageUrl.startsWith('data:') ? 'image_blob' : 'image_url',
            imageUrl: res.imageUrl,
            previewText: res.imageUrl.startsWith('data:') ? 'Image from clipboard' : res.imageUrl,
          },
        });
        return;
      }
      if (res.meta) {
        applyMetaToRow(row.key, { ...res.meta, strategy: res.meta.strategy || 'user_paste' });
      }
    } finally {
      updateRow(row.key, { retrying: false });
    }
  };

  const parseDraftRow = async (row: DraftRow, content: string) => {
    if (!content.trim()) return;
    updateRow(row.key, { retrying: true });
    try {
      const parsed = await parseSmartContent(row.source_url, content);
      applyMetaToRow(row.key, parsed);
      updateRow(row.key, { pasteDraft: '', pasteOpen: false, retrying: false });
    } catch (e: any) {
      updateRow(row.key, { retrying: false, warning: e.message || 'Parse failed' });
    }
  };

  const handleRowDrop = async (row: DraftRow, e: React.DragEvent) => {
    e.preventDefault();
    updateRow(row.key, { dragOver: false });
    const asset = await extractDroppedAsset(e.dataTransfer);
    if (!asset) return;
    if (asset.imageUrl) {
      setClipPrompt({
        rowKey: row.key,
        candidate: {
          kind: asset.imageUrl.startsWith('data:') ? 'image_blob' : 'image_url',
          imageUrl: asset.imageUrl,
          previewText: asset.imageUrl.startsWith('data:') ? 'Dropped photo' : asset.imageUrl,
        },
      });
    } else if (asset.textContent) {
      await parseDraftRow(row, asset.textContent);
    }
  };

  const handleRowPaste = async (row: DraftRow, e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (!blob) continue;
        e.preventDefault();
        const dataUrl = await compressImageBlobToDataUrl(blob, 900);
        setClipPrompt({
          rowKey: row.key,
          candidate: {
            kind: 'image_blob',
            imageUrl: dataUrl,
            previewText: 'Pasted screenshot / photo',
          },
        });
        return;
      }
    }
  };

  const removeRow = (key: string) => {
    setRows((prev) => prev.filter((r) => r.key !== key));
  };

  const applyGroupAll = (grp: string) => {
    setDefaultGroup(grp);
    setRows((prev) => prev.map((r) => ({ ...r, group_name: grp || 'General' })));
  };

  const spreadDates = (start: string, mode: 'backlog' | 'same' | 'sequential') => {
    setSpreadMode(mode);
    const base = start || new Date().toISOString().slice(0, 10);
    setRows((prev) =>
      prev.map((r, i) => ({
        ...r,
        scheduled_date: mode === 'backlog' ? '' : mode === 'sequential' ? addDaysIso(base, i) : start,
      }))
    );
  };

  const commitAll = async () => {
    if (!rows.length) return;
    setSaving(true);
    setError(null);
    try {
      const payload: Partial<PrintPlanItem>[] = rows.map((r, idx) => {
        const grp = r.group_name.trim() || 'General';
        ensureGroupInStore(grp);
        return {
          title: r.title.trim() || 'Untitled print',
          group_name: grp,
          source_url: r.source_url,
          image_url: r.image_url,
          image_candidates: r.image_candidates,
          scheduled_date: r.scheduled_date || null,
          order_index: idx,
          status: r.status || 'planned',
          est_duration_min: r.est_duration_min,
          est_filament_g: r.est_filament_g,
          material: r.material || null,
          spool_id: r.spool_id,
          notes: r.notes || null,
        };
      });
      const created = await api.hub.batchCreatePlan(payload);
      updateCache<PrintPlanItem[]>('hub:plan', (list) => [...created, ...(list ?? [])]);
      onClose();
      onImported();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const totalMin = rows.reduce((s, r) => s + (r.est_duration_min || 0), 0);
  const totalG = rows.reduce((s, r) => s + (r.est_filament_g || 0), 0);
  const needsHelp = rows.filter((r) => r.warning || !r.image_url || !r.est_duration_min).length;
  const suggestedGroups = Array.from(
    new Set([
      'General',
      ...groups,
      ...DEFAULT_GROUP_PRESETS,
      ...rows.map((r) => r.group_name).filter(Boolean),
    ])
  );

  return (
    <Modal
      wide
      title="Batch import 3D model links"
      onClose={onClose}
      footer={
        rows.length > 0 ? (
          <>
            <button type="button" onClick={() => setRows([])} className={btnGhost}>
              ← Back to links
            </button>
            <div className="flex-1 text-right text-xs text-slate-400 hidden sm:block tabular-nums">
              {rows.length} prints · {fmtDuration(totalMin)} · {Math.round(totalG)}g
            </div>
            <button type="button" onClick={commitAll} disabled={saving} className={btnPrimary}>
              {saving ? (
                <>
                  <Spinner /> Adding…
                </>
              ) : (
                <>
                  <CalendarPlus className="w-3.5 h-3.5" /> Add {rows.length} print{rows.length === 1 ? '' : 's'}
                </>
              )}
            </button>
          </>
        ) : (
          <>
            <div className="flex-1 text-xs text-slate-500">
              {detectedUrls.length > 0 ? `${detectedUrls.length} unique link${detectedUrls.length === 1 ? '' : 's'} detected (max 20)` : 'Paste or drag up to 20 URLs'}
            </div>
            <button type="button" onClick={onClose} className={btnGhost}>
              Cancel
            </button>
            {detectedUrls.length > 0 && (
              <button
                type="button"
                onClick={skipFetchStageDirectly}
                className="inline-flex items-center gap-1 text-xs px-2.5 h-10 sm:h-8 rounded-lg bg-[#22272b] hover:bg-[#2d343b] text-slate-200"
              >
                Edit inline without fetch
              </button>
            )}
            <button
              type="button"
              onClick={() => runFetch()}
              disabled={fetching || detectedUrls.length === 0}
              className={btnPrimary}
            >
              {fetching ? (
                <>
                  <Spinner /> Fetching {detectedUrls.length}…
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" /> Fetch {detectedUrls.length || ''} link{detectedUrls.length === 1 ? '' : 's'}
                </>
              )}
            </button>
          </>
        )
      }
    >
      {error && (
        <p role="alert" className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      {rows.length === 0 ? (
        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`rounded-xl border-2 border-dashed p-4 transition-colors ${
              dragActive ? 'border-accent-400 bg-accent-950/20' : 'border-[#2d343b] bg-[#101214]'
            }`}
          >
            <div className="flex items-center gap-2 text-xs text-slate-300 mb-2">
              <Upload className="w-4 h-4 text-accent-400" />
              <span className="font-medium">Drop links here or paste a whole list of URLs</span>
            </div>
            <textarea
              rows={7}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`Paste MakerWorld, Thangs, Printables, or any model URLs (one per line or mixed with notes):\nhttps://makerworld.com/en/models/...\nhttps://thangs.com/designer/...\nhttps://www.printables.com/model/...`}
              className="w-full bg-[#161a1d] border border-[#22272b] rounded-lg p-3 text-sm sm:text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-500 font-mono"
            />
            {fetching && (
              <div className="mt-3 flex items-center gap-2 text-xs text-accent-300">
                <Spinner /> Fetching titles, photos &amp; print estimates in parallel…
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <span className="block text-xs font-semibold text-slate-400 mb-1">Default group</span>
              <input
                value={defaultGroup}
                onChange={(e) => setDefaultGroup(e.target.value)}
                placeholder="Type any group name…"
                className={inputCls}
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {suggestedGroups.slice(0, 6).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setDefaultGroup(g)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] border ${
                      defaultGroup === g
                        ? 'bg-accent-600 border-accent-500 text-white keep-white'
                        : 'bg-[#101214] border-[#22272b] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: defaultGroup === g ? '#fff' : getGroupColor(g) }}
                    />
                    {g}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="block text-xs font-semibold text-slate-400 mb-1">Starting date (optional)</span>
              <DateField value={startDate} onChange={setStartDate} presets={false} />
            </div>
            <div>
              <span className="block text-xs font-semibold text-slate-400 mb-1">Scheduling mode</span>
              <div className="grid grid-cols-3 gap-1 bg-[#101214] p-1 rounded-lg border border-[#2d343b] text-xs">
                {(
                  [
                    ['same', 'Same day'],
                    ['sequential', '1 / day'],
                    ['backlog', 'Queue'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSpreadMode(id)}
                    className={`py-1.5 rounded-md font-medium ${
                      spreadMode === id ? 'bg-accent-600 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Bulk helper bar */}
          <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-[#101214] border border-[#22272b] text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-300 font-medium">
              <Layers className="w-3.5 h-3.5 text-accent-400" />
              {rows.length} ready
            </span>
            {needsHelp > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px]">
                <AlertTriangle className="w-3 h-3" /> {needsHelp} need quick fill
              </span>
            )}
            <div className="flex-1" />
            <div className="flex items-center gap-1 flex-wrap">
              {suggestedGroups.slice(0, 5).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => applyGroupAll(g)}
                  className={`px-2 py-1 rounded-md text-[11px] border ${
                    defaultGroup === g
                      ? 'bg-accent-600 border-accent-500 text-white keep-white'
                      : 'bg-[#161a1d] border-[#22272b] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  All → {g}
                </button>
              ))}
              <input
                value={defaultGroup}
                onChange={(e) => applyGroupAll(e.target.value)}
                placeholder="Custom group for all…"
                className="w-36 bg-[#161a1d] border border-[#2d343b] rounded-lg px-2 py-1 text-xs text-white"
              />
            </div>
            <button
              type="button"
              onClick={() => spreadDates(startDate || new Date().toISOString().slice(0, 10), 'sequential')}
              className="px-2 py-1 rounded-lg bg-[#22272b] hover:bg-[#2d343b] text-slate-200"
            >
              Auto-spread 1/day
            </button>
            <button
              type="button"
              onClick={() => spreadDates('', 'backlog')}
              className="px-2 py-1 rounded-lg bg-[#22272b] hover:bg-[#2d343b] text-slate-300"
            >
              All to Queue
            </button>
          </div>

          {/* Editable Staging Cards */}
          <div className="space-y-3">
            {rows.map((r) => {
              const stratBadge = formatStrategyLabel(r.strategy, r.blocked);
              return (
              <div
                key={r.key}
                onPaste={(e) => handleRowPaste(r, e)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!r.dragOver) updateRow(r.key, { dragOver: true });
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget === e.target) updateRow(r.key, { dragOver: false });
                }}
                onDrop={(e) => handleRowDrop(r, e)}
                className={`p-3 rounded-xl bg-[#101214] border space-y-2.5 transition-colors ${
                  r.dragOver
                    ? 'border-accent-400 ring-2 ring-accent-500/30'
                    : r.blocked || r.warning
                    ? 'border-amber-500/45'
                    : 'border-[#22272b]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {/* Cover Thumbnail Dropzone + Click Upload */}
                  <label
                    title="Drop image from popup, paste screenshot, or click to upload"
                    className="w-16 h-16 rounded-lg overflow-hidden border border-dashed border-[#2d343b] hover:border-accent-500 bg-[#161a1d] shrink-0 flex items-center justify-center cursor-pointer relative group"
                  >
                    {r.image_url ? (
                      <CachedImage
                        src={r.image_url}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-0.5 text-slate-500">
                        <Upload className="w-4 h-4" />
                        <span className="text-[9px]">Photo</span>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          const dataUrl = await compressImageBlobToDataUrl(f);
                          applyMetaToRow(r.key, { image_url: dataUrl, images: [dataUrl], warning: null });
                        }
                        e.target.value = '';
                      }}
                    />
                  </label>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        value={r.title}
                        onChange={(e) => updateRow(r.key, { title: e.target.value })}
                        placeholder="Print title"
                        className={`${inputCls} flex-1 font-medium`}
                      />
                      <button
                        type="button"
                        onClick={() => removeRow(r.key)}
                        aria-label="Remove item"
                        className="p-2 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-950/30"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Multi-strategy Popup / Smart Paste / Retry bar */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {stratBadge && (
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            stratBadge.tone === 'ok'
                              ? 'text-emerald-300 border-emerald-500/35 bg-emerald-950/40'
                              : stratBadge.tone === 'warn'
                              ? 'text-amber-300 border-amber-500/35 bg-amber-950/40'
                              : 'text-slate-400 border-[#2d343b] bg-[#161a1d]'
                          }`}
                        >
                          {stratBadge.text}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          lastPopupKeyRef.current = r.key;
                          openModelPopup(r.source_url);
                          updateRow(r.key, { pasteOpen: true });
                        }}
                        className="inline-flex items-center gap-1 px-2 h-6 rounded-md bg-[#161a1d] border border-[#2d343b] hover:border-accent-500/60 text-[11px] font-medium text-slate-200"
                      >
                        <AppWindow className="w-3 h-3 text-accent-400" /> Open Popup
                      </button>
                      <button
                        type="button"
                        disabled={r.retrying}
                        onClick={() => smartPasteRow(r)}
                        className="inline-flex items-center gap-1 px-2 h-6 rounded-md bg-[#161a1d] border border-[#2d343b] hover:border-emerald-500/60 text-[11px] font-medium text-slate-200"
                        title="Paste copied page text (Cmd+A Cmd+C) or screenshot from popup"
                      >
                        <ClipboardPaste className="w-3 h-3 text-emerald-400" /> Smart Paste
                      </button>
                      <button
                        type="button"
                        onClick={() => updateRow(r.key, { pasteOpen: !r.pasteOpen })}
                        className="inline-flex items-center gap-1 px-2 h-6 rounded-md bg-[#161a1d] border border-[#22272b] hover:border-slate-500 text-[11px] text-slate-400 hover:text-slate-200"
                      >
                        {r.pasteOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        Paste text
                      </button>
                      <button
                        type="button"
                        disabled={r.retrying}
                        onClick={() => retryRowFetch(r)}
                        className="inline-flex items-center gap-1 px-2 h-6 rounded-md bg-[#161a1d] border border-[#22272b] hover:border-slate-500 text-[11px] text-slate-300"
                        title="Retry server fetch"
                      >
                        <RefreshCw className={`w-3 h-3 ${r.retrying ? 'animate-spin text-accent-400' : ''}`} />
                        Retry
                      </button>
                    </div>

                    {r.warning && (
                      <p className="text-[11px] text-amber-300 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span className="truncate">{r.warning}</span>
                      </p>
                    )}

                    {r.pasteOpen && (
                      <div className="flex gap-1.5 p-2 rounded-lg bg-[#161a1d] border border-[#2d343b]">
                        <textarea
                          rows={2}
                          value={r.pasteDraft || ''}
                          onChange={(e) => updateRow(r.key, { pasteDraft: e.target.value })}
                          onPaste={(e) => {
                            const txt = extractClipboardHtmlAndPlain(e.clipboardData);
                            if (txt.trim().length > 8) {
                              e.preventDefault();
                              parseDraftRow(r, txt);
                            }
                          }}
                          placeholder="In popup: Cmd/Ctrl+A then Cmd/Ctrl+C, and paste here (or drag/paste image)…"
                          className="flex-1 bg-[#101214] border border-[#2d343b] rounded-md px-2 py-1 text-[11px] text-white placeholder-slate-500 focus:outline-none focus:border-accent-500"
                        />
                        <button
                          type="button"
                          disabled={!r.pasteDraft?.trim() || r.retrying}
                          onClick={() => parseDraftRow(r, r.pasteDraft || '')}
                          className="px-2.5 rounded-md bg-accent-600 hover:bg-accent-500 text-white text-[11px] font-semibold disabled:opacity-40"
                        >
                          Extract
                        </button>
                      </div>
                    )}

                    {/* Full Inline Editable Metadata Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5">
                      <input
                        value={r.group_name}
                        onChange={(e) => updateRow(r.key, { group_name: e.target.value })}
                        placeholder="Group"
                        className={inputCls}
                        title="Group"
                      />
                      <input
                        type="date"
                        value={r.scheduled_date}
                        onChange={(e) => updateRow(r.key, { scheduled_date: e.target.value })}
                        className={inputCls}
                        title="Scheduled date"
                      />
                      <div className="space-y-1">
                        <input
                          type="number"
                          min={1}
                          value={r.est_duration_min ?? ''}
                          onChange={(e) =>
                            updateRow(r.key, { est_duration_min: e.target.value ? Number(e.target.value) : null })
                          }
                          placeholder="Min"
                          className={inputCls}
                          title="Estimated duration (minutes)"
                        />
                        <div className="flex gap-1">
                          {DUR_CHIPS.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => updateRow(r.key, { est_duration_min: m })}
                              className={`flex-1 py-0.5 rounded text-[10px] border ${
                                r.est_duration_min === m
                                  ? 'border-accent-500 bg-accent-600/20 text-accent-300'
                                  : 'border-[#22272b] text-slate-500 hover:text-slate-200'
                              }`}
                            >
                              {fmtDuration(m)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={r.est_filament_g ?? ''}
                          onChange={(e) =>
                            updateRow(r.key, { est_filament_g: e.target.value ? Number(e.target.value) : null })
                          }
                          placeholder="Grams"
                          className={inputCls}
                          title="Estimated filament (grams)"
                        />
                        <div className="flex gap-1">
                          {GRAM_CHIPS.map((g) => (
                            <button
                              key={g}
                              type="button"
                              onClick={() => updateRow(r.key, { est_filament_g: g })}
                              className={`flex-1 py-0.5 rounded text-[10px] border ${
                                r.est_filament_g === g
                                  ? 'border-accent-500 bg-accent-600/20 text-accent-300'
                                  : 'border-[#22272b] text-slate-500 hover:text-slate-200'
                              }`}
                            >
                              {g}g
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <SelectMenu
                          compact
                          title="Status"
                          value={r.status}
                          onChange={(v) => updateRow(r.key, { status: v as PlanStatus })}
                          options={[
                            { value: 'planned', label: 'Planned' },
                            { value: 'printing', label: 'Printing' },
                            { value: 'postponed', label: 'Postponed' },
                          ]}
                        />
                      </div>
                      <div>
                        <SelectMenu
                          compact
                          title="Spool"
                          value={r.spool_id ? String(r.spool_id) : ''}
                          onChange={(v) => {
                            const id = v ? Number(v) : null;
                            const sp = spools.find((s) => s.id === id);
                            updateRow(r.key, { spool_id: id, material: sp ? sp.material : r.material });
                          }}
                          options={[
                            { value: '', label: r.material || 'PLA' },
                            ...spools.map((sp) => ({
                              value: String(sp.id),
                              label: sp.name,
                              hint: `${sp.material} · ${Math.round(sp.remaining_g)}g`,
                              dot: sp.color_hex,
                            })),
                          ]}
                        />
                      </div>
                    </div>

                    {/* Material Chips + Inline Editable Notes */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="flex items-center gap-1 overflow-x-auto scrollbar-none">
                        {MATERIAL_CHIPS.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => updateRow(r.key, { material: m })}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-medium border whitespace-nowrap ${
                              r.material === m
                                ? 'bg-accent-600 border-accent-500 text-white'
                                : 'bg-[#161a1d] border-[#22272b] text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                      <input
                        value={r.notes}
                        onChange={(e) => updateRow(r.key, { notes: e.target.value })}
                        placeholder="Notes, infill, nozzle, support settings…"
                        className="flex-1 min-w-[160px] bg-[#161a1d] border border-[#22272b] rounded-lg px-2.5 py-1 text-[11px] text-slate-200 placeholder-slate-500 focus:outline-none focus:border-accent-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Candidate thumbnail chooser OR manual image URL */}
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pt-0.5">
                  {r.image_candidates.slice(0, 8).map((url) => {
                    const active = r.image_url === url;
                    return (
                      <div
                        key={url}
                        role="button"
                        tabIndex={0}
                        onClick={() => updateRow(r.key, { image_url: url })}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); updateRow(r.key, { image_url: url }); } }}
                        className={`group/thumb relative w-10 h-10 rounded-md overflow-hidden border shrink-0 bg-[#161a1d] cursor-pointer ${
                          active ? 'ring-2 ring-accent-400 border-accent-400' : 'border-[#22272b] opacity-80 hover:opacity-100'
                        }`}
                      >
                        <CachedImage
                          src={url}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const remaining = r.image_candidates.filter((u) => u !== url);
                            updateRow(r.key, {
                              image_candidates: remaining,
                              image_url: r.image_url === url ? (remaining[0] || null) : r.image_url,
                            });
                          }}
                          title="Remove photo"
                          aria-label="Remove photo"
                          className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-black/75 text-slate-200 hover:bg-rose-600 hover:text-white flex items-center justify-center [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/thumb:opacity-100"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                        {active && (
                          <span className="absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-accent-500 text-white flex items-center justify-center">
                            <Check className="w-2 h-2 stroke-[3]" />
                          </span>
                        )}
                      </div>
                    );
                  })}
                  <input
                    type="url"
                    value={r.image_url || ''}
                    onChange={(e) => updateRow(r.key, { image_url: e.target.value || null })}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData('text').trim();
                      if (isLikelyImageUrl(pasted)) {
                        e.preventDefault();
                        setClipPrompt({
                          rowKey: r.key,
                          candidate: { kind: 'image_url', imageUrl: pasted, previewText: pasted },
                        });
                      }
                    }}
                    placeholder="Paste image URL, drop photo from popup, or Ctrl/Cmd+V screenshot…"
                    className="flex-1 min-w-[140px] bg-[#161a1d] border border-[#22272b] rounded-lg px-2.5 py-1.5 text-[11px] text-slate-300 placeholder-slate-500 focus:outline-none focus:border-accent-500"
                  />
                  {r.image_url && (
                    <>
                      <button
                        type="button"
                        onClick={() => setCropTarget({ rowKey: r.key, url: r.image_url! })}
                        className="inline-flex items-center gap-1 px-2 h-7 rounded-lg bg-[#22272b] hover:bg-[#2d343b] text-[11px] font-medium text-slate-200 shrink-0"
                        title="Crop & zoom cover photo"
                      >
                        <Crop className="w-3 h-3 text-accent-400" /> Crop
                      </button>
                      <button
                        type="button"
                        onClick={() => updateRow(r.key, { image_url: null })}
                        className="p-1.5 rounded-lg bg-[#161a1d] border border-[#22272b] text-slate-400 hover:text-rose-400 shrink-0"
                        title="Remove cover photo"
                        aria-label="Remove cover photo"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>

                {/* Smart Clipboard Photo Confirmation Banner for this row */}
                {clipPrompt && clipPrompt.rowKey === r.key && (
                  <div className="p-2 rounded-lg bg-accent-950/35 border border-accent-500/45 flex items-center gap-2 flex-wrap">
                    <img
                      src={clipPrompt.candidate.imageUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-md object-cover border border-[#2d343b] bg-[#161a1d] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-white">Photo ready on clipboard — crop &amp; use?</p>
                      <p className="text-[10px] text-slate-400 truncate">{clipPrompt.candidate.previewText}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCropTarget({ rowKey: r.key, url: clipPrompt.candidate.imageUrl });
                        setClipPrompt(null);
                      }}
                      className="inline-flex items-center gap-1 px-2 h-7 rounded-md bg-accent-600 hover:bg-accent-500 text-white text-[11px] font-semibold shrink-0"
                    >
                      <Crop className="w-3 h-3" /> Crop &amp; Use
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        applyMetaToRow(r.key, {
                          image_url: clipPrompt.candidate.imageUrl,
                          images: [clipPrompt.candidate.imageUrl],
                          strategy: 'user_paste',
                          warning: null,
                        });
                        setClipPrompt(null);
                      }}
                      className="px-2 h-7 rounded-md bg-[#22272b] hover:bg-[#2d343b] text-slate-200 text-[11px] shrink-0"
                    >
                      Use as-is
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        dismissedClipRef.current.add(clipPrompt.candidate.imageUrl);
                        setClipPrompt(null);
                      }}
                      aria-label="Dismiss clipboard photo"
                      className="p-1 text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
              );
            })}
          </div>
        </div>
      )}

      <ImageCropModal
        isOpen={Boolean(cropTarget)}
        imageUrl={cropTarget?.url || null}
        onClose={() => setCropTarget(null)}
        onApply={(cropped) => {
          if (cropTarget) {
            applyMetaToRow(cropTarget.rowKey, {
              image_url: cropped,
              images: [cropped],
              strategy: 'user_paste',
              warning: null,
            });
          }
          setCropTarget(null);
        }}
        onUseOriginal={(raw) => {
          if (cropTarget) {
            applyMetaToRow(cropTarget.rowKey, {
              image_url: raw,
              images: [raw],
              strategy: 'user_paste',
              warning: null,
            });
          }
          setCropTarget(null);
        }}
      />
    </Modal>
  );
};
