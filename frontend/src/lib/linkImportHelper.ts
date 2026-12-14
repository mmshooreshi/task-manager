import { FetchedLinkMeta } from '../types';
import { API_ORIGIN, api, getStoredToken } from '../services/api';

export interface GrabPayload {
  url: string;
  title?: string;
  description?: string;
  images?: string[];
  text?: string;
  html?: string;
  est_duration_min?: number | null;
  est_filament_g?: number | null;
  material?: string | null;
}

/** Builds a bookmarklet script users can drag to their bookmarks bar or run on any open model tab. */
export function buildGrabBookmarklet(appOrigin: string): string {
  const originLiteral = JSON.stringify(appOrigin);
  const fn = `
    (async function(){
      try {
        var meta = function(k){
          var el = document.querySelector('meta[property="'+k+'"],meta[name="'+k+'"]');
          return el ? (el.getAttribute('content')||'') : '';
        };
        var h1 = document.querySelector('h1');
        var title = meta('og:title') || (h1 ? h1.innerText.trim() : '') || document.title || '';
        var desc = meta('og:description') || meta('description') || '';
        var imgs = [];
        var addImg = function(s){
          if (!s || typeof s !== 'string') return;
          if (s.indexOf('http')===0 && !/avatar|icon|logo|favicon|sprite/i.test(s) && imgs.indexOf(s)<0 && imgs.length<14){
            imgs.push(s);
          }
        };
        addImg(meta('og:image') || meta('twitter:image'));

        var estMin = null, estG = null, mat = null;
        var scanObj = function(o, d){
          if (!o || d > 8) return;
          if (Array.isArray(o)) { for (var i=0; i<o.length && i<25; i++) scanObj(o[i], d+1); return; }
          if (typeof o !== 'object') return;
          for (var k in o) {
            if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
            var v = o[k], kl = String(k).toLowerCase();
            if (typeof v === 'string' && v.indexOf('http') === 0 && /cover|thumb|image|picture|preview|photo/.test(kl)) addImg(v);
            var num = typeof v === 'number' ? v : (typeof v === 'string' && /^\\d+(?:\\.\\d+)?$/.test(v) ? Number(v) : NaN);
            if (!isNaN(num) && num > 0) {
              if (!estMin && (kl==='prediction'||kl==='costtime'||kl==='totalprediction'||kl==='printduration'||kl==='estimatedprinttime'||kl==='printtime')) {
                estMin = (kl==='prediction'||kl==='costtime'||kl==='totalprediction'||kl==='printduration'||num>180) ? Math.max(1, Math.round(num/60)) : Math.round(num);
              }
              if (!estG && (kl==='weight'||kl==='usedg'||kl==='usedgrams'||kl==='filamentweight'||kl==='totalweight'||kl==='weightgrams'||kl==='materialweight')) {
                if (num >= 0.5 && num <= 10000) estG = Math.round(num*10)/10;
              }
            }
            if (!mat && typeof v === 'string' && /^(PLA|PLA\\+|PLA-CF|PETG|PETG-CF|ASA|ABS|TPU|PC|PA-CF)$/i.test(v.trim())) {
              mat = v.trim().toUpperCase();
            }
            if (v && typeof v === 'object') scanObj(v, d+1);
          }
        };

        var nd = document.getElementById('__NEXT_DATA__');
        if (nd && nd.textContent) { try { scanObj(JSON.parse(nd.textContent), 0); } catch(e){} }

        var mwMatch = location.href.match(/makerworld\\.com\\/(?:[a-z-]+\\/)?models\\/(\\d+)/i);
        if (mwMatch && (!estMin || !estG || imgs.length < 2)) {
          try {
            var r = await fetch('/api/v1/design-service/design/' + mwMatch[1], { credentials: 'include' });
            if (r.ok) {
              var mw = await r.json();
              if (mw.title && (!title || title.length < 3)) title = mw.title;
              if (mw.coverUrl) addImg(mw.coverUrl);
              scanObj(mw, 0);
            }
          } catch(e){}
        }

        var thMatch = location.href.match(/thangs\\.com\\/(?:designer\\/[^/]+\\/3d-model\\/.*-|m\\/)(\\d+)/i);
        if (thMatch && (!estMin || !estG || imgs.length < 2)) {
          try {
            var r2 = await fetch('/api/models/' + thMatch[1], { credentials: 'include' });
            if (r2.ok) {
              var th = await r2.json();
              if (th.name) title = th.name;
              scanObj(th, 0);
            }
          } catch(e){}
        }

        var els = Array.prototype.slice.call(document.querySelectorAll('img'));
        els.sort(function(a,b){
          var sa = (a.naturalWidth||a.width||0)*(a.naturalHeight||a.height||0);
          var sb = (b.naturalWidth||b.width||0)*(b.naturalHeight||b.height||0);
          return sb - sa;
        });
        for (var i=0; i<els.length && imgs.length<12; i++) addImg(els[i].currentSrc || els[i].src || '');

        var fullTxt = document.body ? document.body.innerText : '';
        var lines = fullTxt.split(/\\r?\\n/).map(function(s){ return s.trim(); }).filter(Boolean);
        var metricLines = lines.filter(function(ln){
          return ln.length <= 120 && /(\\d+\\s*(?:h|hr|hrs|hour|hours|m|min|mins|minute|minutes|g|gram|grams|kg)\\b|\\d+:\\d+|filament|weight|print\\s*time|duration|material|pla|petg|abs|asa|tpu|layer|nozzle|infill)/i.test(ln);
        });
        var packedText = metricLines.slice(0, 60).join('\\n') + '\\n' + fullTxt.slice(0, 8000);

        var payload = {
          url: location.href,
          title: title.slice(0,180),
          description: desc.slice(0,400),
          images: imgs,
          text: packedText,
          est_duration_min: estMin,
          est_filament_g: estG,
          material: mat
        };
        if (window.opener) {
          try { window.opener.postMessage({ type: 'wandos:grab', payload: payload }, '*'); } catch(e){}
        }
        var plainDump = (title ? title + '\\n' : '') + packedText + '\\n' + imgs.join('\\n');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(plainDump).catch(function(){});
        }
        if (window.opener) {
          var badge = document.createElement('div');
          badge.textContent = 'Sent to WANDOS ✓';
          badge.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;background:#10b981;color:#fff;padding:10px 14px;border-radius:10px;font:600 13px system-ui;box-shadow:0 8px 24px rgba(0,0,0,.35)';
          document.body.appendChild(badge);
          setTimeout(function(){ try{ window.close(); }catch(e){} badge.remove(); }, 700);
        } else {
          var slim = {
            url: payload.url,
            title: payload.title,
            description: payload.description,
            images: imgs.slice(0,6),
            text: metricLines.slice(0,45).join('\\n') + '\\n' + fullTxt.slice(0,3200),
            est_duration_min: estMin,
            est_filament_g: estG,
            material: mat
          };
          var b64 = btoa(unescape(encodeURIComponent(JSON.stringify(slim))));
          window.open(${originLiteral} + '/prints?tab=planner#grab=' + encodeURIComponent(b64), '_blank');
        }
      } catch(err) {
        alert('WANDOS grab error: ' + err);
      }
    })();
  `.replace(/\s+/g, ' ').trim();
  return `javascript:${fn}`;
}

/** Reads #grab=<base64> from URL hash cleanly when launched from another browser tab via the bookmarklet. */
export function consumeGrabFromUrlHash(): GrabPayload | null {
  try {
    const hash = window.location.hash || '';
    const idx = hash.indexOf('grab=');
    if (idx < 0) return null;
    const raw = decodeURIComponent(hash.slice(idx + 5).split('&')[0]);
    const json = decodeURIComponent(escape(atob(raw)));
    const parsed = JSON.parse(json) as GrabPayload;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    return parsed && parsed.url ? parsed : null;
  } catch {
    return null;
  }
}

/** Normalizes model page URLs (ignores query strings like ?image=... and trailing slashes) to match existing items. */
export function normalizeModelUrl(raw?: string | null): string {
  if (!raw) return '';
  try {
    const u = new URL(raw.trim());
    return `${u.origin.toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return raw.trim().replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
  }
}

/** Relays a #grab payload to an already-open PlanItemModal/BatchLinkImportModal tab over BroadcastChannel. */
export async function relayGrabToOpenModal(payload: GrabPayload): Promise<boolean> {
  if (typeof BroadcastChannel === 'undefined') return false;
  return new Promise((resolve) => {
    let settled = false;
    const ch = new BroadcastChannel('wandos_grab');
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ch.close();
      resolve(ok);
    };
    ch.onmessage = (ev) => {
      if (ev.data?.type === 'wandos:grab_ack') finish(true);
    };
    ch.postMessage({ type: 'wandos:grab', payload });
    const timer = setTimeout(() => finish(false), 180);
  });
}

/** Converts a captured browser GrabPayload into structured metadata using backend metric extraction. */
export async function parseGrabPayload(payload: GrabPayload): Promise<Partial<FetchedLinkMeta>> {
  const imgUrls = (payload.images || []).filter(Boolean);
  const textCombined = [payload.title, payload.description, payload.text, ...imgUrls].filter(Boolean).join('\n');
  let metrics: Partial<FetchedLinkMeta> = {};
  try {
    metrics = await api.hub.parsePlanContent(payload.url, textCombined);
  } catch {}
  const mergedImgs = Array.from(new Set([...imgUrls, ...(metrics.images || [])])).slice(0, 16);
  return {
    source_url: payload.url,
    title: payload.title || metrics.title,
    description: payload.description || metrics.description,
    image_url: mergedImgs[0] || metrics.image_url || null,
    images: mergedImgs,
    est_duration_min: payload.est_duration_min ?? metrics.est_duration_min,
    est_filament_g: payload.est_filament_g ?? metrics.est_filament_g,
    material: payload.material || metrics.material,
    blocked: false,
    strategy: 'browser_grab',
  };
}

const IMAGE_URL_RE = /^https?:\/\/[^\s]+\.(?:jpg|jpeg|png|webp|gif|avif)(?:\?[^\s]*)?$/i;
const CDN_IMAGE_HOST_RE = /^https?:\/\/(?:media\.printables\.com|makerworld\.bblmw\.com|images\.thingiverse\.com|cdn\.thingiverse\.com|storage\.googleapis\.com|opengraph\.githubassets\.com)\/[^\s]+$/i;

export function isLikelyImageUrl(text: string): boolean {
  const t = (text || '').trim();
  if (!t || !/^https?:\/\//i.test(t) || /\s/.test(t)) return false;
  return IMAGE_URL_RE.test(t) || CDN_IMAGE_HOST_RE.test(t);
}

export async function loadCorsSafeImageForCrop(url: string): Promise<string> {
  if (!url) throw new Error('No image URL');
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  // Fetch through authenticated proxy so external CDN CORS headers never taint the canvas
  const token = getStoredToken();
  const proxyUrl = `${API_ORIGIN}/api/hub/plan/proxy-image?url=${encodeURIComponent(url)}`;
  const res = await fetch(proxyUrl, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error('Could not load image for cropping');
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export interface ClipboardImageCandidate {
  kind: 'image_blob' | 'image_url';
  imageUrl: string;
  previewText: string;
}

/** Silently inspects clipboard for an image screenshot or image URL (requires existing grant or user focus). */
export async function probeClipboardForImage(): Promise<ClipboardImageCandidate | null> {
  if (!navigator.clipboard) return null;
  if (typeof navigator.clipboard.read === 'function') {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const dataUrl = await compressImageBlobToDataUrl(blob, 900);
          return { kind: 'image_blob', imageUrl: dataUrl, previewText: 'Copied screenshot / image' };
        }
      }
      for (const item of items) {
        if (item.types.includes('text/plain')) {
          const text = (await (await item.getType('text/plain')).text()).trim();
          if (isLikelyImageUrl(text)) {
            return { kind: 'image_url', imageUrl: text, previewText: text };
          }
        }
      }
    } catch {
      return null;
    }
  }
  try {
    const text = (await navigator.clipboard.readText()).trim();
    if (isLikelyImageUrl(text)) {
      return { kind: 'image_url', imageUrl: text, previewText: text };
    }
  } catch {
    return null;
  }
  return null;
}

export function openModelPopup(url: string): Window | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const w = Math.min(1040, Math.max(420, window.screen.availWidth - 140));
  const h = Math.min(820, Math.max(540, window.screen.availHeight - 120));
  const left = Math.round((window.screen.availWidth - w) / 2);
  const top = Math.round((window.screen.availHeight - h) / 2);
  const win = window.open(
    url,
    'wandos_model_popup',
    `popup=yes,width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`
  );
  if (!win) {
    return window.open(url, '_blank', 'noopener,noreferrer');
  }
  try {
    win.focus();
  } catch {
    // ignore
  }
  return win;
}

export async function compressImageBlobToDataUrl(blob: Blob, maxPx = 420): Promise<string> {
  const dataUrl: string = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('Failed to read image'));
    r.readAsDataURL(blob);
  });

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxPx / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const webp = canvas.toDataURL('image/webp', 0.84);
      resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function extractDroppedAsset(
  dt: DataTransfer
): Promise<{ imageUrl?: string; textContent?: string; slicerFile?: File } | null> {
  // 1. Dropped image file or .3mf / .gcode file
  if (dt.files && dt.files.length > 0) {
    const slicerFile = Array.from(dt.files).find((f) => /\.(3mf|gcode|gco)$/i.test(f.name));
    if (slicerFile) {
      return { slicerFile };
    }
    const imgFile = Array.from(dt.files).find((f) => f.type.startsWith('image/'));
    if (imgFile) {
      const dataUrl = await compressImageBlobToDataUrl(imgFile);
      return { imageUrl: dataUrl };
    }
  }

  // 2. Dragged image from another browser tab / popup (text/html often carries <img src="...">)
  const html = dt.getData('text/html') || '';
  if (html) {
    const m = html.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
    if (m && m[1] && /^https?:\/\//i.test(m[1])) {
      return { imageUrl: m[1] };
    }
  }

  // 3. Dropped URL / URI list
  const uri = (dt.getData('text/uri-list') || dt.getData('text/plain') || '').trim();
  if (uri) {
    if (IMAGE_URL_RE.test(uri) || (uri.startsWith('https://') && !html)) {
      // If it looks like an image URL, set imageUrl; otherwise return as text/html if markup
      if (IMAGE_URL_RE.test(uri) || uri.includes('cdn') || uri.includes('image') || uri.includes('thumb')) {
        return { imageUrl: uri };
      }
    }
    return { textContent: html || uri };
  }

  if (html) return { textContent: html };
  return null;
}

export async function parseSmartContent(
  sourceUrl: string,
  content: string
): Promise<Partial<FetchedLinkMeta> & { imageUrl?: string }> {
  const trimmed = content.trim();
  if (!trimmed) return {};
  if (IMAGE_URL_RE.test(trimmed)) {
    return { imageUrl: trimmed, image_url: trimmed, images: [trimmed], strategy: 'image_url' };
  }
  const parsed = await api.hub.parsePlanContent(sourceUrl, trimmed);
  return { ...parsed, strategy: parsed.strategy || 'user_paste' };
}

export { isLikelyImageUrl as _isLikelyImageUrl };

export function extractClipboardHtmlAndPlain(dt: DataTransfer): string {
  const htmlText = dt.getData('text/html') || '';
  const plain = dt.getData('text/plain') || '';
  if (htmlText && plain.trim()) return `${plain.trim()}\n<!--WANDOS_HTML-->\n${htmlText}`;
  return htmlText || plain;
}

export async function smartPasteFromClipboard(
  sourceUrl: string
): Promise<{ meta?: FetchedLinkMeta; imageUrl?: string; error?: string }> {
  if (!navigator.clipboard) {
    return { error: 'Clipboard access unavailable — use the Paste HTML/Text box or Ctrl/Cmd+V on the photo.' };
  }

  // Try rich clipboard items first (supports pasted screenshots + HTML!)
  if (typeof navigator.clipboard.read === 'function') {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const dataUrl = await compressImageBlobToDataUrl(blob);
          return { imageUrl: dataUrl };
        }
      }
      for (const item of items) {
        if (item.types.includes('text/html')) {
          const htmlText = await (await item.getType('text/html')).text();
          if (htmlText && htmlText.length > 20) {
            const plain = item.types.includes('text/plain')
              ? await (await item.getType('text/plain')).text()
              : '';
            // Always send BOTH plain text (exact readable numbers/grams/hours) and HTML (images/metadata)
            const combined = plain.trim() ? `${plain.trim()}\n<!--WANDOS_HTML-->\n${htmlText}` : htmlText;
            const meta = await api.hub.parsePlanContent(sourceUrl, combined);
            return { meta: { ...meta, strategy: 'user_paste' } };
          }
        }
        if (item.types.includes('text/plain')) {
          const text = (await (await item.getType('text/plain')).text()).trim();
          if (!text) continue;
          if (IMAGE_URL_RE.test(text)) return { imageUrl: text };
          const meta = await api.hub.parsePlanContent(sourceUrl, text);
          return { meta: { ...meta, strategy: 'user_paste' } };
        }
      }
    } catch {
      // Fall back to readText below if permission prompt declined rich read
    }
  }

  try {
    const text = (await navigator.clipboard.readText()).trim();
    if (!text) return { error: 'Clipboard is empty — copy text or an image from the popup first.' };
    if (IMAGE_URL_RE.test(text)) return { imageUrl: text };
    const meta = await api.hub.parsePlanContent(sourceUrl, text);
    return { meta: { ...meta, strategy: 'user_paste' } };
  } catch {
    return { error: 'Browser blocked automatic clipboard read — press Ctrl/Cmd+V into the box below.' };
  }
}

export function formatStrategyLabel(strategy?: string, blocked?: boolean): { text: string; tone: 'ok' | 'warn' | 'muted' } | null {
  if (!strategy) return null;
  if (blocked || strategy.startsWith('http_') || strategy === 'challenge_page') {
    return { text: 'Bot protection (403) — popup & inline edit ready', tone: 'warn' };
  }
  const map: Record<string, string> = {
    printables_api: 'Printables API',
    makerworld_api: 'MakerWorld API',
    thangs_api: 'Thangs API',
    github_api: 'GitHub API',
    oembed: 'oEmbed',
    direct_html: 'Page Metadata',
    html: 'Page Metadata',
    direct_image: 'Direct Image',
    user_paste: 'Parsed from Popup/Paste',
    browser_grab: 'Grabbed from Browser Tab',
    slicer_file: 'Extracted from .3mf / .gcode',
    image_url: 'Image URL',
    url_slug: 'Guessed from URL',
  };
  return { text: map[strategy] || strategy, tone: strategy === 'url_slug' ? 'muted' : 'ok' };
}
