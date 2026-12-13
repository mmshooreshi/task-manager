export type AvatarShape = 'rounded' | 'circle' | 'hex' | 'square';
export type AvatarFrame = 'none' | 'thin' | 'double' | 'glow' | 'dashed';
export type AvatarAnim = 'none' | 'hue' | 'aurora' | 'pulse' | 'shimmer';

export interface AvatarStyle {
  fg: string;
  bg: string;
  ac: string;          // accessory color (independent of glyph color)
  scale: number;       // 0.75 .. 1.75
  bold: boolean;
  accessory: string;   // '' or unicode badge
  gx: number;          // main glyph X offset (-40 .. 40 %)
  gy: number;          // main glyph Y offset (-40 .. 40 %)
  ax: number;          // accessory X offset (-48 .. 48 %)
  ay: number;          // accessory Y offset (-48 .. 48 %)
  shape: AvatarShape;
  frame: AvatarFrame;
  anim: AvatarAnim;
}

export const DEFAULT_AVATAR_STYLE: AvatarStyle = {
  fg: '#f8fafc',
  bg: '#1e293b',
  ac: '#facc15',
  scale: 1.28,
  bold: true,
  accessory: '',
  gx: 0,
  gy: 0,
  ax: 38,
  ay: -38,
  shape: 'rounded',
  frame: 'thin',
  anim: 'none',
};

const PREFIX = 'json:';

function isHex(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v.trim());
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = Number(n);
  return Number.isFinite(num) ? Math.min(max, Math.max(min, num)) : fallback;
}

/** Detect standard OS color emojis so they keep native Apple/Windows/Android color rendering. */
export function isColorEmoji(str?: string | null): boolean {
  if (!str) return false;
  // Emoji Presentation or pictographic ranges (excluding Egyptian hieroglyphs 13000-1342F, alchemy 1F700-1F77F, cuneiform 12000-1254F)
  const cp = str.codePointAt(0) ?? 0;
  if (cp >= 0x13000 && cp <= 0x1342f) return false; // Hieroglyphs
  if (cp >= 0x1f700 && cp <= 0x1f77f) return false; // Alchemical
  if (cp >= 0x12000 && cp <= 0x1254f) return false; // Cuneiform
  if (str.includes('\uFE0F') || str.includes('\u200D')) return true;
  if (cp >= 0x1f300 && cp <= 0x1f6ff) return true;
  if (cp >= 0x1f900 && cp <= 0x1faff) return true;
  if (cp >= 0x2300 && cp <= 0x27bf && /\p{Emoji_Presentation}/u.test(str)) return true;
  return false;
}

/** Decode either a legacy plain hex color ("#06b6d4") or an encoded AvatarStyle string. */
export function parseAvatarStyle(raw?: string | null): AvatarStyle {
  const s = (raw || '').trim();
  if (s.startsWith(PREFIX)) {
    try {
      const obj = JSON.parse(s.slice(PREFIX.length));
      if (obj && typeof obj === 'object') {
        const fg = isHex(obj.fg) ? obj.fg : DEFAULT_AVATAR_STYLE.fg;
        return {
          fg,
          bg: isHex(obj.bg) ? obj.bg : DEFAULT_AVATAR_STYLE.bg,
          ac: isHex(obj.ac) ? obj.ac : fg,
          scale: clamp(obj.s ?? obj.scale, 0.75, 1.75, DEFAULT_AVATAR_STYLE.scale),
          bold: Boolean(obj.b ?? obj.bold ?? false),
          accessory: typeof (obj.a ?? obj.accessory) === 'string' ? (obj.a ?? obj.accessory).slice(0, 4) : '',
          gx: clamp(obj.gx, -40, 40, 0),
          gy: clamp(obj.gy, -40, 40, 0),
          ax: clamp(obj.ax, -48, 48, 38),
          ay: clamp(obj.ay, -48, 48, -38),
          shape: (['rounded', 'circle', 'hex', 'square'] as AvatarShape[]).includes(obj.sh ?? obj.shape)
            ? (obj.sh ?? obj.shape)
            : 'rounded',
          frame: (['none', 'thin', 'double', 'glow', 'dashed'] as AvatarFrame[]).includes(obj.fr ?? obj.frame)
            ? (obj.fr ?? obj.frame)
            : 'thin',
          anim: (['none', 'hue', 'aurora', 'pulse', 'shimmer'] as AvatarAnim[]).includes(obj.an ?? obj.anim)
            ? (obj.an ?? obj.anim)
            : 'none',
        };
      }
    } catch {
      // fall through
    }
  }
  if (isHex(s)) {
    return {
      ...DEFAULT_AVATAR_STYLE,
      fg: '#ffffff',
      bg: s,
      ac: '#facc15',
      scale: 1.24,
      bold: true,
    };
  }
  return { ...DEFAULT_AVATAR_STYLE };
}

/** Encode AvatarStyle compactly into the existing `avatar_color` DB string column. */
export function encodeAvatarStyle(style: AvatarStyle): string {
  const payload: Record<string, unknown> = {
    fg: style.fg,
    bg: style.bg,
    ac: style.ac,
    s: Math.round(style.scale * 100) / 100,
    b: style.bold ? 1 : 0,
    a: style.accessory || '',
    gx: Math.round(style.gx),
    gy: Math.round(style.gy),
    ax: Math.round(style.ax),
    ay: Math.round(style.ay),
    sh: style.shape,
    fr: style.frame,
    an: style.anim,
  };
  return `${PREFIX}${JSON.stringify(payload)}`;
}

/** Best-effort accent color string for places needing a single CSS hex. */
export function avatarAccentHex(raw?: string | null): string {
  return parseAvatarStyle(raw).bg;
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
