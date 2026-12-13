export type AvatarShape = 'rounded' | 'circle' | 'hex' | 'square';
export type AvatarFrame = 'none' | 'thin' | 'double' | 'glow' | 'dashed';

export interface AvatarStyle {
  fg: string;
  bg: string;
  scale: number; // 0.8 .. 1.7
  bold: boolean;
  accessory: string; // '' or unicode badge
  shape: AvatarShape;
  frame: AvatarFrame;
}

export const DEFAULT_AVATAR_STYLE: AvatarStyle = {
  fg: '#f8fafc',
  bg: '#1e293b',
  scale: 1.28,
  bold: true,
  accessory: '',
  shape: 'rounded',
  frame: 'thin',
};

const PREFIX = 'json:';

function isHex(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v.trim());
}

/** Decode either a legacy plain hex color ("#06b6d4") or an encoded AvatarStyle string. */
export function parseAvatarStyle(raw?: string | null): AvatarStyle {
  const s = (raw || '').trim();
  if (s.startsWith(PREFIX)) {
    try {
      const obj = JSON.parse(s.slice(PREFIX.length));
      if (obj && typeof obj === 'object') {
        const scaleNum = Number(obj.s ?? obj.scale ?? DEFAULT_AVATAR_STYLE.scale);
        return {
          fg: isHex(obj.fg) ? obj.fg : DEFAULT_AVATAR_STYLE.fg,
          bg: isHex(obj.bg) ? obj.bg : DEFAULT_AVATAR_STYLE.bg,
          scale: Number.isFinite(scaleNum) ? Math.min(1.75, Math.max(0.75, scaleNum)) : DEFAULT_AVATAR_STYLE.scale,
          bold: Boolean(obj.b ?? obj.bold ?? false),
          accessory: typeof (obj.a ?? obj.accessory) === 'string' ? (obj.a ?? obj.accessory).slice(0, 4) : '',
          shape: (['rounded', 'circle', 'hex', 'square'] as AvatarShape[]).includes(obj.sh ?? obj.shape)
            ? (obj.sh ?? obj.shape)
            : 'rounded',
          frame: (['none', 'thin', 'double', 'glow', 'dashed'] as AvatarFrame[]).includes(obj.fr ?? obj.frame)
            ? (obj.fr ?? obj.frame)
            : 'thin',
        };
      }
    } catch {
      // fall through to legacy
    }
  }
  if (isHex(s)) {
    return {
      ...DEFAULT_AVATAR_STYLE,
      fg: '#ffffff',
      bg: s,
      scale: 1.24,
      bold: true,
    };
  }
  return { ...DEFAULT_AVATAR_STYLE };
}

/** Encode AvatarStyle compactly into the existing `avatar_color` DB string column. */
export function encodeAvatarStyle(style: AvatarStyle): string {
  const payload = {
    fg: style.fg,
    bg: style.bg,
    s: Math.round(style.scale * 100) / 100,
    b: style.bold ? 1 : 0,
    a: style.accessory || '',
    sh: style.shape,
    fr: style.frame,
  };
  return `${PREFIX}${JSON.stringify(payload)}`;
}

/** Best-effort accent color string for places needing a single CSS hex (charts, borders). */
export function avatarAccentHex(raw?: string | null): string {
  const st = parseAvatarStyle(raw);
  return st.bg;
}

export const AVATAR_ACCESSORIES: { id: string; glyph: string; label: string }[] = [
  { id: 'none', glyph: '', label: 'None' },
  { id: 'crown', glyph: '♛', label: 'Crown' },
  { id: 'halo', glyph: '◎', label: 'Halo' },
  { id: 'sparkle', glyph: '✦', label: 'Sparkle' },
  { id: 'star', glyph: '★', label: 'Star' },
  { id: 'bolt', glyph: '⚡', label: 'Bolt' },
  { id: 'moon', glyph: '☽', label: 'Moon' },
  { id: 'sun', glyph: '☀', label: 'Sun' },
  { id: 'gem', glyph: '◆', label: 'Gem' },
  { id: 'eye', glyph: '𓂀', label: 'Mini Eye' },
  { id: 'fire', glyph: '🜂', label: 'Fire' },
  { id: 'inf', glyph: '∞', label: 'Infinity' },
  { id: 'cross', glyph: '⸸', label: 'Cross' },
  { id: 'sword', glyph: '⚔', label: 'Swords' },
  { id: 'clover', glyph: '☘', label: 'Clover' },
  { id: 'dot', glyph: '●', label: 'Orb' },
];
