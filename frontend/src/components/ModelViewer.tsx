import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Grid3x3, Loader2 } from 'lucide-react';
import { getMediaToken, downloadUrl } from '../lib/media';

/** Orbit / zoom / pan 3D viewer for STL, 3MF and OBJ, with the model's printed size. */
export const ModelViewer: React.FC<{ versionId: number; kind: string; className?: string }> = ({ versionId, kind, className = '' }) => {
  const ref = useRef<HTMLDivElement>(null);
  const api = useRef<{ dispose: () => void; setWireframe: (on: boolean) => void; resetView: () => void } | null>(null);
  const [info, setInfo] = useState<{ x: number; y: number; z: number; triangles: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [wire, setWire] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setInfo(null);
    (async () => {
      try {
        const token = await getMediaToken();
        const { mountViewer } = await import('../lib/three3d');
        if (!alive || !ref.current) return;
        const v = await mountViewer(ref.current, downloadUrl(versionId, token), kind, setInfo);
        if (!alive) { v.dispose(); return; }
        api.current = v;
      } catch (e: any) {
        if (alive) setError(e.message || 'Could not show this model');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; api.current?.dispose(); api.current = null; };
  }, [versionId, kind]);

  return (
    <div className={`relative rounded-xl bg-gradient-to-b from-[#161a1d] to-[#0d1117] border border-[#22272b] overflow-hidden ${className}`}>
      <div ref={ref} className="absolute inset-0" />
      {loading && <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400 gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading model…</div>}
      {error && <div className="absolute inset-0 flex items-center justify-center text-xs text-rose-300 p-4 text-center">{error}</div>}
      {info && (
        <div className="absolute left-2 bottom-2 text-[11px] font-mono text-slate-300 bg-black/60 rounded-md px-2 py-1">
          {info.x.toFixed(1)} × {info.y.toFixed(1)} × {info.z.toFixed(1)} mm · {info.triangles.toLocaleString()} tris
        </div>
      )}
      {!loading && !error && (
        <div className="absolute right-2 top-2 flex gap-1">
          <button onClick={() => { setWire(!wire); api.current?.setWireframe(!wire); }} aria-pressed={wire} title="Wireframe"
            className={`p-1.5 rounded-md bg-black/60 hover:bg-black/80 ${wire ? 'text-cyan-300' : 'text-slate-300'}`}><Grid3x3 className="w-4 h-4" /></button>
          <button onClick={() => api.current?.resetView()} title="Reset view" className="p-1.5 rounded-md bg-black/60 hover:bg-black/80 text-slate-300"><RotateCcw className="w-4 h-4" /></button>
        </div>
      )}
      <p className="absolute right-2 bottom-2 text-[10px] text-slate-500 hidden sm:block">drag to rotate · scroll to zoom · right-drag to pan</p>
    </div>
  );
};
