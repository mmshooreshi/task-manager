import { api, getStoredToken } from './api';
import { fetchWithCache, readCache } from './cache';

const STALE_WARM_MS = 120_000; // 2 min: skip background prefetch if cache is fresh enough
const STALE_ADMIN_MS = 180_000; // 3 min for slow-changing admin views
const MAX_BG_CONCURRENT = 2;

let activeBg = 0;
const queue: Array<() => Promise<void>> = [];

function shouldPrefetch(): boolean {
  if (!navigator.onLine || !getStoredToken()) return false;
  if (document.visibilityState === 'hidden') return false;
  const conn = (navigator as any).connection;
  if (conn?.saveData) return false;
  if (conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') return false;
  return true;
}

function pumpQueue() {
  while (activeBg < MAX_BG_CONCURRENT && queue.length > 0) {
    const job = queue.shift()!;
    activeBg += 1;
    job().finally(() => {
      activeBg -= 1;
      pumpQueue();
    });
  }
}

function enqueuePrefetch<T>(key: string, fetcher: () => Promise<T>, staleMs = STALE_WARM_MS) {
  if (!shouldPrefetch()) return;
  const cached = readCache<T>(key);
  if (cached && Date.now() - cached.updatedAt < staleMs) return;
  queue.push(() =>
    fetchWithCache(key, fetcher, { staleMs, background: true, quiet: true })
      .then(() => undefined)
      .catch(() => undefined)
  );
  pumpQueue();
}

export function prefetchTasks() {
  enqueuePrefetch('tasks:list', () => api.getTasks());
  enqueuePrefetch('tasks:projects', () => api.getProjects());
}

export function prefetchPrintHub() {
  enqueuePrefetch('hub:summary', () => api.hub.summary());
  enqueuePrefetch('hub:printers', () => api.hub.printers());
  enqueuePrefetch('hub:plan', () => api.hub.plan());
  enqueuePrefetch('hub:filaments', () => api.hub.filaments());
}

export function prefetchLibrary() {
  enqueuePrefetch('library:files', () => api.library.files(), STALE_ADMIN_MS);
}

export function prefetchAdmin(tab?: string) {
  if (!tab || tab === 'overview') {
    enqueuePrefetch('admin:stats', () => api.admin.stats(), STALE_WARM_MS);
    enqueuePrefetch('admin:audit:8', () => api.admin.audit(8), STALE_WARM_MS);
  }
  if (tab === 'settings') {
    enqueuePrefetch('admin:settings', () => api.admin.settings(), STALE_ADMIN_MS);
    enqueuePrefetch('admin:demo-status', () => api.admin.demoStatus(), STALE_WARM_MS);
  }
  if (tab === 'users') {
    enqueuePrefetch('admin:users', () => api.admin.users(), STALE_ADMIN_MS);
  }
  if (tab === 'projects') {
    enqueuePrefetch('admin:projects', () => api.admin.projects(), STALE_ADMIN_MS);
  }
  if (tab === 'backups') {
    enqueuePrefetch('admin:backups', () => api.admin.backups(), STALE_ADMIN_MS);
  }
  if (tab === 'audit') {
    enqueuePrefetch('admin:audit:default', () => api.admin.audit(400), STALE_WARM_MS);
  }
}

export function prefetchRoute(path: string, isAdmin: boolean) {
  if (path === '/' || path.startsWith('/?')) prefetchTasks();
  else if (path.startsWith('/prints')) prefetchPrintHub();
  else if (path.startsWith('/library')) prefetchLibrary();
  else if (path.startsWith('/admin') && isAdmin) prefetchAdmin('overview');
}

/** Gentle, low-pressure idle warmup for uncached core views only (max 2 concurrent). */
export function startBackgroundWarmup(_isAdmin: boolean): () => void {
  if (!shouldPrefetch()) return () => {};
  let cancelled = false;

  const warmEssentials = () => {
    if (cancelled || !shouldPrefetch()) return;
    // Warm only lightweight core views if missing/stale — never blast heavy admin/archive endpoints on boot
    enqueuePrefetch('hub:printers', () => api.hub.printers(), STALE_WARM_MS);
    enqueuePrefetch('hub:plan', () => api.hub.plan(), STALE_WARM_MS);
  };

  const ric = (window as any).requestIdleCallback as ((cb: () => void, opts?: { timeout: number }) => number) | undefined;
  if (ric) {
    let ricId: number | undefined;
    const t = window.setTimeout(() => {
      if (!cancelled) ricId = ric(warmEssentials, { timeout: 2500 });
    }, 1800);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      if (ricId !== undefined) try { (window as any).cancelIdleCallback?.(ricId); } catch {}
    };
  }

  const timer = window.setTimeout(warmEssentials, 2200);
  return () => {
    cancelled = true;
    window.clearTimeout(timer);
  };
}
