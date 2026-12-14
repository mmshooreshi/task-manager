import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar as CalendarIcon, ChevronLeft, ChevronRight, Layers, Link2, Plus,
  Clock, Weight, CheckCircle2, Sparkles, Inbox, FolderPlus, Pencil, Trash2, Check, X,
  ZoomIn, ZoomOut, MousePointerClick,
} from 'lucide-react';
import { warmImageUrls } from '../../lib/imageCache';
import {
  consumeGrabFromUrlHash, GrabPayload, normalizeModelUrl, parseGrabPayload, relayGrabToOpenModal,
} from '../../lib/linkImportHelper';
import { FilamentSpool, PlanStatus, Printer, PrintLog, PrintPlanItem } from '../../types';
import { api } from '../../services/api';
import { updateCache, readCache } from '../../services/cache';
import { useApp } from '../../context/AppContext';
import { useUndo } from '../../context/UndoContext';
import { btnPrimary, card } from './ui';
import { fmtDuration, PlanItemModal } from './PlanItemModal';
import { PlanMoveModal } from './PlanMoveModal';
import { BatchLinkImportModal } from './BatchLinkImportModal';
import { PlanCard } from './PlanCard';
import {
  DEFAULT_GROUP_PRESETS,
  GROUP_COLORS,
  StoredGroupMeta,
  ensureGroupInStore,
  getGroupColor,
  mergeGroupCatalog,
  readStoredGroups,
  removeStoredGroup,
  renameStoredGroup,
} from './plannerGroups';
import {
  addDays, fmtShortDay, getMonthGridDays, getWeekDays, sumMetrics, toIsoDate,
} from './plannerUtils';

type CalView = 'month' | 'week' | 'groups' | 'queue';

const DOW_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const URL_CHECK_RE = /https?:\/\/[^\s<>"')\]]+/i;

export const PrintPlannerSection: React.FC<{
  items: PrintPlanItem[];
  logs?: PrintLog[];
  spools: FilamentSpool[];
  printers: Printer[];
  openPlanId?: number | null;
  onClearOpenPlan?: () => void;
  onOpenLog?: (logId: number) => void;
  onChanged: () => void | Promise<void>;
}> = ({ items, logs = [], spools, printers, openPlanId, onClearOpenPlan, onOpenLog, onChanged }) => {
  const { canEdit } = useApp();
  const { pushUndo, notify } = useUndo();
  const todayIso = toIsoDate(new Date());

  const [view, setView] = useState<CalView>('month');
  const [monthZoomedOut, setMonthZoomedOut] = useState(false);
  const [cursorIso, setCursorIso] = useState(todayIso);
  const [selectedDay, setSelectedDay] = useState(todayIso);
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [hideDone, setHideDone] = useState(false);

  // Touch pinch-to-zoom & horizontal swipe refs for mobile calendar
  const pinchDistRef = useRef<number | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  // Custom groups & group management
  const [storedGroups, setStoredGroups] = useState<StoredGroupMeta[]>(() => readStoredGroups());
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupColor, setNewGroupColor] = useState(GROUP_COLORS[0]);
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [dropGroupTarget, setDropGroupTarget] = useState<string | null>(null);

  // Optimistic local overrides during drag-drop / quick status
  const [optimistic, setOptimistic] = useState<Record<number, Partial<PrintPlanItem>>>({});
  const [deletedIds, setDeletedIds] = useState<Set<number>>(() => new Set());
  const [dragId, setDragId] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null); // 'backlog' or ISO date
  const [urlDropBanner, setUrlDropBanner] = useState(false);

  // Modals & Mobile Tap-to-Place
  const [editing, setEditing] = useState<Partial<PrintPlanItem> | null>(null);
  const [moveSheetItem, setMoveSheetItem] = useState<PrintPlanItem | null>(null);
  const [movingItem, setMovingItem] = useState<PrintPlanItem | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchInitialText, setBatchInitialText] = useState('');
  const [batchDefaultDate, setBatchDefaultDate] = useState('');

  // Silently pre-cache all external print thumbnails in browser CacheStorage (0 server storage)
  useEffect(() => {
    warmImageUrls(items.map((it) => it.image_url));
  }, [items]);

  // Accept 1-click Bookmarklet #grab=... deep-link imports:
  // 1) Relay to any already-open PlanItemModal tab via BroadcastChannel (even when COOP severs window.opener)
  // 2) Otherwise merge into matching existing PrintPlanItem in Edit mode if that URL already exists!
  const [pendingGrab, setPendingGrab] = useState<GrabPayload | null>(() => consumeGrabFromUrlHash());

  useEffect(() => {
    if (!pendingGrab) return;
    let cancelled = false;
    let waitTimer: ReturnType<typeof setTimeout> | null = null;

    const run = async () => {
      const relayed = await relayGrabToOpenModal(pendingGrab);
      if (cancelled) return;
      if (relayed) {
        setPendingGrab(null);
        notify('Sent grabbed details to your open Planner tab ✓');
        try { window.close(); } catch {}
        return;
      }

      // If hub:plan hasn't loaded into memory yet on a cold tab, wait briefly before assuming no existing match
      if (items.length === 0 && readCache('hub:plan') === undefined) {
        waitTimer = setTimeout(() => {
          if (!cancelled) void processGrab();
        }, 650);
        return;
      }
      await processGrab();
    };

    const processGrab = async () => {
      if (cancelled) return;
      const normTarget = normalizeModelUrl(pendingGrab.url);
      const existing = items.find((it) => normTarget && normalizeModelUrl(it.source_url) === normTarget);
      let meta: Partial<PrintPlanItem> & { description?: string; images?: string[] } = {};
      try {
        const parsed = await parseGrabPayload(pendingGrab);
        meta = {
          source_url: parsed.source_url || pendingGrab.url,
          title: parsed.title || pendingGrab.title,
          notes: (parsed.description || pendingGrab.description || '').slice(0, 260) || undefined,
          image_url: parsed.image_url || pendingGrab.images?.[0] || null,
          image_candidates: parsed.images || pendingGrab.images || [],
          est_duration_min: parsed.est_duration_min,
          est_filament_g: parsed.est_filament_g,
          material: parsed.material,
        };
      } catch {
        meta = {
          source_url: pendingGrab.url,
          title: pendingGrab.title,
          image_url: pendingGrab.images?.[0] || null,
          image_candidates: pendingGrab.images || [],
        };
      }
      if (cancelled) return;
      setPendingGrab(null);

      if (existing) {
        const mergedImgs = Array.from(
          new Set([...(meta.image_candidates || []), ...(existing.image_candidates || [])])
        ).slice(0, 16);
        setEditing({
          ...existing,
          title: existing.title?.trim() ? existing.title : (meta.title || existing.title),
          image_url: existing.image_url || meta.image_url || mergedImgs[0] || null,
          image_candidates: mergedImgs,
          est_duration_min: existing.est_duration_min ?? meta.est_duration_min,
          est_filament_g: existing.est_filament_g ?? meta.est_filament_g,
          material: existing.material || meta.material,
          notes: existing.notes?.trim() ? existing.notes : (meta.notes || existing.notes),
        });
      } else {
        setEditing({
          ...meta,
          scheduled_date: selectedDay,
          group_name: groupFilter !== 'ALL' ? groupFilter : 'General',
        });
      }
    };

    void run();
    return () => {
      cancelled = true;
      if (waitTimer) clearTimeout(waitTimer);
    };
  }, [pendingGrab, items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Open specific plan item when jumped from a linked Print Log
  useEffect(() => {
    if (!openPlanId) return;
    const match = items.find((it) => it.id === openPlanId);
    if (match) {
      setEditing(match);
      onClearOpenPlan?.();
    }
  }, [openPlanId, items, onClearOpenPlan]);

  const logsByPlanId = useMemo(() => {
    const map = new Map<number, PrintLog[]>();
    for (const lg of logs) {
      if (!lg.plan_item_id) continue;
      const arr = map.get(lg.plan_item_id);
      if (arr) arr.push(lg);
      else map.set(lg.plan_item_id, [lg]);
    }
    return map;
  }, [logs]);

  // Prune deletedIds once server list confirms removal
  useEffect(() => {
    if (deletedIds.size === 0) return;
    const itemIdSet = new Set(items.map((x) => x.id));
    let anyMissing = false;
    deletedIds.forEach((id) => {
      if (!itemIdSet.has(id)) anyMissing = true;
    });
    if (anyMissing) {
      setDeletedIds((prev) => {
        const next = new Set<number>();
        prev.forEach((id) => {
          if (itemIdSet.has(id)) next.add(id);
        });
        return next;
      });
    }
  }, [items, deletedIds]);

  const mergedItems = useMemo(
    () =>
      items
        .filter((it) => !deletedIds.has(it.id))
        .map((it) => (optimistic[it.id] ? { ...it, ...optimistic[it.id] } : it)),
    [items, optimistic, deletedIds]
  );

  const groupCatalog = useMemo(
    () => mergeGroupCatalog(mergedItems.map((it) => it.group_name || 'General'), storedGroups),
    [mergedItems, storedGroups]
  );

  const groups = useMemo(() => {
    const map = new Map<string, PrintPlanItem[]>();
    for (const g of groupCatalog) map.set(g.name, []);
    for (const it of mergedItems) {
      const gName = it.group_name || 'General';
      const existingKey = Array.from(map.keys()).find((k) => k.toLowerCase() === gName.toLowerCase());
      const key = existingKey || gName;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(it);
    }
    return Array.from(map.entries());
  }, [mergedItems, groupCatalog]);

  const visibleItems = useMemo(
    () =>
      mergedItems.filter((it) => {
        if (groupFilter !== 'ALL' && (it.group_name || 'General') !== groupFilter) return false;
        if (hideDone && (it.status === 'printed' || it.status === 'skipped')) return false;
        return true;
      }),
    [mergedItems, groupFilter, hideDone]
  );

  const byDate = useMemo(() => {
    const map = new Map<string, PrintPlanItem[]>();
    const backlog: PrintPlanItem[] = [];
    for (const it of visibleItems) {
      if (!it.scheduled_date) {
        backlog.push(it);
      } else {
        if (!map.has(it.scheduled_date)) map.set(it.scheduled_date, []);
        map.get(it.scheduled_date)!.push(it);
      }
    }
    return { map, backlog };
  }, [visibleItems]);

  const totals = useMemo(() => sumMetrics(visibleItems), [visibleItems]);

  const cursorDate = new Date(`${cursorIso}T12:00:00`);
  const monthGrid = useMemo(
    () => getMonthGridDays(cursorDate.getFullYear(), cursorDate.getMonth()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cursorIso.slice(0, 7)]
  );
  const weekDays = useMemo(() => getWeekDays(cursorIso), [cursorIso]);

  const stepPeriod = (dir: -1 | 1) => {
    if (view === 'month') {
      const d = new Date(cursorDate.getFullYear(), cursorDate.getMonth() + dir, 1, 12, 0, 0);
      setCursorIso(toIsoDate(d));
    } else {
      setCursorIso(addDays(cursorIso, dir * 7));
    }
  };

  const setStatus = async (item: PrintPlanItem, status: PlanStatus) => {
    const prevStatus = item.status;
    const prevList = items;
    setOptimistic((prev) => ({ ...prev, [item.id]: { status } }));
    updateCache<PrintPlanItem[]>('hub:plan', (list) =>
      (list ?? prevList).map((x) => (x.id === item.id ? { ...x, status } : x))
    );
    try {
      const saved = await api.hub.savePlanItem({ id: item.id, status });
      updateCache<PrintPlanItem[]>('hub:plan', (list) =>
        (list ?? prevList).map((x) => (x.id === saved.id ? saved : x))
      );
      pushUndo({
        label: `Marked "${item.title}" as ${status}`,
        undo: async () => {
          updateCache<PrintPlanItem[]>('hub:plan', (list) =>
            (list ?? []).map((x) => (x.id === item.id ? { ...x, status: prevStatus } : x))
          );
          const restored = await api.hub.savePlanItem({ id: item.id, status: prevStatus });
          updateCache<PrintPlanItem[]>('hub:plan', (list) =>
            (list ?? []).map((x) => (x.id === restored.id ? restored : x))
          );
          await onChanged();
        },
      });
      await onChanged();
    } catch {
      updateCache<PrintPlanItem[]>('hub:plan', () => prevList);
    } finally {
      setOptimistic((prev) => {
        const n = { ...prev };
        delete n[item.id];
        return n;
      });
    }
  };

  const postponeOneDay = async (item: PrintPlanItem) => {
    const base = item.scheduled_date || todayIso;
    const nextDate = addDays(base, 1);
    const prevStatus = item.status;
    const prevDate = item.scheduled_date || null;
    const prevPostponed = item.postponed_to || null;
    const prevList = items;
    const patch = { status: 'postponed' as PlanStatus, postponed_to: nextDate, scheduled_date: nextDate };
    setOptimistic((prev) => ({ ...prev, [item.id]: patch }));
    updateCache<PrintPlanItem[]>('hub:plan', (list) =>
      (list ?? prevList).map((x) => (x.id === item.id ? { ...x, ...patch } : x))
    );
    try {
      const saved = await api.hub.savePlanItem({
        id: item.id,
        status: 'postponed',
        postponed_to: nextDate,
        scheduled_date: nextDate,
      });
      updateCache<PrintPlanItem[]>('hub:plan', (list) =>
        (list ?? prevList).map((x) => (x.id === saved.id ? saved : x))
      );
      pushUndo({
        label: `Postponed "${item.title}" to ${nextDate}`,
        undo: async () => {
          updateCache<PrintPlanItem[]>('hub:plan', (list) =>
            (list ?? []).map((x) =>
              x.id === item.id
                ? { ...x, status: prevStatus, scheduled_date: prevDate, postponed_to: prevPostponed }
                : x
            )
          );
          const restored = await api.hub.savePlanItem({
            id: item.id,
            status: prevStatus,
            scheduled_date: prevDate,
            postponed_to: prevPostponed,
          });
          updateCache<PrintPlanItem[]>('hub:plan', (list) =>
            (list ?? []).map((x) => (x.id === restored.id ? restored : x))
          );
          await onChanged();
        },
      });
      await onChanged();
    } catch {
      updateCache<PrintPlanItem[]>('hub:plan', () => prevList);
    } finally {
      setOptimistic((prev) => {
        const n = { ...prev };
        delete n[item.id];
        return n;
      });
    }
  };

  const removeItem = async (item: PrintPlanItem) => {
    const prevList = items;
    setDeletedIds((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });
    updateCache<PrintPlanItem[]>('hub:plan', (list) =>
      (list ?? prevList).filter((x) => x.id !== item.id)
    );
    try {
      await api.hub.deletePlanItem(item.id);
      pushUndo({
        label: `Removed "${item.title}" from planner`,
        undo: async () => {
          const recreated = await api.hub.savePlanItem({
            title: item.title,
            group_name: item.group_name,
            source_url: item.source_url,
            image_url: item.image_url,
            image_candidates: item.image_candidates,
            scheduled_date: item.scheduled_date,
            scheduled_time: item.scheduled_time,
            status: item.status,
            est_duration_min: item.est_duration_min,
            est_filament_g: item.est_filament_g,
            material: item.material,
            color_hex: item.color_hex,
            spool_id: item.spool_id,
            printer_id: item.printer_id,
            notes: item.notes,
          });
          setDeletedIds((prev) => {
            const next = new Set(prev);
            next.delete(item.id);
            next.delete(recreated.id);
            return next;
          });
          updateCache<PrintPlanItem[]>('hub:plan', (list) => [recreated, ...(list ?? [])]);
          await onChanged();
        },
      });
      await onChanged();
    } catch {
      setDeletedIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      updateCache<PrintPlanItem[]>('hub:plan', () => prevList);
    }
  };

  const handleCardDragStart = (e: React.DragEvent, item: PrintPlanItem) => {
    setDragId(item.id);
    e.dataTransfer.setData('application/x-plan-id', String(item.id));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleContainerDragOver = (e: React.DragEvent, targetKey: string) => {
    if (!canEdit) return;
    e.preventDefault();
    if (e.dataTransfer.types.includes('application/x-plan-id')) {
      setDropTarget(targetKey);
    } else if (
      e.dataTransfer.types.includes('text/uri-list') ||
      e.dataTransfer.types.includes('text/plain')
    ) {
      setDropTarget(targetKey);
      setUrlDropBanner(true);
    }
  };

  const moveItemToDate = async (id: number, targetDate: string | null) => {
    const prevItem = items.find((x) => x.id === id);
    const prevList = items;
    const targetList = targetDate ? byDate.map.get(targetDate) || [] : byDate.backlog;
    const nextOrder = targetList.length;
    setMovingItem(null);
    if (targetDate) {
      setSelectedDay(targetDate);
      if (targetDate.slice(0, 7) !== cursorIso.slice(0, 7)) {
        setCursorIso(targetDate);
      }
    }
    setOptimistic((prev) => ({ ...prev, [id]: { scheduled_date: targetDate, order_index: nextOrder } }));
    updateCache<PrintPlanItem[]>('hub:plan', (list) =>
      (list ?? prevList).map((x) => (x.id === id ? { ...x, scheduled_date: targetDate, order_index: nextOrder } : x))
    );
    try {
      await api.hub.reorderPlan([{ id, scheduled_date: targetDate, order_index: nextOrder }]);
      if (prevItem) {
        const prevDate = prevItem.scheduled_date ?? null;
        const prevOrder = prevItem.order_index ?? 0;
        pushUndo({
          label: `Moved "${prevItem.title}" to ${targetDate || 'Queue'}`,
          undo: async () => {
            updateCache<PrintPlanItem[]>('hub:plan', (list) =>
              (list ?? []).map((x) =>
                x.id === id ? { ...x, scheduled_date: prevDate, order_index: prevOrder } : x
              )
            );
            await api.hub.reorderPlan([{ id, scheduled_date: prevDate, order_index: prevOrder }]);
            await onChanged();
          },
        });
      }
      await onChanged();
    } catch {
      updateCache<PrintPlanItem[]>('hub:plan', () => prevList);
    } finally {
      setOptimistic((prev) => {
        const n = { ...prev };
        delete n[id];
        return n;
      });
    }
  };

  const handleContainerDrop = async (e: React.DragEvent, targetDate: string | null) => {
    e.preventDefault();
    setDropTarget(null);
    setUrlDropBanner(false);
    if (!canEdit) return;

    const rawId = e.dataTransfer.getData('application/x-plan-id');
    const id = rawId ? Number(rawId) : dragId;
    setDragId(null);

    if (id) {
      await moveItemToDate(id, targetDate);
      return;
    }

    // Dropped external URLs from browser/clipboard
    const uri = e.dataTransfer.getData('text/uri-list') || '';
    const plain = e.dataTransfer.getData('text/plain') || '';
    const text = [uri, plain].filter(Boolean).join('\n').trim();
    if (URL_CHECK_RE.test(text)) {
      setBatchInitialText(text);
      setBatchDefaultDate(targetDate || '');
      setBatchOpen(true);
    }
  };

  const handleCreateGroup = (nameOverride?: string, colorOverride?: string) => {
    const clean = (nameOverride ?? newGroupName).trim();
    if (!clean) return;
    setStoredGroups(ensureGroupInStore(clean, colorOverride ?? newGroupColor));
    if (!nameOverride) {
      setNewGroupName('');
      setNewGroupOpen(false);
    }
  };

  const handleCycleColor = (groupName: string) => {
    const cur = getGroupColor(groupName, storedGroups);
    const idx = GROUP_COLORS.indexOf(cur);
    const next = GROUP_COLORS[(idx + 1) % GROUP_COLORS.length];
    setStoredGroups(ensureGroupInStore(groupName, next));
  };

  const handleRenameGroup = async (oldName: string, nextRaw: string) => {
    const nextName = nextRaw.trim();
    setRenamingGroup(null);
    if (!nextName || nextName === oldName) return;
    setStoredGroups(renameStoredGroup(oldName, nextName));
    if (groupFilter === oldName) setGroupFilter(nextName);
    const affected = mergedItems.filter((it) => (it.group_name || 'General') === oldName);
    if (affected.length === 0) return;
    updateCache<PrintPlanItem[]>('hub:plan', (list) =>
      (list ?? items).map((x) => ((x.group_name || 'General') === oldName ? { ...x, group_name: nextName } : x))
    );
    await Promise.all(
      affected.map((it) => api.hub.savePlanItem({ id: it.id, group_name: nextName }).catch(() => null))
    );
    await onChanged();
  };

  const handleDeleteGroup = async (groupName: string) => {
    if (groupName === 'General') return;
    const affected = mergedItems.filter((it) => (it.group_name || 'General') === groupName);
    setStoredGroups(removeStoredGroup(groupName));
    if (groupFilter === groupName) setGroupFilter('ALL');
    if (affected.length > 0) {
      updateCache<PrintPlanItem[]>('hub:plan', (list) =>
        (list ?? items).map((x) =>
          (x.group_name || 'General') === groupName ? { ...x, group_name: 'General' } : x
        )
      );
      await Promise.all(
        affected.map((it) => api.hub.savePlanItem({ id: it.id, group_name: 'General' }).catch(() => null))
      );
      pushUndo({
        label: `Removed group "${groupName}" (moved ${affected.length} prints to General)`,
        undo: async () => {
          setStoredGroups(ensureGroupInStore(groupName));
          updateCache<PrintPlanItem[]>('hub:plan', (list) =>
            (list ?? []).map((x) =>
              affected.some((a) => a.id === x.id) ? { ...x, group_name: groupName } : x
            )
          );
          await Promise.all(
            affected.map((it) => api.hub.savePlanItem({ id: it.id, group_name: groupName }).catch(() => null))
          );
          await onChanged();
        },
      });
      await onChanged();
    }
  };

  const moveItemToGroup = async (itemId: number, targetGroup: string) => {
    const prevItem = mergedItems.find((x) => x.id === itemId);
    if (!prevItem) return;
    const prevGroup = prevItem.group_name || 'General';
    if (prevGroup === targetGroup) return;
    setStoredGroups(ensureGroupInStore(targetGroup));
    const prevList = items;
    setOptimistic((prev) => ({ ...prev, [itemId]: { group_name: targetGroup } }));
    updateCache<PrintPlanItem[]>('hub:plan', (list) =>
      (list ?? prevList).map((x) => (x.id === itemId ? { ...x, group_name: targetGroup } : x))
    );
    try {
      const saved = await api.hub.savePlanItem({ id: itemId, group_name: targetGroup });
      updateCache<PrintPlanItem[]>('hub:plan', (list) =>
        (list ?? prevList).map((x) => (x.id === saved.id ? saved : x))
      );
      pushUndo({
        label: `Moved "${prevItem.title}" to group "${targetGroup}"`,
        undo: async () => {
          updateCache<PrintPlanItem[]>('hub:plan', (list) =>
            (list ?? []).map((x) => (x.id === itemId ? { ...x, group_name: prevGroup } : x))
          );
          await api.hub.savePlanItem({ id: itemId, group_name: prevGroup });
          await onChanged();
        },
      });
      await onChanged();
    } catch {
      updateCache<PrintPlanItem[]>('hub:plan', () => prevList);
    } finally {
      setOptimistic((prev) => {
        const n = { ...prev };
        delete n[itemId];
        return n;
      });
    }
  };

  const openBatch = (prefill = '', date = '') => {
    setBatchInitialText(prefill);
    setBatchDefaultDate(date);
    setBatchOpen(true);
  };

  const handleCalTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchDistRef.current = Math.hypot(dx, dy);
      swipeStartRef.current = null;
    } else if (e.touches.length === 1) {
      swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
  };

  const handleCalTouchMove = (e: React.TouchEvent) => {
    if (view !== 'month' || e.touches.length !== 2 || pinchDistRef.current === null) return;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.hypot(dx, dy);
    const ratio = dist / pinchDistRef.current;
    if (ratio < 0.8) {
      setMonthZoomedOut(true);
      pinchDistRef.current = dist;
    } else if (ratio > 1.22) {
      setMonthZoomedOut(false);
      pinchDistRef.current = dist;
    }
  };

  const handleCalTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) pinchDistRef.current = null;
    if (!swipeStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - swipeStartRef.current.x;
    const dy = e.changedTouches[0].clientY - swipeStartRef.current.y;
    swipeStartRef.current = null;
    if (Math.abs(dx) > 68 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      stepPeriod(dx < 0 ? 1 : -1);
    }
  };

  const monthTitle = cursorDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const monthShortTitle = cursorDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const selectedDayItems = byDate.map.get(selectedDay) || [];
  const selectedDaySum = sumMetrics(selectedDayItems);

  const openNewOnDay = (iso: string) =>
    setEditing({
      scheduled_date: iso,
      group_name: groupFilter !== 'ALL' ? groupFilter : 'General',
    });

  return (
    <div
      className="space-y-3 sm:space-y-4 overflow-x-clip"
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setUrlDropBanner(false);
          setDropTarget(null);
        }
      }}
    >
      {/* Compact Mobile Stats Pill Strip (< sm) + Full KPI Cards (sm+) */}
      <div className="flex sm:hidden items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#161a1d] border border-[#22272b] text-[11px] overflow-x-auto scrollbar-none">
        <span className="inline-flex items-center gap-1 text-slate-200 font-semibold whitespace-nowrap tabular-nums">
          <Layers className="w-3.5 h-3.5 text-sky-400" />
          {totals.pendingCount} queued
        </span>
        <span className="text-slate-600">·</span>
        <span className="inline-flex items-center gap-1 text-slate-300 whitespace-nowrap tabular-nums">
          <Clock className="w-3.5 h-3.5 text-amber-400" />
          {fmtDuration(totals.minutes)}
        </span>
        <span className="text-slate-600">·</span>
        <span className="inline-flex items-center gap-1 text-slate-300 whitespace-nowrap tabular-nums">
          <Weight className="w-3.5 h-3.5 text-accent-400" />
          {totals.grams >= 1000 ? `${(totals.grams / 1000).toFixed(2)}kg` : `${totals.grams}g`}
        </span>
        <span className="text-slate-600">·</span>
        <span className="inline-flex items-center gap-1 text-emerald-300 whitespace-nowrap tabular-nums">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          {totals.printedCount}
        </span>
      </div>

      <div className="hidden sm:flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2 flex-1 min-w-[260px]">
          <div className={`${card} px-3 py-2 flex items-center gap-2`}>
            <Layers className="w-4 h-4 text-sky-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-white tabular-nums">{totals.pendingCount} queued</p>
              <p className="text-[11px] text-slate-500">active jobs</p>
            </div>
          </div>
          <div className={`${card} px-3 py-2 flex items-center gap-2`}>
            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-white tabular-nums">{fmtDuration(totals.minutes)}</p>
              <p className="text-[11px] text-slate-500">est. print time</p>
            </div>
          </div>
          <div className={`${card} px-3 py-2 flex items-center gap-2`}>
            <Weight className="w-4 h-4 text-accent-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-white tabular-nums">
                {totals.grams >= 1000 ? `${(totals.grams / 1000).toFixed(2)} kg` : `${totals.grams} g`}
              </p>
              <p className="text-[11px] text-slate-500">est. filament</p>
            </div>
          </div>
          <div className={`${card} px-3 py-2 flex items-center gap-2`}>
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-white tabular-nums">{totals.printedCount} printed</p>
              <p className="text-[11px] text-slate-500">completed</p>
            </div>
          </div>
        </div>

        {canEdit && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openBatch('', selectedDay)}
              className="inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 h-8 rounded-lg bg-[#161a1d] border border-[#2d343b] hover:border-accent-500/60 text-slate-200 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-accent-400" /> Batch links
            </button>
            <button
              type="button"
              onClick={() => openNewOnDay(selectedDay)}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" /> Plan print
            </button>
          </div>
        )}
      </div>

      {/* Drop links hint banner */}
      {urlDropBanner && (
        <div className="rounded-xl border-2 border-dashed border-accent-400 bg-accent-950/30 px-4 py-3 text-xs text-accent-200 flex items-center gap-2">
          <Link2 className="w-4 h-4 shrink-0" />
          Drop links onto any day (or the queue) to auto-fetch photos, titles &amp; print estimates!
        </div>
      )}

      {/* Tap-to-place active move banner (for mobile touch scheduling) */}
      {movingItem && (
        <div className="sticky top-1 z-20 rounded-xl border border-accent-500/60 bg-accent-950/90 backdrop-blur px-3 py-2.5 flex items-center justify-between gap-2 shadow-lg">
          <div className="flex items-center gap-2 min-w-0">
            <MousePointerClick className="w-4 h-4 text-accent-400 shrink-0 animate-pulse" />
            <p className="text-xs text-white truncate">
              Tap a day to move <span className="font-semibold text-accent-300">“{movingItem.title}”</span>
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => moveItemToDate(movingItem.id, null)}
              className="px-2.5 h-8 rounded-lg bg-[#161a1d] border border-[#2d343b] text-[11px] font-medium text-slate-200"
            >
              To Queue
            </button>
            <button
              type="button"
              onClick={() => setMovingItem(null)}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
              aria-label="Cancel move"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Controls Row 1: Period Nav + Zoom Out + Mobile Add Actions */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => stepPeriod(-1)}
              aria-label="Previous"
              className="p-2 sm:p-1.5 rounded-lg bg-[#161a1d] border border-[#22272b] text-slate-300 hover:text-white shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCursorIso(todayIso);
                setSelectedDay(todayIso);
              }}
              className="px-2.5 sm:px-3 h-8 rounded-lg bg-[#161a1d] border border-[#22272b] text-xs font-medium text-slate-200 hover:border-slate-500 shrink-0"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => stepPeriod(1)}
              aria-label="Next"
              className="p-2 sm:p-1.5 rounded-lg bg-[#161a1d] border border-[#22272b] text-slate-300 hover:text-white shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <h2 className="text-xs sm:text-sm font-semibold text-white ml-1 truncate">
              <span className="sm:hidden">{monthShortTitle}</span>
              <span className="hidden sm:inline">{monthTitle}</span>
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {view === 'month' && (
              <button
                type="button"
                onClick={() => setMonthZoomedOut((z) => !z)}
                title={monthZoomedOut ? 'Zoom in for detailed cells' : 'Zoom out to fit full month'}
                aria-pressed={monthZoomedOut}
                className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border text-xs font-medium transition-colors ${
                  monthZoomedOut
                    ? 'border-accent-500/60 bg-accent-950/40 text-accent-300'
                    : 'border-[#22272b] bg-[#161a1d] text-slate-300 hover:text-white'
                }`}
              >
                {monthZoomedOut ? <ZoomIn className="w-3.5 h-3.5" /> : <ZoomOut className="w-3.5 h-3.5" />}
                <span className="hidden xs:inline">{monthZoomedOut ? 'Zoom in' : 'Fit month'}</span>
              </button>
            )}
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => openBatch('', selectedDay)}
                  title="Batch import links"
                  className="sm:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#161a1d] border border-[#2d343b] text-accent-400"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => openNewOnDay(selectedDay)}
                  title="Plan print"
                  className="sm:hidden inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-accent-600 text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </>
            )}
          </div>
        </div>

        {/* Controls Row 2: View Switcher + Hide done */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1 sm:flex-initial grid grid-cols-4 sm:flex items-center bg-[#161a1d] border border-[#22272b] rounded-xl sm:rounded-lg p-0.5 text-xs">
            {(
              [
                ['month', 'Month'],
                ['week', 'Week'],
                ['groups', 'Groups'],
                ['queue', `Queue${byDate.backlog.length ? ` (${byDate.backlog.length})` : ''}`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg sm:rounded-md font-medium transition-colors text-center truncate ${
                  view === id ? 'bg-accent-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setHideDone((h) => !h)}
            aria-pressed={hideDone}
            className={`px-2.5 h-8 rounded-lg border text-xs whitespace-nowrap transition-colors shrink-0 ${
              hideDone
                ? 'border-accent-500/60 bg-accent-950/30 text-accent-300'
                : 'border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'
            }`}
          >
            {hideDone ? 'Hiding done' : 'Hide done'}
          </button>
        </div>
      </div>

      {/* Group Filter Pills (also Drag & Drop Targets + Quick Create) */}
      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
        <button
          type="button"
          onClick={() => setGroupFilter('ALL')}
          className={`px-2.5 h-7 rounded-lg text-xs whitespace-nowrap border transition-colors ${
            groupFilter === 'ALL'
              ? 'border-accent-500/60 bg-accent-950/30 text-white'
              : 'border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'
          }`}
        >
          All groups ({mergedItems.length})
        </button>
        {groups.map(([g, list]) => {
          const m = sumMetrics(list);
          const gColor = getGroupColor(g, storedGroups);
          const isDropHover = dropGroupTarget === g;
          return (
            <button
              key={g}
              type="button"
              onClick={() => setGroupFilter(groupFilter === g ? 'ALL' : g)}
              onDragOver={(e) => {
                if (!canEdit || !e.dataTransfer.types.includes('application/x-plan-id')) return;
                e.preventDefault();
                setDropGroupTarget(g);
              }}
              onDragLeave={() => setDropGroupTarget((cur) => (cur === g ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                setDropGroupTarget(null);
                const rawId = e.dataTransfer.getData('application/x-plan-id');
                const id = rawId ? Number(rawId) : dragId;
                setDragId(null);
                if (id) moveItemToGroup(id, g);
              }}
              className={`px-2.5 h-7 rounded-lg text-xs whitespace-nowrap border transition-colors inline-flex items-center gap-1.5 ${
                isDropHover
                  ? 'border-accent-400 ring-2 ring-accent-500/40 bg-accent-950/40 text-white'
                  : groupFilter === g
                  ? 'border-accent-500/60 bg-accent-950/30 text-white'
                  : 'border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'
              }`}
              title="Click to filter, or drag a card here to move to this group"
            >
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: gColor }} />
              <span>{g}</span>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {list.length}{m.minutes > 0 ? ` · ${fmtDuration(m.minutes)}` : ''}
              </span>
            </button>
          );
        })}

        {canEdit && (
          newGroupOpen ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateGroup();
              }}
              className="inline-flex items-center gap-1 bg-[#161a1d] border border-accent-500/50 rounded-lg px-2 h-7 shrink-0"
            >
              <button
                type="button"
                onClick={() => {
                  const idx = GROUP_COLORS.indexOf(newGroupColor);
                  setNewGroupColor(GROUP_COLORS[(idx + 1) % GROUP_COLORS.length]);
                }}
                title="Change color"
                className="w-3 h-3 rounded-full shrink-0 border border-white/25"
                style={{ backgroundColor: newGroupColor }}
              />
              <input
                autoFocus
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setNewGroupOpen(false);
                    setNewGroupName('');
                  }
                }}
                placeholder="New group name…"
                className="w-28 bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none"
              />
              <button type="submit" className="text-emerald-400 hover:text-emerald-300" aria-label="Add group">
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewGroupOpen(false);
                  setNewGroupName('');
                }}
                className="text-slate-500 hover:text-slate-300"
                aria-label="Cancel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setNewGroupOpen(true)}
              className="px-2.5 h-7 rounded-lg text-xs whitespace-nowrap border border-dashed border-[#2d343b] hover:border-accent-500/60 bg-[#101214] text-slate-300 hover:text-white inline-flex items-center gap-1 shrink-0"
            >
              <FolderPlus className="w-3.5 h-3.5 text-accent-400" /> New group
            </button>
          )
        )}
      </div>

      {/* Main Split: Calendar/Views + Unscheduled Queue */}
      <div className="grid xl:grid-cols-[1fr_310px] gap-4 items-start">
        <div className="min-w-0 space-y-3">
          {/* RESPONSIVE MONTH CALENDAR (fits mobile + desktop, supports Fit-Month zoom & pinch) */}
          {view === 'month' && (
            <div className="space-y-3">
              <div
                onTouchStart={handleCalTouchStart}
                onTouchMove={handleCalTouchMove}
                onTouchEnd={handleCalTouchEnd}
                className="rounded-2xl border border-[#22272b] bg-[#101214] overflow-hidden select-none touch-pan-y"
              >
                <div className="grid grid-cols-7 border-b border-[#22272b] bg-[#161a1d]">
                  {DOW_LABELS.map((d) => (
                    <div
                      key={d}
                      className="px-1 sm:px-2.5 py-1.5 sm:py-2 text-center sm:text-left text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-slate-400 border-r last:border-r-0 border-[#22272b]"
                    >
                      <span className="sm:hidden">{d.slice(0, 1)}</span>
                      <span className="hidden sm:inline">{d}</span>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7">
                  {monthGrid.map((iso) => {
                    const inMonth = Number(iso.slice(5, 7)) === cursorDate.getMonth() + 1;
                    const isToday = iso === todayIso;
                    const isSelected = iso === selectedDay;
                    const dayItems = byDate.map.get(iso) || [];
                    const daySum = sumMetrics(dayItems);
                    const isOver = dropTarget === iso;
                    const loadRatio = Math.min(1, daySum.minutes / 480);

                    return (
                      <div
                        key={iso}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          if (movingItem) {
                            moveItemToDate(movingItem.id, iso);
                          } else {
                            setSelectedDay(iso);
                            if (!inMonth) setCursorIso(iso);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (movingItem) moveItemToDate(movingItem.id, iso);
                            else setSelectedDay(iso);
                          }
                        }}
                        onDragOver={(e) => handleContainerDragOver(e, iso)}
                        onDrop={(e) => handleContainerDrop(e, iso)}
                        className={`group/cell relative border-b border-r border-[#22272b] flex flex-col gap-0.5 sm:gap-1 transition-colors cursor-pointer ${
                          monthZoomedOut
                            ? 'min-h-[42px] sm:min-h-[68px] p-1'
                            : 'min-h-[58px] sm:min-h-[82px] md:min-h-[145px] p-1 sm:p-1.5'
                        } ${
                          isOver || (movingItem && isSelected)
                            ? 'bg-accent-950/35 ring-1 ring-inset ring-accent-400'
                            : isSelected
                            ? 'bg-accent-950/20 ring-1 ring-inset ring-accent-500/60 md:ring-0 md:bg-[#101214]'
                            : inMonth
                            ? 'bg-[#101214]'
                            : 'bg-[#0d1013] opacity-55'
                        }`}
                      >
                        <div className="flex items-center justify-between px-0.5 sm:px-1">
                          <span
                            className={`text-[11px] sm:text-xs font-semibold tabular-nums px-1 sm:px-1.5 py-0.5 rounded-md leading-none ${
                              isToday
                                ? 'bg-accent-600 text-white'
                                : isSelected
                                ? 'bg-white/10 text-white md:bg-transparent md:text-slate-200'
                                : inMonth
                                ? 'text-slate-200'
                                : 'text-slate-600'
                            }`}
                          >
                            {Number(iso.slice(8, 10))}
                          </span>

                          <div className="flex items-center gap-0.5 sm:gap-1">
                            {dayItems.length > 0 && (
                              <span
                                className={`text-[9px] sm:text-[10px] tabular-nums ${
                                  monthZoomedOut ? 'text-accent-300 font-semibold' : 'text-slate-400'
                                }`}
                              >
                                <span className="md:hidden">
                                  {monthZoomedOut ? dayItems.length : daySum.minutes > 0 ? fmtDuration(daySum.minutes) : dayItems.length}
                                </span>
                                <span className="hidden md:inline">
                                  {fmtDuration(daySum.minutes)}
                                  {!monthZoomedOut && daySum.grams > 0 ? ` · ${Math.round(daySum.grams)}g` : ''}
                                </span>
                              </span>
                            )}
                            {canEdit && !movingItem && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openNewOnDay(iso);
                                }}
                                aria-label={`Plan print on ${iso}`}
                                className="hidden md:inline-flex opacity-0 group-hover/cell:opacity-100 p-0.5 rounded text-slate-400 hover:text-white hover:bg-[#22272b] transition-opacity"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Compact/Zoomed-Out Indicators (always visible on mobile & zoomed-out desktop) */}
                        <div className={`${monthZoomedOut ? 'flex' : 'flex md:hidden'} flex-col gap-0.5 flex-1 justify-end`}>
                          {monthZoomedOut ? (
                            <div className="flex flex-wrap items-center gap-0.5 px-0.5 pt-0.5">
                              {dayItems.slice(0, 6).map((it) => (
                                <span
                                  key={it.id}
                                  title={it.title}
                                  className={`h-1.5 rounded-full ${
                                    it.status === 'printed' ? 'opacity-50' : ''
                                  } ${dayItems.length <= 2 ? 'flex-1 min-w-[8px]' : 'w-1.5'}`}
                                  style={{
                                    backgroundColor:
                                      it.status === 'printed'
                                        ? '#10b981'
                                        : getGroupColor(it.group_name, storedGroups),
                                  }}
                                />
                              ))}
                              {dayItems.length > 6 && (
                                <span className="text-[8px] text-slate-400 leading-none">+{dayItems.length - 6}</span>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-0.5 overflow-hidden">
                              {dayItems.slice(0, 2).map((it) => (
                                <div
                                  key={it.id}
                                  className="flex items-center gap-1 px-1 py-0.5 rounded bg-[#161a1d]/90 border-l-2 truncate"
                                  style={{ borderLeftColor: getGroupColor(it.group_name, storedGroups) }}
                                >
                                  <span
                                    className={`text-[9px] leading-tight truncate ${
                                      it.status === 'printed'
                                        ? 'line-through text-slate-500'
                                        : 'text-slate-200'
                                    }`}
                                  >
                                    {it.title}
                                  </span>
                                </div>
                              ))}
                              {dayItems.length > 2 && (
                                <span className="block text-[9px] text-slate-400 px-1 tabular-nums leading-none">
                                  +{dayItems.length - 2} more
                                </span>
                              )}
                            </div>
                          )}
                          {dayItems.length > 0 && loadRatio > 0 && (
                            <div className="h-[2px] w-full rounded-full bg-white/5 overflow-hidden">
                              <div
                                className="h-full bg-accent-500/75"
                                style={{ width: `${Math.round(loadRatio * 100)}%` }}
                              />
                            </div>
                          )}
                        </div>

                        {/* Detailed Desktop Cards when not zoomed out */}
                        {!monthZoomedOut && (
                          <div className="hidden md:block space-y-1 flex-1">
                            {dayItems.map((it) => (
                              <PlanCard
                                key={it.id}
                                item={it}
                                linkedLogs={logsByPlanId.get(it.id)}
                                compact
                                onEdit={setEditing}
                                onSetStatus={setStatus}
                                onDelete={removeItem}
                                onMove={canEdit ? setMoveSheetItem : undefined}
                                onDragStart={canEdit ? handleCardDragStart : undefined}
                                onOpenLog={onOpenLog}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Selected Day Panel (always shown below grid on mobile, or on desktop when zoomed out!) */}
              <div className={`${monthZoomedOut ? 'block' : 'md:hidden'} ${card} p-3 space-y-2.5`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        const prev = addDays(selectedDay, -1);
                        setSelectedDay(prev);
                        if (prev.slice(0, 7) !== cursorIso.slice(0, 7)) setCursorIso(prev);
                      }}
                      aria-label="Previous day"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {new Date(`${selectedDay}T12:00:00`).toLocaleDateString('en-US', {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </p>
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        {selectedDayItems.length} print{selectedDayItems.length === 1 ? '' : 's'} ·{' '}
                        {fmtDuration(selectedDaySum.minutes)} · {selectedDaySum.grams}g
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next = addDays(selectedDay, 1);
                        setSelectedDay(next);
                        if (next.slice(0, 7) !== cursorIso.slice(0, 7)) setCursorIso(next);
                      }}
                      aria-label="Next day"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openBatch('', selectedDay)}
                        className="inline-flex items-center gap-1 text-xs px-2.5 h-9 sm:h-8 rounded-lg bg-[#101214] border border-[#2d343b] text-slate-200"
                        title="Batch add URLs to this day"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-accent-400" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openNewOnDay(selectedDay)}
                        className={btnPrimary}
                      >
                        <Plus className="w-3.5 h-3.5" /> Add
                      </button>
                    </div>
                  )}
                </div>

                {selectedDayItems.length === 0 ? (
                  <p className="text-xs text-slate-500 py-5 text-center border border-dashed border-[#22272b] rounded-xl">
                    No prints scheduled for this day.
                  </p>
                ) : (
                  <div className="grid sm:grid-cols-2 md:grid-cols-1 gap-2">
                    {selectedDayItems.map((it) => (
                      <PlanCard
                        key={it.id}
                        item={it}
                        linkedLogs={logsByPlanId.get(it.id)}
                        onEdit={setEditing}
                        onSetStatus={setStatus}
                        onDelete={removeItem}
                        onMove={canEdit ? setMoveSheetItem : undefined}
                        onQuickTomorrow={postponeOneDay}
                        onOpenLog={onOpenLog}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* MOBILE WEEK AGENDA VIEW (< md) */}
          {view === 'week' && (
            <div
              onTouchStart={handleCalTouchStart}
              onTouchEnd={handleCalTouchEnd}
              className="md:hidden space-y-2.5"
            >
              {/* Quick 7-day selector bar */}
              <div className="flex gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
                {weekDays.map((iso) => {
                  const { dow, num } = fmtShortDay(iso);
                  const count = (byDate.map.get(iso) || []).length;
                  const active = selectedDay === iso;
                  const isToday = iso === todayIso;
                  return (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => {
                        if (movingItem) moveItemToDate(movingItem.id, iso);
                        else setSelectedDay(iso);
                      }}
                      className={`flex-1 min-w-[44px] py-1.5 rounded-xl border flex flex-col items-center gap-0.5 transition-colors ${
                        active
                          ? 'border-accent-500 bg-accent-950/40 text-white'
                          : isToday
                          ? 'border-accent-500/40 bg-[#161a1d] text-accent-300'
                          : 'border-[#22272b] bg-[#161a1d] text-slate-400'
                      }`}
                    >
                      <span className="text-[10px] uppercase">{dow}</span>
                      <span className="text-sm font-bold tabular-nums">{num}</span>
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          count > 0 ? 'bg-accent-400' : 'bg-transparent'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>

              {/* All 7 Days Stacked Agenda */}
              <div className="space-y-2">
                {weekDays.map((iso) => {
                  const { dow, num, month } = fmtShortDay(iso);
                  const isToday = iso === todayIso;
                  const isSelected = iso === selectedDay;
                  const dayItems = byDate.map.get(iso) || [];
                  const daySum = sumMetrics(dayItems);
                  return (
                    <section
                      key={iso}
                      className={`rounded-2xl border p-3 space-y-2 transition-colors ${
                        isSelected
                          ? 'border-accent-500/50 bg-[#12171d]'
                          : isToday
                          ? 'border-accent-500/30 bg-[#10141a]'
                          : 'border-[#22272b] bg-[#101214]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (movingItem) moveItemToDate(movingItem.id, iso);
                            else setSelectedDay(iso);
                          }}
                          className="flex items-center gap-2 text-left min-w-0 flex-1"
                        >
                          <span
                            className={`text-xs font-bold px-2 py-0.5 rounded-md tabular-nums ${
                              isToday ? 'bg-accent-600 text-white' : 'bg-[#161a1d] text-slate-200 border border-[#22272b]'
                            }`}
                          >
                            {dow} {month} {num}
                          </span>
                          {dayItems.length > 0 ? (
                            <span className="text-[11px] text-slate-400 tabular-nums truncate">
                              {dayItems.length} jobs · {fmtDuration(daySum.minutes)} · {daySum.grams}g
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-600">Free</span>
                          )}
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => (movingItem ? moveItemToDate(movingItem.id, iso) : openNewOnDay(iso))}
                            className="inline-flex items-center gap-1 px-2 h-7 rounded-lg bg-[#161a1d] border border-[#22272b] text-xs text-slate-300 hover:text-white shrink-0"
                          >
                            {movingItem ? (
                              <>Place</>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" /> Add
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {dayItems.length > 0 && (
                        <div className="space-y-2">
                          {dayItems.map((it) => (
                            <PlanCard
                              key={it.id}
                              item={it}
                              linkedLogs={logsByPlanId.get(it.id)}
                              onEdit={setEditing}
                              onSetStatus={setStatus}
                              onDelete={removeItem}
                              onMove={canEdit ? setMoveSheetItem : undefined}
                              onQuickTomorrow={postponeOneDay}
                              onOpenLog={onOpenLog}
                            />
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          )}

          {/* DESKTOP WEEK STUDIO COLUMNS */}
          {view === 'week' && (
            <div className="hidden md:grid grid-cols-7 gap-2">
              {weekDays.map((iso) => {
                const { dow, num, month } = fmtShortDay(iso);
                const isToday = iso === todayIso;
                const dayItems = byDate.map.get(iso) || [];
                const daySum = sumMetrics(dayItems);
                const isOver = dropTarget === iso;
                return (
                  <div
                    key={iso}
                    onClick={() => {
                      if (movingItem) moveItemToDate(movingItem.id, iso);
                    }}
                    onDragOver={(e) => handleContainerDragOver(e, iso)}
                    onDrop={(e) => handleContainerDrop(e, iso)}
                    className={`rounded-2xl border p-2 min-h-[340px] flex flex-col gap-2 transition-colors ${
                      isOver
                        ? 'border-accent-400 bg-accent-950/30'
                        : isToday
                        ? 'border-accent-500/40 bg-[#12171d]'
                        : 'border-[#22272b] bg-[#101214]'
                    }`}
                  >
                    <div className="flex items-center justify-between pb-1.5 border-b border-[#22272b]">
                      <div>
                        <p className="text-[11px] uppercase text-slate-400">{dow}</p>
                        <p className={`text-sm font-bold tabular-nums ${isToday ? 'text-accent-400' : 'text-white'}`}>
                          {month} {num}
                        </p>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openNewOnDay(iso);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"
                          title="Plan print"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {dayItems.length > 0 && (
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        {dayItems.length} jobs · {fmtDuration(daySum.minutes)} · {daySum.grams}g
                      </p>
                    )}

                    <div className="space-y-1.5 flex-1">
                      {dayItems.map((it) => (
                        <PlanCard
                          key={it.id}
                          item={it}
                          linkedLogs={logsByPlanId.get(it.id)}
                          onEdit={setEditing}
                          onSetStatus={setStatus}
                          onDelete={removeItem}
                          onMove={canEdit ? setMoveSheetItem : undefined}
                          onDragStart={canEdit ? handleCardDragStart : undefined}
                          onQuickTomorrow={postponeOneDay}
                          onOpenLog={onOpenLog}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* GROUPS BOARD VIEW */}
          {view === 'groups' && (
            <div className="space-y-3">
              {/* Quick Starter Group Presets if not created yet */}
              {canEdit && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[11px] text-slate-500 mr-1">Quick add group:</span>
                  {DEFAULT_GROUP_PRESETS.filter(
                    (p) => !groupCatalog.some((g) => g.name.toLowerCase() === p.toLowerCase())
                  ).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleCreateGroup(preset)}
                      className="px-2 py-1 rounded-lg bg-[#161a1d] border border-dashed border-[#2d343b] hover:border-accent-500/60 text-[11px] text-slate-300 hover:text-white inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3 text-accent-400" /> {preset}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
                {groups
                  .filter(([g]) => groupFilter === 'ALL' || g === groupFilter)
                  .map(([g, rawList]) => {
                    const list = hideDone
                      ? rawList.filter((it) => it.status !== 'printed' && it.status !== 'skipped')
                      : rawList;
                    const gColor = getGroupColor(g, storedGroups);
                    const sum = sumMetrics(list);
                    const isDrop = dropGroupTarget === g;
                    const isRenaming = renamingGroup === g;

                    return (
                      <section
                        key={g}
                        onDragOver={(e) => {
                          if (!canEdit || !e.dataTransfer.types.includes('application/x-plan-id')) return;
                          e.preventDefault();
                          setDropGroupTarget(g);
                        }}
                        onDragLeave={() => setDropGroupTarget((cur) => (cur === g ? null : cur))}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDropGroupTarget(null);
                          const rawId = e.dataTransfer.getData('application/x-plan-id');
                          const id = rawId ? Number(rawId) : dragId;
                          setDragId(null);
                          if (id) moveItemToGroup(id, g);
                        }}
                        className={`rounded-2xl border p-3 space-y-2.5 transition-colors min-h-[160px] ${
                          isDrop
                            ? 'border-accent-400 ring-2 ring-accent-500/35 bg-accent-950/20'
                            : 'border-[#22272b] bg-[#101214]'
                        }`}
                      >
                        <div className="flex items-center gap-2 pb-2 border-b border-[#22272b]">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => handleCycleColor(g)}
                            title="Tap to change group color"
                            className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/25 transition-transform active:scale-90"
                            style={{ backgroundColor: gColor }}
                          />
                          {isRenaming ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                handleRenameGroup(g, renameDraft);
                              }}
                              className="flex items-center gap-1 flex-1 min-w-0"
                            >
                              <input
                                autoFocus
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') setRenamingGroup(null);
                                }}
                                className="flex-1 min-w-0 bg-[#161a1d] border border-accent-500 rounded-md px-2 py-0.5 text-xs text-white focus:outline-none"
                              />
                              <button type="submit" className="text-emerald-400 p-0.5">
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            </form>
                          ) : (
                            <h3 className="text-xs font-bold text-white truncate flex-1">{g}</h3>
                          )}
                          <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                            {list.length}
                            {sum.minutes > 0 ? ` · ${fmtDuration(sum.minutes)}` : ''}
                          </span>
                          {canEdit && !isRenaming && (
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => setEditing({ scheduled_date: selectedDay, group_name: g })}
                                title={`Add print to ${g}`}
                                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-[#22272b]"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                              {g !== 'General' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRenamingGroup(g);
                                      setRenameDraft(g);
                                    }}
                                    title="Rename group"
                                    className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-[#22272b]"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteGroup(g)}
                                    title="Delete group (moves prints to General)"
                                    className="p-1 rounded-md text-slate-500 hover:text-rose-400 hover:bg-rose-950/30"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="space-y-2">
                          {list.length === 0 ? (
                            <p className="text-[11px] text-slate-500 text-center py-6 border border-dashed border-[#22272b] rounded-xl">
                              Drag a print here or click + to add into {g}
                            </p>
                          ) : (
                            list.map((it) => (
                              <PlanCard
                                key={it.id}
                                item={it}
                                linkedLogs={logsByPlanId.get(it.id)}
                                onEdit={setEditing}
                                onSetStatus={setStatus}
                                onDelete={removeItem}
                                onMove={canEdit ? setMoveSheetItem : undefined}
                                onDragStart={canEdit ? handleCardDragStart : undefined}
                                onQuickTomorrow={postponeOneDay}
                                onOpenLog={onOpenLog}
                              />
                            ))
                          )}
                        </div>
                      </section>
                    );
                  })}

                {/* Create New Group Card */}
                {canEdit && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleCreateGroup();
                    }}
                    className="rounded-2xl border-2 border-dashed border-[#2d343b] bg-[#101214]/60 p-4 space-y-2.5"
                  >
                    <p className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <FolderPlus className="w-4 h-4 text-accent-400" /> Create custom group
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {GROUP_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setNewGroupColor(c)}
                          className={`w-5 h-5 rounded-full border transition-transform ${
                            newGroupColor === c ? 'scale-110 ring-2 ring-white/80 border-white' : 'border-white/20'
                          }`}
                          style={{ backgroundColor: c }}
                          aria-label={`Color ${c}`}
                        />
                      ))}
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        value={newGroupName}
                        onChange={(e) => setNewGroupName(e.target.value)}
                        placeholder="e.g. Cosplay, Client Batch, Gifts…"
                        className="flex-1 min-w-0 bg-[#161a1d] border border-[#2d343b] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-500"
                      />
                      <button type="submit" disabled={!newGroupName.trim()} className={btnPrimary}>
                        Add
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}

          {/* FULL QUEUE / AGENDA VIEW */}
          {view === 'queue' && (
            <div className="space-y-4">
              {/* Unscheduled backlog prioritized first on Queue view */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Inbox className="w-4 h-4 text-accent-400" />
                    <h3 className="text-xs font-semibold text-white">
                      Unscheduled Queue ({byDate.backlog.length})
                    </h3>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setEditing({ scheduled_date: null })}
                      className="inline-flex items-center gap-1 text-xs px-2.5 h-7 rounded-lg bg-[#161a1d] border border-[#2d343b] text-slate-200"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add to queue
                    </button>
                  )}
                </div>
                {byDate.backlog.length === 0 ? (
                  <p className="text-xs text-slate-500 p-4 text-center border border-dashed border-[#22272b] rounded-xl">
                    No unscheduled items waiting in queue.
                  </p>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {byDate.backlog.map((it) => (
                      <PlanCard
                        key={it.id}
                        item={it}
                        linkedLogs={logsByPlanId.get(it.id)}
                        onEdit={setEditing}
                        onSetStatus={setStatus}
                        onDelete={removeItem}
                        onMove={canEdit ? setMoveSheetItem : undefined}
                        onQuickTomorrow={postponeOneDay}
                        onOpenLog={onOpenLog}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* All Planned Prints */}
              {visibleItems.filter((it) => Boolean(it.scheduled_date)).length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-400">
                    All Scheduled Prints ({visibleItems.filter((it) => Boolean(it.scheduled_date)).length})
                  </h3>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {visibleItems
                      .filter((it) => Boolean(it.scheduled_date))
                      .map((it) => (
                        <div key={it.id} className="space-y-1">
                          <p className="text-[11px] text-slate-500 px-1 tabular-nums">
                            {it.scheduled_date}
                            {it.scheduled_time ? ` · ${it.scheduled_time}` : ''}
                          </p>
                          <PlanCard
                            item={it}
                            linkedLogs={logsByPlanId.get(it.id)}
                            onEdit={setEditing}
                            onSetStatus={setStatus}
                            onDelete={removeItem}
                            onMove={canEdit ? setMoveSheetItem : undefined}
                            onQuickTomorrow={postponeOneDay}
                            onOpenLog={onOpenLog}
                          />
                        </div>
                      ))}
                  </div>
                </section>
              )}

              {visibleItems.length === 0 && (
                <div className={`${card} p-8 text-center space-y-2`}>
                  <CalendarIcon className="w-6 h-6 text-slate-500 mx-auto" />
                  <p className="text-sm text-slate-300">No planned prints yet</p>
                  <p className="text-xs text-slate-500">
                    Paste MakerWorld or Thangs links with Batch links, or click Plan print to add one manually.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Unscheduled Queue / Drop Zone Sidebar */}
        <aside
          onDragOver={(e) => handleContainerDragOver(e, 'backlog')}
          onDrop={(e) => handleContainerDrop(e, null)}
          className={`${view === 'queue' ? 'hidden xl:block' : ''} rounded-2xl border p-3 space-y-2.5 transition-colors ${
            dropTarget === 'backlog'
              ? 'border-accent-400 bg-accent-950/25'
              : 'border-[#22272b] bg-[#101214]'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Inbox className="w-4 h-4 text-slate-400" />
              <h3 className="text-xs font-semibold text-white">Unscheduled Queue</h3>
              <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-[#161a1d] border border-[#22272b] text-slate-400 tabular-nums">
                {byDate.backlog.length}
              </span>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => setEditing({ scheduled_date: null })}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"
                title="Add to queue"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="space-y-2 max-h-[600px] overflow-y-auto pr-0.5 kanban-vsnap">
            {byDate.backlog.length === 0 ? (
              <div className="p-5 text-center border border-dashed border-[#22272b] rounded-xl text-xs text-slate-500">
                Queue is empty.
              </div>
            ) : (
              byDate.backlog.map((it) => (
                <PlanCard
                  key={it.id}
                  item={it}
                  linkedLogs={logsByPlanId.get(it.id)}
                  onEdit={setEditing}
                  onSetStatus={setStatus}
                  onDelete={removeItem}
                  onMove={canEdit ? setMoveSheetItem : undefined}
                  onDragStart={canEdit ? handleCardDragStart : undefined}
                  onQuickTomorrow={postponeOneDay}
                  onOpenLog={onOpenLog}
                />
              ))
            )}
          </div>
        </aside>
      </div>

      {/* Modals */}
      <PlanItemModal
        item={editing}
        groups={groupCatalog.map((g) => g.name)}
        spools={spools}
        printers={printers}
        allLogs={logs}
        onOpenLog={onOpenLog}
        onDelete={(deleted) => removeItem(deleted)}
        onClose={() => setEditing(null)}
        onSaved={onChanged}
      />

      <PlanMoveModal
        item={moveSheetItem}
        groups={groupCatalog}
        onClose={() => setMoveSheetItem(null)}
        onScheduleDate={(it, date) => moveItemToDate(it.id, date)}
        onSetStatus={setStatus}
        onMoveToGroup={moveItemToGroup}
        onPickDayOnCalendar={(it) => {
          setMovingItem(it);
          if (view !== 'month' && view !== 'week') setView('month');
        }}
        onEditFull={(it) => setEditing(it)}
        onDelete={removeItem}
        onCreateGroup={(name) => handleCreateGroup(name)}
      />

      <BatchLinkImportModal
        isOpen={batchOpen}
        initialText={batchInitialText}
        groups={groupCatalog.map((g) => g.name)}
        spools={spools}
        defaultDate={batchDefaultDate}
        onClose={() => setBatchOpen(false)}
        onImported={onChanged}
      />
    </div>
  );
};
