import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';
import type { MapData } from '../types';
import { tileAssetPaths } from '../services/tiles/catalog';
import { softRender, softRenderSteps, SoftRenderInput, TilePicture } from '../services/tiles/softRender';
import { BOARD_ZONES, stageOf } from '../services/tiles/stage';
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

/** Zones everybody can see on every turn; the others would give secrets away in the still picture. */
const openZones = (map: MapData) => (stageOf(map).zones ?? []).filter((z) => !z.hiddenFromPlayers && !z.turnActivation);

const baked = new Map<string, string>();
const keyOf = (map: MapData) => {
  const { light, joints } = stageOf(map);
  const { hexSize, imageWidth, imageHeight, orientation } = map.config;
  return createHash('sha1').update(JSON.stringify([map.board?.tiles, light, joints, hexSize, imageWidth, imageHeight, orientation, map.hexes.length, openZones(map).map((z) => [z.kind, z.intensity, z.hexIds])])).digest('hex');
};

function inputOf(map: MapData): SoftRenderInput {
  const { hexSize, imageWidth: width, imageHeight: height, orientation = 'pointy' } = map.config;
  if (width * height > 9e6) throw new Error('The board is too large to draw.');
  const { light, joints } = stageOf(map);
  const tints: SoftRenderInput['tints'] = new Map();
  for (const z of openZones(map)) for (const id of z.hexIds) tints.set(id, { color: BOARD_ZONES.find((k) => k.id === z.kind)!.tint, amount: z.intensity });
  return { tints, hexes: map.hexes, orientation, hexSize, width, height, board: map.board!, light, joints, picture };
}
function keep(key: string, rgb: Uint8Array, { width, height }: SoftRenderInput): string {
  const rgba = Buffer.alloc(width * height * 4, 255);
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) { rgba[j] = rgb[i]; rgba[j + 1] = rgb[i + 1]; rgba[j + 2] = rgb[i + 2]; }
  return remember(key, `data:image/jpeg;base64,${jpeg.encode({ data: rgba, width, height }, 86).data.toString('base64')}`);
}
function remember(key: string, image: string): string {
  baked.delete(key);
  baked.set(key, image);
  if (baked.size > 10) baked.delete(baked.keys().next().value!);
  return image;
}

/** JPEG data URL of the board, drawn at once. Remembers the last few boards, so undo is instant. */
export function renderBoard(map: MapData): string {
  if (!map.board) return map.image;
  const key = keyOf(map), known = baked.get(key);
  if (known) return remember(key, known);
  const input = inputOf(map);
  return keep(key, softRender(input), input);
}

/** The same without stopping the server. Resolves to null when `wanted` says that nobody needs it any more. */
async function renderBoardGently(map: MapData, wanted: () => boolean): Promise<string | null> {
  const key = keyOf(map), known = baked.get(key);
  if (known) return remember(key, known);
  const input = inputOf(map), steps = softRenderSteps(input);
  let since = performance.now();
  for (;;) {
    const step = steps.next();
    if (step.done) return keep(key, step.value, input);
    if (performance.now() - since < 12) continue;
    await new Promise((resolve) => setImmediate(resolve));
    if (!wanted()) return null;
    since = performance.now();
  }
}

/** The same map with an up-to-date still picture. */
export const withBoardImage = (map: MapData): MapData => (map.board ? { ...map, image: renderBoard(map) } : map);

/**
 * Keep the still picture of the open board up to date: when it has been quiet for a moment, draw it in the
 * background and slip it into the map without adding an undo step.
 */
export function watchBoards(store: WorkspaceStore, quietMs = 600): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last: MapData | null = null;
  store.subscribe(({ mapData }) => {
    if (mapData === last) return;
    last = mapData;
    if (timer) clearTimeout(timer);
    timer = null;
    if (!mapData?.board) return;
    const key = keyOf(mapData);
    if (baked.get(key) === mapData.image) return;
    // events, dialogues... may change meanwhile: only the look of the board matters
    const wanted = () => { const now = store.getSnapshot().mapData; return Boolean(now?.board) && keyOf(now!) === key; };
    timer = setTimeout(() => {
      renderBoardGently(mapData, wanted)
        .then((image) => { if (image && wanted()) store.amendImage(image); })
        .catch((error) => console.error('Could not draw the board:', error));
    }, quietMs);
  });
}
