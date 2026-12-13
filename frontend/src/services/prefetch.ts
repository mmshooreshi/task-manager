import { api, getStoredToken } from './api';
import { fetchWithCache } from './cache';

const STALE_WARM_MS = 20_000;

export function prefetchTasks() {
  if (!navigator.onLine || !getStoredToken()) return;
  void fetchWithCache('tasks:list', () => api.getTasks(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  void fetchWithCache('tasks:projects', () => api.getProjects(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
}

export function prefetchPrintHub() {
  if (!navigator.onLine || !getStoredToken()) return;
  void fetchWithCache('hub:summary', () => api.hub.summary(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  void fetchWithCache('hub:printers', () => api.hub.printers(), { staleMs: STALE_WARM_MS, background: true })
    .then((list) => {
      list.slice(0, 4).forEach((p) => {
        void fetchWithCache(`hub:printer-status:${p.id}`, () => api.hub.printerStatus(p.id), {
          staleMs: 4_500,
          background: true,
          quiet: true,
        }).catch(() => {});
      });
    })
    .catch(() => {});
  void fetchWithCache('hub:plan', () => api.hub.plan(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  void fetchWithCache('hub:filaments', () => api.hub.filaments(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  void fetchWithCache('hub:logs', () => api.hub.logs(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  void fetchWithCache('hub:profiles', () => api.hub.profiles(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  void fetchWithCache('hub:procedures', () => api.hub.procedures(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
}

export function prefetchLibrary() {
  if (!navigator.onLine || !getStoredToken()) return;
  void fetchWithCache('library:files', () => api.library.files(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
}

export function prefetchAdmin(tab?: string) {
  if (!navigator.onLine || !getStoredToken()) return;
  if (!tab || tab === 'overview') {
    void fetchWithCache('admin:stats', () => api.admin.stats(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
    void fetchWithCache('admin:audit:8', () => api.admin.audit(8), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  }
  if (!tab || tab === 'settings') {
    void fetchWithCache('admin:settings', () => api.admin.settings(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
    void fetchWithCache('admin:demo-status', () => api.admin.demoStatus(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  }
  if (!tab || tab === 'users') {
    void fetchWithCache('admin:users', () => api.admin.users(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  }
  if (!tab || tab === 'projects') {
    void fetchWithCache('admin:projects', () => api.admin.projects(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  }
  if (!tab || tab === 'backups') {
    void fetchWithCache('admin:backups', () => api.admin.backups(), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  }
  if (!tab || tab === 'audit') {
    void fetchWithCache('admin:audit:default', () => api.admin.audit(400), { staleMs: STALE_WARM_MS, background: true }).catch(() => {});
  }
}

export function prefetchRoute(path: string, isAdmin: boolean) {
  if (path === '/' || path.startsWith('/?')) prefetchTasks();
  else if (path.startsWith('/prints')) prefetchPrintHub();
  else if (path.startsWith('/library')) prefetchLibrary();
  else if (path.startsWith('/admin') && isAdmin) prefetchAdmin();
}

/** Warms all workspace pages smoothly in background waves after login/boot. */
export function startBackgroundWarmup(isAdmin: boolean): () => void {
  if (!navigator.onLine || !getStoredToken()) return () => {};
  let cancelled = false;
  const timers: number[] = [];

  const runWave1 = () => {
    if (cancelled) return;
    prefetchPrintHub();
  };
  const runWave2 = () => {
    if (cancelled) return;
    prefetchLibrary();
    prefetchTasks();
    if (isAdmin) prefetchAdmin();
  };

  const ric = (window as any).requestIdleCallback as ((cb: () => void, opts?: { timeout: number }) => number) | undefined;
  if (ric) {
    const id1 = ric(() => runWave1(), { timeout: 900 });
    timers.push(window.setTimeout(() => !cancelled && runWave2(), 1100));
    return () => {
      cancelled = true;
      try { (window as any).cancelIdleCallback?.(id1); } catch {}
      timers.forEach((t) => window.clearTimeout(t));
    };
  }

  timers.push(window.setTimeout(runWave1, 350));
  timers.push(window.setTimeout(runWave2, 1100));
  return () => {
    cancelled = true;
    timers.forEach((t) => window.clearTimeout(t));
  };
}
