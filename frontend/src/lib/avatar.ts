export type AvatarShape = 'rounded' | 'circle' | 'squircle' | 'hex' | 'octagon' | 'diamond' | 'shield';
export type AvatarFrame = 'none' | 'thin' | 'double' | 'glow' | 'prism' | 'dashed' | 'brackets';
export type AvatarAnim = 'none' | 'hue' | 'aurora' | 'neon' | 'ember' | 'float' | 'shimmer';
export type AvatarAnimTarget = 'glyph' | 'bg' | 'both';

export interface AvatarStyle {
  fg: string;
  bg: string;
  ac: string;               // accessory color (independent of glyph color)
  scale: number;            // 0.75 .. 1.75
  bold: boolean;
  accessory: string;        // '' or unicode badge
  gx: number;               // main glyph X offset (-40 .. 40 %)
  gy: number;               // main glyph Y offset (-40 .. 40 %)
  ax: number;               // accessory X offset (-48 .. 48 %)
  ay: number;               // accessory Y offset (-48 .. 48 %)
  shape: AvatarShape;
  frame: AvatarFrame;
  anim: AvatarAnim;
  animTarget: AvatarAnimTarget;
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
  animTarget: 'glyph',
};

const PREFIX = 'json:';

const VALID_SHAPES: AvatarShape[] = ['rounded', 'circle', 'squircle', 'hex', 'octagon', 'diamond', 'shield'];
const VALID_FRAMES: AvatarFrame[] = ['none', 'thin', 'double', 'glow', 'prism', 'dashed', 'brackets'];
const VALID_ANIMS: AvatarAnim[] = ['none', 'hue', 'aurora', 'neon', 'ember', 'float', 'shimmer'];
const VALID_TARGETS: AvatarAnimTarget[] = ['glyph', 'bg', 'both'];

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
        const rawShape = obj.sh ?? obj.shape;
        const shape: AvatarShape =
          rawShape === 'square'
            ? 'rounded'
            : VALID_SHAPES.includes(rawShape)
            ? rawShape
            : 'rounded';
        const rawAnim = obj.an ?? obj.anim;
        const anim: AvatarAnim =
          rawAnim === 'pulse'
            ? 'neon'
            : VALID_ANIMS.includes(rawAnim)
            ? rawAnim
            : 'none';
        const rawTarget = obj.at ?? obj.animTarget;
        const animTarget: AvatarAnimTarget = VALID_TARGETS.includes(rawTarget) ? rawTarget : 'glyph';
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
          shape,
          frame: VALID_FRAMES.includes(obj.fr ?? obj.frame) ? (obj.fr ?? obj.frame) : 'thin',
          anim,
          animTarget,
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
    at: style.animTarget,
  };
  return `${PREFIX}${JSON.stringify(payload)}`;
}

/** Best-effort accent color string for places needing a single CSS hex. */
export function avatarAccentHex(raw?: string | null): string {
  return parseAvatarStyle(raw).bg;
}

/** SVG path (100x100 viewBox) + CSS clip-path for every avatar shape. */
export const SHAPE_GEOMETRY: Record<
  AvatarShape,
  { clip: string; svgPath: string; innerSvgPath: string }
> = {
  rounded: {
    clip: 'inset(0 round 22%)',
    svgPath: 'M 22 2 H 78 A 20 20 0 0 1 98 22 V 78 A 20 20 0 0 1 78 98 H 22 A 20 20 0 0 1 2 78 V 22 A 20 20 0 0 1 22 2 Z',
    innerSvgPath: 'M 24 7 H 76 A 17 17 0 0 1 93 24 V 76 A 17 17 0 0 1 76 93 H 24 A 17 17 0 0 1 7 76 V 24 A 17 17 0 0 1 24 7 Z',
  },
  squircle: {
    clip: 'inset(0 round 34%)',
    svgPath: 'M 34 2 H 66 A 32 32 0 0 1 98 34 V 66 A 32 32 0 0 1 66 98 H 34 A 32 32 0 0 1 2 66 V 34 A 32 32 0 0 1 34 2 Z',
    innerSvgPath: 'M 35 7 H 65 A 28 28 0 0 1 93 35 V 65 A 28 28 0 0 1 65 93 H 35 A 28 28 0 0 1 7 65 V 35 A 28 28 0 0 1 35 7 Z',
  },
  circle: {
    clip: 'circle(50% at 50% 50%)',
    svgPath: 'M 50 2 A 48 48 0 1 1 49.99 2 Z',
    innerSvgPath: 'M 50 7 A 43 43 0 1 1 49.99 7 Z',
  },
  hex: {
    clip: 'polygon(50% 2%, 93% 26%, 93% 74%, 50% 98%, 7% 74%, 7% 26%)',
    svgPath: 'M 50 3 L 92 26.5 L 92 73.5 L 50 97 L 8 73.5 L 8 26.5 Z',
    innerSvgPath: 'M 50 8.5 L 87 29.5 L 87 70.5 L 50 91.5 L 13 70.5 L 13 29.5 Z',
  },
  octagon: {
    clip: 'polygon(30% 2%, 70% 2%, 98% 30%, 98% 70%, 70% 98%, 30% 98%, 2% 70%, 2% 30%)',
    svgPath: 'M 30 3 L 70 3 L 97 30 L 97 70 L 70 97 L 30 97 L 3 70 L 3 30 Z',
    innerSvgPath: 'M 32 8 L 68 8 L 92 32 L 92 68 L 68 92 L 32 92 L 8 68 L 8 32 Z',
  },
  diamond: {
    clip: 'polygon(50% 2%, 98% 50%, 50% 98%, 2% 50%)',
    svgPath: 'M 50 3 L 97 50 L 50 97 L 3 50 Z',
    innerSvgPath: 'M 50 9.5 L 90.5 50 L 50 90.5 L 9.5 50 Z',
  },
  shield: {
    clip: 'polygon(50% 2%, 94% 16%, 90% 58%, 50% 98%, 10% 58%, 6% 16%)',
    svgPath: 'M 50 3 L 93 17 L 89 57 Q 76 82 50 97 Q 24 82 11 57 L 7 17 Z',
    innerSvgPath: 'M 50 8.5 L 88 21 L 84 55 Q 72 77 50 91 Q 28 77 16 55 L 12 21 Z',
  },
};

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
