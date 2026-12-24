/** Draws the labelled sheets of docs/tiles.md: `npx tsx tools/docs/make-tile-sheets.ts`. */
import { readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import jpeg from 'jpeg-js';
import { renderBoard } from '../../server/boardRendering';
import { getHexVertices } from '../../services/hexCore';
import { BOARD_OBJECTS, objectAssetPaths, TERRAIN_IDS, TERRAINS, TILES } from '../../services/tiles/catalog';
import type { Hex, MapData } from '../../types';

const out = (name: string) => new URL(`../../docs/tiles/${name}.jpg`, import.meta.url);
const R = 74, STEP = 150, LINE = 184, TOP = 14;
const escape = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

function save(name: string, width: number, height: number, body: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#14110f"/>${body}</svg>`;
  const png = new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' } }).render();
  writeFileSync(out(name), jpeg.encode({ data: Buffer.from(png.pixels), width, height }, 88).data);
  console.log(`${name}: ${width} x ${height}`);
}

/** Loose tiles in rows, each one with its id below. */
function sheet(name: string, tiles: { id: string; label?: string }[], cols: number) {
  const rows = Math.ceil(tiles.length / cols), width = cols * STEP + 10, height = rows * LINE + TOP;
  const hexes: Hex[] = tiles.map((_, i) => {
    const center = { x: (i % cols) * STEP + STEP / 2 + 5, y: Math.floor(i / cols) * LINE + R + TOP };
    return { id: `${i},0`, q: i, r: 0, center, vertices: getHexVertices(center, R, 'pointy') };
  });
  const map = {
    name, image: '', hexes, annotations: [], regions: [],
    config: { hexSize: R, orientation: 'pointy', imageWidth: width, imageHeight: height },
    board: { theme: 'custom', seed: 1, tiles: Object.fromEntries(tiles.map((t, i) => [`${i},0`, { tile: t.id, rot: 0 }])) },
  } as unknown as MapData;
  const labels = tiles.map((t, i) => `<text x="${hexes[i].center.x}" y="${hexes[i].center.y + R + 17}" text-anchor="middle" font-size="12" fill="#e8dcc0">${escape(t.label ?? t.id)}</text>`).join('');
  // the still picture is black where there is no tile, so it goes below everything
  save(name, width, height, `<image width="${width}" height="${height}" xlink:href="${renderBoard(map)}"/>${labels}`);
}

/** Colour with the opacity cell of the data sheet, on a dark plate. */
function objects() {
  const cols = 8, width = cols * STEP + 10, height = Math.ceil(BOARD_OBJECTS.length / cols) * LINE + TOP;
  const body = BOARD_OBJECTS.map((o, i) => {
    const { color, data } = objectAssetPaths(o.id);
    const read = (p: string) => jpeg.decode(readFileSync(new URL(`../../public${p}`, import.meta.url)), { useTArray: true });
    const c = read(color), d = read(data), cell = d.width / 3, size = c.width;
    const plate = [58, 74, 44];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = Math.min(cell - 1, Math.floor((x / size) * cell)), dy = Math.min(cell - 1, Math.floor((y / size) * cell));
      const alpha = d.data[((dy + cell) * d.width + dx) * 4] / 255;
      for (let k = 0; k < 3; k++) { const at = (y * size + x) * 4 + k; c.data[at] = Math.min(255, c.data[at] * 1.15) * alpha + plate[k] * (1 - alpha); }
    }
    const href = `data:image/jpeg;base64,${jpeg.encode(c, 88).data.toString('base64')}`;
    const x = (i % cols) * STEP + 9, y = Math.floor(i / cols) * LINE + TOP;
    return `<image x="${x}" y="${y}" width="142" height="142" xlink:href="${href}"/><text x="${x + 71}" y="${y + 160}" text-anchor="middle" font-size="13" fill="#e8dcc0">${escape(o.id)}</text>`;
  }).join('');
  save('objects', width, height, body);
}

const pairs = TERRAIN_IDS.filter((t) => TERRAINS[t].parent);
sheet('catalogue', [
  ...TERRAIN_IDS.map((id) => ({ id })),
  ...pairs.flatMap((t) => ['side', 'half', 'pass', 'cove'].map((p) => ({ id: `${TERRAINS[t].parent}-${t}-${p}` }))),
  ...TILES.filter((t) => t.family === 'roads').map((t) => ({ id: t.id })),
], 11);
sheet('patterns', TILES.filter((t) => t.id.startsWith('sand-water-')).map((t) => ({ id: t.id })), 6);
sheet('corridors', TILES.filter((t) => t.family === 'corridors' || t.tags.includes('rampart')).filter((t) => !/^hall-mouth/.test(t.id)).map((t) => ({ id: t.id })), 9);
sheet('landmarks', TILES.filter((t) => t.family === 'landmarks').map((t) => ({ id: t.id })), 9);
objects();
