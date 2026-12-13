import React, { useId } from 'react';
import { AvatarStyle, isColorEmoji, SHAPE_GEOMETRY } from '../lib/avatar';

export const AvatarBadge: React.FC<{
  emoji: string;
  style: AvatarStyle;
  basePx: number;
  accPx: number;
  interactive?: boolean;
  showAccRing?: boolean;
  onGlyphPointerDown?: (e: React.PointerEvent) => void;
  onAccPointerDown?: (e: React.PointerEvent) => void;
  className?: string;
}> = ({
  emoji,
  style: st,
  basePx,
  accPx,
  interactive = false,
  showAccRing = false,
  onGlyphPointerDown,
  onAccPointerDown,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const geom = SHAPE_GEOMETRY[st.shape] || SHAPE_GEOMETRY.rounded;
  const colorEmoji = isColorEmoji(emoji);
  const accIsEmoji = isColorEmoji(st.accessory);

  const animActive = st.anim !== 'none';
  const animateGlyph = animActive && (st.animTarget === 'glyph' || st.animTarget === 'both');
  const animateBg = animActive && (st.animTarget === 'bg' || st.animTarget === 'both');

  const glyphAnimCls = animateGlyph
    ? colorEmoji
      ? `emoji-anim-${st.anim}`
      : `glyph-anim-${st.anim}`
    : '';
  const bgAnimCls = animateBg && st.anim !== 'float' ? `bg-anim-${st.anim}` : '';

  const fontSize = Math.round(basePx * st.scale);
  const strokeWidth = basePx >= 40 ? '0.8px' : '0.35px';
  const isGradientGlyphText =
    !colorEmoji &&
    animateGlyph &&
    (st.anim === 'hue' || st.anim === 'aurora' || st.anim === 'neon' || st.anim === 'ember');

  const glyphStyle: React.CSSProperties = {
    fontSize: `${fontSize}px`,
    color: colorEmoji || isGradientGlyphText ? undefined : st.fg,
    fontWeight: !colorEmoji && st.bold ? 700 : 400,
    WebkitTextStroke: !colorEmoji && !isGradientGlyphText && st.bold ? `${strokeWidth} currentColor` : undefined,
    lineHeight: 1,
  };

  return (
    <span className={`relative w-full h-full inline-flex items-center justify-center select-none ${className}`}>
      {/* Clipped backdrop + animated background aura + glyph */}
      <span
        onPointerDown={onGlyphPointerDown}
        className={`relative w-full h-full inline-flex items-center justify-center overflow-hidden ${
          interactive ? 'cursor-grab active:cursor-grabbing touch-none' : ''
        }`}
        style={{
          backgroundColor: st.bg,
          clipPath: geom.clip,
          WebkitClipPath: geom.clip,
        }}
      >
        {/* Subtle inner depth sheen */}
        <span
          aria-hidden
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'radial-gradient(circle at 30% 20%, rgba(255,255,255,0.14), transparent 62%)',
          }}
        />

        {/* Animated background layer when target is bg or both */}
        {bgAnimCls && (
          <span aria-hidden className={`absolute inset-0 pointer-events-none ${bgAnimCls}`} />
        )}

        {/* Position wrapper (separate from float transform so drag offset never fights CSS animation) */}
        <span
          aria-hidden
          className="relative inline-flex items-center justify-center pointer-events-none"
          style={{
            transform: st.gx || st.gy ? `translate(${st.gx}%, ${st.gy}%)` : undefined,
          }}
        >
          <span
            className={`inline-block leading-none ${colorEmoji ? 'font-emoji' : 'font-glyph'} ${glyphAnimCls}`}
            style={glyphStyle}
          >
            {emoji}
          </span>
        </span>
      </span>

      {/* Crisp Vector SVG Frame Overlay (works flawlessly on every shape) */}
      {st.frame !== 'none' && (
        <svg
          viewBox="0 0 100 100"
          aria-hidden
          className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
        >
          <defs>
            <linearGradient id={`prism-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="33%" stopColor="#c084fc" />
              <stop offset="66%" stopColor="#f472b6" />
              <stop offset="100%" stopColor="#fbbf24" />
              <animateTransform
                attributeName="gradientTransform"
                type="rotate"
                from="0 0.5 0.5"
                to="360 0.5 0.5"
                dur="4s"
                repeatCount="indefinite"
              />
            </linearGradient>
            <filter id={`glow-${uid}`} x="-25%" y="-25%" width="150%" height="150%">
              <feDropShadow dx="0" dy="0" stdDeviation="3.2" floodColor={st.fg} floodOpacity="0.85" />
            </filter>
          </defs>

          {st.frame === 'thin' && (
            <path
              d={geom.svgPath}
              fill="none"
              stroke={st.fg}
              strokeOpacity="0.34"
              strokeWidth="2.5"
            />
          )}

          {st.frame === 'double' && (
            <>
              <path d={geom.svgPath} fill="none" stroke={st.fg} strokeOpacity="0.72" strokeWidth="2.4" />
              <path d={geom.innerSvgPath} fill="none" stroke={st.fg} strokeOpacity="0.35" strokeWidth="1.4" />
            </>
          )}

          {st.frame === 'glow' && (
            <path
              d={geom.svgPath}
              fill="none"
              stroke={st.fg}
              strokeOpacity="0.92"
              strokeWidth="3"
              filter={`url(#glow-${uid})`}
            />
          )}

          {st.frame === 'prism' && (
            <path
              d={geom.svgPath}
              fill="none"
              stroke={`url(#prism-${uid})`}
              strokeWidth="3.6"
            />
          )}

          {st.frame === 'dashed' && (
            <path
              d={geom.svgPath}
              fill="none"
              stroke={st.fg}
              strokeOpacity="0.78"
              strokeWidth="2.8"
              strokeDasharray="8 6"
              strokeLinecap="round"
            />
          )}

          {st.frame === 'brackets' && (
            <g fill="none" stroke={st.fg} strokeOpacity="0.88" strokeWidth="4" strokeLinecap="round">
              <path d="M 6 26 V 8 H 24" />
              <path d="M 76 8 H 94 V 26" />
              <path d="M 94 74 V 92 H 76" />
              <path d="M 24 92 H 6 V 74" />
            </g>
          )}
        </svg>
      )}

      {/* Accessory Badge */}
      {st.accessory && (
        <span
          aria-hidden={!interactive}
          onPointerDown={onAccPointerDown}
          className={`absolute leading-none drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${
            interactive
              ? 'cursor-grab active:cursor-grabbing select-none touch-none rounded-full p-0.5 hover:ring-1 hover:ring-accent-400'
              : 'pointer-events-none'
          } ${showAccRing ? 'ring-1 ring-white/25' : ''} ${accIsEmoji ? 'font-emoji' : 'font-glyph'}`}
          style={{
            left: `${50 + st.ax}%`,
            top: `${50 + st.ay}%`,
            transform: 'translate(-50%, -50%)',
            fontSize: `${accPx}px`,
            color: accIsEmoji ? undefined : st.ac,
          }}
        >
          {st.accessory}
        </span>
      )}
    </span>
  );
};
