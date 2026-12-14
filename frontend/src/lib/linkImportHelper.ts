import { FetchedLinkMeta } from '../types';
import { API_ORIGIN, api, getStoredToken } from '../services/api';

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
): Promise<{ imageUrl?: string; textContent?: string } | null> {
  // 1. Dropped image file (or screenshot file)
  if (dt.files && dt.files.length > 0) {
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
    image_url: 'Image URL',
    url_slug: 'Guessed from URL',
  };
  return { text: map[strategy] || strategy, tone: strategy === 'url_slug' ? 'muted' : 'ok' };
}
