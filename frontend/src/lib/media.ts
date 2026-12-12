import { api, API_ORIGIN } from '../services/api';

/** Short-lived token for <img>/3D-viewer URLs (they can't send auth headers). */
let cached: { token: string; until: number } | null = null;
let pending: Promise<string> | null = null;

export async function getMediaToken(): Promise<string> {
  if (cached && cached.until > Date.now()) return cached.token;
  if (!pending) {
    pending = api.library.mediaToken().then((r) => {
      cached = { token: r.token, until: Date.now() + (r.expires_in - 600) * 1000 };
      pending = null;
      return r.token;
    }).catch((e) => { pending = null; throw e; });
  }
  return pending;
}

export function thumbUrl(versionId: number, token: string) {
  return `${API_ORIGIN}/api/library/versions/${versionId}/thumb?token=${encodeURIComponent(token)}`;
}

export function downloadUrl(versionId: number, token: string, inline = false) {
  return `${API_ORIGIN}/api/library/versions/${versionId}/download?token=${encodeURIComponent(token)}${inline ? '&inline=true' : ''}`;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const VIEWABLE_3D = new Set(['stl', '3mf', 'obj']);
