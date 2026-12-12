import React, { useEffect, useState } from 'react';
import { Box, FileText, FileCode2, Image as ImageIcon, Link2, File, Layers3, Cpu } from 'lucide-react';
import { LibraryFile } from '../types';
import { api } from '../services/api';
import { getMediaToken, thumbUrl, downloadUrl, VIEWABLE_3D } from '../lib/media';

const ICONS: Record<string, React.ElementType> = {
  stl: Box, '3mf': Layers3, obj: Box, step: Cpu, cad: Cpu, gcode: FileCode2, image: ImageIcon, doc: FileText,
  profile: FileCode2, link: Link2,
};

const tried = new Set<number>(); // versions we already attempted to render this session

/** Small inline preview: stored thumbnail, the image itself, a browser-rendered 3D snapshot, or an icon. */
export const FileThumb: React.FC<{ file: LibraryFile; size?: number; fluid?: boolean; canGenerate?: boolean; className?: string }> = ({
  file, size = 64, fluid = false, canGenerate = false, className = '',
}) => {
  const [src, setSrc] = useState<string | null>(null);
  const v = file.current;

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    (async () => {
      if (!v) return;
      const token = await getMediaToken().catch(() => null);
      if (!token || !alive) return;
      if (v.has_thumb) return setSrc(thumbUrl(v.id, token));
      if (file.kind === 'image') return setSrc(downloadUrl(v.id, token, true));
      if (VIEWABLE_3D.has(file.kind) && !tried.has(v.id) && v.size < 60 * 1024 * 1024) {
        tried.add(v.id);
        try {
          const { renderThumbnail } = await import('../lib/three3d');
          const png = await renderThumbnail(downloadUrl(v.id, token), file.kind);
          if (!alive) return;
          objectUrl = URL.createObjectURL(png);
          setSrc(objectUrl);
          if (canGenerate) api.library.putThumb(v.id, png).catch(() => {});
        } catch { /* falls back to the icon */ }
      }
    })();
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [v?.id, v?.has_thumb, file.kind, canGenerate]);

  const Icon = ICONS[file.kind] || File;
  return (
    <div className={`relative shrink-0 rounded-lg bg-[#101214] border border-[#22272b] overflow-hidden flex items-center justify-center ${className}`}
      style={fluid ? { width: '100%', aspectRatio: '1 / 1' } : { width: size, height: size }}>
      {src ? (
        <img src={src} alt="" loading="lazy" className="w-full h-full object-contain" onError={() => setSrc(null)} />
      ) : (
        <Icon className={`text-slate-500 ${fluid ? 'w-1/3 h-1/3' : ''}`} style={fluid ? undefined : { width: size * 0.4, height: size * 0.4 }} />
      )}
      {(fluid || size >= 56) && file.kind !== 'link' && (
        <span className="absolute bottom-0.5 right-0.5 text-[11px] font-mono uppercase px-1 rounded bg-black/60 text-slate-300">{file.kind}</span>
      )}
    </div>
  );
};
