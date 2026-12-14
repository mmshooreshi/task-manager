// WANDOS service worker: app shell offline, always-fresh pages after a deploy,
// and persistent local browser cache for extracted external image URLs (zero server storage used).
const CACHE_NAME = 'wandos-tasks-v6';
const IMG_CACHE = 'wandos-ext-img-v2';
const MAX_CACHED_IMAGES = 350;
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png'];

function isExpiringSignedUrl(rawUrl) {
  return /[?&](X-Amz-Signature|X-Amz-Credential|Signature|Expires)=/i.test(rawUrl) || /\.amazonaws\.com/i.test(rawUrl);
}

async function trimImageCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length > MAX_CACHED_IMAGES) {
      const excess = keys.length - MAX_CACHED_IMAGES + 30;
      await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
    }
  } catch {
    // ignore quota/eviction errors
  }
}

async function putImageInCache(cache, req, res, allowOpaque = true) {
  if (!res) return;
  if (!res.ok && !(allowOpaque && res.type === 'opaque')) return;
  try {
    await cache.put(req, res.clone());
    void trimImageCache(cache);
  } catch {
    // ignore opaque/quota failures
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== IMG_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// Background warmup triggered by the frontend after extracting or loading plan image URLs
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'CACHE_IMAGES' || !Array.isArray(event.data.urls)) return;
  const urls = event.data.urls.filter(
    (u) => typeof u === 'string' && /^https?:\/\//i.test(u) && !isExpiringSignedUrl(u)
  );
  if (!urls.length) return;

  event.waitUntil(
    caches.open(IMG_CACHE).then(async (cache) => {
      for (const rawUrl of urls) {
        try {
          const hit = await cache.match(rawUrl);
          if (hit) continue;
          const req = new Request(rawUrl, {
            mode: 'no-cors',
            referrerPolicy: 'no-referrer',
            credentials: 'omit',
          });
          const res = await fetch(req);
          await putImageInCache(cache, rawUrl, res);
        } catch {
          // ignore broken/offline URLs
        }
      }
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // External & durable same-origin photo requests: Cache-First in persistent browser CacheStorage.
  // Never cache pre-signed AWS/S3 expiring URLs directly (they are served via /api/hub/logs/.../photo/).
  const isImageReq =
    request.destination === 'image' &&
    url.protocol.startsWith('http') &&
    !url.pathname.startsWith('/api/stream') &&
    !isExpiringSignedUrl(request.url);

  const isSameOriginCachedMedia =
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/api/files/') || /^\/api\/hub\/logs\/\d+\/photo\/(cover|snapshot)$/.test(url.pathname));

  if (isImageReq && (url.origin !== self.location.origin || isSameOriginCachedMedia)) {
    event.respondWith(
      caches.open(IMG_CACHE).then(async (cache) => {
        const cached = await cache.match(request.url);
        if (cached) return cached;
        const netReq =
          url.origin !== self.location.origin
            ? new Request(request.url, {
                mode: 'no-cors',
                referrerPolicy: 'no-referrer',
                credentials: 'omit',
              })
            : request;
        const res = await fetch(netReq);
        await putImageInCache(cache, request.url, res, url.origin !== self.location.origin);
        return res;
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // API requests: always network; JSON error when offline
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(
        () => new Response(JSON.stringify({ detail: 'You are offline. Changes will sync once reconnected.' }), {
          headers: { 'Content-Type': 'application/json' },
          status: 503,
        })
      )
    );
    return;
  }

  // Page navigations: network first so a new deploy shows up immediately, cached shell offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put('/', copy));
          return res;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  // Hashed build assets and icons: cache first (file names change on every build)
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, copy));
          }
          return res;
        })
    )
  );
});

// Web Push Notifications (background print lifecycle, per-layer tests, task alerts)
self.addEventListener('push', (event) => {
  const show = async () => {
    let payload = {};
    try {
      payload = event.data ? event.data.json() : {};
    } catch {
      payload = { title: 'WANDOS Notification', body: event.data ? event.data.text() : '' };
    }
    const title = payload.title || 'WANDOS Notification';
    const options = {
      body: payload.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: payload.tag || 'wandos-push',
      renotify: payload.renotify !== false,
      data: { url: payload.url || '/' },
    };
    try {
      await self.registration.showNotification(title, options);
    } catch {
      await self.registration.showNotification('WANDOS Notification', { body: options.body });
    }
  };
  event.waitUntil(show());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const c of clientsList) {
        if ('focus' in c) {
          c.focus();
          if ('navigate' in c && targetUrl) {
            try { c.navigate(targetUrl); } catch {}
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
