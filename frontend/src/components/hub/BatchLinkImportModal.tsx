import React, { useEffect, useMemo, useState } from 'react';
import {
  Sparkles, Link2, Trash2, AlertTriangle, Check, CalendarPlus, Upload, Layers,
} from 'lucide-react';
import { FetchedLinkMeta, FilamentSpool, PrintPlanItem } from '../../types';
import { api } from '../../services/api';
import { DateField } from '../DateField';
import { SelectMenu } from '../CustomControls';
import { btnGhost, btnPrimary, inputCls, Modal, Spinner } from './ui';
import { fmtDuration } from './PlanItemModal';

interface DraftRow {
  key: string;
  source_url: string;
  title: string;
  group_name: string;
  image_url: string | null;
  image_candidates: string[];
  scheduled_date: string;
  est_duration_min: number | null;
  est_filament_g: number | null;
  material: string;
  spool_id: number | null;
  notes: string;
  warning: string | null;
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

  useEffect(() => {
    if (isOpen) {
      setRawText(initialText);
      setStartDate(defaultDate);
      setError(null);
      if (initialText.trim()) {
        // Auto-fetch if opened by dropping links onto the planner
        runFetch(initialText);
      } else {
        setRows([]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialText]);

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
        group_name: defaultGroup || 'General',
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
        notes: m.description ? m.description.slice(0, 180) : '',
        warning: m.warning,
      }));
      setRows(next);
    } catch (e: any) {
      setError(e.message || 'Failed to fetch links');
    } finally {
      setFetching(false);
    }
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
      const payload: Partial<PrintPlanItem>[] = rows.map((r, idx) => ({
        title: r.title.trim() || 'Untitled print',
        group_name: r.group_name.trim() || 'General',
        source_url: r.source_url,
        image_url: r.image_url,
        image_candidates: r.image_candidates,
        scheduled_date: r.scheduled_date || null,
        order_index: idx,
        status: 'planned',
        est_duration_min: r.est_duration_min,
        est_filament_g: r.est_filament_g,
        material: r.material || null,
        spool_id: r.spool_id,
        notes: r.notes || null,
      }));
      await api.hub.batchCreatePlan(payload);
      onImported();
      onClose();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const totalMin = rows.reduce((s, r) => s + (r.est_duration_min || 0), 0);
  const totalG = rows.reduce((s, r) => s + (r.est_filament_g || 0), 0);
  const needsHelp = rows.filter((r) => r.warning || !r.image_url || !r.est_duration_min).length;
  const suggestedGroups = Array.from(new Set(['General', 'Orders', 'Prototypes', 'Office', ...groups]));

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
                list="batch-groups-datalist"
                value={defaultGroup}
                onChange={(e) => setDefaultGroup(e.target.value)}
                className={inputCls}
              />
              <datalist id="batch-groups-datalist">
                {suggestedGroups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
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
            <input
              list="batch-groups-datalist"
              value={defaultGroup}
              onChange={(e) => applyGroupAll(e.target.value)}
              placeholder="Set group for all…"
              className="w-32 bg-[#161a1d] border border-[#2d343b] rounded-lg px-2 py-1 text-xs text-white"
            />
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
          <div className="space-y-2.5">
            {rows.map((r) => (
              <div
                key={r.key}
                className={`p-3 rounded-xl bg-[#101214] border space-y-2.5 ${
                  r.warning ? 'border-amber-500/40' : 'border-[#22272b]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="w-16 h-16 rounded-lg overflow-hidden border border-[#2d343b] bg-[#161a1d] shrink-0 flex items-center justify-center">
                    {r.image_url ? (
                      <img
                        src={r.image_url}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Link2 className="w-5 h-5 text-slate-600" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-center gap-2">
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

                    {r.warning && (
                      <p className="text-[11px] text-amber-300 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span className="truncate">{r.warning}</span>
                      </p>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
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
                      <input
                        type="number"
                        min={1}
                        value={r.est_duration_min ?? ''}
                        onChange={(e) =>
                          updateRow(r.key, { est_duration_min: e.target.value ? Number(e.target.value) : null })
                        }
                        placeholder="Min (e.g. 90)"
                        className={inputCls}
                        title="Estimated duration (minutes)"
                      />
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
                      <div className="col-span-2 sm:col-span-1">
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
                  </div>
                </div>

                {/* Candidate thumbnail chooser OR manual image URL */}
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pt-0.5">
                  {r.image_candidates.slice(0, 8).map((url) => {
                    const active = r.image_url === url;
                    return (
                      <button
                        key={url}
                        type="button"
                        onClick={() => updateRow(r.key, { image_url: url })}
                        className={`relative w-10 h-10 rounded-md overflow-hidden border shrink-0 bg-[#161a1d] ${
                          active ? 'ring-2 ring-accent-400 border-accent-400' : 'border-[#22272b] opacity-70 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={url}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        {active && (
                          <span className="absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-accent-500 text-white flex items-center justify-center">
                            <Check className="w-2 h-2 stroke-[3]" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                  <input
                    type="url"
                    value={r.image_url || ''}
                    onChange={(e) => updateRow(r.key, { image_url: e.target.value || null })}
                    placeholder="Paste image URL if needed…"
                    className="flex-1 min-w-[140px] bg-[#161a1d] border border-[#22272b] rounded-lg px-2.5 py-1.5 text-[11px] text-slate-300 placeholder-slate-500 focus:outline-none focus:border-accent-500"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
};
