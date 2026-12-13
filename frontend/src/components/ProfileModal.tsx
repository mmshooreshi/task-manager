import React, { useEffect, useRef, useState } from 'react';
import { X, Check, KeyRound, ArrowLeftRight, Shuffle, RotateCcw, Sparkles, Move } from 'lucide-react';
import { api, setStoredToken } from '../services/api';
import { useApp } from '../context/AppContext';
import { Avatar } from './Avatar';
import { Spinner } from './hub/ui';
import { TouchSlider } from './CustomControls';
import {
  AVATAR_ACCESSORIES,
  AvatarAnim,
  AvatarFrame,
  AvatarShape,
  AvatarStyle,
  DEFAULT_AVATAR_STYLE,
  encodeAvatarStyle,
  isColorEmoji,
  parseAvatarStyle,
} from '../lib/avatar';
import { BG_SWATCHES, FG_SWATCHES, GLYPH_GROUPS } from '../lib/glyphs';

const SHAPES: { id: AvatarShape; label: string }[] = [
  { id: 'rounded', label: 'Rounded' },
  { id: 'circle', label: 'Circle' },
  { id: 'hex', label: 'Hex' },
  { id: 'square', label: 'Square' },
];

const FRAMES: { id: AvatarFrame; label: string }[] = [
  { id: 'thin', label: 'Thin' },
  { id: 'double', label: 'Double' },
  { id: 'glow', label: 'Glow' },
  { id: 'dashed', label: 'Dashed' },
  { id: 'none', label: 'None' },
];

const ANIMS: { id: AvatarAnim; label: string }[] = [
  { id: 'none', label: 'Static' },
  { id: 'hue', label: 'Prism' },
  { id: 'aurora', label: 'Aurora' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'shimmer', label: 'Shimmer' },
];

export const ProfileModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { user, setUser, refreshUsers } = useApp();
  const [emoji, setEmoji] = useState('𓂀');
  const [style, setStyle] = useState<AvatarStyle>(DEFAULT_AVATAR_STYLE);
  const [glyphTab, setGlyphTab] = useState('hiero_creatures');
  const [name, setName] = useState('');
  const [statusText, setStatusText] = useState('');
  const [customEmoji, setCustomEmoji] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dragging, setDragging] = useState<'glyph' | 'acc' | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ x: number; y: number; gx: number; gy: number; ax: number; ay: number } | null>(null);

  useEffect(() => {
    if (isOpen && user) {
      const currentEmoji = user.avatar_emoji || '𓂀';
      setEmoji(currentEmoji);
      const matched = GLYPH_GROUPS.find((g) => g.glyphs.includes(currentEmoji));
      if (matched) setGlyphTab(matched.id);
      setStyle(parseAvatarStyle(user.avatar_color));
      setName(user.display_name || '');
      setStatusText(user.status_text || '');
      setMsg(null);
      setPwMsg(null);
      setPw({ current: '', next: '' });
    }
  }, [isOpen, user]);

  if (!isOpen || !user) return null;

  const startDrag = (target: 'glyph' | 'acc', e: React.PointerEvent) => {
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore if pointer capture is unavailable
    }
    setDragging(target);
    dragStartRef.current = { x: e.clientX, y: e.clientY, gx: style.gx, gy: style.gy, ax: style.ax, ay: style.ay };
  };

  const onDragMove = (e: React.PointerEvent) => {
    const start = dragStartRef.current;
    const stage = stageRef.current;
    if (!dragging || !start || !stage) return;
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dxPct = ((e.clientX - start.x) / rect.width) * 100;
    const dyPct = ((e.clientY - start.y) / rect.height) * 100;
    if (dragging === 'glyph') {
      const nextGx = Math.round(Math.max(-40, Math.min(40, start.gx + dxPct)));
      const nextGy = Math.round(Math.max(-40, Math.min(40, start.gy + dyPct)));
      setStyle((s) => ({ ...s, gx: nextGx, gy: nextGy }));
    } else {
      const nextAx = Math.round(Math.max(-48, Math.min(48, start.ax + dxPct)));
      const nextAy = Math.round(Math.max(-48, Math.min(48, start.ay + dyPct)));
      setStyle((s) => ({ ...s, ax: nextAx, ay: nextAy }));
    }
  };

  const endDrag = () => {
    setDragging(null);
    dragStartRef.current = null;
  };

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const encoded = encodeAvatarStyle(style);
      const updated = await api.updateProfile({
        avatar_emoji: emoji,
        avatar_color: encoded,
        display_name: name,
        status_text: statusText,
      });
      setUser(updated);
      refreshUsers();
      setMsg('Saved');
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setSaving(false);
    }
  };

  const randomize = () => {
    const g = GLYPH_GROUPS[Math.floor(Math.random() * GLYPH_GROUPS.length)];
    const nextEmoji = g.glyphs[Math.floor(Math.random() * g.glyphs.length)];
    const bg = BG_SWATCHES[Math.floor(Math.random() * 16)];
    const fg = FG_SWATCHES[Math.floor(Math.random() * 12)];
    const ac = FG_SWATCHES[Math.floor(Math.random() * 12)];
    const acc = Math.random() > 0.45 ? AVATAR_ACCESSORIES[Math.floor(Math.random() * AVATAR_ACCESSORIES.length)].glyph : '';
    const shape = SHAPES[Math.floor(Math.random() * SHAPES.length)].id;
    const frame = FRAMES[Math.floor(Math.random() * (FRAMES.length - 1))].id;
    const anim = ANIMS[Math.floor(Math.random() * ANIMS.length)].id;
    setEmoji(nextEmoji);
    setGlyphTab(g.id);
    setStyle({ fg, bg, ac, scale: 1.3, bold: true, accessory: acc, gx: 0, gy: 0, ax: 38, ay: -38, shape, frame, anim });
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.changePassword(pw.current, pw.next);
      setStoredToken(res.access_token);
      setPwMsg({ ok: true, text: 'Password changed. Other devices will need to sign in again.' });
      setPw({ current: '', next: '' });
    } catch (err: any) {
      setPwMsg({ ok: false, text: err.message });
    }
  };

  const previewUser = {
    ...user,
    avatar_emoji: emoji,
    avatar_color: encodeAvatarStyle(style),
    display_name: name,
  };

  const activeGroup = GLYPH_GROUPS.find((g) => g.id === glyphTab) || GLYPH_GROUPS[0];
  const colorEmoji = isColorEmoji(emoji);
  const accIsEmoji = isColorEmoji(style.accessory);

  const stageShapeCls =
    style.shape === 'circle'
      ? 'rounded-full'
      : style.shape === 'square'
      ? 'rounded-[4px]'
      : style.shape === 'hex'
      ? 'avatar-hex'
      : 'rounded-2xl';
  const stageAnimCls = style.anim !== 'none' ? `avatar-anim-${style.anim}` : '';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Your profile"
        className="w-full sm:max-w-2xl bg-[#161a1d] border border-[#22272b] rounded-t-2xl sm:rounded-2xl max-h-[94dvh] flex flex-col shadow-xl shadow-black/40 anim-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#22272b]">
          <h2 className="text-sm font-bold text-white">Profile & Avatar Lab</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={randomize}
              className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-[#22272b] hover:bg-[#2d343b] text-slate-200"
            >
              <Shuffle className="w-3.5 h-3.5" /> Randomize
            </button>
            <button onClick={onClose} aria-label="Close" className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* Interactive Drag Stage + Multi-size preview + Name/Status */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl bg-[#101214] border border-[#22272b]">
            <div className="flex flex-col items-center gap-2 shrink-0">
              <div
                ref={stageRef}
                onPointerMove={onDragMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                className="relative w-28 h-28 select-none touch-none"
                title="Drag glyph or accessory to reposition"
              >
                <div
                  onPointerDown={(e) => startDrag('glyph', e)}
                  className={`relative w-full h-full flex items-center justify-center overflow-hidden cursor-grab active:cursor-grabbing ${colorEmoji ? 'font-emoji' : 'font-glyph'} ${stageShapeCls} ${stageAnimCls}`}
                  style={{
                    backgroundColor: style.bg,
                    border:
                      style.shape === 'hex' || style.frame === 'none'
                        ? 'none'
                        : style.frame === 'double'
                        ? `3px solid ${style.fg}aa`
                        : style.frame === 'dashed'
                        ? `2px dashed ${style.fg}aa`
                        : style.frame === 'glow'
                        ? `2px solid ${style.fg}cc`
                        : `1.5px solid ${style.fg}44`,
                    boxShadow: style.frame === 'glow' ? `0 0 14px ${style.fg}66` : undefined,
                  }}
                >
                  <span
                    style={{
                      fontSize: `${Math.round(58 * style.scale)}px`,
                      color: colorEmoji ? undefined : style.fg,
                      fontWeight: !colorEmoji && style.bold ? 700 : 400,
                      WebkitTextStroke: !colorEmoji && style.bold ? '0.8px currentColor' : undefined,
                      transform: `translate(${style.gx}%, ${style.gy}%)`,
                      lineHeight: 1,
                    }}
                  >
                    {emoji}
                  </span>
                </div>
                {style.accessory && (
                  <span
                    onPointerDown={(e) => startDrag('acc', e)}
                    className={`absolute cursor-grab active:cursor-grabbing select-none touch-none leading-none drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] ring-1 ring-white/20 rounded-full p-0.5 hover:ring-accent-400 ${accIsEmoji ? 'font-emoji' : 'font-glyph'}`}
                    style={{
                      left: `${50 + style.ax}%`,
                      top: `${50 + style.ay}%`,
                      transform: 'translate(-50%, -50%)',
                      fontSize: '26px',
                      color: accIsEmoji ? undefined : style.ac,
                    }}
                    title="Drag accessory"
                  >
                    {style.accessory}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1"><Move className="w-3 h-3" /> Drag to move</span>
                {(style.gx !== 0 || style.gy !== 0 || style.ax !== 38 || style.ay !== -38) && (
                  <button
                    type="button"
                    onClick={() => setStyle((s) => ({ ...s, gx: 0, gy: 0, ax: 38, ay: -38 }))}
                    className="inline-flex items-center gap-0.5 text-accent-400 hover:underline"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <Avatar user={previewUser} size="md" />
                <Avatar user={previewUser} size="sm" />
                <Avatar user={previewUser} size="xs" />
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={user.username}
                maxLength={60}
                className="w-full bg-[#161a1d] border border-[#2d343b] rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-accent-500"
                aria-label="Display name"
              />
              <input
                value={statusText}
                onChange={(e) => setStatusText(e.target.value)}
                placeholder="What are you up to? e.g. tuning PETG profile"
                maxLength={120}
                className="w-full bg-[#161a1d] border border-[#2d343b] rounded-lg px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-accent-500"
                aria-label="Status"
              />
              <p className="text-[11px] text-slate-500">@{user.username} · {user.role}</p>
            </div>
          </div>

          {/* Style Controls: Size, Bold, Animation, Shape, Frame */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-400">Glyph size</span>
                <span className="text-xs text-slate-300 tabular-nums">{Math.round(style.scale * 100)}%</span>
              </div>
              <TouchSlider
                ariaLabel="Glyph size"
                min={0.75}
                max={1.75}
                step={0.05}
                value={style.scale}
                onChange={(v) => setStyle((s) => ({ ...s, scale: v }))}
                presets={[
                  { label: 'XS', value: 0.8 },
                  { label: 'S', value: 1.0 },
                  { label: 'M', value: 1.25 },
                  { label: 'L', value: 1.5 },
                  { label: 'XL', value: 1.75 },
                ]}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStyle({ ...style, bold: !style.bold })}
                  aria-pressed={style.bold}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                    style.bold
                      ? 'border-accent-500/60 bg-accent-950/30 text-white'
                      : 'border-[#2d343b] bg-[#101214] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {style.bold ? 'Bold: ON' : 'Bold: OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setStyle({ ...style, fg: style.bg, bg: style.fg })}
                  className="inline-flex items-center gap-1 py-1.5 px-3 rounded-lg text-xs border border-[#2d343b] bg-[#101214] text-slate-300 hover:text-white"
                  title="Swap glyph & background colors"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" /> Swap
                </button>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-400 mb-1.5 flex items-center gap-1"><Sparkles className="w-3 h-3" /> Loop animation</p>
                <div className="flex gap-1">
                  {ANIMS.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setStyle({ ...style, anim: a.id })}
                      className={`flex-1 py-1 px-1.5 rounded-lg text-[11px] border ${
                        style.anim === a.id
                          ? 'border-accent-500/60 bg-accent-950/30 text-white'
                          : 'border-[#22272b] bg-[#101214] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <p className="text-xs font-semibold text-slate-400 mb-1.5">Shape</p>
                <div className="flex gap-1.5">
                  {SHAPES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStyle({ ...style, shape: s.id })}
                      className={`flex-1 py-1 px-2 rounded-lg text-xs border ${
                        style.shape === s.id
                          ? 'border-accent-500/60 bg-accent-950/30 text-white'
                          : 'border-[#22272b] bg-[#101214] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-400 mb-1.5">Frame</p>
                <div className="flex gap-1">
                  {FRAMES.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setStyle({ ...style, frame: f.id })}
                      className={`flex-1 py-1 px-1.5 rounded-lg text-[11px] border ${
                        style.frame === f.id
                          ? 'border-accent-500/60 bg-accent-950/30 text-white'
                          : 'border-[#22272b] bg-[#101214] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Colors: Glyph FG + Background BG */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold text-slate-400">Glyph color</span>
                <input
                  type="color"
                  value={style.fg}
                  onChange={(e) => setStyle({ ...style, fg: e.target.value })}
                  className="w-6 h-5 rounded border border-[#2d343b] bg-transparent cursor-pointer"
                  aria-label="Custom glyph color"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {FG_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setStyle({ ...style, fg: c })}
                    aria-label={`Glyph color ${c}`}
                    className={`w-6 h-6 rounded-full flex items-center justify-center border border-white/15 ${
                      style.fg.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-accent-400' : 'opacity-85 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                  >
                    {style.fg.toLowerCase() === c.toLowerCase() && (
                      <Check className={`w-3 h-3 stroke-[3] ${['#ffffff', '#f8fafc', '#fef08a', '#facc15', '#a3e635'].includes(c) ? 'text-black' : 'text-white'}`} />
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold text-slate-400">Background color</span>
                <input
                  type="color"
                  value={style.bg}
                  onChange={(e) => setStyle({ ...style, bg: e.target.value })}
                  className="w-6 h-5 rounded border border-[#2d343b] bg-transparent cursor-pointer"
                  aria-label="Custom background color"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {BG_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setStyle({ ...style, bg: c })}
                    aria-label={`Background color ${c}`}
                    className={`w-6 h-6 rounded-full flex items-center justify-center border border-white/15 ${
                      style.bg.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-accent-400' : 'opacity-85 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                  >
                    {style.bg.toLowerCase() === c.toLowerCase() && (
                      <Check className={`w-3 h-3 stroke-[3] ${c === '#e2e8f0' ? 'text-black' : 'text-white'}`} />
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Accessory Picker + Independent Accessory Color */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-400">Accessory (drag it on the preview above)</p>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-500">Color</span>
                <input
                  type="color"
                  value={style.ac}
                  onChange={(e) => setStyle({ ...style, ac: e.target.value })}
                  className="w-6 h-5 rounded border border-[#2d343b] bg-transparent cursor-pointer"
                  aria-label="Accessory color"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {AVATAR_ACCESSORIES.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => setStyle({ ...style, accessory: acc.glyph })}
                  title={acc.label}
                  className={`h-8 px-2.5 rounded-lg text-xs font-glyph border flex items-center gap-1 transition-colors ${
                    style.accessory === acc.glyph
                      ? 'border-accent-500/60 bg-accent-950/30 text-white'
                      : 'border-[#22272b] bg-[#101214] text-slate-300 hover:bg-[#1e2328]'
                  }`}
                >
                  {acc.glyph ? <span className="text-sm" style={{ color: style.ac }}>{acc.glyph}</span> : null}
                  <span>{acc.glyph ? '' : 'None'}</span>
                </button>
              ))}
            </div>
            {style.accessory && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {FG_SWATCHES.slice(0, 14).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setStyle({ ...style, ac: c })}
                    className={`w-5 h-5 rounded-full border border-white/15 ${
                      style.ac.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-accent-400' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Accessory color ${c}`}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Glyph Picker */}
          <div className="space-y-2.5">
            <div className="flex gap-1 overflow-x-auto scrollbar-none pb-0.5">
              {GLYPH_GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGlyphTab(g.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs whitespace-nowrap border transition-colors ${
                    glyphTab === g.id
                      ? 'border-accent-500/60 bg-accent-950/30 text-white'
                      : 'border-[#22272b] bg-[#101214] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-8 sm:grid-cols-10 gap-1.5 max-h-56 overflow-y-auto pr-1">
              {activeGroup.glyphs.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setEmoji(em)}
                  aria-pressed={emoji === em}
                  style={{
                    backgroundColor: activeGroup.isEmoji ? style.bg : style.bg,
                    color: activeGroup.isEmoji ? undefined : style.fg,
                    fontWeight: !activeGroup.isEmoji && style.bold ? 700 : 400,
                    WebkitTextStroke: !activeGroup.isEmoji && style.bold ? '0.35px currentColor' : undefined,
                  }}
                  className={`aspect-square rounded-xl text-2xl ${activeGroup.isEmoji ? 'font-emoji' : 'font-glyph'} flex items-center justify-center transition-all active:scale-90 border ${
                    emoji === em ? 'ring-2 ring-accent-400 border-white/40' : 'border-[#22272b] hover:border-slate-500'
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              value={customEmoji}
              onChange={(e) => setCustomEmoji(e.target.value)}
              placeholder="Or paste any Unicode glyph / emoji"
              maxLength={8}
              className="flex-1 sm:flex-none sm:w-64 bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-accent-500 font-glyph"
            />
            <button
              type="button"
              disabled={!customEmoji.trim()}
              onClick={() => setEmoji(customEmoji.trim())}
              className="text-xs px-3 py-1.5 rounded-lg bg-[#22272b] text-slate-200 disabled:opacity-40"
            >
              Use
            </button>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#22272b]">
            {msg && <span className={`text-xs ${msg === 'Saved' ? 'text-emerald-400' : 'text-rose-400'}`}>{msg}</span>}
            <button
              onClick={save}
              disabled={saving}
              className="inline-flex items-center gap-1.5 bg-accent-600 hover:bg-accent-500 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-xl"
            >
              {saving ? <><Spinner /> Saving…</> : 'Save profile'}
            </button>
          </div>

          <form onSubmit={changePassword} className="pt-4 border-t border-[#22272b] space-y-2">
            <p className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" /> Change password
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                required
                autoComplete="current-password"
                placeholder="Current"
                value={pw.current}
                onChange={(e) => setPw({ ...pw, current: e.target.value })}
                className="flex-1 bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-accent-500"
              />
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="New (8+ chars)"
                value={pw.next}
                onChange={(e) => setPw({ ...pw, next: e.target.value })}
                className="flex-1 bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-accent-500"
              />
              <button type="submit" className="text-xs px-3 py-2 rounded-lg bg-[#22272b] text-slate-200 hover:bg-[#2d343b]">
                Update
              </button>
            </div>
            {pwMsg && <p className={`text-xs ${pwMsg.ok ? 'text-emerald-400' : 'text-rose-400'}`}>{pwMsg.text}</p>}
          </form>
        </div>
      </div>
    </div>
  );
};
