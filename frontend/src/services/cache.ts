import { useCallback, useEffect, useRef, useState } from 'react';

interface CacheEnvelope<T> {
  data: T;
  updatedAt: number;
}

const STORAGE_PREFIX = 'wandos_swr_v1';
const MODE_KEY = 'wandos_last_mode';

function initialNamespace(): string {
  try {
    return localStorage.getItem(MODE_KEY) || 'demo';
  } catch {
    return 'demo';
  }
}

let currentNamespace = initialNamespace();
const memCache = new Map<string, CacheEnvelope<any>>();
const inflight = new Map<string, Promise<any>>();
const keyListeners = new Map<string, Set<() => void>>();
const mutationEpoch = new Map<string, number>();
const namespaceListeners = new Set<() => void>();

// Network activity tracking for BottomLoadingBar
let activeForeground = 0;
let activeBackground = 0;
let activeLabel: string | null = null;
const netListeners = new Set<() => void>();

function emitNet() {
  netListeners.forEach((fn) => fn());
}

export function beginNetworkTask(opts?: { background?: boolean; label?: string }): () => void {
  const isBg = Boolean(opts?.background);
  if (isBg) activeBackground += 1;
  else {
    activeForeground += 1;
    if (opts?.label) activeLabel = opts.label;
  }
  emitNet();

  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    if (isBg) activeBackground = Math.max(0, activeBackground - 1);
    else activeForeground = Math.max(0, activeForeground - 1);
    if (activeForeground === 0) activeLabel = null;
    emitNet();
  };
}

export function useNetworkActivity() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    netListeners.add(fn);
    return () => { netListeners.delete(fn); };
  }, []);
  return {
    foreground: activeForeground,
    background: activeBackground,
    active: activeForeground > 0 || activeBackground > 0,
    label: activeLabel,
  };
}

function scopedKey(key: string): string {
  return `${currentNamespace}:${key}`;
}

function storageKey(sKey: string): string {
  return `${STORAGE_PREFIX}:${sKey}`;
}

function notifyKey(sKey: string) {
  keyListeners.get(sKey)?.forEach((fn) => fn());
}

export function setCacheNamespace(isDemo: boolean) {
  const next = isDemo ? 'demo' : 'real';
  const changed = currentNamespace !== next;
  currentNamespace = next;
  try {
    localStorage.setItem(MODE_KEY, next);
  } catch {
    // ignore
  }
  if (changed) {
    namespaceListeners.forEach((fn) => fn());
  }
}

export function getCacheNamespace(): string {
  return currentNamespace;
}

export function readCache<T>(key: string): CacheEnvelope<T> | undefined {
  const sKey = scopedKey(key);
  const mem = memCache.get(sKey);
  if (mem !== undefined) return mem;
  try {
    const raw = localStorage.getItem(storageKey(sKey));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (parsed && 'data' in parsed) {
      memCache.set(sKey, parsed);
      return parsed;
    }
  } catch {
    // corrupted JSON; ignore
  }
  return undefined;
}

export function writeCache<T>(key: string, data: T, opts?: { fromFetch?: boolean }): void {
  const sKey = scopedKey(key);
  if (!opts?.fromFetch) {
    mutationEpoch.set(sKey, (mutationEpoch.get(sKey) ?? 0) + 1);
  }
  const env: CacheEnvelope<T> = { data, updatedAt: Date.now() };
  memCache.set(sKey, env);
  try {
    localStorage.setItem(storageKey(sKey), JSON.stringify(env));
  } catch {
    // Best-effort prune on QuotaExceededError
    try {
      const prefix = `${STORAGE_PREFIX}:`;
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) toRemove.push(k);
      }
      toRemove.slice(0, Math.ceil(toRemove.length / 2)).forEach((k) => localStorage.removeItem(k));
      localStorage.setItem(storageKey(sKey), JSON.stringify(env));
    } catch {
      // still full; keep in memory only
    }
  }
  notifyKey(sKey);
}

export function updateCache<T>(
  key: string,
  updater: (prev: T | undefined) => T | undefined
): T | undefined {
  const prev = readCache<T>(key)?.data;
  const next = updater(prev);
  if (next !== undefined) writeCache(key, next);
  return next;
}

export function clearAllClientCache(): void {
  memCache.clear();
  inflight.clear();
  mutationEpoch.clear();
  try {
    const prefix = `${STORAGE_PREFIX}:`;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

export async function fetchWithCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  opts?: { staleMs?: number; background?: boolean; force?: boolean; label?: string; quiet?: boolean }
): Promise<T> {
  const sKey = scopedKey(key);
  const cached = readCache<T>(key);
  const staleMs = opts?.staleMs ?? 12_000;

  if (!opts?.force && cached && Date.now() - cached.updatedAt < staleMs) {
    return cached.data;
  }

  const pending = inflight.get(sKey);
  if (pending && !opts?.force) return pending;

  const startEpoch = mutationEpoch.get(sKey) ?? 0;
  const endNet = opts?.quiet
    ? () => {}
    : beginNetworkTask({ background: opts?.background ?? Boolean(cached), label: opts?.label });

  const p = fetcher()
    .then((res) => {
      // Never let an in-flight fetch started before a local optimistic mutation overwrite newer local state
      if ((mutationEpoch.get(sKey) ?? 0) === startEpoch) {
        writeCache(key, res, { fromFetch: true });
      }
      return readCache<T>(key)?.data ?? res;
    })
    .finally(() => {
      if (inflight.get(sKey) === p) inflight.delete(sKey);
      endNet();
    });

  inflight.set(sKey, p);
  return p;
}

export interface UseCachedQueryOptions<T> {
  enabled?: boolean;
  staleMs?: number;
  initialData?: T;
  label?: string;
  quiet?: boolean;
}

export function useCachedQuery<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  options?: UseCachedQueryOptions<T>
) {
  const enabled = options?.enabled ?? true;
  const staleMs = options?.staleMs ?? 45_000;
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const [nsVersion, setNsVersion] = useState(0);
  useEffect(() => {
    const fn = () => setNsVersion((v) => v + 1);
    namespaceListeners.add(fn);
    return () => { namespaceListeners.delete(fn); };
  }, []);

  const [data, setDataState] = useState<T | undefined>(() => {
    if (!key) return options?.initialData;
    return readCache<T>(key)?.data ?? options?.initialData;
  });
  const [error, setError] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);

  // Sync synchronously if key or namespace changes
  useEffect(() => {
    if (!key) return;
    const c = readCache<T>(key);
    if (c !== undefined) {
      setDataState(c.data);
    } else if (options?.initialData !== undefined) {
      setDataState(options.initialData);
    }
    const sKey = scopedKey(key);
    const onExt = () => {
      const updated = readCache<T>(key);
      if (updated !== undefined) setDataState(updated.data);
    };
    if (!keyListeners.has(sKey)) keyListeners.set(sKey, new Set());
    keyListeners.get(sKey)!.add(onExt);
    return () => {
      keyListeners.get(sKey)?.delete(onExt);
    };
  }, [key, nsVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(async (force = true) => {
    if (!key || !enabled) return;
    setValidating(true);
    try {
      const fresh = await fetchWithCache(key, () => fetcherRef.current(), {
        staleMs: force ? 0 : staleMs,
        force,
        background: readCache<T>(key) !== undefined,
        label: options?.label,
        quiet: options?.quiet,
      });
      setDataState(fresh);
      setError(null);
      return fresh;
    } catch (e: any) {
      setError(e?.message || 'Failed to load');
      return undefined;
    } finally {
      setValidating(false);
    }
  }, [key, enabled, staleMs, options?.label, options?.quiet]);

  useEffect(() => {
    if (!key || !enabled) return;
    const cached = readCache<T>(key);
    const isFresh = cached && Date.now() - cached.updatedAt < staleMs;
    if (isFresh) return;
    let alive = true;
    setValidating(true);
    fetchWithCache(key, () => fetcherRef.current(), {
      staleMs,
      background: cached !== undefined,
      label: options?.label,
      quiet: options?.quiet,
    })
      .then((res) => {
        if (!alive) return;
        setDataState(res);
        setError(null);
      })
      .catch((e: any) => {
        if (!alive) return;
        setError(e?.message || 'Failed to load');
      })
      .finally(() => {
        if (alive) setValidating(false);
      });
    return () => {
      alive = false;
    };
  }, [key, enabled, nsVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const setData = useCallback(
    (updater: T | ((prev: T | undefined) => T)) => {
      setDataState((prev) => {
        const next = typeof updater === 'function' ? (updater as (p: T | undefined) => T)(prev) : updater;
        if (key && next !== undefined) writeCache(key, next);
        return next;
      });
    },
    [key]
  );

  return {
    data,
    setData,
    error,
    setError,
    validating,
    isInitialLoading: enabled && data === undefined && validating,
    refresh,
  };
}
