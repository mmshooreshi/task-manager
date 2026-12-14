/**
 * Client-side external image cache helper (0 bytes on backend storage).
 * Combines:
 *  1) Persistent browser CacheStorage ('wandos-ext-img-v1') + Service Worker prewarm
 *  2) In-memory decoded Image preloading so cards/thumbnails appear in 0ms on revisit
 */

import { isExpiringCloudImageUrl } from './media';

const IMG_CACHE_NAME = 'wandos-ext-img-v2';
const warmedUrls = new Set<string>();
const failedUrls = new Set<string>();
const pendingDecode = new Set<string>();

export function isCacheableImageUrl(url?: string | null): url is string {
  return Boolean(url && /^https?:\/\//i.test(url) && !isExpiringCloudImageUrl(url));
}

export function isImageWarmed(url?: string | null): boolean {
  return Boolean(url && warmedUrls.has(url));
}

export function markImageWarmed(url?: string | null): void {
  if (url) {
    warmedUrls.add(url);
    failedUrls.delete(url);
  }
}

export function markImageFailed(url?: string | null): void {
  if (!url) return;
  // Never permanently blacklist our own proxy/thumbnail endpoints on transient errors
  if (url.includes('/api/hub/logs/') && url.includes('/photo/')) return;
  failedUrls.add(url);
}

export function hasImageFailed(url?: string | null): boolean {
  return Boolean(url && failedUrls.has(url));
}

async function storeInBrowserCache(urls: string[]): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(IMG_CACHE_NAME);
    for (const url of urls) {
      try {
        const hit = await cache.match(url);
        if (hit) {
          warmedUrls.add(url);
          continue;
        }
        const res = await fetch(url, {
          mode: 'no-cors',
          referrerPolicy: 'no-referrer',
          credentials: 'omit',
        });
        if (res && (res.ok || res.type === 'opaque')) {
          await cache.put(url, res);
          warmedUrls.add(url);
        }
      } catch {
        // ignore CORS/network failures for single URL
      }
    }
  } catch {
    // CacheStorage unavailable in private/insecure context
  }
}

function predecodeQueue(urls: string[], concurrency = 3) {
  let idx = 0;
  const runNext = () => {
    if (idx >= urls.length) return;
    const url = urls[idx++];
    if (warmedUrls.has(url) || failedUrls.has(url) || pendingDecode.has(url)) {
      runNext();
      return;
    }
    pendingDecode.add(url);
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onload = () => {
      pendingDecode.delete(url);
      warmedUrls.add(url);
      runNext();
    };
    img.onerror = () => {
      pendingDecode.delete(url);
      runNext();
    };
    img.src = url;
  };
  for (let i = 0; i < Math.min(concurrency, urls.length); i++) runNext();
}

/** Silently pre-caches external image URLs in browser storage & decodes them during idle time. */
export function warmImageUrls(urls: (string | null | undefined)[]): void {
  const unique = Array.from(
    new Set(urls.filter((u): u is string => isCacheableImageUrl(u) && !warmedUrls.has(u) && !failedUrls.has(u)))
  );
  if (unique.length === 0) return;

  const schedule = typeof window !== 'undefined' && 'requestIdleCallback' in window
    ? (fn: () => void) => (window as any).requestIdleCallback(fn, { timeout: 1500 })
    : (fn: () => void) => setTimeout(fn, 180);

  schedule(() => {
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'CACHE_IMAGES', urls: unique });
    } else {
      void storeInBrowserCache(unique.slice(0, 40));
    }
    predecodeQueue(unique.slice(0, 30), 3);
  });
}
