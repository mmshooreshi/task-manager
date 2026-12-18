import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  LayoutDashboard, SlidersHorizontal, BookOpen, ScrollText, Printer as PrinterIcon, Plus,
  CalendarRange, Disc3,
} from 'lucide-react';
import { FilamentSpool, HubSummary, PrintLog, PrintPlanItem, PrintProfile, Printer, Procedure, Task } from '../types';
import { api } from '../services/api';
import { readCache, useCachedQuery, writeCache } from '../services/cache';
import { useApp } from '../context/AppContext';
import { card, btnPrimary, SkeletonCards, Spinner } from '../components/hub/ui';
import { PresetsSection } from '../components/hub/Presets';
import { ProceduresSection, CATEGORIES } from '../components/hub/Procedures';
import { PrintLogsSection, PrintLogCard } from '../components/hub/PrintLogs';
import { PrinterCard, PrintersSection } from '../components/hub/Printers';
import { PrintPlannerSection } from '../components/hub/PrintPlanner';
import { FilamentInventorySection } from '../components/hub/FilamentInventory';
import { FileDetail } from '../components/FileDetail';

type Tab = 'overview' | 'planner' | 'filaments' | 'procedures' | 'presets' | 'logs' | 'printers';
const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'planner', label: 'Planner', icon: CalendarRange },
  { id: 'filaments', label: 'Filaments', icon: Disc3 },
  { id: 'procedures', label: 'Procedures', icon: BookOpen },
  { id: 'presets', label: 'Presets', icon: SlidersHorizontal },
  { id: 'logs', label: 'Print log', icon: ScrollText },
  { id: 'printers', label: 'Printers', icon: PrinterIcon },
];

export const PrintHubPage: React.FC = () => {
  const { canEdit } = useApp();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'overview';
  const setTab = (t: Tab) => setParams(t === 'overview' ? {} : { tab: t });

  const qSummary = useCachedQuery<HubSummary>('hub:summary', () => api.hub.summary(), {
    enabled: tab === 'overview',
    staleMs: 60_000,
    label: 'Updating print hub…',
  });
  const qProfiles = useCachedQuery<PrintProfile[]>('hub:profiles', () => api.hub.profiles(), {
    enabled: tab === 'presets' || tab === 'logs',
    staleMs: 120_000,
  });
  const qProcedures = useCachedQuery<Procedure[]>('hub:procedures', () => api.hub.procedures(), {
    enabled: tab === 'overview' || tab === 'procedures',
    staleMs: 120_000,
  });
  const fetchLogsIncremental = useCallback(async (): Promise<PrintLog[]> => {
    const cachedList = readCache<PrintLog[]>('hub:logs')?.data;
    const cursor = readCache<string>('hub:logs:cursor')?.data;
    if (cachedList && cachedList.length > 0 && cursor) {
      try {
        const delta = await api.hub.logsDelta(cursor);
        writeCache('hub:logs:cursor', delta.server_time, { fromFetch: true });
        const activeIds = new Set(delta.ids);
        const changedById = new Map(delta.items.map((x) => [x.id, x]));
        const merged: PrintLog[] = [];
        const seen = new Set<number>();
        for (const item of cachedList) {
          if (!activeIds.has(item.id)) continue;
          merged.push(changedById.get(item.id) || item);
          seen.add(item.id);
        }
        for (const item of delta.items) {
          if (!seen.has(item.id) && activeIds.has(item.id)) {
            merged.push(item);
            seen.add(item.id);
          }
        }
        return merged.sort((a, b) => {
          const d = (b.printed_on || '').localeCompare(a.printed_on || '');
          return d !== 0 ? d : b.id - a.id;
        });
      } catch {
        // Fallback to full list if delta fails
      }
    }
    const fullList = await api.hub.logs();
    writeCache('hub:logs:cursor', new Date(Date.now() - 60_000).toISOString(), { fromFetch: true });
    return fullList;
  }, []);

  const qLogs = useCachedQuery<PrintLog[]>('hub:logs', fetchLogsIncremental, {
    enabled: tab === 'overview' || tab === 'logs' || tab === 'planner',
    staleMs: 45_000,
  });
  const qPrinters = useCachedQuery<Printer[]>('hub:printers', () => api.hub.printers(), {
    enabled: tab === 'overview' || tab === 'printers' || tab === 'planner' || tab === 'filaments' || tab === 'logs',
    staleMs: 120_000,
  });
  const qPlan = useCachedQuery<PrintPlanItem[]>('hub:plan', () => api.hub.plan(), {
    enabled: tab === 'overview' || tab === 'planner' || tab === 'logs',
    staleMs: 45_000,
  });
  const qSpools = useCachedQuery<FilamentSpool[]>('hub:filaments', () => api.hub.filaments(), {
    enabled: tab === 'overview' || tab === 'filaments' || tab === 'planner',
    staleMs: 45_000,
  });
  const qTasks = useCachedQuery<Task[]>('tasks:list', () => api.getTasks(), {
    enabled: tab === 'logs',
    staleMs: 90_000,
  });

  const summary = qSummary.data ?? null;
  const profiles = qProfiles.data ?? [];
  const procedures = qProcedures.data ?? [];
  const logs = qLogs.data ?? [];
  const printers = qPrinters.data ?? [];
  const planItems = qPlan.data ?? [];
  const spools = qSpools.data ?? [];
  const tasks = qTasks.data ?? [];

  const [fileId, setFileId] = useState<number | null>(null);
  const [logId, setLogId] = useState<number | null>(() => {
    const raw = Number(params.get('logId'));
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  });
  const [openPlanId, setOpenPlanId] = useState<number | null>(() => {
    const raw = Number(params.get('planId'));
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  });

  useEffect(() => {
    const pLog = Number(params.get('logId'));
    if (Number.isFinite(pLog) && pLog > 0) setLogId(pLog);
    const pPlan = Number(params.get('planId'));
    if (Number.isFinite(pPlan) && pPlan > 0) setOpenPlanId(pPlan);
  }, [params]);

  const error = qSummary.error || qPrinters.error || qLogs.error || null;
  const hasAnyCached =
    qSummary.data !== undefined ||
    qPrinters.data !== undefined ||
    qLogs.data !== undefined ||
    qProfiles.data !== undefined ||
    qProcedures.data !== undefined ||
    qPlan.data !== undefined ||
    qSpools.data !== undefined;
  const loading = !hasAnyCached && (qSummary.validating || qPrinters.validating || qLogs.validating || qPlan.validating || qSpools.validating || qProfiles.validating || qProcedures.validating);
  const refreshing = qSummary.validating || qPrinters.validating || qLogs.validating || qPlan.validating || qSpools.validating;

  const load = useCallback(async () => {
    // Only re-fetch datasets relevant to active view rather than hammering all 7 endpoints every save
    const jobs: Array<Promise<any>> = [];
    if (tab === 'overview') {
      jobs.push(qSummary.refresh(true), qPrinters.refresh(true), qLogs.refresh(true), qPlan.refresh(true), qSpools.refresh(true), qProcedures.refresh(true));
    } else if (tab === 'planner') {
      jobs.push(qPlan.refresh(true), qSpools.refresh(true), qLogs.refresh(true));
    } else if (tab === 'filaments') {
      jobs.push(qSpools.refresh(true));
    } else if (tab === 'presets') {
      jobs.push(qProfiles.refresh(true));
    } else if (tab === 'procedures') {
      jobs.push(qProcedures.refresh(true));
    } else if (tab === 'logs') {
      jobs.push(qLogs.refresh(true), qPlan.refresh(true), qSummary.refresh(true));
    } else if (tab === 'printers') {
      jobs.push(qPrinters.refresh(true));
    }
    await Promise.all(jobs);
  }, [tab, qSummary.refresh, qProfiles.refresh, qProcedures.refresh, qLogs.refresh, qPrinters.refresh, qPlan.refresh, qSpools.refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  // Warm cached files list if missing
  useEffect(() => {
    if (!readCache('hub:summary')) return;
  }, []);

  const stats = summary ? [
    { label: 'Prints logged', value: summary.logs },
    { label: 'Success rate', value: summary.success_rate == null ? '–' : `${summary.success_rate}%` },
    { label: 'Print hours', value: summary.print_hours },
    { label: 'Filament used', value: summary.filament_g >= 1000 ? `${(summary.filament_g / 1000).toFixed(2)} kg` : `${summary.filament_g} g` },
    { label: 'Procedures', value: summary.procedures },
    { label: 'Presets', value: summary.profiles },
  ] : [];

  return (
    <main className="flex-1 min-h-0 overflow-y-auto overflow-x-clip w-full max-w-[1920px] mx-auto px-3 sm:px-6 py-4 pb-24 space-y-4">
      <div className="flex items-center gap-2">
        <h1 className="text-base font-bold text-white">Print hub</h1>
        {refreshing && !loading && <Spinner className="w-3.5 h-3.5 text-accent-400" />}
      </div>
      <nav className="flex gap-1 overflow-x-auto overflow-y-hidden scrollbar-none border-b border-[#22272b]" aria-label="Print hub sections">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs whitespace-nowrap border-b-2 transition-colors ${tab === t.id ? 'border-accent-400 text-white' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>
            <t.icon className="w-3.5 h-3.5" />{t.label}
          </button>
        ))}
      </nav>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}

      {loading ? (
        <SkeletonCards count={6} />
      ) : (
        <>
      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {stats.map((s) => (
              <div key={s.label} className={`${card} p-3`}><p className="text-lg font-semibold text-white tabular-nums">{s.value}</p><p className="text-xs text-slate-500">{s.label}</p></div>
            ))}
          </div>
          <div className="grid lg:grid-cols-[1fr_1fr] gap-4">
            <section className="space-y-2">
              <h2 className="text-xs font-semibold text-slate-400">Printers</h2>
              {printers.length ? printers.map((p) => <PrinterCard key={p.id} printer={p} />) : <button onClick={() => setTab('printers')} className={`${card} w-full p-4 text-xs text-slate-400 text-left hover:border-slate-600`}>No printer added yet. Open Printers to add the P2S.</button>}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button onClick={() => setTab('planner')} className={`${card} p-3 text-left hover:border-slate-600 transition-colors`}>
                  <div className="flex items-center justify-between">
                    <CalendarRange className="w-4 h-4 text-accent-400" />
                    <span className="text-xs font-bold text-white tabular-nums">
                      {planItems.filter((p) => p.status !== 'printed' && p.status !== 'skipped').length}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-white mt-2">Print Planner</p>
                  <p className="text-[11px] text-slate-500">Calendar &amp; batch queue</p>
                </button>
                <button onClick={() => setTab('filaments')} className={`${card} p-3 text-left hover:border-slate-600 transition-colors`}>
                  <div className="flex items-center justify-between">
                    <Disc3 className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-bold text-white tabular-nums">{spools.length}</span>
                  </div>
                  <p className="text-xs font-medium text-white mt-2">Filament Stock</p>
                  <p className="text-[11px] text-slate-500">
                    {Math.round(spools.reduce((s, x) => s + (x.remaining_g || 0), 0))}g available
                  </p>
                </button>
              </div>

              <h2 className="text-xs font-semibold text-slate-400 pt-2">Procedures by topic</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {CATEGORIES.map((c) => {
                  const Icon = c.icon;
                  return (
                    <button key={c.id} onClick={() => setTab('procedures')} className={`${card} p-3 text-left hover:border-slate-600 transition-colors`}>
                      <Icon className="w-4 h-4 text-slate-400" aria-hidden />
                      <p className="text-xs font-medium text-white mt-2">{c.label}</p>
                      <p className="text-xs text-slate-500">{(() => { const n = procedures.filter((p) => p.category === c.id).length; return n === 1 ? '1 doc' : `${n} docs`; })()}</p>
                    </button>
                  );
                })}
              </div>
            </section>
            <section className="space-y-2">
              <div className="flex items-center">
                <h2 className="text-xs font-semibold text-slate-400 flex-1">Recent prints</h2>
                {canEdit && <button onClick={() => setTab('logs')} className={btnPrimary}><Plus className="w-3.5 h-3.5" /> Log a print</button>}
              </div>
              {logs.slice(0, 6).map((l) => (
                <PrintLogCard
                  key={l.id}
                  log={l}
                  compact
                  planItem={l.plan_item_id ? planItems.find((p) => p.id === l.plan_item_id) : undefined}
                  onClick={() => { setLogId(l.id); setTab('logs'); }}
                />
              ))}
              {logs.length === 0 && <p className={`${card} p-4 text-xs text-slate-500`}>Nothing logged yet.</p>}
              {logs.some((l) => l.lessons) && (
                <>
                  <h2 className="text-xs font-semibold text-slate-400 pt-2">Latest lessons</h2>
                  <ul className={`${card} p-3 space-y-2`}>
                    {logs.filter((l) => l.lessons).slice(0, 4).map((l) => <li key={l.id} className="text-xs text-slate-300 leading-relaxed">{l.lessons!.split('\n')[0]} <span className="text-slate-500">· {l.title}</span></li>)}
                  </ul>
                </>
              )}
            </section>
          </div>
        </div>
      )}
      {tab === 'planner' && (
        <PrintPlannerSection
          items={planItems}
          logs={logs}
          spools={spools}
          printers={printers}
          openPlanId={openPlanId}
          onClearOpenPlan={() => {
            setOpenPlanId(null);
            if (params.has('planId')) {
              const next = new URLSearchParams(params);
              next.delete('planId');
              setParams(next, { replace: true });
            }
          }}
          onOpenLog={(id) => {
            setLogId(id);
            setTab('logs');
          }}
          onChanged={load}
        />
      )}
      {tab === 'filaments' && <FilamentInventorySection spools={spools} printers={printers} onChanged={load} />}
      {tab === 'presets' && <PresetsSection profiles={profiles} onChanged={load} onOpenFile={setFileId} />}
      {tab === 'procedures' && <ProceduresSection procedures={procedures} onChanged={load} onOpenFile={setFileId} />}
      {tab === 'logs' && (
        <PrintLogsSection
          logs={logs}
          planItems={planItems}
          profiles={profiles}
          printers={printers}
          tasks={tasks}
          onChanged={load}
          onOpenFile={setFileId}
          openLogId={logId}
          onOpenLog={(id) => {
            setLogId(id);
            if (id == null && params.has('logId')) {
              const next = new URLSearchParams(params);
              next.delete('logId');
              setParams(next, { replace: true });
            }
          }}
          onOpenPlan={(id) => {
            setOpenPlanId(id);
            setTab('planner');
          }}
        />
      )}
      {tab === 'printers' && <PrintersSection printers={printers} onChanged={load} />}
        </>
      )}

      <FileDetail fileId={fileId} onClose={() => setFileId(null)} onChanged={() => load()} />
    </main>
  );
};
