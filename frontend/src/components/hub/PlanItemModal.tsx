import React, { useEffect, useState } from 'react';
import {
  Link2, Sparkles, Trash2, ExternalLink, AlertTriangle, Image as ImageIcon, Check,
} from 'lucide-react';
import { FilamentSpool, PlanStatus, Printer, PrintPlanItem } from '../../types';
import { api } from '../../services/api';
import { DateField } from '../DateField';
import { btnGhost, btnPrimary, Field, inputCls, Modal, Spinner } from './ui';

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
  onClose: () => void;
  onSaved: () => void;
}> = ({ item, groups, spools, printers, onClose, onSaved }) => {
  const [form, setForm] = useState<Partial<PrintPlanItem>>({});
  const [fetching, setFetching] = useState(false);
  const [fetchWarning, setFetchWarning] = useState<string | null>(null);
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
      setError(null);
    }
  }, [item]);

  if (!item) return null;

  const set = <K extends keyof PrintPlanItem>(key: K, value: PrintPlanItem[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const fetchLink = async (rawUrl?: string) => {
    const url = (rawUrl ?? form.source_url ?? '').trim();
    if (!url || !/^https?:\/\//i.test(url)) return;
    setFetching(true);
    setFetchWarning(null);
    setError(null);
    try {
      const meta = await api.hub.fetchPlanUrl(url);
      setForm((prev) => {
        const mergedImages = Array.from(
          new Set([...(meta.images || []), ...(prev.image_candidates || [])])
        ).slice(0, 16);
        return {
          ...prev,
          source_url: meta.source_url || url,
          title: prev.title?.trim() ? prev.title : meta.title || prev.title,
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
      if (meta.warning) setFetchWarning(meta.warning);
    } catch (e: any) {
      setFetchWarning(e.message || 'Could not fetch link metadata');
    } finally {
      setFetching(false);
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
      await api.hub.savePlanItem({
        ...form,
        title: form.title.trim(),
        group_name: (form.group_name || 'General').trim() || 'General',
        scheduled_date: form.scheduled_date || null,
        scheduled_time: form.scheduled_time || null,
        postponed_to: form.status === 'postponed' ? form.postponed_to || null : null,
      });
      onSaved();
      onClose();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!form.id) return;
    setDeleting(true);
    try {
      await api.hub.deletePlanItem(form.id);
      onSaved();
      onClose();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setDeleting(false);
    }
  };

  const suggestedGroups = Array.from(
    new Set(['General', 'Orders', 'Prototypes', 'Office', 'Personal', ...groups])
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

      {/* Smart Link Fetcher */}
      <div className="p-3 rounded-xl bg-[#101214] border border-[#22272b] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5 text-accent-400" /> Model link (MakerWorld, Thangs, Printables…)
          </span>
          {form.source_url && (
            <a
              href={form.source_url}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-accent-400 hover:underline inline-flex items-center gap-1"
            >
              Open <ExternalLink className="w-3 h-3" />
            </a>
          )}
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
            placeholder="https://makerworld.com/en/models/... or https://thangs.com/..."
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
        {fetchWarning && (
          <p className="text-xs text-amber-300 flex items-start gap-1.5 bg-amber-950/30 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{fetchWarning}</span>
          </p>
        )}
      </div>

      {/* Image Candidate Picker + Preview */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
            <ImageIcon className="w-3.5 h-3.5" /> Cover image
          </span>
          {candidates.length > 0 && (
            <span className="text-[11px] text-slate-500">Pick the best photo ({candidates.length} found)</span>
          )}
        </div>

        {candidates.length > 0 && (
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-40 overflow-y-auto p-1">
            {candidates.map((url) => {
              const active = form.image_url === url;
              return (
                <button
                  key={url}
                  type="button"
                  onClick={() => set('image_url', url)}
                  className={`relative aspect-square rounded-lg overflow-hidden border transition-all bg-[#101214] ${
                    active ? 'ring-2 ring-accent-400 border-accent-400' : 'border-[#22272b] hover:border-slate-500 opacity-80 hover:opacity-100'
                  }`}
                >
                  <img
                    src={url}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.currentTarget.parentElement as HTMLElement).style.display = 'none';
                    }}
                  />
                  {active && (
                    <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-accent-500 text-white flex items-center justify-center shadow">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-2">
          {form.image_url && (
            <img
              src={form.image_url}
              alt="Preview"
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-lg object-cover border border-[#2d343b] bg-[#101214] shrink-0"
            />
          )}
          <input
            type="url"
            value={form.image_url || ''}
            onChange={(e) => set('image_url', e.target.value || null)}
            placeholder="Or paste custom image URL…"
            className={`${inputCls} flex-1`}
          />
        </div>
      </div>

      {/* Title & Group */}
      <div className="grid sm:grid-cols-[1fr_200px] gap-3">
        <Field label="Print title">
          <input
            value={form.title || ''}
            onChange={(e) => set('title', e.target.value)}
            placeholder="e.g. Gridfinity Screw Tray 3x2"
            className={inputCls}
            autoFocus={!form.source_url}
          />
        </Field>
        <Field label="Group / Category">
          <input
            list="plan-groups-datalist"
            value={form.group_name || ''}
            onChange={(e) => set('group_name', e.target.value)}
            placeholder="General"
            className={inputCls}
          />
          <datalist id="plan-groups-datalist">
            {suggestedGroups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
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
          <select
            value={form.status || 'planned'}
            onChange={(e) => set('status', e.target.value as PlanStatus)}
            className={inputCls}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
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
          <select
            value={form.spool_id ?? ''}
            onChange={(e) => handleSpoolChange(e.target.value)}
            className={inputCls}
          >
            <option value="">Any / unassigned</option>
            {spools.map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.ams_unit != null && sp.ams_slot != null ? `[AMS ${sp.ams_unit + 1}.${sp.ams_slot + 1}] ` : ''}
                {sp.name} ({Math.round(sp.remaining_g)}g)
              </option>
            ))}
          </select>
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
          <select
            value={form.printer_id ?? ''}
            onChange={(e) => set('printer_id', e.target.value ? Number(e.target.value) : null)}
            className={inputCls}
          >
            <option value="">Any printer</option>
            {printers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.model})
              </option>
            ))}
          </select>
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
    </Modal>
  );
};
