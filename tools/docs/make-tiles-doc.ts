/** Writes the tables of docs/tiles.md from the catalogue: `npx tsx tools/docs/make-tiles-doc.ts`. */
import { readFileSync, writeFileSync } from 'node:fs';
import { BOARD_OBJECTS, CORNER_PATTERNS, TERRAIN_IDS, TERRAINS, TILES } from '../../services/tiles/catalog';
import { BOARD_THEMES } from '../../services/tiles/generator';
import { BOARD_EFFECTS, BOARD_LIGHTS, BOARD_WEATHERS, BOARD_ZONES, ENTRANCE_ORDERS, ENTRANCE_STYLES, OVERLAY_LIBRARY } from '../../services/tiles/stage';

const file = new URL('../../docs/tiles.md', import.meta.url);
const table = (head: string[], rows: string[][]) =>
  [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const code = (x: string) => `\`${x}\``;
const move = (t: { walkable: boolean; moveCost: number }) => (t.walkable ? String(t.moveCost) : 'no');

const parts: Record<string, string> = {
  themes: table(['Theme', 'Name', 'What it looks like'], BOARD_THEMES.map((t) => [code(t.id), t.label, t.description])),
  terrains: table(['Letter', 'Terrain', 'Blends with', 'Movement'], TERRAIN_IDS.map((id) => [
    code(TERRAINS[id].letter), code(id), TERRAIN_IDS.filter((x) => TERRAINS[id].parent === x || TERRAINS[x].parent === id).map(code).join(', '), move(TERRAINS[id]),
  ])),
  patterns: table(['Pattern', 'Corners of the second terrain', 'Where'], Object.entries(CORNER_PATTERNS).map(([id, p]) => [code(id), p.corners.join(', '), p.hint])),
  roads: table(['Tile', 'Name', 'Edges', 'What it is'], TILES.filter((t) => t.family === 'roads').map((t) => [
    code(t.id), t.label, t.features.flatMap((f, i) => (f ? [`${i} ${f}`] : [])).join(', '), t.description,
  ])),
  // tunnels and halls have the same shapes, so one table explains both
  corridors: table(['Tile', 'Edges', 'What it is'], TILES.filter((t) => t.family === 'corridors' && !t.tags.includes('mouth')).map((t) => [
    code(t.id), t.features.flatMap((f, i) => (f ? [String(i)] : [])).join(', '), t.description,
  ])),
  landmarks: table(['Tile', 'Name', 'Terrain', 'Paths', 'Movement', 'Tags', 'What it is'], TILES.filter((t) => t.family === 'landmarks').map((t) => [
    code(t.id), t.label, [...new Set(t.corners)].join(' + '), t.features.flatMap((f, i) => (f ? [String(i)] : [])).join(', ') || '-',
    `${move(t)}${t.blocksSight ? ', blocks sight' : ''}`, t.tags.filter((x) => x !== 'landmark' && !t.corners.includes(x as never)).join(', '), t.description,
  ])),
  objects: table(['Object', 'Name', 'Tags'], BOARD_OBJECTS.map((o) => [code(o.id), o.label, o.tags.join(', ')])),
  stage: [
    ['Light', BOARD_LIGHTS], ['Weather', BOARD_WEATHERS], ['Entrance style', ENTRANCE_STYLES], ['Entrance order', ENTRANCE_ORDERS],
    ['Effects', BOARD_EFFECTS], ['Zones', BOARD_ZONES], ['Built-in overlays', OVERLAY_LIBRARY],
  ].map(([title, list]) => `**${title as string}**\n\n${(list as { id: string; hint: string }[]).map((o) => `- ${code(o.id)}: ${o.hint}`).join('\n')}`).join('\n\n'),
};

let text = readFileSync(file, 'utf8');
for (const [id, body] of Object.entries(parts)) {
  const [open, close] = [`<!-- ${id}:start -->`, `<!-- ${id}:end -->`];
  const from = text.indexOf(open), to = text.indexOf(close);
  if (from < 0 || to < from) throw new Error(`docs/tiles.md has no ${id} section.`);
  text = `${text.slice(0, from + open.length)}\n${body}\n${text.slice(to)}`;
}
writeFileSync(file, text);
console.log(`docs/tiles.md: ${TILES.length} tiles, ${BOARD_OBJECTS.length} objects.`);
