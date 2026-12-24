import React, { useMemo } from 'react';
import type { BoardOverlay, MapData } from '../../types';
import { OVERLAY_BY_ID, overlayUrl } from '../../services/tiles/stage';
import type { CameraView } from './engine';

/** Animated images laid over hexes, regions or the whole board. Plain <img>, so any GIF, APNG or WebP works. */
const OverlayLayer: React.FC<{ map: MapData; overlays: BoardOverlay[]; view: CameraView }> = ({ map, overlays, view }) => {
  const { hexSize, orientation } = map.config;
  const placed = useMemo(() => {
    const hexes = new Map(map.hexes.map((h) => [h.id, h]));
    return overlays.flatMap((o) => {
      const src = overlayUrl(o);
      if (!src) return [];
      const { target } = o;
      if (target.kind === 'hex') {
        const hex = hexes.get(target.hexId);
        if (!hex) return [];
        const size = 2 * hexSize * o.scale;
        return [{ o, src, x: hex.center.x - size / 2, y: hex.center.y - size / 2, w: size, h: size, clip: '' }];
      }
      const cells = target.kind === 'board' ? map.hexes : (map.regions.find((r) => r.id === target.regionId)?.hexIds ?? []).flatMap((id) => hexes.get(id) ?? []);
      if (!cells.length) return [];
      const xs = cells.flatMap((c) => c.vertices.map((v) => v.x)), ys = cells.flatMap((c) => c.vertices.map((v) => v.y));
      const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
      const clip = cells.map((c) => `M${c.vertices.map((v) => `${(v.x - x).toFixed(1)} ${(v.y - y).toFixed(1)}`).join('L')}Z`).join('');
      return [{ o, src, x, y, w, h, clip }];
    });
  }, [map.hexes, map.regions, hexSize, orientation, overlays]);

  if (!placed.length) return null;
  // No transform on the wrapper group of blended images: it would isolate them from the board below.
  return (
    <>
      {placed.map(({ o, src, x, y, w, h, clip }) => {
        const img = {
          position: 'absolute' as const, left: '50%', top: '50%', maxWidth: 'none',
          transform: `translate(-50%, -50%) rotate(${(o.angle ?? 0) + (orientation === 'flat' && OVERLAY_BY_ID.get(o.source)?.hexShaped ? 30 : 0)}deg)`,
        };
        return (
          <div
            key={o.id}
            aria-hidden="true"
            className="absolute left-0 top-0 pointer-events-none"
            style={{
              width: w, height: h, transformOrigin: '0 0', opacity: o.opacity, mixBlendMode: o.blend,
              transform: `translate(calc(${view.offsetX + x * view.scale}px + var(--shake-x, 0px)), calc(${view.offsetY + y * view.scale}px + var(--shake-y, 0px))) scale(${view.scale})`,
              ...(clip ? { clipPath: `path("${clip}")`, overflow: 'hidden' } : {}),
            }}
          >
            {clip ? <Cover src={src} w={w} h={h} scale={o.scale} style={img} /> : <img src={src} alt="" draggable={false} style={{ ...img, width: '100%', height: '100%', objectFit: 'contain' }} />}
          </div>
        );
      })}
    </>
  );
};

/** Fill an area with copies of a square loop, so that fog keeps its proportions on wide boards. */
const Cover: React.FC<{ src: string; w: number; h: number; scale: number; style: React.CSSProperties }> = ({ src, w, h, scale, style }) => {
  const side = Math.min(w, h) * scale;
  return <div style={{ ...style, width: Math.hypot(w, h), height: Math.hypot(w, h), backgroundImage: `url("${src.replace(/["\\\n]/g, encodeURIComponent)}")`, backgroundSize: `${side}px ${side}px`, backgroundPosition: 'center' }} />;
};

export default OverlayLayer;
