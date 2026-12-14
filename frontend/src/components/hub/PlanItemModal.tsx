import React, { useEffect, useRef, useState } from 'react';
import {
  Link2, Sparkles, Trash2, ExternalLink, AlertTriangle, Image as ImageIcon, Check, ClipboardPaste, AppWindow, Upload, Crop, X, Bookmark, FileBox, ScrollText, ArrowUpRight, Plus, CheckCircle2,
} from 'lucide-react';
import { FetchedLinkMeta, FilamentSpool, PlanStatus, Printer, PrintLog, PrintPlanItem } from '../../types';
import { scoreTitleMatch, summarizePlanLogs } from '../../lib/printLinkUtils';
import { api } from '../../services/api';
import { updateCache } from '../../services/cache';
import {
  buildGrabBookmarklet,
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
import { extractSlicerFileMeta, isSlicerFile } from '../../lib/slicerMeta';
import { ImageCropModal } from '../ImageCropModal';
import { CachedImage } from '../CachedImage';
import { warmImageUrls } from '../../lib/imageCache';
import { DateField } from '../DateField';
import { SelectMenu } from '../CustomControls';
import { DualLogThumbs, VisualLogPicker } from './VisualLinkPickers';
import { btnGhost, btnPrimary, Field, inputCls, Modal, Spinner } from './ui';
import { DEFAULT_GROUP_PRESETS, ensureGroupInStore, getGroupColor } from './plannerGroups';

const STATUS_OPTIONS: { id: PlanStatus; label: string }[] = [
  { id: 'planned', label: 'Planned' },
  { id: 'printing', label: 'Printing now' },
  { id: 'printed', label: 'Printed' },
  { id: 'postponed', label: 'Postponed' },
  { id: 'skipped', label: 'Skipped' },
];

const MATERIALS = ['PLA', 'PLA+', 'PLA-CF', 'PETG', 'PETG-CF', 'ASA', 'ABS', 'TPU', 'PA-CF', 'PC'];
const DURATION_CHIPS = [30, 60, 120, 240, 480];
const GRAM_CHIPS = [25, 50, 100, 250, 500];

export function fmtDuration(min?: number | null): string {
  if (!min || min <= 0) return '–';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export const PlanItemModal: React.FC<{
  item: Partial<PrintPlanItem> | null;
  groups: string[];
  spools: FilamentSpool[];
  printers: Printer[];
  allLogs?: PrintLog[];
  onOpenLog?: (logId: number) => void;
  onDelete?: (item: PrintPlanItem) => Promise<void> | void;
  onClose: () => void;
  onSaved: () => void;
}> = ({ item, groups, spools, printers, allLogs = [], onOpenLog, onDelete, onClose, onSaved }) => {
  const [form, setForm] = useState<Partial<PrintPlanItem>>({});
  const [fetching, setFetching] = useState(false);
  const [fetchWarning, setFetchWarning] = useState<string | null>(null);
  const [fetchStrategy, setFetchStrategy] = useState<{ text: string; tone: 'ok' | 'warn' | 'muted' } | null>(null);
  const [slugTitle, setSlugTitle] = useState<string | null>(null);
  const [pasteBoxOpen, setPasteBoxOpen] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');
  const [imgDragOver, setImgDragOver] = useState(false);
  const [clipPrompt, setClipPrompt] = useState<ClipboardImageCandidate | null>(null);
  const [cropTargetUrl, setCropTargetUrl] = useState<string | null>(null);
  const [bookmarkCopied, setBookmarkCopied] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const dismissedClipRef = useRef<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (item) {
      setForm({
        group_name: 'General',
        status: 'planned',
        image_candidates: [],
        ...item,
      });
      setFetchWarning(null);
      setFetchStrategy(null);
      setSlugTitle(null);
      setPasteBoxOpen(false);
      setPasteDraft('');
      setClipPrompt(null);
      setCropTargetUrl(null);
      setError(null);
    }
  }, [item]);

  // Listen for direct 1-click Grabber bookmarklet via window.postMessage OR BroadcastChannel
  useEffect(() => {
    if (!item) return;
    const handleGrab = async (payload: any, ch?: BroadcastChannel) => {
      ch?.postMessage({ type: 'wandos:grab_ack' });
      setFetching(true);
      setFetchWarning(null);
      try {
        const parsed = await parseGrabPayload(payload);
        applyFetchedMeta(parsed, payload.url);
        setFetchStrategy(formatStrategyLabel('browser_grab', false));
        setPasteBoxOpen(false);
      } finally {
        setFetching(false);
      }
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
  }, [item]); // eslint-disable-line react-hooks/exhaustive-deps

  // Proactively check clipboard when user returns from Popup or focuses modal
  useEffect(() => {
    if (!item) return;
    const checkClip = async () => {
      const c = await probeClipboardForImage();
      if (!c) return;
      if (dismissedClipRef.current.has(c.imageUrl)) return;
      if (c.imageUrl === form.image_url) return;
      setClipPrompt(c);
    };
    window.addEventListener('focus', checkClip);
    return () => window.removeEventListener('focus', checkClip);
  }, [item, form.image_url]);

  if (!item) return null;

  const set = <K extends keyof PrintPlanItem>(key: K, value: PrintPlanItem[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const applyFetchedMeta = (meta: Partial<FetchedLinkMeta>, urlFallback?: string) => {
    setForm((prev) => {
      const mergedImages = Array.from(
        new Set([...(meta.images || []), ...(meta.image_url ? [meta.image_url] : []), ...(prev.image_candidates || [])])
      ).slice(0, 16);
      warmImageUrls(mergedImages);
      const canReplaceTitle = !prev.title?.trim() || (slugTitle !== null && prev.title === slugTitle);
      return {
        ...prev,
        source_url: meta.source_url || prev.source_url || urlFallback,
        title: canReplaceTitle ? (meta.title || prev.title) : prev.title,
        image_url: meta.image_url || prev.image_url || mergedImages[0] || null,
        image_candidates: mergedImages,
        est_duration_min: prev.est_duration_min ?? meta.est_duration_min ?? undefined,
        est_filament_g: prev.est_filament_g ?? meta.est_filament_g ?? undefined,
        material: prev.material || meta.material || undefined,
        notes: prev.notes?.trim()
          ? prev.notes
          : meta.description
          ? meta.description.slice(0, 260)
          : prev.notes,
      };
    });
  };

  const fetchLink = async (rawUrl?: string) => {
    const url = (rawUrl ?? form.source_url ?? '').trim();
    if (!url || !/^https?:\/\//i.test(url)) return;
    setFetching(true);
    setFetchWarning(null);
    setError(null);
    try {
      const meta = await api.hub.fetchPlanUrl(url);
      if (meta.blocked || meta.strategy === 'url_slug') {
        setSlugTitle(meta.title || null);
      }
      applyFetchedMeta(meta, url);
      setFetchStrategy(formatStrategyLabel(meta.strategy, meta.blocked));
      if (meta.warning) setFetchWarning(meta.warning);
      if (meta.blocked) setPasteBoxOpen(true);
    } catch (e: any) {
      setFetchWarning(e.message || 'Could not fetch link metadata');
    } finally {
      setFetching(false);
    }
  };

  const handleSmartPaste = async () => {
    const url = (form.source_url || '').trim();
    setFetching(true);
    setFetchWarning(null);
    try {
      const res = await smartPasteFromClipboard(url);
      if (res.error) {
        setFetchWarning(res.error);
        setPasteBoxOpen(true);
        return;
      }
      if (res.imageUrl) {
        setClipPrompt({
          kind: res.imageUrl.startsWith('data:') ? 'image_blob' : 'image_url',
          imageUrl: res.imageUrl,
          previewText: res.imageUrl.startsWith('data:') ? 'Image from clipboard' : res.imageUrl,
        });
        return;
      }
      if (res.meta) {
        applyFetchedMeta(res.meta, url);
        setFetchStrategy(formatStrategyLabel(res.meta.strategy || 'user_paste', res.meta.blocked));
        if (res.meta.warning) setFetchWarning(res.meta.warning);
      }
    } finally {
      setFetching(false);
    }
  };

  const handleParseDraft = async (textOverride?: string) => {
    const txt = (textOverride ?? pasteDraft).trim();
    if (!txt) return;
    const url = (form.source_url || '').trim();
    setFetching(true);
    setFetchWarning(null);
    try {
      const parsed = await parseSmartContent(url, txt);
      applyFetchedMeta(parsed, url);
      setFetchStrategy(formatStrategyLabel(parsed.strategy || 'user_paste', parsed.blocked));
      setPasteDraft('');
      setPasteBoxOpen(false);
    } catch (e: any) {
      setFetchWarning(e.message || 'Could not parse content');
    } finally {
      setFetching(false);
    }
  };

  const handleSlicerOrImageFile = async (file: File) => {
    if (isSlicerFile(file)) {
      setFetching(true);
      setFetchWarning(null);
      try {
        const meta = await extractSlicerFileMeta(file);
        if (meta) {
          setForm((prev) => ({
            ...prev,
            title: !prev.title?.trim() || (slugTitle && prev.title === slugTitle) ? (meta.title || prev.title) : prev.title,
            image_url: meta.image_url || prev.image_url,
            image_candidates: meta.image_url
              ? Array.from(new Set([meta.image_url, ...(prev.image_candidates || [])])).slice(0, 16)
              : prev.image_candidates,
            est_duration_min: meta.est_duration_min ?? prev.est_duration_min,
            est_filament_g: meta.est_filament_g ?? prev.est_filament_g,
            material: meta.material || prev.material,
            color_hex: meta.color_hex || prev.color_hex,
            notes: !prev.notes?.trim() && meta.notes ? meta.notes : prev.notes,
          }));
          setFetchStrategy(formatStrategyLabel('slicer_file', false));
        }
      } finally {
        setFetching(false);
      }
      return;
    }
    const dataUrl = await compressImageBlobToDataUrl(file, 900);
    setCropTargetUrl(dataUrl);
  };

  const removeCandidateImage = (targetUrl: string) => {
    setForm((prev) => {
      const remaining = (prev.image_candidates || []).filter((u) => u !== targetUrl);
      const nextPrimary = prev.image_url === targetUrl ? (remaining[0] || null) : prev.image_url;
      return {
        ...prev,
        image_candidates: remaining,
        image_url: nextPrimary,
      };
    });
  };

  const clearAllImages = () => {
    setForm((prev) => ({ ...prev, image_url: null, image_candidates: [] }));
  };

  const handleImageDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setImgDragOver(false);
    const asset = await extractDroppedAsset(e.dataTransfer);
    if (!asset) return;
    if (asset.slicerFile) {
      await handleSlicerOrImageFile(asset.slicerFile);
      return;
    }
    if (asset.imageUrl) {
      setClipPrompt({
        kind: asset.imageUrl.startsWith('data:') ? 'image_blob' : 'image_url',
        imageUrl: asset.imageUrl,
        previewText: asset.imageUrl.startsWith('data:') ? 'Dropped image' : asset.imageUrl,
      });
    } else if (asset.textContent) {
      await handleParseDraft(asset.textContent);
    }
  };

  const handleImageFileOrPaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (!blob) continue;
        e.preventDefault();
        const dataUrl = await compressImageBlobToDataUrl(blob, 900);
        setClipPrompt({
          kind: 'image_blob',
          imageUrl: dataUrl,
          previewText: 'Pasted screenshot / photo',
        });
        return;
      }
    }
  };

  const handleSpoolChange = (spoolIdStr: string) => {
    const id = spoolIdStr ? Number(spoolIdStr) : null;
    const sp = spools.find((s) => s.id === id);
    setForm((prev) => ({
      ...prev,
      spool_id: id,
      material: sp ? sp.material : prev.material,
      color_hex: sp ? sp.color_hex : prev.color_hex,
    }));
  };

  const save = async () => {
    if (!form.title?.trim()) {
      setError('Title is required');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const cleanGroup = (form.group_name || 'General').trim() || 'General';
      ensureGroupInStore(cleanGroup);
      const saved = await api.hub.savePlanItem({
        ...form,
        title: form.title.trim(),
        group_name: cleanGroup,
        scheduled_date: form.scheduled_date || null,
        scheduled_time: form.scheduled_time || null,
        postponed_to: form.status === 'postponed' ? form.postponed_to || null : null,
      });
      updateCache<PrintPlanItem[]>('hub:plan', (list) => {
        const cur = list ?? [];
        const exists = cur.some((x) => x.id === saved.id);
        return exists ? cur.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...cur];
      });
      onClose();
      onSaved();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!form.id) return;
    if (onDelete) {
      const target = { ...(item as PrintPlanItem), ...(form as PrintPlanItem), id: form.id };
      onClose();
      await onDelete(target);
      return;
    }
    const deletedId = form.id;
    setDeleting(true);
    updateCache<PrintPlanItem[]>('hub:plan', (list) => (list ?? []).filter((x) => x.id !== deletedId));
    try {
      await api.hub.deletePlanItem(deletedId);
      onClose();
      onSaved();
    } catch (e: any) {
      setError(e.message);
      onSaved();
    } finally {
      setDeleting(false);
    }
  };

  const suggestedGroups = Array.from(
    new Set(['General', ...groups, ...DEFAULT_GROUP_PRESETS])
  );
  const candidates = form.image_candidates || [];
  const selectedSpool = spools.find((s) => s.id === form.spool_id);

  return (
    <Modal
      wide
      title={form.id ? 'Edit planned print' : 'Plan a print'}
      onClose={onClose}
      footer={
        <>
          {form.id && (
            <button
              type="button"
              onClick={remove}
              disabled={deleting}
              className="inline-flex items-center gap-1.5 text-xs text-rose-400 hover:bg-rose-950/40 px-3 h-10 sm:h-8 rounded-lg"
            >
              {deleting ? <Spinner /> : <Trash2 className="w-3.5 h-3.5" />} Delete
            </button>
          )}
          <div className="flex-1" />
          <button type="button" onClick={onClose} className={btnGhost}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={saving} className={btnPrimary}>
            {saving ? (
              <>
                <Spinner /> Saving…
              </>
            ) : form.id ? (
              'Save changes'
            ) : (
              'Add to planner'
            )}
          </button>
        </>
      }
    >
      {error && (
        <p role="alert" className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      {/* Smart Link Fetcher + Popup / Smart Paste Assistant */}
      <div
        className="p-3 rounded-xl bg-[#101214] border border-[#22272b] space-y-2.5"
        onPaste={handleImageFileOrPaste}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5 text-accent-400" /> Model link (MakerWorld, Printables, Thangs…)
          </span>
          <div className="flex items-center gap-1.5">
            {fetchStrategy && (
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                  fetchStrategy.tone === 'ok'
                    ? 'text-emerald-300 border-emerald-500/35 bg-emerald-950/40'
                    : fetchStrategy.tone === 'warn'
                    ? 'text-amber-300 border-amber-500/35 bg-amber-950/40'
                    : 'text-slate-400 border-[#2d343b] bg-[#161a1d]'
                }`}
              >
                {fetchStrategy.text}
              </span>
            )}
            {form.source_url && (
              <button
                type="button"
                onClick={() => openModelPopup(form.source_url!)}
                className="text-[11px] font-medium text-accent-400 hover:underline inline-flex items-center gap-1"
              >
                Open popup <ExternalLink className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <input
            type="url"
            value={form.source_url || ''}
            onChange={(e) => set('source_url', e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text').trim();
              if (/^https?:\/\//i.test(pasted) && !form.title?.trim()) {
                setTimeout(() => fetchLink(pasted), 50);
              }
            }}
            placeholder="https://makerworld.com/en/models/... or https://www.printables.com/..."
            className={`${inputCls} flex-1`}
          />
          <button
            type="button"
            onClick={() => fetchLink()}
            disabled={fetching || !form.source_url?.trim()}
            className={btnPrimary}
          >
            {fetching ? <Spinner /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{fetching ? 'Fetching…' : 'Fetch'}</span>
          </button>
        </div>

        {/* Always-available Popup + Smart Paste Assistant */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {form.source_url && /^https?:\/\//i.test(form.source_url) && (
            <button
              type="button"
              onClick={() => {
                openModelPopup(form.source_url!);
                setPasteBoxOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-lg bg-[#161a1d] border border-[#2d343b] hover:border-accent-500/60 text-[11px] font-medium text-slate-200"
            >
              <AppWindow className="w-3 h-3 text-accent-400" />
              Open in Popup
            </button>
          )}
          <button
            type="button"
            onClick={handleSmartPaste}
            disabled={fetching}
            className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-lg bg-[#161a1d] border border-[#2d343b] hover:border-accent-500/60 text-[11px] font-medium text-slate-200"
            title="Copy page text (Cmd+A Cmd+C) or a screenshot from the popup, then tap here"
          >
            <ClipboardPaste className="w-3 h-3 text-emerald-400" />
            Smart Paste (Text / Photo)
          </button>
          <button
            type="button"
            onClick={() => setPasteBoxOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-[#161a1d] border border-[#22272b] hover:border-slate-500 text-[11px] text-slate-400 hover:text-slate-200"
          >
            {pasteBoxOpen ? 'Hide paste box' : 'Paste page text / HTML'}
          </button>
        </div>

        {pasteBoxOpen && (
          <div className="p-2.5 rounded-lg bg-[#161a1d] border border-[#2d343b] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-400">
                In popup: <kbd className="px-1 py-0.5 rounded bg-[#101214] border border-[#2d343b] text-slate-200">⌘A</kbd>{' '}
                <kbd className="px-1 py-0.5 rounded bg-[#101214] border border-[#2d343b] text-slate-200">⌘C</kbd> then paste here — OR click your Bookmarklet:
              </p>
              <div className="flex items-center gap-1.5">
                <a
                  href={buildGrabBookmarklet(typeof window !== 'undefined' ? window.location.origin : '')}
                  onClick={(e) => e.preventDefault()}
                  title="Drag this button onto Chrome/Safari bookmarks bar once, then click it on any Thangs/MakerWorld page!"
                  className="inline-flex items-center gap-1 px-2 h-6 rounded-md bg-accent-600/20 border border-accent-500/40 text-[10px] font-semibold text-accent-300 cursor-grab active:cursor-grabbing"
                >
                  <Bookmark className="w-3 h-3" /> Grab to WANDOS
                </a>
                <button
                  type="button"
                  onClick={() => {
                    const code = buildGrabBookmarklet(window.location.origin);
                    navigator.clipboard?.writeText(code).catch(() => {});
                    setBookmarkCopied(true);
                    setTimeout(() => setBookmarkCopied(false), 2000);
                  }}
                  className="px-2 h-6 rounded-md bg-[#101214] border border-[#2d343b] text-[10px] text-slate-300 hover:text-white"
                >
                  {bookmarkCopied ? 'Copied!' : 'Copy script'}
                </button>
              </div>
            </div>
            <div className="flex gap-2">
              <textarea
                rows={2}
                value={pasteDraft}
                onChange={(e) => setPasteDraft(e.target.value)}
                onPaste={(e) => {
                  const combined = extractClipboardHtmlAndPlain(e.clipboardData);
                  if (combined.trim().length > 8) {
                    e.preventDefault();
                    handleParseDraft(combined);
                  }
                }}
                placeholder="Paste copied page text, HTML, or image URL here…"
                className="flex-1 bg-[#101214] border border-[#2d343b] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-500"
              />
              <button
                type="button"
                disabled={!pasteDraft.trim() || fetching}
                onClick={() => handleParseDraft()}
                className={btnPrimary}
              >
                Extract
              </button>
            </div>
          </div>
        )}

        {fetchWarning && (
          <p className="text-xs text-amber-300 flex items-start gap-1.5 bg-amber-950/30 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{fetchWarning}</span>
          </p>
        )}
      </div>

      {/* Image Candidate Picker + Drag/Drop Preview */}
      <div
        className={`space-y-2 rounded-xl transition-colors ${
          imgDragOver ? 'ring-2 ring-accent-500 bg-accent-950/20 p-2' : ''
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setImgDragOver(true);
        }}
        onDragLeave={() => setImgDragOver(false)}
        onDrop={handleImageDrop}
        onPaste={handleImageFileOrPaste}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
            <ImageIcon className="w-3.5 h-3.5" /> Cover image
            <span className="text-[10px] font-normal text-slate-500">(drop photo, .3mf / .gcode, or paste)</span>
          </span>
          {(candidates.length > 0 || form.image_url) && (
            <div className="flex items-center gap-2">
              {candidates.length > 0 && (
                <span className="text-[11px] text-slate-500">{candidates.length} found</span>
              )}
              <button
                type="button"
                onClick={clearAllImages}
                className="text-[11px] text-rose-400 hover:text-rose-300"
              >
                Clear photos
              </button>
            </div>
          )}
        </div>

        {candidates.length > 0 && (
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-40 overflow-y-auto p-1">
            {candidates.map((url) => {
              const active = form.image_url === url;
              return (
                <div
                  key={url}
                  onClick={() => set('image_url', url)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set('image_url', url); } }}
                  className={`group/thumb relative aspect-square rounded-lg overflow-hidden border transition-all bg-[#101214] cursor-pointer ${
                    active ? 'ring-2 ring-accent-400 border-accent-400' : 'border-[#22272b] hover:border-slate-500 opacity-85 hover:opacity-100'
                  }`}
                >
                  <CachedImage
                    src={url}
                    alt=""
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.currentTarget.parentElement as HTMLElement).style.display = 'none';
                    }}
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeCandidateImage(url);
                    }}
                    title="Remove this photo"
                    aria-label="Remove photo"
                    className="absolute top-1 left-1 w-5 h-5 rounded-full bg-black/75 text-slate-200 hover:bg-rose-600 hover:text-white flex items-center justify-center shadow transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/thumb:opacity-100"
                  >
                    <X className="w-3 h-3" />
                  </button>
                  {active && (
                    <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-accent-500 text-white flex items-center justify-center shadow">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Smart Clipboard Photo Confirmation Banner */}
        {clipPrompt && (
          <div className="p-2.5 rounded-xl bg-accent-950/35 border border-accent-500/45 flex items-center gap-2.5">
            <img
              src={clipPrompt.imageUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-lg object-cover border border-[#2d343b] bg-[#161a1d] shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white">Photo detected on clipboard — use for cover?</p>
              <p className="text-[11px] text-slate-400 truncate">{clipPrompt.previewText}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCropTargetUrl(clipPrompt.imageUrl);
                setClipPrompt(null);
              }}
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-accent-600 hover:bg-accent-500 text-white text-xs font-semibold shrink-0"
            >
              <Crop className="w-3.5 h-3.5" /> Crop &amp; Use
            </button>
            <button
              type="button"
              onClick={() => {
                applyFetchedMeta({ image_url: clipPrompt.imageUrl, images: [clipPrompt.imageUrl] });
                setFetchStrategy({ text: 'Image applied from clipboard', tone: 'ok' });
                setClipPrompt(null);
              }}
              className="px-2.5 h-8 rounded-lg bg-[#22272b] hover:bg-[#2d343b] text-slate-200 text-xs font-medium shrink-0"
            >
              Use as-is
            </button>
            <button
              type="button"
              onClick={() => {
                dismissedClipRef.current.add(clipPrompt.imageUrl);
                setClipPrompt(null);
              }}
              aria-label="Dismiss clipboard photo"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-2">
          <label
            title="Drop photo here or click to upload image"
            className="w-11 h-11 rounded-lg overflow-hidden border border-dashed border-[#2d343b] hover:border-accent-500 bg-[#101214] shrink-0 flex items-center justify-center cursor-pointer"
          >
            {form.image_url ? (
              <CachedImage
                src={form.image_url}
                alt="Preview"
                className="w-full h-full object-cover"
              />
            ) : (
              <Upload className="w-4 h-4 text-slate-500" />
            )}
            <input
              type="file"
              accept="image/*,.3mf,.gcode,.gco"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) await handleSlicerOrImageFile(f);
                e.target.value = '';
              }}
            />
          </label>
          <input
            type="url"
            value={form.image_url || ''}
            onChange={(e) => set('image_url', e.target.value || null)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text').trim();
              if (isLikelyImageUrl(pasted)) {
                e.preventDefault();
                setClipPrompt({ kind: 'image_url', imageUrl: pasted, previewText: pasted });
              }
            }}
            placeholder="Paste image URL, drop photo / .3mf file…"
            className={`${inputCls} flex-1`}
          />
          {form.image_url && (
            <>
              <button
                type="button"
                onClick={() => setCropTargetUrl(form.image_url!)}
                className="inline-flex items-center gap-1 px-2.5 h-10 sm:h-8 rounded-lg bg-[#22272b] hover:bg-[#2d343b] text-xs font-medium text-slate-200 shrink-0"
                title="Crop & zoom cover photo"
              >
                <Crop className="w-3.5 h-3.5 text-accent-400" /> Crop
              </button>
              <button
                type="button"
                onClick={() => set('image_url', null)}
                className="inline-flex items-center justify-center w-10 sm:w-8 h-10 sm:h-8 rounded-lg bg-[#161a1d] border border-[#2d343b] text-slate-400 hover:text-rose-400 hover:border-rose-500/40 shrink-0"
                title="Remove selected cover photo"
                aria-label="Remove cover photo"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          )}
          <label
            title="Import exact grams, time & cover from .3mf / .gcode file"
            className="inline-flex items-center gap-1 px-2.5 h-10 sm:h-8 rounded-lg bg-[#161a1d] border border-[#2d343b] hover:border-accent-500/60 text-xs font-medium text-slate-200 cursor-pointer shrink-0"
          >
            <FileBox className="w-3.5 h-3.5 text-accent-400" />
            <span className="hidden sm:inline">.3mf</span>
            <input
              type="file"
              accept=".3mf,.gcode,.gco"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) await handleSlicerOrImageFile(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {/* Title & Group */}
      <div className="space-y-3">
        <Field label="Print title">
          <input
            value={form.title || ''}
            onChange={(e) => set('title', e.target.value)}
            placeholder="e.g. Gridfinity Screw Tray 3x2"
            className={inputCls}
            autoFocus={!form.source_url}
          />
        </Field>
        <Field label="Group / Category" hint="Pick an existing group or type any custom group name">
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {suggestedGroups.map((g) => {
                const active = (form.group_name || 'General') === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => set('group_name', g)}
                    className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-lg text-xs border transition-colors ${
                      active
                        ? 'bg-accent-600 border-accent-500 text-white keep-white'
                        : 'bg-[#101214] border-[#22272b] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: active ? '#ffffff' : getGroupColor(g) }}
                    />
                    <span>{g}</span>
                  </button>
                );
              })}
            </div>
            <input
              value={form.group_name || ''}
              onChange={(e) => set('group_name', e.target.value)}
              placeholder="Or type a custom group name (e.g. Client Batch, Cosplay)…"
              className={inputCls}
            />
          </div>
        </Field>
      </div>

      {/* Schedule & Status */}
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Scheduled date" hint="Leave empty for Unscheduled queue">
          <DateField
            value={form.scheduled_date || ''}
            onChange={(v) => set('scheduled_date', v || null)}
          />
        </Field>
        <Field label="Time (optional)">
          <input
            type="time"
            value={form.scheduled_time || ''}
            onChange={(e) => set('scheduled_time', e.target.value || null)}
            className={inputCls}
          />
        </Field>
        <Field label="Status">
          <SelectMenu
            title="Print status"
            value={form.status || 'planned'}
            onChange={(v) => set('status', v as PlanStatus)}
            options={STATUS_OPTIONS.map((o) => ({ value: o.id, label: o.label }))}
          />
        </Field>
      </div>

      {form.status === 'postponed' && (
        <Field label="Postponed until" hint="Automatically moves this print onto the new date when saved">
          <DateField
            value={form.postponed_to || ''}
            onChange={(v) => set('postponed_to', v || null)}
          />
        </Field>
      )}

      {/* Estimates: Duration & Filament */}
      <div className="grid sm:grid-cols-2 gap-3">
        <Field
          label={`Est. print time (${fmtDuration(form.est_duration_min)})`}
          hint="Minutes — quick presets below"
        >
          <input
            type="number"
            min={1}
            value={form.est_duration_min ?? ''}
            onChange={(e) => set('est_duration_min', e.target.value ? Number(e.target.value) : null)}
            placeholder="e.g. 135"
            className={inputCls}
          />
          <div className="flex flex-wrap gap-1 mt-1.5">
            {DURATION_CHIPS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => set('est_duration_min', m)}
                className={`px-2 py-0.5 rounded text-[11px] border ${
                  form.est_duration_min === m
                    ? 'border-accent-500/60 bg-accent-950/40 text-accent-200'
                    : 'border-[#22272b] bg-[#101214] text-slate-400 hover:text-slate-200'
                }`}
              >
                {fmtDuration(m)}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Est. filament (g)" hint="Auto-deducted from linked spool when marked Printed">
          <input
            type="number"
            min={0}
            step={0.5}
            value={form.est_filament_g ?? ''}
            onChange={(e) => set('est_filament_g', e.target.value ? Number(e.target.value) : null)}
            placeholder="e.g. 85"
            className={inputCls}
          />
          <div className="flex flex-wrap gap-1 mt-1.5">
            {GRAM_CHIPS.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => set('est_filament_g', g)}
                className={`px-2 py-0.5 rounded text-[11px] border ${
                  form.est_filament_g === g
                    ? 'border-accent-500/60 bg-accent-950/40 text-accent-200'
                    : 'border-[#22272b] bg-[#101214] text-slate-400 hover:text-slate-200'
                }`}
              >
                {g}g
              </button>
            ))}
          </div>
        </Field>
      </div>

      {/* Filament Spool, Material & Printer */}
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Filament spool">
          <SelectMenu
            title="Filament spool"
            value={form.spool_id ? String(form.spool_id) : ''}
            onChange={handleSpoolChange}
            options={[
              { value: '', label: 'Any / unassigned' },
              ...spools.map((sp) => ({
                value: String(sp.id),
                label: `${sp.ams_unit != null && sp.ams_slot != null ? `[AMS ${sp.ams_unit + 1}.${sp.ams_slot + 1}] ` : ''}${sp.name}`,
                hint: `${sp.material} · ${Math.round(sp.remaining_g)}g left`,
                dot: sp.color_hex,
              })),
            ]}
          />
          {selectedSpool && form.est_filament_g && selectedSpool.remaining_g < form.est_filament_g && (
            <span className="block text-[11px] text-amber-300 mt-1">
              Warning: spool only has {Math.round(selectedSpool.remaining_g)}g left!
            </span>
          )}
        </Field>

        <Field label="Material">
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={form.color_hex || '#38bdf8'}
              onChange={(e) => set('color_hex', e.target.value)}
              className="w-9 h-10 sm:h-8 rounded-lg bg-[#101214] border border-[#2d343b] cursor-pointer p-0.5 shrink-0"
              title="Filament color"
            />
            <input
              list="plan-materials-datalist"
              value={form.material || ''}
              onChange={(e) => set('material', e.target.value || null)}
              placeholder="PLA"
              className={`${inputCls} flex-1`}
            />
            <datalist id="plan-materials-datalist">
              {MATERIALS.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
        </Field>

        <Field label="Printer">
          <SelectMenu
            title="Printer"
            value={form.printer_id ? String(form.printer_id) : ''}
            onChange={(v) => set('printer_id', v ? Number(v) : null)}
            options={[
              { value: '', label: 'Any printer' },
              ...printers.map((p) => ({ value: String(p.id), label: `${p.name} (${p.model})` })),
            ]}
          />
        </Field>
      </div>

      {/* Notes */}
      <Field label="Notes (infill, supports, plate, who requested it…)">
        <textarea
          rows={3}
          value={form.notes || ''}
          onChange={(e) => set('notes', e.target.value)}
          placeholder="0.2mm layer, tree supports, Textured PEI plate…"
          className={inputCls}
        />
      </Field>

      {/* Print History & Linked Logs (for saved plan items) */}
      {form.id && (() => {
        const linkedLogs = allLogs.filter((l) => l.plan_item_id === form.id);
        const ps = summarizePlanLogs(linkedLogs);
        // Show unlinked logs first, plus logs from other items at bottom in case a plate needs relinking
        const candidateLogs = allLogs
          .filter((l) => l.plan_item_id !== form.id)
          .sort((a, b) => {
            if (Boolean(a.plan_item_id) !== Boolean(b.plan_item_id)) return a.plan_item_id ? 1 : -1;
            return scoreTitleMatch(b.title, form.title) - scoreTitleMatch(a.title, form.title);
          });

        const attachLogs = async (logIds: number[]) => {
          const cleanIds = Array.from(new Set(logIds.filter(Boolean)));
          if (!cleanIds.length || !form.id || linkBusy) return;
          setLinkBusy(true);
          try {
            const updatedRows = await api.hub.bulkLinkLogs(cleanIds, form.id);
            const byId = new Map(updatedRows.map((x) => [x.id, x]));
            updateCache<PrintLog[]>('hub:logs', (cur) => (cur ?? []).map((x) => byId.get(x.id) || x));
            if (
              updatedRows.some((u) => u.outcome === 'success') &&
              (form.status === 'planned' || form.status === 'postponed')
            ) {
              set('status', 'printed');
            }
            await onSaved();
          } finally {
            setLinkBusy(false);
          }
        };

        const detachLog = async (logId: number) => {
          if (linkBusy) return;
          setLinkBusy(true);
          try {
            const updated = await api.hub.saveLog({ id: logId, plan_item_id: null });
            updateCache<PrintLog[]>('hub:logs', (cur) => (cur ?? []).map((x) => (x.id === updated.id ? updated : x)));
            await onSaved();
          } finally {
            setLinkBusy(false);
          }
        };

        const logRunNow = async () => {
          if (linkBusy || !form.title?.trim()) return;
          setLinkBusy(true);
          try {
            const created = await api.hub.saveLog({
              title: form.title.trim(),
              outcome: 'success',
              printed_on: new Date().toISOString().slice(0, 10),
              plan_item_id: form.id,
              printer_id: form.printer_id || undefined,
              material: form.material || undefined,
              duration_min: form.est_duration_min || undefined,
              filament_g: form.est_filament_g || undefined,
            });
            updateCache<PrintLog[]>('hub:logs', (cur) => [created, ...(cur ?? [])]);
            set('status', 'printed');
            await onSaved();
          } finally {
            setLinkBusy(false);
          }
        };

        return (
          <div className="p-3 rounded-xl bg-[#101214] border border-[#22272b] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <ScrollText className="w-3.5 h-3.5 text-accent-400" />
                  Print History ({ps.total})
                </p>
                <p className="text-[11px] text-slate-400 tabular-nums">
                  {ps.total === 0
                    ? 'Not printed or linked to any print log yet'
                    : `${ps.succeeded} succeeded · ${ps.failed} failed${ps.totalActualMin ? ` · ${fmtDuration(ps.totalActualMin)} total` : ''}${ps.totalActualG ? ` · ${ps.totalActualG}g used` : ''}`}
                </p>
              </div>
              <button
                type="button"
                disabled={linkBusy}
                onClick={logRunNow}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shrink-0 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Log print run
              </button>
            </div>

            {linkedLogs.length > 0 && (
              <div className="space-y-1.5">
                {linkedLogs.map((lg) => (
                  <div
                    key={lg.id}
                    className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg bg-[#161a1d] border border-[#22272b] text-xs"
                  >
                    <DualLogThumbs log={lg} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-white truncate">{lg.title}</p>
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        {lg.outcome} · {lg.printed_on || lg.created_at.slice(0, 10)}
                        {lg.duration_min ? ` · ${fmtDuration(lg.duration_min)}` : ''}
                        {lg.filament_g ? ` · ${lg.filament_g}g` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {onOpenLog && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenLog(lg.id);
                          }}
                          className="inline-flex items-center gap-1 px-2 h-7 rounded-md bg-[#101214] border border-[#2d343b] text-[11px] text-slate-200 hover:text-white"
                          title="Open print log here (closes this popup)"
                        >
                          Open <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                      <a
                        href={`/prints?tab=logs&logId=${lg.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-[#101214] border border-[#2d343b] text-slate-300 hover:text-accent-300 hover:border-accent-500/50"
                        title="Open print log in new tab"
                        aria-label="Open print log in new tab"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        disabled={linkBusy}
                        onClick={() => detachLog(lg.id)}
                        title="Unlink this print log"
                        className="p-1.5 rounded-md text-slate-500 hover:text-rose-400"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {candidateLogs.length > 0 && (
              <div className="pt-1">
                <VisualLogPicker
                  logs={candidateLogs}
                  referenceTitle={form.title}
                  disabled={linkBusy}
                  onSelect={(lid) => attachLogs([lid])}
                  onSelectMany={(ids) => attachLogs(ids)}
                  placeholder="Connect print logs (select 1 or multiple plates)…"
                />
              </div>
            )}
          </div>
        );
      })()}

      <ImageCropModal
        isOpen={Boolean(cropTargetUrl)}
        imageUrl={cropTargetUrl}
        onClose={() => setCropTargetUrl(null)}
        onApply={(cropped) => {
          applyFetchedMeta({ image_url: cropped, images: [cropped] });
          setFetchStrategy({ text: 'Cropped cover applied', tone: 'ok' });
          setCropTargetUrl(null);
        }}
        onUseOriginal={(raw) => {
          applyFetchedMeta({ image_url: raw, images: [raw] });
          setCropTargetUrl(null);
        }}
      />
    </Modal>
  );
};
