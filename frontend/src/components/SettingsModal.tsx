import React, { useState } from 'react';
import { X, Palette, Type, User as UserIcon, Check, Sparkles } from 'lucide-react';
import { User, AppTheme, AppDensity } from '../types';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  onUpdateProfile: (avatar_color: string, avatar_emoji: string) => void;
  currentTheme: AppTheme;
  onSelectTheme: (theme: AppTheme) => void;
  currentDensity: AppDensity;
  onSelectDensity: (density: AppDensity) => void;
}

const THEMES: { id: AppTheme; label: string; bg: string; accent: string; previewBorder: string }[] = [
  { id: 'youtrack', label: 'Obsidian (YouTrack)', bg: '#0d1117', accent: '#06b6d4', previewBorder: '#22272b' },
  { id: 'midnight', label: 'Midnight Cyber', bg: '#090d16', accent: '#6366f1', previewBorder: '#1e1b4b' },
  { id: 'monokai', label: 'Monokai Pro', bg: '#191919', accent: '#f59e0b', previewBorder: '#2d2d2d' },
  { id: 'nord', label: 'Nord Arctic', bg: '#242933', accent: '#38bdf8', previewBorder: '#3b4252' },
  { id: 'emerald', label: 'Emerald Forest', bg: '#0b1612', accent: '#10b981', previewBorder: '#1b332b' },
];

const EMOJIS = ['🦊', '🐼', '🦁', '🐨', '🐯', '🦄', '🐙', '🐸', '🦉', '🚀', '⚡', '💎', '🎯', '🔥'];
const COLORS = ['#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#3b82f6', '#f97316', '#14b8a6', '#64748b'];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  user,
  onUpdateProfile,
  currentTheme,
  onSelectTheme,
  currentDensity,
  onSelectDensity,
}) => {
  const [selectedEmoji, setSelectedEmoji] = useState(user?.avatar_emoji || '🦊');
  const [selectedColor, setSelectedColor] = useState(user?.avatar_color || '#06b6d4');

  if (!isOpen) return null;

  const handleSaveProfile = () => {
    onUpdateProfile(selectedColor, selectedEmoji);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="absolute inset-0" onClick={onClose} />
      <div
        className="relative z-10 w-full sm:max-w-lg bg-[#161a1d] border border-slate-800 rounded-t-3xl sm:rounded-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#22272b]">
          <div className="flex items-center gap-2">
            <Palette className="w-5 h-5 text-cyan-400" />
            <h2 className="text-sm font-bold text-white">App Settings & Customization</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* User Cute Avatar Picker */}
          {user && (
            <div className="bg-[#101214] border border-[#22272b] rounded-2xl p-4">
              <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-3 flex items-center justify-between">
                <span>Your Cute Avatar</span>
                <span className="text-[11px] text-slate-500 font-mono">@{user.username}</span>
              </label>

              {/* Avatar Live Preview */}
              <div className="flex items-center gap-4 mb-4">
                <div
                  className="w-14 h-14 rounded-2xl flex items-center justify-center text-2xl shadow-lg border-2 border-white/20 transition-all transform hover:scale-105"
                  style={{ backgroundColor: selectedColor }}
                >
                  {selectedEmoji}
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-white">{user.username}</h4>
                  <p className="text-xs text-slate-400">Tap below to customize your icon & color badge</p>
                </div>
              </div>

              {/* Emoji Row */}
              <div className="mb-3">
                <span className="text-[11px] text-slate-400 font-medium block mb-1.5">Choose Mascot</span>
                <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                  {EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setSelectedEmoji(em)}
                      className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg transition-transform active:scale-90 shrink-0 ${
                        selectedEmoji === em
                          ? 'bg-[#22272b] ring-2 ring-cyan-500 scale-110 shadow-md'
                          : 'bg-[#161a1d] hover:bg-[#22272b]'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              {/* Color Row */}
              <div>
                <span className="text-[11px] text-slate-400 font-medium block mb-1.5">Badge Accent</span>
                <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                  {COLORS.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setSelectedColor(col)}
                      className={`w-7 h-7 rounded-full transition-transform active:scale-90 shrink-0 flex items-center justify-center ${
                        selectedColor === col ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: col }}
                    >
                      {selectedColor === col && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#22272b] flex justify-end">
                <button
                  type="button"
                  onClick={handleSaveProfile}
                  className="bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold px-3 py-1.5 rounded-xl shadow-sm transition-transform active:scale-95"
                >
                  Save Avatar
                </button>
              </div>
            </div>
          )}

          {/* Theme Selector */}
          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-cyan-400" /> Color Theme
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {THEMES.map((th) => (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => onSelectTheme(th.id)}
                  className={`p-3 rounded-xl border flex items-center justify-between transition-all text-left ${
                    currentTheme === th.id
                      ? 'border-cyan-500 bg-[#22272b] ring-1 ring-cyan-500/50'
                      : 'border-[#2d343b] bg-[#101214] hover:bg-[#161a1d]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-4 h-4 rounded-full border border-white/20"
                      style={{ backgroundColor: th.accent }}
                    />
                    <span className="text-xs font-medium text-slate-200">{th.label}</span>
                  </div>
                  {currentTheme === th.id && <Check className="w-4 h-4 text-cyan-400 stroke-[2.5]" />}
                </button>
              ))}
            </div>
          </div>

          {/* Display Density */}
          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-cyan-400" /> Information Density
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'compact' as AppDensity, label: 'Compact', desc: 'Maximum cards' },
                { id: 'normal' as AppDensity, label: 'Standard', desc: 'Balanced' },
                { id: 'cozy' as AppDensity, label: 'Cozy', desc: 'Larger text' },
              ].map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onSelectDensity(d.id)}
                  className={`p-2.5 rounded-xl border text-center transition-all ${
                    currentDensity === d.id
                      ? 'border-cyan-500 bg-[#22272b] text-white font-semibold'
                      : 'border-[#2d343b] bg-[#101214] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <p className="text-xs font-medium">{d.label}</p>
                  <p className="text-[10px] text-slate-500 mt-0.5">{d.desc}</p>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#22272b] bg-[#101214] flex justify-end pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold px-4 py-2 rounded-xl transition-transform active:scale-95"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
