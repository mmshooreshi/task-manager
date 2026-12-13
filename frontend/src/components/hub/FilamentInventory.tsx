import React, { useEffect, useMemo, useState } from 'react';
import {
  Disc3, Plus, RefreshCw, Trash2, AlertTriangle, DollarSign, Scale, Archive, Edit3,
} from 'lucide-react';
import { FilamentSpool, Printer } from '../../types';
import { api } from '../../services/api';
import { updateCache } from '../../services/cache';
import { useApp } from '../../context/AppContext';
import { useUndo } from '../../context/UndoContext';
import { btnGhost, btnPrimary, card, Field, inputCls, Modal, Spinner } from './ui';
import { DateField } from '../DateField';
import { SelectMenu } from '../CustomControls';

const MATERIALS = ['PLA', 'PLA+', 'PLA Matte', 'PLA Silk', 'PLA-CF', 'PETG', 'PETG-HF', 'PETG-CF', 'ASA', 'ABS', 'TPU', 'PA-CF', 'PC'];
const BRANDS = ['Bambu Lab', 'eSUN', 'Polymaker', 'SUNLU', 'Overture', 'Prusament', 'Creality', 'Elegoo'];
const COLOR_SWATCHES = [
  '#f8fafc', '#1e293b', '#ef4444', '#f97316', '#f59e0b', '#eab308',
  '#22c55e', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#a855f7', '#78716c',
];

export const FilamentInventorySection: React.FC<{
  spools: FilamentSpool[];
  printers: Printer[];
  onChanged: () => void;
}> = ({ spools, printers, onChanged }) => {
  const { canEdit } = useApp();
  const { pushUndo } = useUndo();
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [matFilter, setMatFilter] = useState('ALL');
  const [showArchived, setShowArchived] = useState(false);
  const [allSpools, setAllSpools] = useState<FilamentSpool[]>(spools);
  const [editing, setEditing] = useState<Partial<FilamentSpool> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!showArchived) {
      setAllSpools(spools);
    } else {
      api.hub.filaments(true).then(setAllSpools).catch(() => setAllSpools(spools));
    }
  }, [spools, showArchived]);

  const materials = useMemo(
    () => Array.from(new Set(allSpools.map((s) => s.material || 'PLA'))).sort(),
    [allSpools]
  );

  const visible = useMemo(
    () =>
      allSpools.filter((s) => {
        if (!showArchived && s.is_archived) return false;
        if (matFilter !== 'ALL' && s.material !== matFilter) return false;
        return true;
      }),
    [allSpools, showArchived, matFilter]
  );

  const amsSpools = useMemo(
    () => visible.filter((s) => s.ams_unit !== null && s.ams_unit !== undefined && s.ams_slot !== null && s.ams_slot !== undefined),
    [visible]
  );

  const stats = useMemo(() => {
    const active = allSpools.filter((s) => !s.is_archived);
    const totalG = active.reduce((sum, s) => sum + (s.remaining_g || 0), 0);
    const lowCount = active.filter((s) => (s.remaining_g || 0) <= 150).length;
    const totalValue = active.reduce((sum, s) => {
      if (!s.price || !s.initial_g) return sum;
      return sum + (s.price * (s.remaining_g || 0)) / s.initial_g;
    }, 0);
    return {
      count: active.length,
      totalG: Math.round(totalG),
      lowCount,
      totalValue: Math.round(totalValue * 100) / 100,
    };
  }, [allSpools]);

  const syncAms = async () => {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const res = await api.hub.syncFilamentsAms();
      if (res.slots_detected === 0) {
        setSyncMsg('No active AMS trays detected right now (printer may be offline or idle without AMS telemetry).');
      } else {
        setSyncMsg(`Synced ${res.slots_detected} AMS slot${res.slots_detected === 1 ? '' : 's'} (${res.created} added, ${res.updated} updated).`);
      }
      onChanged();
    } catch (e: any) {
      setSyncMsg(e.message);
    } finally {
      setSyncing(false);
    }
  };

  const adjustGrams = async (sp: FilamentSpool, delta: number) => {
    const prevG = sp.remaining_g;
    const next = Math.max(0, Math.round(((sp.remaining_g || 0) + delta) * 10) / 10);
    updateCache<FilamentSpool[]>('hub:filaments', (list) =>
      (list ?? []).map((x) => (x.id === sp.id ? { ...x, remaining_g: next } : x))
    );
    const saved = await api.hub.saveFilament({ id: sp.id, remaining_g: next });
    updateCache<FilamentSpool[]>('hub:filaments', (list) =>
      (list ?? []).map((x) => (x.id === saved.id ? saved : x))
    );
    onChanged();
    pushUndo({
      label: `${sp.name}: ${Math.round(prevG)}g → ${Math.round(next)}g`,
      undo: async () => {
        updateCache<FilamentSpool[]>('hub:filaments', (list) =>
          (list ?? []).map((x) => (x.id === sp.id ? { ...x, remaining_g: prevG } : x))
        );
        const restored = await api.hub.saveFilament({ id: sp.id, remaining_g: prevG });
        updateCache<FilamentSpool[]>('hub:filaments', (list) =>
          (list ?? []).map((x) => (x.id === restored.id ? restored : x))
        );
        onChanged();
      },
    });
  };

  const saveModal = async () => {
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await api.hub.saveFilament(editing);
      updateCache<FilamentSpool[]>('hub:filaments', (list) => {
        const cur = list ?? [];
        return cur.some((x) => x.id === saved.id)
          ? cur.map((x) => (x.id === saved.id ? saved : x))
          : [saved, ...cur];
      });
      setEditing(null);
      onChanged();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const deleteSpool = async (id: number) => {
    const prev = allSpools.find((s) => s.id === id);
    updateCache<FilamentSpool[]>('hub:filaments', (list) => (list ?? []).filter((s) => s.id !== id));
    await api.hub.deleteFilament(id);
    setEditing(null);
    onChanged();
    if (prev) {
      pushUndo({
        label: `Deleted spool "${prev.name}"`,
        undo: async () => {
          const recreated = await api.hub.saveFilament({
            name: prev.name,
            brand: prev.brand,
            material: prev.material,
            color_name: prev.color_name,
            color_hex: prev.color_hex,
            initial_g: prev.initial_g,
            remaining_g: prev.remaining_g,
            price: prev.price,
            currency: prev.currency,
            purchased_on: prev.purchased_on,
            filament_code: prev.filament_code,
            printer_id: prev.printer_id,
            ams_unit: prev.ams_unit,
            ams_slot: prev.ams_slot,
            notes: prev.notes,
          });
          updateCache<FilamentSpool[]>('hub:filaments', (list) => [recreated, ...(list ?? [])]);
          onChanged();
        },
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* KPI + Actions */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 flex-1 min-w-[260px]">
          <div className={`${card} px-3 py-2 flex items-center gap-2`}>
            <Disc3 className="w-4 h-4 text-accent-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-white tabular-nums">{stats.count} spools</p>
              <p className="text-[11px] text-slate-500">{amsSpools.length} in AMS</p>
            </div>
          </div>
          <div className={`${card} px-3 py-2 flex items-center gap-2`}>
            <Scale className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-white tabular-nums">
                {stats.totalG >= 1000 ? `${(stats.totalG / 1000).toFixed(2)} kg` : `${stats.totalG} g`}
              </p>
              <p className="text-[11px] text-slate-500">in stock</p>
            </div>
          </div>
          <div className={`${card} px-3 py-2 flex items-center gap-2`}>
            <AlertTriangle className={`w-4 h-4 shrink-0 ${stats.lowCount > 0 ? 'text-amber-400' : 'text-slate-500'}`} />
            <div>
              <p className="text-xs font-bold text-white tabular-nums">{stats.lowCount} low</p>
              <p className="text-[11px] text-slate-500">≤ 150g left</p>
            </div>
          </div>
          <div className={`${card} px-3 py-2 flex items-center gap-2`}>
            <DollarSign className="w-4 h-4 text-sky-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-white tabular-nums">${stats.totalValue}</p>
              <p className="text-[11px] text-slate-500">est. stock value</p>
            </div>
          </div>
        </div>

        {canEdit && (
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={syncAms}
              disabled={syncing}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 h-10 sm:h-8 rounded-lg bg-[#161a1d] border border-[#2d343b] hover:border-accent-500/60 text-slate-200 disabled:opacity-50"
            >
              {syncing ? <Spinner /> : <RefreshCw className="w-3.5 h-3.5 text-accent-400" />}
              Sync from AMS
            </button>
            <button
              type="button"
              onClick={() =>
                setEditing({
                  material: 'PLA',
                  color_hex: '#38bdf8',
                  initial_g: 1000,
                  remaining_g: 1000,
                  currency: 'USD',
                })
              }
              className={`${btnPrimary} flex-1 sm:flex-none`}
            >
              <Plus className="w-3.5 h-3.5" /> Add spool
            </button>
          </div>
        )}
      </div>

      {syncMsg && (
        <p className="text-xs text-slate-300 bg-[#161a1d] border border-[#22272b] rounded-xl px-3 py-2">
          {syncMsg}
        </p>
      )}

      {/* Material Filter + Archived toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => setMatFilter('ALL')}
            className={`px-2.5 h-7 rounded-lg text-xs border whitespace-nowrap ${
              matFilter === 'ALL'
                ? 'border-accent-500/60 bg-accent-950/30 text-white'
                : 'border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'
            }`}
          >
            All ({allSpools.length})
          </button>
          {materials.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMatFilter(matFilter === m ? 'ALL' : m)}
              className={`px-2.5 h-7 rounded-lg text-xs border whitespace-nowrap ${
                matFilter === m
                  ? 'border-accent-500/60 bg-accent-950/30 text-white'
                  : 'border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-400 cursor-pointer">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="accent-accent-500"
          />
          Show archived
        </label>
      </div>

      {/* AMS Slots Strip */}
      {amsSpools.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Loaded in AMS</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {amsSpools.map((sp) => {
              const pct = sp.initial_g > 0 ? Math.min(100, Math.round((sp.remaining_g / sp.initial_g) * 100)) : 0;
              return (
                <div
                  key={sp.id}
                  onClick={() => canEdit && setEditing(sp)}
                  className={`${card} p-3 space-y-2 ${canEdit ? 'cursor-pointer hover:border-slate-600' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-accent-950/40 border border-accent-500/30 text-accent-300">
                      AMS {(sp.ams_unit ?? 0) + 1} · Slot {(sp.ams_slot ?? 0) + 1}
                    </span>
                    <span className="text-xs font-semibold text-white tabular-nums">{pct}%</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className="w-5 h-5 rounded-full border border-white/25 shrink-0"
                      style={{ backgroundColor: sp.color_hex || '#94a3b8' }}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{sp.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {[sp.brand, sp.material, sp.color_name].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#101214] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: sp.color_hex || '#38bdf8',
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                    <span>{Math.round(sp.remaining_g)}g / {Math.round(sp.initial_g)}g</span>
                    {sp.price ? <span>{sp.currency} {sp.price}</span> : null}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Full Inventory Grid */}
      {visible.length === 0 ? (
        <div className={`${card} p-8 text-center space-y-2`}>
          <Disc3 className="w-6 h-6 text-slate-500 mx-auto" />
          <p className="text-sm text-slate-300">No filament spools yet</p>
          <p className="text-xs text-slate-500">
            Click Sync from AMS to import loaded spools automatically, or Add spool to log your shelf inventory.
          </p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {visible.map((sp) => {
            const pct = sp.initial_g > 0 ? Math.min(100, Math.round((sp.remaining_g / sp.initial_g) * 100)) : 0;
            const low = sp.remaining_g <= 150;
            return (
              <div
                key={sp.id}
                className={`${card} p-3.5 space-y-2.5 ${sp.is_archived ? 'opacity-55' : ''}`}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className="w-9 h-9 rounded-full border-4 border-[#22272b] shrink-0 shadow-inner"
                    style={{ backgroundColor: sp.color_hex || '#94a3b8' }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs font-semibold text-white truncate">{sp.name}</p>
                      {low && !sp.is_archived && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 shrink-0">
                          Low
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 truncate">
                      {[sp.brand || 'Generic', sp.material, sp.color_name].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setEditing(sp)}
                      aria-label="Edit spool"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1 tabular-nums">
                    <span className="text-slate-200 font-medium">
                      {Math.round(sp.remaining_g)}g <span className="text-slate-500">/ {Math.round(sp.initial_g)}g</span>
                    </span>
                    <span className={low ? 'text-amber-300 font-semibold' : 'text-slate-400'}>{pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#101214] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: sp.color_hex || '#38bdf8',
                      }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                  {sp.ams_unit !== null && sp.ams_unit !== undefined && sp.ams_slot !== null && sp.ams_slot !== undefined && (
                    <span className="px-1.5 py-0.5 rounded bg-[#101214] border border-[#22272b] text-accent-300 font-mono">
                      AMS {sp.ams_unit + 1}.{sp.ams_slot + 1}
                    </span>
                  )}
                  {sp.price ? (
                    <span className="px-1.5 py-0.5 rounded bg-[#101214] border border-[#22272b] tabular-nums">
                      {sp.currency} {sp.price}
                    </span>
                  ) : null}
                  {sp.filament_code && (
                    <span className="font-mono text-slate-500">{sp.filament_code}</span>
                  )}
                </div>

                {canEdit && (
                  <div className="flex items-center gap-1 pt-1.5 border-t border-[#22272b]">
                    {[-100, -25, 25, 100].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => adjustGrams(sp, delta)}
                        className="flex-1 py-1 rounded-md bg-[#101214] hover:bg-[#22272b] text-[11px] font-mono text-slate-300 transition-colors"
                      >
                        {delta > 0 ? `+${delta}g` : `${delta}g`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Spool Add / Edit Modal */}
      {editing && (
        <Modal
          title={editing.id ? 'Edit filament spool' : 'Add filament spool'}
          onClose={() => setEditing(null)}
          footer={
            <>
              {editing.id && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.hub.saveFilament({ id: editing.id, is_archived: !editing.is_archived });
                      setEditing(null);
                      onChanged();
                    }}
                    className={btnGhost}
                  >
                    <Archive className="w-3.5 h-3.5" />
                    {editing.is_archived ? 'Unarchive' : 'Archive'}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteSpool(editing.id!)}
                    className="inline-flex items-center gap-1 text-xs text-rose-400 hover:bg-rose-950/40 px-3 h-10 sm:h-8 rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </>
              )}
              <div className="flex-1" />
              <button type="button" onClick={() => setEditing(null)} className={btnGhost}>
                Cancel
              </button>
              <button type="button" onClick={saveModal} disabled={saving} className={btnPrimary}>
                {saving ? <><Spinner /> Saving…</> : 'Save spool'}
              </button>
            </>
          }
        >
          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Spool label">
              <input
                value={editing.name || ''}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="e.g. Bambu PLA Matte Charcoal"
                className={inputCls}
                autoFocus
              />
            </Field>
            <Field label="Brand">
              <input
                list="spool-brands"
                value={editing.brand || ''}
                onChange={(e) => setEditing({ ...editing, brand: e.target.value })}
                placeholder="Bambu Lab"
                className={inputCls}
              />
              <datalist id="spool-brands">
                {BRANDS.map((b) => <option key={b} value={b} />)}
              </datalist>
            </Field>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Material">
              <input
                list="spool-materials"
                value={editing.material || ''}
                onChange={(e) => setEditing({ ...editing, material: e.target.value })}
                placeholder="PLA"
                className={inputCls}
              />
              <datalist id="spool-materials">
                {MATERIALS.map((m) => <option key={m} value={m} />)}
              </datalist>
            </Field>
            <Field label="Color name">
              <input
                value={editing.color_name || ''}
                onChange={(e) => setEditing({ ...editing, color_name: e.target.value })}
                placeholder="Charcoal / Jade White"
                className={inputCls}
              />
            </Field>
            <Field label="Color swatch">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={editing.color_hex || '#38bdf8'}
                  onChange={(e) => setEditing({ ...editing, color_hex: e.target.value })}
                  className="w-10 h-10 sm:h-8 rounded-lg bg-[#101214] border border-[#2d343b] p-0.5 cursor-pointer"
                />
                <div className="flex flex-wrap gap-1">
                  {COLOR_SWATCHES.slice(0, 7).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditing({ ...editing, color_hex: c })}
                      className="w-4 h-4 rounded-full border border-white/20"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </Field>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Initial (g)">
              <input
                type="number"
                min={1}
                value={editing.initial_g ?? 1000}
                onChange={(e) => setEditing({ ...editing, initial_g: Number(e.target.value) })}
                className={inputCls}
              />
            </Field>
            <Field label="Remaining (g)">
              <input
                type="number"
                min={0}
                step={0.5}
                value={editing.remaining_g ?? 1000}
                onChange={(e) => setEditing({ ...editing, remaining_g: Number(e.target.value) })}
                className={inputCls}
              />
            </Field>
            <Field label="Price">
              <input
                type="number"
                min={0}
                step={0.01}
                value={editing.price ?? ''}
                onChange={(e) => setEditing({ ...editing, price: e.target.value ? Number(e.target.value) : null })}
                placeholder="24.99"
                className={inputCls}
              />
            </Field>
            <Field label="Currency">
              <input
                value={editing.currency || 'USD'}
                onChange={(e) => setEditing({ ...editing, currency: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Printer (if in AMS)">
              <SelectMenu
                title="Printer"
                value={editing.printer_id ? String(editing.printer_id) : ''}
                onChange={(v) => setEditing({ ...editing, printer_id: v ? Number(v) : null })}
                options={[
                  { value: '', label: 'Shelf / not in AMS' },
                  ...printers.map((p) => ({ value: String(p.id), label: p.name })),
                ]}
              />
            </Field>
            <Field label="AMS Unit (1-4)">
              <input
                type="number"
                min={1}
                max={4}
                value={editing.ams_unit !== null && editing.ams_unit !== undefined ? editing.ams_unit + 1 : ''}
                onChange={(e) => setEditing({ ...editing, ams_unit: e.target.value ? Number(e.target.value) - 1 : null })}
                placeholder="1"
                className={inputCls}
              />
            </Field>
            <Field label="AMS Slot (1-4)">
              <input
                type="number"
                min={1}
                max={4}
                value={editing.ams_slot !== null && editing.ams_slot !== undefined ? editing.ams_slot + 1 : ''}
                onChange={(e) => setEditing({ ...editing, ams_slot: e.target.value ? Number(e.target.value) - 1 : null })}
                placeholder="1-4"
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Purchase date">
              <DateField
                value={editing.purchased_on || ''}
                onChange={(v) => setEditing({ ...editing, purchased_on: v || null })}
                presets={false}
              />
            </Field>
            <Field label="Bambu filament code / SKU">
              <input
                value={editing.filament_code || ''}
                onChange={(e) => setEditing({ ...editing, filament_code: e.target.value || null })}
                placeholder="e.g. GFA00 / 13101"
                className={inputCls}
              />
            </Field>
          </div>

          <Field label="Notes">
            <textarea
              rows={2}
              value={editing.notes || ''}
              onChange={(e) => setEditing({ ...editing, notes: e.target.value || null })}
              placeholder="Dry at 55°C for 8h, great bed adhesion…"
              className={inputCls}
            />
          </Field>
        </Modal>
      )}
    </div>
  );
};
