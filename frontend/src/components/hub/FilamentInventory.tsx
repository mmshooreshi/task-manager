import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Clock,
  Disc3,
  DollarSign,
  Edit3,
  ExternalLink,
  Globe,
  Package,
  Phone,
  Plus,
  RefreshCw,
  Scale,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { FilamentSpool, Printer } from '../../types';
import { api } from '../../services/api';
import { updateCache } from '../../services/cache';
import { useApp } from '../../context/AppContext';
import { useUndo } from '../../context/UndoContext';
import { btnGhost, btnPrimary, card, Field, inputCls, Modal, Spinner } from './ui';
import { DateField } from '../DateField';
import { SelectMenu } from '../CustomControls';

const MATERIALS = ['PLA', 'PLA+', 'PLA Matte', 'PLA Silk', 'PLA-CF', 'PETG', 'PETG-HF', 'PETG-CF', 'ASA', 'ABS', 'TPU', 'PA-CF'];
const BRANDS = ['Bambu Lab', 'eSUN', 'Polymaker', 'SUNLU', 'Jayo', 'Creality', 'Elegoo', 'Overture', 'Prusament'];
const BRAND_MEM_KEY = 'wandos_filament_brands_v1';

interface BrandMemory {
  custom: string[];
  stats: Record<string, { count: number; lastUsed: number }>;
}

function loadBrandMemory(): BrandMemory {
  try {
    const raw = localStorage.getItem(BRAND_MEM_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        custom: Array.isArray(parsed?.custom) ? parsed.custom.filter((x: unknown) => typeof x === 'string') : [],
        stats: parsed?.stats && typeof parsed.stats === 'object' ? parsed.stats : {},
      };
    }
  } catch {
    // ignore storage errors
  }
  return { custom: [], stats: {} };
}

function persistBrandMemory(mem: BrandMemory): BrandMemory {
  try {
    localStorage.setItem(BRAND_MEM_KEY, JSON.stringify(mem));
  } catch {
    // ignore quota errors
  }
  return mem;
}
const WEIGHT_PRESETS = [250, 500, 1000, 2000, 5000];
const CURRENCIES = ['USD', 'IRT', 'EUR'];

const COLOR_PRESETS: { hex: string; name: string }[] = [
  { hex: '#f8fafc', name: 'White' },
  { hex: '#1e293b', name: 'Black' },
  { hex: '#94a3b8', name: 'Gray' },
  { hex: '#ef4444', name: 'Red' },
  { hex: '#f97316', name: 'Orange' },
  { hex: '#eab308', name: 'Yellow' },
  { hex: '#22c55e', name: 'Green' },
  { hex: '#06b6d4', name: 'Cyan' },
  { hex: '#3b82f6', name: 'Blue' },
  { hex: '#8b5cf6', name: 'Purple' },
  { hex: '#ec4899', name: 'Pink' },
  { hex: '#78716c', name: 'Brown' },
];

type ViewTab = 'all' | 'ams' | 'shelf' | 'low' | 'vendors';

interface VendorProfile {
  key: string;
  name: string;
  phone: string;
  url: string;
  brands: string[];
  spoolCount: number;
  totalG: number;
  lastPurchased: string | null;
}

function normalizeUrl(raw?: string | null): string | null {
  const s = (raw || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
}

function shortHost(raw?: string | null): string {
  const norm = normalizeUrl(raw);
  if (!norm) return '';
  try {
    return new URL(norm).hostname.replace(/^www\./, '');
  } catch {
    return raw || '';
  }
}

function formatRelativeTime(iso?: string | null): string | null {
  if (!iso) return null;
  const normalized = iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`;
  const ts = new Date(normalized).getTime();
  if (!Number.isFinite(ts)) return null;
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatPurchaseTime(dayStr?: string | null): string | null {
  if (!dayStr) return null;
  const dt = new Date(`${dayStr.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dayStr;
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const itemMid = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const days = Math.round((todayMid - itemMid) / 86_400_000);
  const shortDate = dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (days === 0) return `Today (${shortDate})`;
  if (days === 1) return `Yesterday (${shortDate})`;
  if (days > 1 && days < 30) return `${days}d ago · ${shortDate}`;
  return shortDate;
}

function formatPrice(amount: number, currency: string): string {
  const c = (currency || 'USD').toUpperCase();
  if (c === 'USD') return `$${Math.round(amount * 100) / 100}`;
  if (c === 'EUR') return `€${Math.round(amount * 100) / 100}`;
  return `${Math.round(amount).toLocaleString()} ${c}`;
}

export const FilamentInventorySection: React.FC<{
  spools: FilamentSpool[];
  printers: Printer[];
  onChanged: () => void;
}> = ({ spools, printers, onChanged }) => {
  const { canEdit } = useApp();
  const { pushUndo } = useUndo();
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [viewTab, setViewTab] = useState<ViewTab>('all');
  const [matFilter, setMatFilter] = useState('ALL');
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [allSpools, setAllSpools] = useState<FilamentSpool[]>(spools);
  const [editing, setEditing] = useState<(Partial<FilamentSpool> & { quantity?: number }) | null>(null);
  const [brandMem, setBrandMem] = useState<BrandMemory>(() => loadBrandMemory());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!showArchived) {
      setAllSpools(spools);
    } else {
      api.hub.filaments(true).then(setAllSpools).catch(() => setAllSpools(spools));
    }
  }, [spools, showArchived]);

  const isInAms = (s: FilamentSpool) =>
    s.ams_unit !== null && s.ams_unit !== undefined && s.ams_slot !== null && s.ams_slot !== undefined;

  const materials = useMemo(
    () => Array.from(new Set(allSpools.map((s) => s.material || 'PLA'))).sort(),
    [allSpools]
  );

  const brandItems = useMemo(() => {
    const counts = new Map<string, { label: string; count: number; lastUsed: number; isCustom: boolean }>();
    const ensure = (raw: string, isCustom = false) => {
      const clean = raw.trim();
      if (!clean || clean === 'Generic') return null;
      const key = clean.toLowerCase();
      let entry = counts.get(key);
      if (!entry) {
        entry = { label: clean, count: 0, lastUsed: 0, isCustom };
        counts.set(key, entry);
      } else if (isCustom) {
        entry.isCustom = true;
      }
      return entry;
    };

    for (const b of BRANDS) ensure(b, false);
    for (const b of brandMem.custom) ensure(b, true);
    for (const s of allSpools) {
      const b = (s.brand || '').trim();
      const entry = ensure(b, false);
      if (entry) {
        entry.count += 1;
        const ts = s.updated_at ? new Date(s.updated_at).getTime() || 0 : 0;
        if (ts > entry.lastUsed) entry.lastUsed = ts;
      }
    }
    for (const [key, stat] of Object.entries(brandMem.stats)) {
      const entry = counts.get(key.toLowerCase()) || ensure(key, true);
      if (entry && stat) {
        entry.count += stat.count || 0;
        if ((stat.lastUsed || 0) > entry.lastUsed) entry.lastUsed = stat.lastUsed || 0;
      }
    }

    return Array.from(counts.values()).sort((a, b) => {
      // Most recently reused / highest usage first, keeping built-in order as tie-breaker
      const aUsed = a.count > 0 ? 1 : 0;
      const bUsed = b.count > 0 ? 1 : 0;
      if (aUsed !== bUsed) return bUsed - aUsed;
      if (a.lastUsed !== b.lastUsed) return b.lastUsed - a.lastUsed;
      if (a.count !== b.count) return b.count - a.count;
      return 0;
    });
  }, [allSpools, brandMem]);

  const recordBrandUsage = (brandRaw?: string | null, addCustom = false, weight = 1) => {
    const clean = (brandRaw || '').trim();
    if (!clean || clean === 'Generic') return;
    setBrandMem((prev) => {
      const lower = clean.toLowerCase();
      const hasKnown =
        BRANDS.some((b) => b.toLowerCase() === lower) ||
        prev.custom.some((b) => b.toLowerCase() === lower);
      const nextCustom = addCustom || !hasKnown
        ? (prev.custom.some((b) => b.toLowerCase() === lower) ? prev.custom : [clean, ...prev.custom])
        : prev.custom;
      const curStat = prev.stats[lower] || { count: 0, lastUsed: 0 };
      const next: BrandMemory = {
        custom: nextCustom,
        stats: {
          ...prev.stats,
          [lower]: { count: curStat.count + weight, lastUsed: Date.now() },
        },
      };
      return persistBrandMemory(next);
    });
  };

  const deleteCustomBrand = (brandLabel: string) => {
    const lower = brandLabel.toLowerCase();
    setBrandMem((prev) => {
      const nextStats = { ...prev.stats };
      delete nextStats[lower];
      const next: BrandMemory = {
        custom: prev.custom.filter((b) => b.toLowerCase() !== lower),
        stats: nextStats,
      };
      return persistBrandMemory(next);
    });
  };

  const vendors = useMemo<VendorProfile[]>(() => {
    const map = new Map<string, VendorProfile>();
    for (const s of allSpools) {
      const name = (s.vendor_name || '').trim();
      const phone = (s.vendor_phone || '').trim();
      const url = (s.vendor_url || '').trim();
      if (!name && !phone && !url) continue;
      const key = `${name.toLowerCase()}|${phone}|${url.toLowerCase()}`;
      const cur = map.get(key) || {
        key,
        name: name || shortHost(url) || phone,
        phone,
        url,
        brands: [],
        spoolCount: 0,
        totalG: 0,
        lastPurchased: null,
      };
      cur.spoolCount += 1;
      cur.totalG += s.initial_g || 0;
      if (s.brand && s.brand !== 'Generic' && !cur.brands.includes(s.brand)) {
        cur.brands.push(s.brand);
      }
      if (s.purchased_on && (!cur.lastPurchased || s.purchased_on > cur.lastPurchased)) {
        cur.lastPurchased = s.purchased_on;
      }
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.spoolCount - a.spoolCount);
  }, [allSpools]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allSpools.filter((s) => {
      if (!showArchived && s.is_archived) return false;
      if (matFilter !== 'ALL' && s.material !== matFilter) return false;
      if (viewTab === 'ams' && !isInAms(s)) return false;
      if (viewTab === 'shelf' && isInAms(s)) return false;
      if (viewTab === 'low' && (s.remaining_g || 0) > 150) return false;
      if (q) {
        const hay = `${s.name} ${s.brand} ${s.material} ${s.color_name} ${s.vendor_name || ''} ${s.vendor_phone || ''} ${s.vendor_url || ''} ${s.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allSpools, showArchived, matFilter, viewTab, query]);

  const amsSpools = useMemo(() => visible.filter(isInAms), [visible]);
  const shelfSpools = useMemo(() => visible.filter((s) => !isInAms(s)), [visible]);

  const stats = useMemo(() => {
    const active = allSpools.filter((s) => !s.is_archived);
    const totalG = active.reduce((sum, s) => sum + (s.remaining_g || 0), 0);
    const totalInitialG = active.reduce((sum, s) => sum + (s.initial_g || 0), 0);
    const amsCount = active.filter(isInAms).length;
    const shelfCount = active.length - amsCount;
    const lowCount = active.filter((s) => (s.remaining_g || 0) <= 150).length;

    const valueByCurrency = new Map<string, number>();
    for (const s of active) {
      if (!s.price || !s.initial_g) continue;
      const cur = (s.currency || 'USD').toUpperCase();
      const val = (s.price * (s.remaining_g || 0)) / s.initial_g;
      valueByCurrency.set(cur, (valueByCurrency.get(cur) || 0) + val);
    }

    let latestUpdated: string | null = null;
    for (const s of active) {
      if (s.updated_at && (!latestUpdated || s.updated_at > latestUpdated)) {
        latestUpdated = s.updated_at;
      }
    }

    return {
      count: active.length,
      amsCount,
      shelfCount,
      totalG: Math.round(totalG),
      avgPct: totalInitialG > 0 ? Math.round((totalG / totalInitialG) * 100) : 0,
      lowCount,
      valueByCurrency,
      latestUpdated,
    };
  }, [allSpools]);

  const openNewPurchase = (preset?: Partial<FilamentSpool>) => {
    setError(null);
    const today = new Date().toISOString().slice(0, 10);
    setEditing({
      name: '',
      brand: preset?.brand || '',
      material: preset?.material || 'PLA',
      color_name: '',
      color_hex: preset?.color_hex || '#38bdf8',
      initial_g: 1000,
      remaining_g: 1000,
      price: null,
      currency: preset?.currency || 'USD',
      purchased_on: today,
      vendor_name: preset?.vendor_name || '',
      vendor_phone: preset?.vendor_phone || '',
      vendor_url: preset?.vendor_url || '',
      printer_id: null,
      ams_unit: null,
      ams_slot: null,
      quantity: 1,
    });
  };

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
      const { quantity = 1, ...payload } = editing;
      const autoTitle = [payload.brand, payload.material, payload.color_name].filter(Boolean).join(' ').trim();
      const finalPayload: Partial<FilamentSpool> = {
        ...payload,
        name: (payload.name || autoTitle || 'Filament Spool').trim(),
      };

      if (!finalPayload.id && quantity > 1) {
        const createdList = await api.hub.saveFilamentBatch(finalPayload, quantity);
        updateCache<FilamentSpool[]>('hub:filaments', (list) => [...createdList, ...(list ?? [])]);
      } else {
        const saved = await api.hub.saveFilament(finalPayload);
        updateCache<FilamentSpool[]>('hub:filaments', (list) => {
          const cur = list ?? [];
          return cur.some((x) => x.id === saved.id)
            ? cur.map((x) => (x.id === saved.id ? saved : x))
            : [saved, ...cur];
        });
      }
      recordBrandUsage(finalPayload.brand, false, !finalPayload.id ? quantity : 1);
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
            vendor_name: prev.vendor_name,
            vendor_phone: prev.vendor_phone,
            vendor_url: prev.vendor_url,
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

  const renderSpoolCard = (sp: FilamentSpool) => {
    const pct = sp.initial_g > 0 ? Math.min(100, Math.round((sp.remaining_g / sp.initial_g) * 100)) : 0;
    const low = sp.remaining_g <= 150;
    const amsMounted = isInAms(sp);
    const boughtLabel = formatPurchaseTime(sp.purchased_on);
    const updatedLabel = formatRelativeTime(sp.updated_at);
    const siteHref = normalizeUrl(sp.vendor_url);

    return (
      <div
        key={sp.id}
        className={`${card} p-3.5 space-y-2.5 flex flex-col justify-between ${sp.is_archived ? 'opacity-55' : ''}`}
      >
        <div className="space-y-2.5">
          {/* Header */}
          <div className="flex items-start gap-2.5">
            <div
              className="w-9 h-9 rounded-full border-4 border-[#22272b] shrink-0 shadow-inner"
              style={{ backgroundColor: sp.color_hex || '#94a3b8' }}
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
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
                onClick={() => setEditing({ ...sp })}
                aria-label="Edit spool"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b] shrink-0"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Remaining Weight & Progress Bar */}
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

          {/* Badges: AMS slot / Shelf, Price, Purchase Time & Sync Time */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
            {amsMounted ? (
              <span className="px-1.5 py-0.5 rounded bg-accent-950/45 border border-accent-500/35 text-accent-300 font-mono">
                AMS {(sp.ams_unit ?? 0) + 1} · Slot {(sp.ams_slot ?? 0) + 1}
              </span>
            ) : (
              <span className="px-1.5 py-0.5 rounded bg-[#101214] border border-[#22272b] text-slate-400 inline-flex items-center gap-1">
                <Package className="w-3 h-3 text-slate-500" /> Shelf
              </span>
            )}
            {sp.price ? (
              <span className="px-1.5 py-0.5 rounded bg-[#101214] border border-[#22272b] text-slate-200 tabular-nums">
                {formatPrice(sp.price, sp.currency)}
              </span>
            ) : null}
            {sp.filament_code && (
              <span className="font-mono text-slate-500">{sp.filament_code}</span>
            )}
          </div>

          {/* Clear Time Info (Bought date + Updated age) */}
          {(boughtLabel || updatedLabel) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
              {boughtLabel && (
                <span className="inline-flex items-center gap-1 text-slate-300">
                  <ShoppingBag className="w-3 h-3 text-emerald-400 shrink-0" />
                  Bought {boughtLabel}
                </span>
              )}
              {updatedLabel && (
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <Clock className="w-3 h-3 shrink-0" />
                  Updated {updatedLabel}
                </span>
              )}
            </div>
          )}

          {/* Store / Supplier Contact Row (Store Name + Clickable Phone + Site) */}
          {(sp.vendor_name || sp.vendor_phone || siteHref) && (
            <div className="p-2 rounded-lg bg-[#101214] border border-[#22272b] flex flex-wrap items-center gap-2 text-[11px]">
              {sp.vendor_name && (
                <span className="inline-flex items-center gap-1 text-slate-200 font-medium">
                  <Store className="w-3 h-3 text-sky-400 shrink-0" />
                  {sp.vendor_name}
                </span>
              )}
              {sp.vendor_phone && (
                <a
                  href={`tel:${sp.vendor_phone}`}
                  className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 tabular-nums"
                  title="Call supplier"
                >
                  <Phone className="w-3 h-3 shrink-0" />
                  {sp.vendor_phone}
                </a>
              )}
              {siteHref && (
                <a
                  href={siteHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-accent-300 hover:text-accent-200 ml-auto"
                  title={siteHref}
                >
                  <Globe className="w-3 h-3 shrink-0" />
                  <span className="truncate max-w-[110px]">{shortHost(siteHref)}</span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                </a>
              )}
            </div>
          )}
        </div>

        {/* Quick Gram Adjuster */}
        {canEdit && (
          <div className="flex items-center gap-1 pt-2 border-t border-[#22272b]">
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
  };

  const valueSummary = useMemo(() => {
    const entries = Array.from(stats.valueByCurrency.entries());
    if (!entries.length) return { main: 'No prices', sub: 'add on purchase' };
    const [cur, val] = entries[0];
    return {
      main: formatPrice(val, cur),
      sub: entries.length > 1 ? `+${entries.length - 1} other currency` : 'est. remaining value',
    };
  }, [stats.valueByCurrency]);

  const amsToggledInModal = editing
    ? editing.printer_id != null || (editing.ams_unit !== null && editing.ams_unit !== undefined) || (editing.ams_slot !== null && editing.ams_slot !== undefined)
    : false;

  return (
    <div className="space-y-4">
      {/* KPI + Actions */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 flex-1 min-w-[260px]">
          <div className={`${card} px-3 py-2 flex items-center gap-2`}>
            <Disc3 className="w-4 h-4 text-accent-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-white tabular-nums">{stats.count} spools</p>
              <p className="text-[11px] text-slate-500">{stats.amsCount} AMS · {stats.shelfCount} shelf</p>
            </div>
          </div>
          <div className={`${card} px-3 py-2 flex items-center gap-2`}>
            <Scale className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-white tabular-nums">
                {stats.totalG >= 1000 ? `${(stats.totalG / 1000).toFixed(2)} kg` : `${stats.totalG} g`}
              </p>
              <p className="text-[11px] text-slate-500">{stats.avgPct}% avg left</p>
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
              <p className="text-xs font-bold text-white tabular-nums">{valueSummary.main}</p>
              <p className="text-[11px] text-slate-500">{valueSummary.sub}</p>
            </div>
          </div>
          {stats.latestUpdated && (
            <div className={`${card} px-3 py-2 hidden xl:flex items-center gap-2`}>
              <Clock className="w-4 h-4 text-slate-400 shrink-0" />
              <div>
                <p className="text-xs font-bold text-white">{formatRelativeTime(stats.latestUpdated)}</p>
                <p className="text-[11px] text-slate-500">last update</p>
              </div>
            </div>
          )}
        </div>

        {canEdit && (
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={syncAms}
              disabled={syncing}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 h-10 sm:h-9 rounded-lg bg-[#161a1d] border border-[#2d343b] hover:border-accent-500/60 text-slate-200 disabled:opacity-50"
            >
              {syncing ? <Spinner /> : <RefreshCw className="w-3.5 h-3.5 text-accent-400" />}
              Sync AMS
            </button>
            <button
              type="button"
              onClick={() => openNewPurchase()}
              className={`${btnPrimary} flex-1 sm:flex-none !h-10 sm:!h-9`}
            >
              <Plus className="w-3.5 h-3.5" /> Log purchase
            </button>
          </div>
        )}
      </div>

      {syncMsg && (
        <p className="text-xs text-slate-300 bg-[#161a1d] border border-[#22272b] rounded-xl px-3 py-2">
          {syncMsg}
        </p>
      )}

      {/* View Switch + Search + Material Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center bg-[#101214] border border-[#22272b] rounded-xl p-0.5 text-xs">
          {([
            ['all', `All (${stats.count})`],
            ['ams', `In AMS (${stats.amsCount})`],
            ['shelf', `Shelf (${stats.shelfCount})`],
            ['low', `Low (${stats.lowCount})`],
            ['vendors', `Stores & Brands (${vendors.length})`],
          ] as [ViewTab, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setViewTab(id)}
              className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap transition-colors ${
                viewTab === id ? 'bg-accent-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search brand, store, phone, color…"
            className={`${inputCls} !pl-8 !h-8 text-xs`}
          />
        </div>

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
            All materials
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

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-400 cursor-pointer ml-auto">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="accent-accent-500"
          />
          Show archived
        </label>
      </div>

      {/* Vendors & Brands Directory Tab */}
      {viewTab === 'vendors' ? (
        <section className="space-y-3">
          {vendors.length === 0 ? (
            <div className={`${card} p-8 text-center space-y-2`}>
              <Store className="w-6 h-6 text-slate-500 mx-auto" />
              <p className="text-sm text-slate-300">No stores or suppliers saved yet</p>
              <p className="text-xs text-slate-500">
                When you log a purchase (or edit an AMS spool), add the shop name, phone number, and website — they will appear here for 1-click reorders.
              </p>
              {canEdit && (
                <button type="button" onClick={() => openNewPurchase()} className={`${btnPrimary} mx-auto mt-2`}>
                  <Plus className="w-3.5 h-3.5" /> Log your first purchase
                </button>
              )}
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {vendors.map((v) => {
                const href = normalizeUrl(v.url);
                return (
                  <div key={v.key} className={`${card} p-4 space-y-3 flex flex-col justify-between`}>
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 truncate">
                            <Store className="w-4 h-4 text-sky-400 shrink-0" />
                            {v.name}
                          </h3>
                          <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                            {v.spoolCount} spool{v.spoolCount === 1 ? '' : 's'} · {(v.totalG / 1000).toFixed(1)} kg bought
                            {v.lastPurchased ? ` · last ${formatPurchaseTime(v.lastPurchased)}` : ''}
                          </p>
                        </div>
                      </div>

                      {v.brands.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {v.brands.map((b) => (
                            <span key={b} className="px-2 py-0.5 rounded-md bg-[#101214] border border-[#22272b] text-[11px] text-slate-300">
                              {b}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="space-y-1 text-xs">
                        {v.phone && (
                          <a
                            href={`tel:${v.phone}`}
                            className="flex items-center gap-1.5 text-emerald-300 hover:text-emerald-200 tabular-nums"
                          >
                            <Phone className="w-3.5 h-3.5 shrink-0" />
                            {v.phone}
                          </a>
                        )}
                        {href && (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1.5 text-accent-300 hover:text-accent-200 truncate"
                          >
                            <Globe className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{shortHost(href)}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        )}
                      </div>
                    </div>

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          openNewPurchase({
                            vendor_name: v.name,
                            vendor_phone: v.phone,
                            vendor_url: v.url,
                            brand: v.brands[0] || '',
                          })
                        }
                        className="w-full h-8 rounded-lg bg-[#101214] border border-[#2d343b] hover:border-accent-500/60 text-xs font-medium text-slate-200 hover:text-white inline-flex items-center justify-center gap-1.5"
                      >
                        <ShoppingBag className="w-3.5 h-3.5 text-accent-400" /> Log buy from this store
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : visible.length === 0 ? (
        <div className={`${card} p-8 text-center space-y-2`}>
          <Disc3 className="w-6 h-6 text-slate-500 mx-auto" />
          <p className="text-sm text-slate-300">No matching filament spools</p>
          <p className="text-xs text-slate-500">
            Click Sync AMS to pull loaded trays from your printer, or Log purchase to add new spools & supplier details.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* In Printer (AMS) — rendered ONCE with full controls */}
          {amsSpools.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                  Loaded in Printer (AMS) · {amsSpools.length}
                </h2>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {amsSpools.map(renderSpoolCard)}
              </div>
            </section>
          )}

          {/* On Shelf / Storage — strictly non-AMS spools (zero duplicate cards) */}
          {shelfSpools.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                  On Shelf & Storage · {shelfSpools.length}
                </h2>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {shelfSpools.map(renderSpoolCard)}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Quick Purchase / Edit Spool Modal */}
      {editing && (
        <Modal
          title={editing.id ? 'Edit filament spool' : 'Log filament purchase'}
          onClose={() => setEditing(null)}
          wide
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
                {saving ? (
                  <>
                    <Spinner /> Saving…
                  </>
                ) : editing.id ? (
                  'Save changes'
                ) : (editing.quantity || 1) > 1 ? (
                  `Save ${editing.quantity} spools`
                ) : (
                  'Save purchase'
                )}
              </button>
            </>
          }
        >
          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}

          {/* Saved Suppliers Quick Pick */}
          {vendors.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Quick-fill saved store</p>
              <div className="flex flex-wrap gap-1.5">
                {vendors.slice(0, 8).map((v) => {
                  const active =
                    (editing.vendor_name || '').trim().toLowerCase() === v.name.toLowerCase() &&
                    (editing.vendor_phone || '').trim() === v.phone;
                  return (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() =>
                        setEditing({
                          ...editing,
                          vendor_name: v.name,
                          vendor_phone: v.phone,
                          vendor_url: v.url,
                          brand: editing.brand || v.brands[0] || '',
                        })
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs border inline-flex items-center gap-1.5 transition-colors ${
                        active
                          ? 'bg-accent-950/45 border-accent-500/60 text-accent-200'
                          : 'bg-[#101214] border-[#22272b] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <Store className="w-3 h-3 text-sky-400" />
                      {v.name}
                      {v.phone && <span className="text-[10px] text-slate-500">{v.phone}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Brand Selection (MRU + saved custom brands + instant Add) */}
          <Field label="Brand (most reused appear first)">
            {(() => {
              const typed = (editing.brand || '').trim();
              const typedLower = typed.toLowerCase();
              const exactMatch = typed && brandItems.some((b) => b.label.toLowerCase() === typedLower);
              const filtered = typed
                ? brandItems.filter((b) => b.label.toLowerCase().includes(typedLower) || b.label === editing.brand)
                : brandItems;
              const chips = (filtered.length > 0 ? filtered : brandItems).slice(0, 14);
              return (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap gap-1.5">
                    {chips.map((b) => {
                      const active = (editing.brand || '').trim().toLowerCase() === b.label.toLowerCase();
                      return (
                        <span
                          key={b.label}
                          className={`inline-flex items-center rounded-lg border transition-colors ${
                            active
                              ? 'bg-accent-600 border-accent-500 text-white font-medium'
                              : b.count > 0
                              ? 'bg-[#161b20] border-[#2f3b47] text-slate-200 hover:border-accent-500/60'
                              : 'bg-[#101214] border-[#22272b] text-slate-400 hover:border-slate-500 hover:text-slate-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setEditing({ ...editing, brand: active ? '' : b.label })}
                            className="px-2.5 py-1 text-xs inline-flex items-center gap-1"
                          >
                            <span>{b.label}</span>
                            {b.count > 0 && (
                              <span className={`text-[10px] tabular-nums ${active ? 'text-white/80' : 'text-accent-400'}`}>
                                {b.count}×
                              </span>
                            )}
                          </button>
                          {b.isCustom && !allSpools.some((s) => (s.brand || '').toLowerCase() === b.label.toLowerCase()) && (
                            <button
                              type="button"
                              onClick={() => deleteCustomBrand(b.label)}
                              title={`Remove custom brand "${b.label}"`}
                              className={`pr-1.5 py-1 hover:text-rose-300 ${active ? 'text-white/75' : 'text-slate-500'}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      value={editing.brand || ''}
                      onChange={(e) => setEditing({ ...editing, brand: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && typed && !exactMatch) {
                          e.preventDefault();
                          recordBrandUsage(typed, true, 1);
                          setEditing({ ...editing, brand: typed });
                        }
                      }}
                      placeholder="Type to search or add a new brand (e.g. Kingroon, Soleyin)…"
                      className={inputCls}
                    />
                    {typed && !exactMatch && (
                      <button
                        type="button"
                        onClick={() => {
                          recordBrandUsage(typed, true, 1);
                          setEditing({ ...editing, brand: typed });
                        }}
                        className="px-3 h-10 sm:h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1 shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" /> Save “{typed}”
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </Field>

          {/* Material Chips + Custom */}
          <Field label="Material">
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-1.5">
                {MATERIALS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setEditing({ ...editing, material: m })}
                    className={`px-2 py-1 rounded-lg text-xs border transition-colors ${
                      editing.material === m
                        ? 'bg-accent-600 border-accent-500 text-white font-medium'
                        : 'bg-[#101214] border-[#22272b] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </Field>

          {/* Color & Auto Label */}
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Color">
              <div className="space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    type="color"
                    value={editing.color_hex || '#38bdf8'}
                    onChange={(e) => setEditing({ ...editing, color_hex: e.target.value })}
                    className="w-9 h-9 rounded-lg bg-[#101214] border border-[#2d343b] p-0.5 cursor-pointer shrink-0"
                  />
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.name}
                      onClick={() =>
                        setEditing({
                          ...editing,
                          color_hex: c.hex,
                          color_name:
                            !editing.color_name || COLOR_PRESETS.some((p) => p.name === editing.color_name)
                              ? c.name
                              : editing.color_name,
                        })
                      }
                      className={`w-6 h-6 rounded-full border-2 transition-transform ${
                        editing.color_hex?.toLowerCase() === c.hex ? 'border-white scale-110' : 'border-white/20'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
                <input
                  value={editing.color_name || ''}
                  onChange={(e) => setEditing({ ...editing, color_name: e.target.value })}
                  placeholder="Color name (e.g. Jade White, Charcoal)…"
                  className={inputCls}
                />
              </div>
            </Field>
            <Field label="Spool label (optional — auto-fills from Brand/Material/Color)">
              <input
                value={editing.name || ''}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder={[editing.brand, editing.material, editing.color_name].filter(Boolean).join(' ') || 'e.g. eSUN PETG Black'}
                className={inputCls}
              />
            </Field>
          </div>

          {/* Weight Presets + Quantity + Price & Currency */}
          <div className="grid sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[#101214] border border-[#22272b]">
            <div className="space-y-2">
              <Field label="Spool weight">
                <div className="flex flex-wrap gap-1.5 mb-1.5">
                  {WEIGHT_PRESETS.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() =>
                        setEditing({
                          ...editing,
                          initial_g: w,
                          remaining_g: !editing.id || editing.remaining_g === editing.initial_g ? w : editing.remaining_g,
                        })
                      }
                      className={`px-2 py-1 rounded-md text-xs border tabular-nums ${
                        editing.initial_g === w
                          ? 'bg-accent-600 border-accent-500 text-white font-medium'
                          : 'bg-[#161a1d] border-[#2d343b] text-slate-300'
                      }`}
                    >
                      {w >= 1000 ? `${w / 1000}kg` : `${w}g`}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    value={editing.initial_g ?? 1000}
                    onChange={(e) => setEditing({ ...editing, initial_g: Number(e.target.value) })}
                    className={inputCls}
                    placeholder="Initial (g)"
                  />
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={editing.remaining_g ?? 1000}
                    onChange={(e) => setEditing({ ...editing, remaining_g: Number(e.target.value) })}
                    className={inputCls}
                    placeholder="Remaining (g)"
                  />
                </div>
              </Field>

              {!editing.id && (
                <Field label="Quantity bought">
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setEditing({ ...editing, quantity: q })}
                        className={`px-2.5 py-1 rounded-md text-xs border tabular-nums ${
                          (editing.quantity || 1) === q
                            ? 'bg-accent-600 border-accent-500 text-white font-medium'
                            : 'bg-[#161a1d] border-[#2d343b] text-slate-300'
                        }`}
                      >
                        {q}×
                      </button>
                    ))}
                  </div>
                </Field>
              )}
            </div>

            <div className="space-y-2">
              <Field label="Price per spool & Currency">
                <div className="flex gap-1.5 mb-1.5">
                  {CURRENCIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditing({ ...editing, currency: c })}
                      className={`px-2.5 py-1 rounded-md text-xs border ${
                        (editing.currency || 'USD').toUpperCase() === c
                          ? 'bg-accent-600 border-accent-500 text-white font-medium'
                          : 'bg-[#161a1d] border-[#2d343b] text-slate-300'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={editing.price ?? ''}
                  onChange={(e) => setEditing({ ...editing, price: e.target.value ? Number(e.target.value) : null })}
                  placeholder={editing.currency === 'IRT' ? '950000' : '24.99'}
                  className={inputCls}
                />
              </Field>
              <Field label="Purchase date">
                <DateField
                  value={editing.purchased_on || ''}
                  onChange={(v) => setEditing({ ...editing, purchased_on: v || null })}
                  presets
                />
              </Field>
            </div>
          </div>

          {/* Store / Website / Phone Details */}
          <div className="p-3 rounded-xl bg-[#101214] border border-[#22272b] space-y-2.5">
            <p className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5 text-sky-400" /> Store & Contact Details
            </p>
            <div className="grid sm:grid-cols-3 gap-2.5">
              <Field label="Store / Seller name">
                <input
                  value={editing.vendor_name || ''}
                  onChange={(e) => setEditing({ ...editing, vendor_name: e.target.value })}
                  placeholder="Shop or seller name…"
                  className={inputCls}
                />
              </Field>
              <Field label="Phone number">
                <input
                  type="tel"
                  value={editing.vendor_phone || ''}
                  onChange={(e) => setEditing({ ...editing, vendor_phone: e.target.value })}
                  placeholder="021-… or +1…"
                  className={inputCls}
                />
              </Field>
              <Field label="Website / Product link">
                <input
                  type="url"
                  value={editing.vendor_url || ''}
                  onChange={(e) => setEditing({ ...editing, vendor_url: e.target.value })}
                  placeholder="https://…"
                  className={inputCls}
                />
              </Field>
            </div>
          </div>

          {/* Location Toggle: Shelf vs Loaded in AMS */}
          <div className="p-3 rounded-xl bg-[#101214] border border-[#22272b] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">Location</span>
              <div className="inline-flex bg-[#161a1d] border border-[#2d343b] rounded-lg p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setEditing({ ...editing, printer_id: null, ams_unit: null, ams_slot: null })}
                  className={`px-2.5 py-1 rounded-md ${!amsToggledInModal ? 'bg-accent-600 text-white font-medium' : 'text-slate-400'}`}
                >
                  On Shelf
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditing({
                      ...editing,
                      printer_id: editing.printer_id || printers[0]?.id || null,
                      ams_unit: editing.ams_unit ?? 0,
                      ams_slot: editing.ams_slot ?? 0,
                    })
                  }
                  className={`px-2.5 py-1 rounded-md ${amsToggledInModal ? 'bg-accent-600 text-white font-medium' : 'text-slate-400'}`}
                >
                  Loaded in AMS
                </button>
              </div>
            </div>
            {amsToggledInModal && (
              <div className="grid sm:grid-cols-3 gap-2.5">
                <Field label="Printer">
                  <SelectMenu
                    title="Printer"
                    value={editing.printer_id ? String(editing.printer_id) : ''}
                    onChange={(v) => setEditing({ ...editing, printer_id: v ? Number(v) : null })}
                    options={[
                      { value: '', label: 'Select printer…' },
                      ...printers.map((p) => ({ value: String(p.id), label: p.name })),
                    ]}
                  />
                </Field>
                <Field label="AMS Unit (1-4)">
                  <input
                    type="number"
                    min={1}
                    max={4}
                    value={editing.ams_unit !== null && editing.ams_unit !== undefined ? editing.ams_unit + 1 : 1}
                    onChange={(e) => setEditing({ ...editing, ams_unit: e.target.value ? Number(e.target.value) - 1 : 0 })}
                    className={inputCls}
                  />
                </Field>
                <Field label="AMS Slot (1-4)">
                  <input
                    type="number"
                    min={1}
                    max={4}
                    value={editing.ams_slot !== null && editing.ams_slot !== undefined ? editing.ams_slot + 1 : 1}
                    onChange={(e) => setEditing({ ...editing, ams_slot: e.target.value ? Number(e.target.value) - 1 : 0 })}
                    className={inputCls}
                  />
                </Field>
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Notes (temps, bed, drying…)">
              <textarea
                rows={2}
                value={editing.notes || ''}
                onChange={(e) => setEditing({ ...editing, notes: e.target.value || null })}
                placeholder="Dry at 55°C for 8h, great bed adhesion…"
                className={inputCls}
              />
            </Field>
            <Field label="Bambu filament code / SKU (optional)">
              <input
                value={editing.filament_code || ''}
                onChange={(e) => setEditing({ ...editing, filament_code: e.target.value || null })}
                placeholder="e.g. GFA00 / 13101"
                className={inputCls}
              />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
};
