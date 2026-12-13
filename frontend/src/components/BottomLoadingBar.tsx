import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useNetworkActivity } from '../services/cache';

/**
 * Non-blocking bottom progress strip + subtle status pill.
 * Only appears when a request/refresh is genuinely in flight (>120ms),
 * keeping cached pages instant while still showing clear background activity.
 */
export const BottomLoadingBar: React.FC = () => {
  const { foreground, background, active, label } = useNetworkActivity();
  const [visible, setVisible] = useState(false);
  const [showPill, setShowPill] = useState(false);

  useEffect(() => {
    if (!active) {
      const doneTimer = window.setTimeout(() => {
        setVisible(false);
        setShowPill(false);
      }, 180);
      return () => window.clearTimeout(doneTimer);
    }

    const barTimer = window.setTimeout(() => setVisible(true), 90);
    const pillTimer = window.setTimeout(() => {
      if (foreground > 0 || background > 0) setShowPill(true);
    }, 280);

    return () => {
      window.clearTimeout(barTimer);
      window.clearTimeout(pillTimer);
    };
  }, [active, foreground, background]);

  if (!visible && !active) return null;

  const text = label || (foreground > 0 ? 'Loading…' : 'Syncing in background…');

  return (
    <div
      aria-live="polite"
      className={`pointer-events-none fixed left-0 right-0 bottom-0 z-[75] transition-opacity duration-200 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {/* Subtle floating pill right above bottom bar on mobile / bottom-right on desktop */}
      {showPill && (
        <div className="flex justify-center sm:justify-end px-3 sm:px-5 pb-16 sm:pb-2.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#161a1d]/95 border border-[#2d343b] shadow-lg shadow-black/40 backdrop-blur-md text-[11px] font-medium text-slate-300">
            <RefreshCw className="w-3 h-3 text-accent-400 animate-spin" />
            <span>{text}</span>
          </div>
        </div>
      )}

      {/* Sleek bottom progress track */}
      <div className="h-[3px] w-full bg-[#101214]/80 overflow-hidden">
        <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-accent-600 via-accent-400 to-sky-400 animate-loading-sweep" />
      </div>
    </div>
  );
};
