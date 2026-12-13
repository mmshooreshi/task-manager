import React from 'react';
import { Calendar, X } from 'lucide-react';

function isoOffset(days: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export const DateField: React.FC<{
  value: string;
  onChange: (isoDate: string) => void;
  presets?: boolean;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
}> = ({ value, onChange, presets = true, className = '', ariaLabel = 'Date' }) => {
  const today = isoOffset(0);
  const tomorrow = isoOffset(1);
  const plus3 = isoOffset(3);
  const plus7 = isoOffset(7);

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="relative flex items-center">
        <Calendar className="w-3.5 h-3.5 text-slate-500 absolute left-3 pointer-events-none" />
        <input
          type="date"
          aria-label={ariaLabel}
          value={value ? value.slice(0, 10) : ''}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-[#101214] border border-[#2d343b] rounded-lg pl-8 pr-8 py-2.5 sm:py-1.5 text-sm sm:text-xs text-white focus:outline-none focus:border-accent-500 tabular-nums"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear date"
            className="absolute right-2 p-1 rounded text-slate-500 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {presets && (
        <div className="flex flex-wrap gap-1">
          {[
            ['Today', today],
            ['Tomorrow', tomorrow],
            ['+3d', plus3],
            ['+1w', plus7],
          ].map(([label, iso]) => (
            <button
              key={label}
              type="button"
              onClick={() => onChange(iso)}
              className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                value?.slice(0, 10) === iso
                  ? 'border-accent-500/60 bg-accent-950/40 text-accent-200'
                  : 'border-[#22272b] bg-[#101214] text-slate-400 hover:text-slate-200 hover:border-[#363d45]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
