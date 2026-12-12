import React from 'react';
import { User } from '../types';
import { displayName } from '../context/AppContext';

type Size = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
const SIZES: Record<Size, string> = {
  xs: 'w-5 h-5 text-[11px] rounded-md',
  sm: 'w-6 h-6 text-[13px] rounded-lg',
  md: 'w-8 h-8 text-base rounded-lg',
  lg: 'w-11 h-11 text-xl rounded-xl',
  xl: 'w-16 h-16 text-3xl rounded-2xl',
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
  return (
    <span
      title={user ? displayName(user) : 'Unassigned'}
      className={`relative inline-flex items-center justify-center shrink-0 select-none leading-none ${SIZES[size]} ${
        ring ? 'ring-2 ring-[#161a1d]' : ''
      } ${className}`}
      style={{
        backgroundColor: user ? `${user.avatar_color}33` : '#22272b',
        boxShadow: user ? `inset 0 0 0 1.5px ${user.avatar_color}` : undefined,
      }}
    >
      <span aria-hidden>{user ? user.avatar_emoji : '·'}</span>
      {online && (
        <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#161a1d]" />
      )}
    </span>
  );
};

/** Overlapping avatars, e.g. everyone assigned to a task. */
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
    <span className="inline-flex items-center -space-x-1.5" title={list.map((u) => displayName(u)).join(', ')}>
      {shown.map((u) => (
        <Avatar key={u.id} user={u} size={size} ring />
      ))}
      {extra > 0 && (
        <span className={`inline-flex items-center justify-center bg-[#22272b] text-slate-300 font-semibold ring-2 ring-[#161a1d] ${SIZES[size]} !text-[10px]`}>
          +{extra}
        </span>
      )}
    </span>
  );
};

/** Emoji + name chip, for "who's doing what". */
export const UserChip: React.FC<{ user?: User; muted?: boolean }> = ({ user, muted }) => (
  <span className={`inline-flex items-center gap-1.5 text-xs ${muted ? 'text-slate-400' : 'text-slate-200'}`}>
    <Avatar user={user} size="xs" />
    <span className="truncate">{user ? displayName(user) : 'Unassigned'}</span>
  </span>
);
