import { PlanStatus, PrintPlanItem } from '../../types';

export const PLAN_STATUS_META: Record<PlanStatus, { label: string; badge: string; dot: string }> = {
  planned: {
    label: 'Planned',
    badge: 'text-sky-300 bg-sky-500/15 border-sky-500/30',
    dot: 'bg-sky-400',
  },
  printing: {
    label: 'Printing',
    badge: 'text-amber-300 bg-amber-500/15 border-amber-500/30',
    dot: 'bg-amber-400',
  },
  printed: {
    label: 'Printed',
    badge: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30',
    dot: 'bg-emerald-400',
  },
  postponed: {
    label: 'Postponed',
    badge: 'text-purple-300 bg-purple-500/15 border-purple-500/30',
    dot: 'bg-purple-400',
  },
  skipped: {
    label: 'Skipped',
    badge: 'text-slate-400 bg-slate-500/15 border-slate-600/40',
    dot: 'bg-slate-500',
  },
};

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(iso: string, delta: number): string {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return toIsoDate(d);
}

export function startOfWeekMon(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  const day = d.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return toIsoDate(d);
}

export function getMonthGridDays(year: number, monthIndex: number): string[] {
  const first = new Date(year, monthIndex, 1, 12, 0, 0);
  const startIso = startOfWeekMon(toIsoDate(first));
  const days: string[] = [];
  for (let i = 0; i < 42; i++) {
    days.push(addDays(startIso, i));
  }
  // Trim trailing week if all 7 days belong to next month
  const lastWeekFirst = days[35];
  if (Number(lastWeekFirst.slice(5, 7)) !== monthIndex + 1) {
    return days.slice(0, 35);
  }
  return days;
}

export function getWeekDays(anchorIso: string): string[] {
  const mon = startOfWeekMon(anchorIso);
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
}

export function fmtShortDay(iso: string): { dow: string; num: string; month: string } {
  const d = new Date(`${iso}T12:00:00`);
  return {
    dow: d.toLocaleDateString('en-US', { weekday: 'short' }),
    num: String(d.getDate()),
    month: d.toLocaleDateString('en-US', { month: 'short' }),
  };
}

export function sumMetrics(items: PrintPlanItem[]) {
  let minutes = 0;
  let grams = 0;
  let pendingCount = 0;
  let printedCount = 0;
  for (const it of items) {
    if (it.status !== 'skipped') {
      minutes += it.est_duration_min || 0;
      grams += it.est_filament_g || 0;
    }
    if (it.status === 'printed') printedCount++;
    else if (it.status !== 'skipped') pendingCount++;
  }
  return { minutes, grams: Math.round(grams * 10) / 10, pendingCount, printedCount };
}
