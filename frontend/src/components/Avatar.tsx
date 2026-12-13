import React from 'react';
import { User } from '../types';
import { displayName } from '../context/AppContext';
import { isColorEmoji, parseAvatarStyle } from '../lib/avatar';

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
const ROUNDED: Record<Size, string> = {
  xs: 'rounded-md',
  sm: 'rounded-lg',
  md: 'rounded-lg',
  lg: 'rounded-xl',
  xl: 'rounded-2xl',
};
const ACC_PX: Record<Size, number> = {
  xs: 8,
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
  const colorEmoji = isColorEmoji(emojiChar);
  const accIsEmoji = isColorEmoji(st.accessory);

  const shapeCls =
    st.shape === 'circle'
      ? 'rounded-full'
      : st.shape === 'square'
      ? 'rounded-[3px]'
      : st.shape === 'hex'
      ? 'avatar-hex'
      : ROUNDED[size];

  const animCls = st.anim !== 'none' ? `avatar-anim-${st.anim}` : '';

  const borderStyle: React.CSSProperties =
    st.shape === 'hex'
      ? {}
      : st.frame === 'none'
      ? { border: 'none' }
      : st.frame === 'double'
      ? { border: `2px solid ${st.fg}aa`, boxShadow: `inset 0 0 0 1px ${st.bg}` }
      : st.frame === 'dashed'
      ? { border: `1.5px dashed ${st.fg}aa` }
      : st.frame === 'glow'
      ? { border: `1.5px solid ${st.fg}cc`, boxShadow: `0 0 10px ${st.fg}55` }
      : { border: `1px solid ${st.fg}38` };

  const fontSize = Math.round(BASE_PX[size] * st.scale);
  const glyphStyle: React.CSSProperties = {
    fontSize: `${fontSize}px`,
    color: colorEmoji ? undefined : st.fg,
    fontWeight: !colorEmoji && st.bold ? 700 : 400,
    WebkitTextStroke: !colorEmoji && st.bold ? (size === 'xl' ? '0.7px currentColor' : '0.35px currentColor') : undefined,
    transform: st.gx || st.gy ? `translate(${st.gx}%, ${st.gy}%)` : undefined,
    lineHeight: 1,
  };

  return (
    <span
      title={user ? displayName(user) : 'Unassigned'}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${BOX[size]} ${
        ring ? 'ring-1 ring-[#0d1117]' : ''
      } ${className}`}
    >
      <span
        className={`relative w-full h-full inline-flex items-center justify-center overflow-hidden ${colorEmoji ? 'font-emoji' : 'font-glyph'} ${shapeCls} ${animCls}`}
        style={{ backgroundColor: user ? st.bg : '#161a1d', ...borderStyle }}
      >
        <span aria-hidden style={glyphStyle}>
          {emojiChar}
        </span>
      </span>
      {user && st.accessory && size !== 'xs' && (
        <span
          aria-hidden
          className={`absolute pointer-events-none leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] ${accIsEmoji ? 'font-emoji' : 'font-glyph'}`}
          style={{
            left: `${50 + st.ax}%`,
            top: `${50 + st.ay}%`,
            transform: 'translate(-50%, -50%)',
            fontSize: `${ACC_PX[size]}px`,
            color: accIsEmoji ? undefined : st.ac,
          }}
        >
          {st.accessory}
        </span>
      )}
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
        <span className={`inline-flex items-center justify-center bg-[#22272b] border border-[#2d343b] text-slate-300 font-semibold ${BOX[size]} ${ROUNDED[size]} text-[11px]`}>
          +{extra}
        </span>
      )}
    </span>
  );
};
