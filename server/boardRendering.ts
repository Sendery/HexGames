import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';
import type { MapData } from '../types';
import { tileAssetPaths } from '../services/tiles/catalog';
import { softRender, TilePicture } from '../services/tiles/softRender';
import { stageOf } from '../services/tiles/stage';
import { WorkspaceStore } from './workspaceStore';

/**
 * Draws the still picture of a tile board. `MapData.image` always carries it, so exports, PyRats and
 * browsers without WebGL work with tile boards exactly as with image maps.
 */

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetDir = [path.join(rootDir, 'public'), path.join(rootDir, 'dist')].find((d) => fs.existsSync(path.join(d, 'tiles'))) ?? path.join(rootDir, 'public');
const pictures = new Map<string, TilePicture>();

function picture(id: string): TilePicture {
  const known = pictures.get(id);
  if (known) return known;
  const read = (url: string) => jpeg.decode(fs.readFileSync(path.join(assetDir, url)), { useTArray: true, formatAsRGBA: false });
  const { color, data } = tileAssetPaths(id);
  const c = read(color), d = read(data);
  const cell = d.width / 3;
  const one = new Uint8Array(d.width * d.height);
  for (let i = 0; i < one.length; i++) one[i] = d.data[i * 3];
  const out = { size: c.width, color: c.data as Uint8Array, cell, data: one };
  pictures.set(id, out);
  return out;
}

const baked = new Map<string, string>();
const keyOf = (map: MapData) => {
  const { light, joints } = stageOf(map);
  const { hexSize, imageWidth, imageHeight, orientation } = map.config;
  return createHash('sha1').update(JSON.stringify([map.board?.tiles, light, joints, hexSize, imageWidth, imageHeight, orientation, map.hexes.length])).digest('hex');
};

/** JPEG data URL of the board. Remembers the last few boards, so undo is instant. */
export function renderBoard(map: MapData): string {
  if (!map.board) return map.image;
  const key = keyOf(map);
  let image = baked.get(key);
  if (!image) {
    const { hexSize, imageWidth: width, imageHeight: height, orientation = 'pointy' } = map.config;
    if (width * height > 9e6) throw new Error('The board is too large to draw.');
    const { light, joints } = stageOf(map);
    const rgb = softRender({ hexes: map.hexes, orientation, hexSize, width, height, board: map.board, light, joints, picture });
    const rgba = Buffer.alloc(width * height * 4, 255);
    for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) { rgba[j] = rgb[i]; rgba[j + 1] = rgb[i + 1]; rgba[j + 2] = rgb[i + 2]; }
    image = `data:image/jpeg;base64,${jpeg.encode({ data: rgba, width, height }, 86).data.toString('base64')}`;
  }
  baked.delete(key);
  baked.set(key, image);
  if (baked.size > 10) baked.delete(baked.keys().next().value!);
  return image;
}

/** The same map with an up-to-date still picture. */
export const withBoardImage = (map: MapData): MapData => (map.board ? { ...map, image: renderBoard(map) } : map);

/**
 * Keep the still picture up to date after edits made in the browser: when the board has been quiet for a
 * moment, draw it and slip it into the current map without adding an undo step.
 */
export function watchBoards(store: WorkspaceStore, quietMs = 1200): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last: MapData | null = null;
  store.subscribe(({ mapData }) => {
    if (mapData === last) return;
    last = mapData;
    if (timer) clearTimeout(timer);
    timer = null;
    if (!mapData?.board || baked.get(keyOf(mapData)) === mapData.image) return;
    timer = setTimeout(() => {
      try {
        const current = store.getSnapshot().mapData;
        if (current === mapData) store.amendImage(renderBoard(mapData));
      } catch (error) {
        console.error('Could not draw the board:', error);
      }
    }, quietMs);
  });
}
