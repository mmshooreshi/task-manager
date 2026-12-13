import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CheckCircle2, RotateCcw, X } from 'lucide-react';

export interface UndoEntry {
  id: number;
  label: string;
  undo: () => Promise<void> | void;
}

interface ToastState {
  key: number;
  kind: 'undoable' | 'undone' | 'error';
  label: string;
  entryId?: number;
  durationMs: number;
}

interface UndoContextValue {
  pushUndo: (item: { label: string; undo: () => Promise<void> | void }) => void;
  notify: (label: string) => void;
  canUndo: boolean;
  triggerUndo: () => Promise<void>;
}

const Ctx = createContext<UndoContextValue | null>(null);

const TOAST_DURATION_MS = 5500;

export const UndoProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const stackRef = useRef<UndoEntry[]>([]);
  const [stackLen, setStackLen] = useState(0);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const timerRef = useRef<number | null>(null);
  const nextIdRef = useRef(1);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const scheduleDismiss = useCallback((ms: number) => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      setToast(null);
    }, ms);
  }, []);

  useEffect(() => {
    if (!toast) return;
    if (paused) {
      clearTimer();
    } else {
      scheduleDismiss(toast.durationMs);
    }
    return clearTimer;
  }, [toast, paused, scheduleDismiss]);

  const pushUndo = useCallback((item: { label: string; undo: () => Promise<void> | void }) => {
    const id = nextIdRef.current++;
    stackRef.current = [...stackRef.current.slice(-24), { id, label: item.label, undo: item.undo }];
    setStackLen(stackRef.current.length);
    setPaused(false);
    setToast({
      key: id,
      kind: 'undoable',
      label: item.label,
      entryId: id,
      durationMs: TOAST_DURATION_MS,
    });
  }, []);

  const notify = useCallback((label: string) => {
    const id = nextIdRef.current++;
    setPaused(false);
    setToast({
      key: id,
      kind: 'undone',
      label,
      durationMs: 2800,
    });
  }, []);

  const runEntry = useCallback(async (targetId?: number) => {
    if (busy || stackRef.current.length === 0) return;
    const idx = targetId !== undefined
      ? stackRef.current.findIndex((x) => x.id === targetId)
      : stackRef.current.length - 1;
    if (idx < 0) return;

    const entry = stackRef.current[idx];
    stackRef.current = stackRef.current.filter((_, i) => i !== idx);
    setStackLen(stackRef.current.length);
    setBusy(true);
    try {
      await entry.undo();
      const k = nextIdRef.current++;
      setPaused(false);
      setToast({
        key: k,
        kind: 'undone',
        label: `Undid: ${entry.label}`,
        durationMs: 3600,
      });
    } catch (e: any) {
      const k = nextIdRef.current++;
      setToast({
        key: k,
        kind: 'error',
        label: e?.message || `Couldn't undo "${entry.label}"`,
        durationMs: 4000,
      });
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const triggerUndo = useCallback(() => runEntry(), [runEntry]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isZ = e.key.toLowerCase() === 'z';
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || !isZ) return;
      const el = document.activeElement as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.isContentEditable)
      ) {
        return;
      }
      if (stackRef.current.length === 0) return;
      e.preventDefault();
      runEntry();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [runEntry]);

  return (
    <Ctx.Provider value={{ pushUndo, notify, canUndo: stackLen > 0, triggerUndo }}>
      {children}

      {toast && (
        <div
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onTouchStart={() => setPaused(true)}
          onTouchEnd={() => setPaused(false)}
          role="status"
          aria-live="polite"
          className="fixed bottom-[4.6rem] sm:bottom-5 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-[90] sm:min-w-[340px] sm:max-w-md pointer-events-auto anim-sheet"
        >
          <div
            className={`relative overflow-hidden rounded-2xl border shadow-2xl shadow-black/70 backdrop-blur-md ${
              toast.kind === 'error'
                ? 'bg-rose-950/95 border-rose-500/45 text-rose-100'
                : toast.kind === 'undone'
                ? 'bg-emerald-950/95 border-emerald-500/45 text-emerald-100'
                : 'bg-[#161a1d]/95 border-[#323a42] text-slate-100'
            }`}
          >
            {/* Animated filling/draining progress bar */}
            <div
              key={toast.key}
              className={`absolute inset-x-0 bottom-0 h-1 origin-left ${
                toast.kind === 'error'
                  ? 'bg-rose-400'
                  : toast.kind === 'undone'
                  ? 'bg-emerald-400'
                  : 'bg-gradient-to-r from-accent-500 via-sky-400 to-emerald-400'
              }`}
              style={{
                animation: `undo-fill ${toast.durationMs}ms linear forwards`,
                animationPlayState: paused ? 'paused' : 'running',
              }}
            />

            <div className="flex items-center gap-2.5 px-3.5 py-2.5 pb-3">
              {toast.kind === 'undone' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <RotateCcw className="w-4 h-4 text-accent-400 shrink-0" />
              )}

              <p className="flex-1 min-w-0 text-xs sm:text-[13px] font-medium truncate">
                {toast.label}
              </p>

              {toast.kind === 'undoable' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runEntry(toast.entryId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent-600 hover:bg-accent-500 active:scale-95 text-white text-xs font-semibold transition-all shrink-0 shadow-sm"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Undo</span>
                  <kbd className="hidden sm:inline text-[10px] font-mono bg-black/25 px-1 py-0.5 rounded text-accent-100">
                    ⌘Z
                  </kbd>
                </button>
              )}

              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
};

export function useUndo() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useUndo outside UndoProvider');
  return ctx;
}
