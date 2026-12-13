import React, { useEffect, useState } from 'react';
import { X, Check, KeyRound, ArrowLeftRight, Shuffle } from 'lucide-react';
import { api, setStoredToken } from '../services/api';
import { useApp } from '../context/AppContext';
import { Avatar } from './Avatar';
import { Spinner } from './hub/ui';
import {
  AVATAR_ACCESSORIES,
  AvatarFrame,
  AvatarShape,
  AvatarStyle,
  DEFAULT_AVATAR_STYLE,
  encodeAvatarStyle,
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

  useEffect(() => {
    if (isOpen && user) {
      setEmoji(user.avatar_emoji || '𓂀');
      setStyle(parseAvatarStyle(user.avatar_color));
      setName(user.display_name || '');
      setStatusText(user.status_text || '');
      setMsg(null);
      setPwMsg(null);
      setPw({ current: '', next: '' });
    }
  }, [isOpen, user]);

  if (!isOpen || !user) return null;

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
    const g = GLYPH_GROUPS[Math.floor(Math.random() * (GLYPH_GROUPS.length - 1))];
    const nextEmoji = g.glyphs[Math.floor(Math.random() * g.glyphs.length)];
    const bg = BG_SWATCHES[Math.floor(Math.random() * 16)];
    const fg = FG_SWATCHES[Math.floor(Math.random() * 12)];
    const acc = Math.random() > 0.55 ? AVATAR_ACCESSORIES[Math.floor(Math.random() * AVATAR_ACCESSORIES.length)].glyph : '';
    const shape = SHAPES[Math.floor(Math.random() * SHAPES.length)].id;
    const frame = FRAMES[Math.floor(Math.random() * (FRAMES.length - 1))].id;
    setEmoji(nextEmoji);
    setGlyphTab(g.id);
    setStyle({ fg, bg, scale: 1.3, bold: true, accessory: acc, shape, frame });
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

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Live Preview at multiple sizes + Name/Status */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl bg-[#101214] border border-[#22272b]">
            <div className="flex items-end gap-3 shrink-0">
              <Avatar user={previewUser} size="xl" />
              <div className="flex flex-col gap-1.5 items-center">
                <Avatar user={previewUser} size="lg" />
                <div className="flex items-center gap-1.5">
                  <Avatar user={previewUser} size="md" />
                  <Avatar user={previewUser} size="sm" />
                </div>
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

          {/* Style Controls: Size, Bold, Shape, Frame */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-400">Glyph size</span>
                <span className="text-xs text-slate-300 tabular-nums">{Math.round(style.scale * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.8}
                max={1.7}
                step={0.05}
                value={style.scale}
                onChange={(e) => setStyle({ ...style, scale: Number(e.target.value) })}
                className="w-full accent-accent-500"
              />
              <div className="flex items-center gap-2 pt-1">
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
                      <Check className={`w-3 h-3 stroke-[3] ${c === '#ffffff' || c === '#f8fafc' || c === '#fef08a' || c === '#facc15' || c === '#a3e635' ? 'text-black' : 'text-white'}`} />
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

          {/* Accessories */}
          <div>
            <p className="text-xs font-semibold text-slate-400 mb-1.5">Corner accessory</p>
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
                  {acc.glyph ? <span className="text-sm">{acc.glyph}</span> : null}
                  <span>{acc.glyph ? '' : 'None'}</span>
                </button>
              ))}
            </div>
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
                    backgroundColor: activeGroup.isEmoji ? '#101214' : style.bg,
                    color: activeGroup.isEmoji ? undefined : style.fg,
                    fontWeight: style.bold ? 700 : 400,
                    WebkitTextStroke: !activeGroup.isEmoji && style.bold ? '0.35px currentColor' : undefined,
                  }}
                  className={`aspect-square rounded-xl text-2xl font-glyph flex items-center justify-center transition-all active:scale-90 border ${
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
