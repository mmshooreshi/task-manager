import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useNetworkActivity } from '../services/cache';

/**
 * Lightweight, GPU-friendly bottom loading indicator.
 * Only renders during noticeable foreground page loads (>180ms), never triggers blur repaints.
 */
export const BottomLoadingBar: React.FC = () => {
  const { foreground, label } = useNetworkActivity();
  const [visible, setVisible] = useState(false);
  const [showPill, setShowPill] = useState(false);

  const active = foreground > 0;

  useEffect(() => {
    if (!active) {
      const doneTimer = window.setTimeout(() => {
        setVisible(false);
        setShowPill(false);
      }, 140);
      return () => window.clearTimeout(doneTimer);
    }

    const barTimer = window.setTimeout(() => setVisible(true), 180);
    const pillTimer = window.setTimeout(() => {
      if (foreground > 0) setShowPill(true);
    }, 450);

    return () => {
      window.clearTimeout(barTimer);
      window.clearTimeout(pillTimer);
    };
  }, [active, foreground]);

  if (!visible && !active) return null;

  const text = label || 'Loading…';

  return (
    <div
      aria-live="polite"
      className={`pointer-events-none fixed left-0 right-0 bottom-0 z-[75] transition-opacity duration-150 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {showPill && (
        <div className="flex justify-center sm:justify-end px-3 sm:px-5 pb-16 sm:pb-2.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#161a1d] border border-[#2d343b] shadow-md text-[11px] font-medium text-slate-300">
            <RefreshCw className="w-3 h-3 text-accent-400 animate-spin" />
            <span>{text}</span>
          </div>
        </div>
      )}

      <div className="h-[2.5px] w-full bg-[#101214] overflow-hidden">
        <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-accent-600 via-accent-400 to-sky-400 animate-loading-sweep" />
      </div>
    </div>
  );
};
