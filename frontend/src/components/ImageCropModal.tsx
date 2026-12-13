import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Crop, RotateCw, RotateCcw, X, ZoomIn, Move } from 'lucide-react';
import { loadCorsSafeImageForCrop } from '../lib/linkImportHelper';
import { TouchSlider } from './CustomControls';
import { btnGhost, btnPrimary, Spinner } from './hub/ui';

export interface ImageCropModalProps {
  isOpen: boolean;
  imageUrl: string | null;
  title?: string;
  onClose: () => void;
  onApply: (croppedDataUrl: string) => void;
  onUseOriginal?: (rawUrl: string) => void;
}

const ASPECTS: { id: '1:1' | '4:3'; label: string; w: number; h: number }[] = [
  { id: '1:1', label: 'Square (1:1)', w: 420, h: 420 },
  { id: '4:3', label: 'Wide (4:3)', w: 480, h: 360 },
];

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  isOpen,
  imageUrl,
  title = 'Crop & Zoom Cover Photo',
  onClose,
  onApply,
  onUseOriginal,
}) => {
  const [safeSrc, setSafeSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [aspect, setAspect] = useState<'1:1' | '4:3'>('1:1');
  const [zoom, setZoom] = useState(1);
  const [rot, setRot] = useState(0); // degrees: 0, 90, 180, 270
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{ sx: number; sy: number; px: number; py: number } | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen || !imageUrl) return;
    setZoom(1);
    setRot(0);
    setPan({ x: 0, y: 0 });
    setLoadErr(null);
    setNatural({ w: 0, h: 0 });

    if (imageUrl.startsWith('data:') || imageUrl.startsWith('blob:')) {
      setSafeSrc(imageUrl);
      setLoading(false);
      return;
    }

    let alive = true;
    setLoading(true);
    setSafeSrc(null);
    loadCorsSafeImageForCrop(imageUrl)
      .then((src) => {
        if (!alive) {
          if (src.startsWith('blob:')) URL.revokeObjectURL(src);
          return;
        }
        if (src.startsWith('blob:')) blobUrlRef.current = src;
        setSafeSrc(src);
      })
      .catch((e) => {
        if (alive) setLoadErr(e?.message || 'Could not load image for cropping');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, [isOpen, imageUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const clampPan = useCallback(
    (nx: number, ny: number, nextZoom: number) => {
      const stage = stageRef.current;
      if (!stage) return { x: nx, y: ny };
      const limitX = Math.max(80, (stage.clientWidth * nextZoom) / 2);
      const limitY = Math.max(80, (stage.clientHeight * nextZoom) / 2);
      return {
        x: Math.max(-limitX, Math.min(limitX, nx)),
        y: Math.max(-limitY, Math.min(limitY, ny)),
      };
    },
    []
  );

  if (!isOpen || !imageUrl) return null;

  const aspSpec = ASPECTS.find((a) => a.id === aspect)!;

  const onPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
    setDragging(true);
    dragRef.current = { sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging || !dragRef.current) return;
    const dx = e.clientX - dragRef.current.sx;
    const dy = e.clientY - dragRef.current.sy;
    setPan(clampPan(dragRef.current.px + dx, dragRef.current.py + dy, zoom));
  };

  const onPointerUp = () => {
    setDragging(false);
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.14 : -0.14;
    const nextZoom = Math.max(1, Math.min(4, Math.round((zoom + delta) * 20) / 20));
    setZoom(nextZoom);
    setPan((p) => clampPan(p.x, p.y, nextZoom));
  };

  const applyCrop = () => {
    const img = imgRef.current;
    const stage = stageRef.current;
    if (!img || !stage || !natural.w || !natural.h) return;

    const outW = aspSpec.w;
    const outH = aspSpec.h;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, outW, outH);

    const stageW = stage.clientWidth || 300;
    const stageH = stage.clientHeight || 300;
    const ratioX = outW / stageW;
    const ratioY = outH / stageH;

    // Image is drawn with base "cover" scale inside stage, rotated, then zoomed & panned
    const rotated = rot % 180 !== 0;
    const effW = rotated ? natural.h : natural.w;
    const effH = rotated ? natural.w : natural.h;
    const baseCoverScale = Math.max(stageW / effW, stageH / effH);

    ctx.save();
    ctx.translate(outW / 2 + pan.x * ratioX, outH / 2 + pan.y * ratioY);
    ctx.scale(zoom * baseCoverScale * ratioX, zoom * baseCoverScale * ratioY);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(img, -natural.w / 2, -natural.h / 2, natural.w, natural.h);
    ctx.restore();

    const webp = canvas.toDataURL('image/webp', 0.88);
    onApply(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.9));
  };

  const stageW = aspect === '1:1' ? 290 : 336;
  const stageH = aspect === '1:1' ? 290 : 252;
  const rotated = rot % 180 !== 0;
  const effW = rotated ? natural.h : natural.w;
  const effH = rotated ? natural.w : natural.h;
  const baseScale = natural.w && natural.h ? Math.max(stageW / effW, stageH / effH) : 1;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/75 sm:p-4 anim-fade"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-[#161a1d] border border-[#22272b] rounded-t-2xl sm:rounded-2xl shadow-2xl shadow-black/50 flex flex-col max-h-[92dvh] anim-sheet"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#22272b]">
          <div className="flex items-center gap-2 min-w-0">
            <Crop className="w-4 h-4 text-accent-400 shrink-0" />
            <h3 className="text-sm font-semibold text-white truncate">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#22272b]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 overflow-y-auto">
          {/* Aspect Ratio Switcher */}
          <div className="flex items-center gap-1.5">
            {ASPECTS.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  setAspect(a.id);
                  setPan({ x: 0, y: 0 });
                }}
                className={`flex-1 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  aspect === a.id
                    ? 'bg-accent-600 border-accent-500 text-white keep-white'
                    : 'bg-[#101214] border-[#22272b] text-slate-300 hover:border-slate-500'
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>

          {/* Interactive Crop Viewport */}
          <div className="flex justify-center">
            <div
              ref={stageRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onWheel={handleWheel}
              className={`relative overflow-hidden rounded-2xl border-2 border-accent-500/60 bg-[#0d1117] select-none touch-none ${
                dragging ? 'cursor-grabbing' : 'cursor-grab'
              }`}
              style={{
                width: aspect === '1:1' ? 290 : 336,
                height: aspect === '1:1' ? 290 : 252,
              }}
            >
              {loading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
                  <Spinner className="w-5 h-5 text-accent-400" />
                  <span>Loading high-res preview…</span>
                </div>
              )}

              {loadErr && (
                <div className="absolute inset-0 p-4 flex flex-col items-center justify-center text-center gap-2">
                  <p className="text-xs text-rose-300">{loadErr}</p>
                  {onUseOriginal && (
                    <button
                      type="button"
                      onClick={() => {
                        onUseOriginal(imageUrl);
                        onClose();
                      }}
                      className={btnPrimary}
                    >
                      Use Original URL Anyway
                    </button>
                  )}
                </div>
              )}

              {safeSrc && (
                <img
                  ref={imgRef}
                  src={safeSrc}
                  alt="Crop preview"
                  draggable={false}
                  onLoad={(e) => {
                    const im = e.currentTarget;
                    setNatural({ w: im.naturalWidth, h: im.naturalHeight });
                  }}
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    maxWidth: 'none',
                    maxHeight: 'none',
                    width: natural.w || 'auto',
                    height: natural.h || 'auto',
                    transform: `translate(-50%, -50%) translate(${pan.x}px, ${pan.y}px) scale(${
                      zoom * baseScale
                    }) rotate(${rot}deg)`,
                    transformOrigin: 'center center',
                  }}
                />
              )}

              {/* Subtle rule-of-thirds guides */}
              <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-25">
                {Array.from({ length: 9 }).map((_, i) => (
                  <div key={i} className="border border-white/30" />
                ))}
              </div>
              <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/55 text-[10px] text-white/90 keep-white">
                <Move className="w-2.5 h-2.5" /> Drag to pan
              </div>
            </div>
          </div>

          {/* Custom Mobile-Friendly Zoom Slider + Quick Buttons */}
          <div className="space-y-2">
            <TouchSlider
              ariaLabel="Zoom"
              min={1}
              max={4}
              step={0.05}
              value={zoom}
              presets={[
                { label: '1×', value: 1 },
                { label: '1.5×', value: 1.5 },
                { label: '2×', value: 2 },
                { label: '3×', value: 3 },
              ]}
              onChange={(v) => {
                setZoom(v);
                setPan((p) => clampPan(p.x, p.y, v));
              }}
            />

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRot((r) => (r + 90) % 360)}
                  className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-[#101214] border border-[#2d343b] hover:border-slate-500 text-xs text-slate-200"
                >
                  <RotateCw className="w-3.5 h-3.5" /> Rotate 90°
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setRot(0);
                    setPan({ x: 0, y: 0 });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-[#101214] border border-[#2d343b] hover:border-slate-500 text-xs text-slate-300"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset
                </button>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <ZoomIn className="w-3.5 h-3.5" /> {Math.round(zoom * 100)}%
              </span>
            </div>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-[#22272b] flex items-center gap-2 pb-safe">
          {onUseOriginal && (
            <button
              type="button"
              onClick={() => {
                onUseOriginal(imageUrl);
                onClose();
              }}
              className="text-xs text-slate-400 hover:text-slate-200 px-2 py-1.5"
            >
              Use raw link
            </button>
          )}
          <div className="flex-1" />
          <button type="button" onClick={onClose} className={btnGhost}>
            Cancel
          </button>
          <button
            type="button"
            disabled={!safeSrc || !natural.w}
            onClick={applyCrop}
            className={btnPrimary}
          >
            <Check className="w-3.5 h-3.5" /> Apply Crop
          </button>
        </div>
      </div>
    </div>
  );
};
