import { PrintLog } from '../types';
import { isExpiringCloudImageUrl, logPhotoUrl } from './media';

export interface PlanPrintSummary {
  total: number;
  succeeded: number;
  partial: number;
  failed: number;
  liveLog: PrintLog | null;
  latestLog: PrintLog | null;
  lastPrintedLabel: string | null;
  totalActualMin: number;
  totalActualG: number;
}

export function formatShortDateLabel(raw?: string | null): string | null {
  if (!raw) return null;
  const iso = raw.slice(0, 10);
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const diffDays = Math.round((today.getTime() - d.getTime()) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function summarizePlanLogs(logs: PrintLog[]): PlanPrintSummary {
  if (!logs || logs.length === 0) {
    return {
      total: 0,
      succeeded: 0,
      partial: 0,
      failed: 0,
      liveLog: null,
      latestLog: null,
      lastPrintedLabel: null,
      totalActualMin: 0,
      totalActualG: 0,
    };
  }
  const sorted = [...logs].sort((a, b) => {
    const da = a.ended_at || a.started_at || a.printed_on || a.created_at || '';
    const db = b.ended_at || b.started_at || b.printed_on || b.created_at || '';
    return db.localeCompare(da) || b.id - a.id;
  });
  let succeeded = 0;
  let partial = 0;
  let failed = 0;
  let liveLog: PrintLog | null = null;
  let totalActualMin = 0;
  let totalActualG = 0;

  for (const lg of sorted) {
    if (lg.outcome === 'in_progress') {
      if (!liveLog) liveLog = lg;
    } else if (lg.outcome === 'success') {
      succeeded++;
    } else if (lg.outcome === 'partial') {
      partial++;
    } else if (lg.outcome === 'failed') {
      failed++;
    }
    if (lg.duration_min && lg.duration_min > 0) totalActualMin += lg.duration_min;
    if (lg.filament_g && lg.filament_g > 0) totalActualG += lg.filament_g;
  }

  const latestLog = sorted.find((l) => l.outcome !== 'in_progress') || sorted[0] || null;
  const rawDate = latestLog
    ? latestLog.printed_on || latestLog.ended_at || latestLog.started_at || latestLog.created_at
    : null;

  return {
    total: logs.length,
    succeeded,
    partial,
    failed,
    liveLog,
    latestLog,
    lastPrintedLabel: formatShortDateLabel(rawDate),
    totalActualMin,
    totalActualG: Math.round(totalActualG * 10) / 10,
  };
}

/** Simple word-overlap score for sorting candidate log/plan matches. */
export function scoreTitleMatch(a?: string | null, b?: string | null): number {
  if (!a || !b) return 0;
  const tok = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter((w) => w.length >= 2)
    );
  const sa = tok(a);
  const sb = tok(b);
  if (!sa.size || !sb.size) return 0;
  let hits = 0;
  sa.forEach((w) => {
    if (sb.has(w)) hits++;
  });
  return hits / Math.max(sa.size, sb.size);
}

/** Extract durable plate cover + last camera snapshot URLs (routing Bambu S3 URLs through local backend cache/refresher). */
export function getLogMedia(log: PrintLog, mediaToken?: string | null): {
  coverUrl: string | null;
  snapshotUrl: string | null;
  primaryUrl: string | null;
  hasCover: boolean;
  hasSnapshot: boolean;
} {
  const ct = (log.raw_cloud?.cloud_task as Record<string, unknown> | undefined) || {};
  const rawCover =
    (typeof ct.cover === 'string' && ct.cover.trim()) ||
    (log.cover_url && log.cover_url.trim()) ||
    null;
  const rawSnapshot =
    (typeof ct.snapShot === 'string' && ct.snapShot.trim()) ||
    (typeof ct.snapshot === 'string' && ct.snapshot.trim()) ||
    null;

  const isCloud = log.source === 'bambu_cloud';
  const proxyCover = Boolean(rawCover && (isCloud || isExpiringCloudImageUrl(rawCover)));
  const proxySnapshot = Boolean(rawSnapshot && (isCloud || isExpiringCloudImageUrl(rawSnapshot)));

  const coverUrl = proxyCover
    ? (mediaToken && log.id ? logPhotoUrl(log.id, 'cover', mediaToken) : null)
    : rawCover;
  const snapshotUrl = proxySnapshot
    ? (mediaToken && log.id ? logPhotoUrl(log.id, 'snapshot', mediaToken) : null)
    : rawSnapshot;
  const primaryUrl = snapshotUrl || coverUrl || null;
  return {
    coverUrl,
    snapshotUrl,
    primaryUrl,
    hasCover: Boolean(rawCover),
    hasSnapshot: Boolean(rawSnapshot),
  };
}
