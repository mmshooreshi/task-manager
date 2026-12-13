import React from 'react';
import { User } from '../types';
import { displayName } from '../context/AppContext';
import { parseAvatarStyle } from '../lib/avatar';
import { AvatarBadge } from './AvatarBadge';

type Size = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
const BOX: Record<Size, string> = {
  xs: 'w-5 h-5',
  sm: 'w-6 h-6',
  md: 'w-8 h-8',
  lg: 'w-11 h-11',
  xl: 'w-20 h-20',
};
const BASE_PX: Record<Size, number> = {
  xs: 12,
  sm: 14,
  md: 18,
  lg: 24,
  xl: 44,
};
const ACC_PX: Record<Size, number> = {
  xs: 7,
  sm: 10,
  md: 12,
  lg: 15,
  xl: 22,
};

export function isOnlineRecently(u?: Pick<User, 'last_seen_at'> | null) {
  if (!u?.last_seen_at) return false;
  const t = new Date(u.last_seen_at.endsWith('Z') || u.last_seen_at.includes('+') ? u.last_seen_at : u.last_seen_at + 'Z');
  return Date.now() - t.getTime() < 10 * 60 * 1000;
}

export const Avatar: React.FC<{
  user?: Pick<User, 'avatar_emoji' | 'avatar_color' | 'username' | 'display_name' | 'last_seen_at'> | null;
  size?: Size;
  ring?: boolean;
  showPresence?: boolean;
  className?: string;
}> = ({ user, size = 'sm', ring = false, showPresence = false, className = '' }) => {
  const online = showPresence && isOnlineRecently(user);
  const st = parseAvatarStyle(user?.avatar_color);
  const emojiChar = user ? user.avatar_emoji : '·';

  return (
    <span
      title={user ? displayName(user) : 'Unassigned'}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${BOX[size]} ${
        ring ? 'ring-1 ring-[#0d1117] rounded-lg' : ''
      } ${className}`}
    >
      <AvatarBadge
        emoji={emojiChar}
        style={user ? st : { ...st, bg: '#161a1d', accessory: '', frame: 'thin', anim: 'none' }}
        basePx={BASE_PX[size]}
        accPx={ACC_PX[size]}
      />
      {online && (
        <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#161a1d]" />
      )}
    </span>
  );
};

/** Side-by-side avatars with clean spacing (no overlap). */
export const AvatarStack: React.FC<{
  users: (User | undefined)[];
  max?: number;
  size?: Size;
}> = ({ users, max = 3, size = 'xs' }) => {
  const list = users.filter(Boolean) as User[];
  if (list.length === 0) return null;
  const shown = list.slice(0, max);
  const extra = list.length - shown.length;
  return (
    <span className="inline-flex items-center gap-1" title={list.map((u) => displayName(u)).join(', ')}>
      {shown.map((u) => (
        <Avatar key={u.id} user={u} size={size} />
      ))}
      {extra > 0 && (
        <span className={`inline-flex items-center justify-center bg-[#22272b] border border-[#2d343b] text-slate-300 font-semibold rounded-lg ${BOX[size]} text-[11px]`}>
          +{extra}
        </span>
      )}
    </span>
  );
};
