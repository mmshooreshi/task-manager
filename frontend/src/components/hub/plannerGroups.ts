import { getCacheNamespace } from '../../services/cache';

export const GROUP_COLORS = [
  '#4472ee',
  '#06b6d4',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#f97316',
  '#ef4444',
  '#84cc16',
];

export const DEFAULT_GROUP_PRESETS = ['General', 'Orders', 'Prototypes', 'Home', 'Gifts', 'Upgrades'];

export interface StoredGroupMeta {
  name: string;
  color: string;
}

function storageKey(): string {
  return `wandos_planner_groups_v1:${getCacheNamespace()}`;
}

function colorForName(name: string): string {
  if (name === 'General') return '#64748b';
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return GROUP_COLORS[h % GROUP_COLORS.length];
}

export function readStoredGroups(): StoredGroupMeta[] {
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return [{ name: 'General', color: '#64748b' }];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [{ name: 'General', color: '#64748b' }];
    return parsed.filter((g) => g && typeof g.name === 'string' && g.name.trim());
  } catch {
    return [{ name: 'General', color: '#64748b' }];
  }
}

export function writeStoredGroups(groups: StoredGroupMeta[]): void {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(groups));
  } catch {
    // ignore storage quota errors
  }
}

export function ensureGroupInStore(name: string, color?: string): StoredGroupMeta[] {
  const clean = name.trim();
  if (!clean) return readStoredGroups();
  const list = readStoredGroups();
  const idx = list.findIndex((g) => g.name.toLowerCase() === clean.toLowerCase());
  if (idx >= 0) {
    if (color) list[idx] = { ...list[idx], color };
  } else {
    list.push({ name: clean, color: color || colorForName(clean) });
  }
  writeStoredGroups(list);
  return list;
}

export function renameStoredGroup(oldName: string, newName: string): StoredGroupMeta[] {
  const cleanNew = newName.trim();
  if (!cleanNew) return readStoredGroups();
  const list = readStoredGroups();
  const existingTarget = list.findIndex((g) => g.name.toLowerCase() === cleanNew.toLowerCase());
  const oldIdx = list.findIndex((g) => g.name.toLowerCase() === oldName.toLowerCase());
  if (oldIdx >= 0 && existingTarget >= 0 && existingTarget !== oldIdx) {
    list.splice(oldIdx, 1);
  } else if (oldIdx >= 0) {
    list[oldIdx] = { ...list[oldIdx], name: cleanNew };
  } else if (existingTarget < 0) {
    list.push({ name: cleanNew, color: colorForName(cleanNew) });
  }
  writeStoredGroups(list);
  return list;
}

export function removeStoredGroup(name: string): StoredGroupMeta[] {
  const list = readStoredGroups().filter((g) => g.name.toLowerCase() !== name.toLowerCase());
  if (!list.some((g) => g.name.toLowerCase() === 'general')) {
    list.unshift({ name: 'General', color: '#64748b' });
  }
  writeStoredGroups(list);
  return list;
}

export function getGroupColor(name: string, store?: StoredGroupMeta[]): string {
  const list = store ?? readStoredGroups();
  const found = list.find((g) => g.name.toLowerCase() === (name || 'General').toLowerCase());
  return found?.color || colorForName(name || 'General');
}

export function mergeGroupCatalog(
  itemGroupNames: string[],
  store?: StoredGroupMeta[]
): StoredGroupMeta[] {
  const saved = store ?? readStoredGroups();
  const out: StoredGroupMeta[] = [];
  const seen = new Set<string>();

  const push = (name: string, color?: string) => {
    const clean = (name || 'General').trim() || 'General';
    const low = clean.toLowerCase();
    if (seen.has(low)) return;
    seen.add(low);
    out.push({ name: clean, color: color || colorForName(clean) });
  };

  push('General', saved.find((g) => g.name.toLowerCase() === 'general')?.color || '#64748b');
  saved.forEach((g) => push(g.name, g.color));
  itemGroupNames.forEach((n) => push(n));
  return out;
}
