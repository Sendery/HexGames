import React from 'react';
import { objectAssetPaths, tileAssetPaths } from '../../services/tiles/catalog';

const HEX = 'polygon(50% 0, 93.3% 25%, 93.3% 75%, 50% 100%, 6.7% 75%, 6.7% 25%)';

/** Small picture of a tile, cut as a hexagon. */
export const TileThumb: React.FC<{ tile: string; rot?: number; flat?: boolean; className?: string }> = ({ tile, rot = 0, flat = false, className = '' }) => (
  <span
    aria-hidden="true" className={`block bg-cover ${className}`}
    style={{ backgroundImage: `url(${tileAssetPaths(tile).color})`, clipPath: HEX, transform: `rotate(${rot * 60 - (flat ? 30 : 0)}deg)` }}
  />
);

/** Small picture of an object; the fourth cell of its data sheet is the silhouette. */
export const ObjectThumb: React.FC<{ object: string; className?: string }> = ({ object, className = '' }) => {
  const { color, data } = objectAssetPaths(object);
  const mask = `url(${data})`;
  return (
    <span
      aria-hidden="true" className={`block bg-cover ${className}`}
      style={{
        backgroundImage: `url(${color})`, maskImage: mask, maskMode: 'luminance', maskSize: '300% 200%', maskPosition: '0% 100%', maskRepeat: 'no-repeat',
      }}
    />
  );
};
