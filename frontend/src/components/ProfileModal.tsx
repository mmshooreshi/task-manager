import React, { useEffect, useState } from 'react';
import { X, Check, KeyRound } from 'lucide-react';
import { api, setStoredToken } from '../services/api';
import { useApp } from '../context/AppContext';
import { Avatar } from './Avatar';
import { Spinner } from './hub/ui';

const GLYPH_GROUPS: { id: string; label: string; glyphs: string[] }[] = [
  {
    id: 'hieroglyphs',
    label: 'Hieroglyphs',
    glyphs: [
      '𓂀', '𓋹', '𓆣', '𓅓', '𓃠', '𓅃', '𓆸', '𓆙', '𓊽', '𓇳',
      '𓄿', '𓅱', '𓃥', '𓆝', '𓇼', '𓁹', '𓀀', '𓁐', '𓂋', '𓏤',
      '𓎛', '𓐍', '𓋴', '𓇋', '𓈖', '𓉐', '𓊹', '𓌀', '𓍢', '𓏏',
    ],
  },
  {
    id: 'runes',
    label: 'Runes',
    glyphs: [
      'ᚠ', 'ᚢ', 'ᚦ', 'ᚨ', 'ᚱ', 'ᚲ', 'ᚷ', 'ᚹ', 'ᚺ', 'ᚾ',
      'ᛁ', 'ᛃ', 'ᛇ', 'ᛈ', 'ᛉ', 'ᛊ', 'ᛏ', 'ᛒ', 'ᛖ', 'ᛗ',
      'ᛚ', 'ᛜ', 'ᛞ', 'ᛟ',
    ],
  },
  {
    id: 'alchemy',
    label: 'Alchemy',
    glyphs: [
      '🜁', '🜂', '🜃', '🜄', '🜅', '🜇', '🜊', '🜍', '🜏', '🜔',
      '🜚', '🜛', '🜨', '☿', '♀', '♂', '♃', '♄', '♅', '♆',
      '♇', '☉', '☽', '⚝',
    ],
  },
  {
    id: 'geometric',
    label: 'Geometric',
    glyphs: [
      '◈', '◇', '◆', '⬡', '⬢', '◎', '◉', '△', '▽', '◬',
      '✦', '✧', '✶', '✴', '❂', '❖', '⌘', '⌥', '⌬', '⎔',
      '⏣', '⟁', '⟠', '⟡',
    ],
  },
  {
    id: 'games',
    label: 'Chess & I Ching',
    glyphs: [
      '♔', '♕', '♖', '♗', '♘', '♙', '♚', '♛', '♜', '♝',
      '♞', '♟', '☰', '☱', '☲', '☳', '☴', '☵', '☶', '☷',
      '⚀', '⚂', '⚄', '⚅',
    ],
  },
  {
    id: 'classic',
    label: 'Classic',
    glyphs: ['🦊', '🦉', '🐙', '🐝', '🦖', '🦈', '🛠️', '⚙️', '🧪', '🖨️', '🚀', '⚡', '💎', '🔥', '👾', '🤖', '🌙', '☕'],
  },
];
const COLORS = ['#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#3b82f6', '#f97316', '#14b8a6', '#ef4444', '#e2e8f0'];

export const ProfileModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { user, setUser, refreshUsers } = useApp();
  const [emoji, setEmoji] = useState('𓂀');
  const [glyphTab, setGlyphTab] = useState('hieroglyphs');
  const [color, setColor] = useState('#06b6d4');
  const [name, setName] = useState('');
  const [statusText, setStatusText] = useState('');
  const [customEmoji, setCustomEmoji] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (isOpen && user) {
      setEmoji(user.avatar_emoji);
      setColor(user.avatar_color);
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
    try {
      const updated = await api.updateProfile({ avatar_emoji: emoji, avatar_color: color, display_name: name, status_text: statusText });
      setUser(updated);
      refreshUsers();
      setMsg('Saved');
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setSaving(false);
    }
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

  const preview = { ...user, avatar_emoji: emoji, avatar_color: color, display_name: name };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70" onClick={onClose}>
      <div role="dialog" aria-label="Your profile" className="w-full sm:max-w-lg bg-[#161a1d] border border-[#22272b] rounded-t-2xl sm:rounded-2xl max-h-[92dvh] flex flex-col shadow-xl shadow-black/40" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#22272b]">
          <h2 className="text-sm font-bold text-white">Your profile</h2>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="flex items-center gap-4">
            <Avatar user={preview} size="xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={user.username} maxLength={60}
                className="w-full bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-accent-500" aria-label="Display name" />
              <input value={statusText} onChange={(e) => setStatusText(e.target.value)} placeholder="What are you up to? e.g. 🖨️ tuning PETG profile" maxLength={120}
                className="w-full bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-accent-500" aria-label="Status" />
              <p className="text-xs text-slate-500">@{user.username} · {user.role}</p>
            </div>
          </div>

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
            <div className="flex flex-wrap gap-1.5">
              {(GLYPH_GROUPS.find((g) => g.id === glyphTab) || GLYPH_GROUPS[0]).glyphs.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setEmoji(em)}
                  aria-pressed={emoji === em}
                  style={{ color: glyphTab === 'classic' ? undefined : color }}
                  className={`w-10 h-10 rounded-xl text-xl font-glyph flex items-center justify-center transition-all active:scale-90 ${
                    emoji === em
                      ? 'bg-[#22272b] ring-2 ring-accent-500'
                      : 'bg-[#101214] border border-[#22272b] hover:bg-[#1e2328]'
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input value={customEmoji} onChange={(e) => setCustomEmoji(e.target.value)} placeholder="Or paste any glyph / emoji" maxLength={8}
              className="w-48 bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-accent-500 font-glyph" />
            <button type="button" disabled={!customEmoji.trim()} onClick={() => setEmoji(customEmoji.trim())} className="text-xs px-3 py-1.5 rounded-lg bg-[#22272b] text-slate-200 disabled:opacity-40">Use</button>
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-400 mb-1.5">Color</p>
            <div className="flex flex-wrap gap-2">
              {COLORS.map((c) => (
                <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Color ${c}`} aria-pressed={color === c}
                  className={`w-7 h-7 rounded-full flex items-center justify-center ${color === c ? 'ring-2 ring-white' : 'opacity-80 hover:opacity-100'}`} style={{ backgroundColor: c }}>
                  {color === c && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            {msg && <span className="text-xs text-slate-400">{msg}</span>}
            <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 bg-accent-600 hover:bg-accent-500 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-xl">
              {saving ? <><Spinner /> Saving…</> : 'Save profile'}
            </button>
          </div>

          <form onSubmit={changePassword} className="pt-4 border-t border-[#22272b] space-y-2">
            <p className="text-xs font-semibold text-slate-400 flex items-center gap-1.5"><KeyRound className="w-3.5 h-3.5" /> Change password</p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input type="password" required autoComplete="current-password" placeholder="Current" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })}
                className="flex-1 bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-accent-500" />
              <input type="password" required minLength={8} autoComplete="new-password" placeholder="New (8+ chars)" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })}
                className="flex-1 bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-accent-500" />
              <button type="submit" className="text-xs px-3 py-2 rounded-lg bg-[#22272b] text-slate-200 hover:bg-[#2d343b]">Update</button>
            </div>
            {pwMsg && <p className={`text-xs ${pwMsg.ok ? 'text-emerald-400' : 'text-rose-400'}`}>{pwMsg.text}</p>}
          </form>
        </div>
      </div>
    </div>
  );
};
