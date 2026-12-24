import type { HexOrientation, MapData, TilePlacement } from '../../types';
import { DEFAULT_GRID_COLOR, DEFAULT_TIMELINE_CONFIG } from '../../constants';
import { EdgeFeature, TERRAIN_IDS, TerrainId, TILE_BY_ID } from './catalog';
import { BoardThemeId, boardFromSketch, drawLine, fillGaps, generateTileBoard, paintTerrain, parseSketch, SketchInput, suggestObjects, THEME_BY_ID } from './generator';
import { BoardShape, buildBoardGrid, fittingTiles, topologyOf, validateBoard } from './layout';
import { normalizeStage } from './stage';

/** Everything a person or an agent can do to a tile board, as pure MapData -> MapData functions. DOM-free. */

export const BOARD_LIMITS = { minSide: 3, maxSide: 30, maxHexes: 600 };
/** Placeholder until the server draws the still picture of the board. */
export const BLANK_IMAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==';

/** Hexes as big as possible while the still picture stays within a reasonable size. */
export function boardHexSize(cols: number, rows: number, orientation: HexOrientation): number {
  const wide = orientation === 'pointy' ? Math.sqrt(3) * (cols + 0.5) : 1.5 * (cols - 1) + 2;
  const high = orientation === 'pointy' ? 1.5 * (rows - 1) + 2 : Math.sqrt(3) * (rows + 0.5);
  return Math.max(24, Math.min(80, Math.floor(1700 / Math.max(wide, high * 1.2))));
}

export interface BoardOptions {
  theme: BoardThemeId;
  cols: number;
  rows: number;
  orientation?: HexOrientation;
  shape?: BoardShape;
  seed: number;
  landmarks?: number;
  roads?: boolean;
  /** Leave a few chests, statues... that suit the theme. */
  objects?: boolean;
  name?: string;
}

const checkSize = (cols: number, rows: number) => {
  const { minSide, maxSide, maxHexes } = BOARD_LIMITS;
  if (cols < 1 || rows < 1 || Math.max(cols, rows) > maxSide || Math.max(cols, rows) < minSide || cols * rows > maxHexes) {
    throw new Error(`A board has up to ${maxSide} hexes per side and ${maxHexes} in total.`);
  }
};

const newMap = (name: string, grid: { hexes: MapData['hexes']; width: number; height: number }, hexSize: number, orientation: HexOrientation): MapData => ({
  name, image: BLANK_IMAGE, hexes: grid.hexes, annotations: [], regions: [], characters: [],
  config: {
    hexSize, orientation, imageWidth: grid.width, imageHeight: grid.height, gridColor: DEFAULT_GRID_COLOR, gridOpacity: 0.18,
    showGrid: true, showCoordinates: false, showRegionFills: true,
  },
  timeline: { ...DEFAULT_TIMELINE_CONFIG, milestones: [] },
});

/** A new map with a procedural tile board. */
export function createBoardMap(o: BoardOptions): MapData {
  checkSize(o.cols, o.rows);
  const theme = THEME_BY_ID.get(o.theme);
  if (!theme) throw new Error(`Unknown board theme "${o.theme}".`);
  const orientation = o.orientation ?? 'pointy';
  const size = boardHexSize(o.cols, o.rows, orientation);
  const grid = buildBoardGrid(o.cols, o.rows, size, orientation, o.shape, o.seed);
  const board = generateTileBoard(grid, orientation, o);
  const map = newMap(o.name?.trim() || theme.label, grid, size, orientation);
  const objects = o.objects === false ? [] : suggestObjects(board).map((x, i) => ({ id: `obj-${o.seed}-${i}`, ...x }));
  return { ...map, board, stage: normalizeStage({ ...theme.stage, objects }, true) };
}

/** A new map drawn with letters, one per hex. */
export function createSketchMap(sketch: SketchInput & { name?: string; orientation?: HexOrientation }): { map: MapData; notes: string[] } {
  const { cols, terrain } = parseSketch(sketch.rows);
  checkSize(cols, terrain.length);
  const orientation = sketch.orientation ?? 'pointy';
  const size = boardHexSize(cols, terrain.length, orientation);
  const full = buildBoardGrid(cols, terrain.length, size, orientation);
  const grid = { ...full, hexes: full.hexes.filter((h) => terrain[h.r]?.[h.q]) };
  if (!grid.hexes.length) throw new Error('The sketch has no hexes.');
  const { board, notes } = boardFromSketch(grid, orientation, sketch);
  const dark = Object.values(board.tiles).filter((p) => ['caverns', 'dungeon'].includes(TILE_BY_ID.get(p.tile)?.family ?? '')).length > grid.hexes.length / 2;
  return { map: { ...newMap(sketch.name?.trim() || 'Tile board', grid, size, orientation), board, stage: normalizeStage({ light: dark ? 'cavern' : 'day' }, true) }, notes };
}

export function requireBoard(map: MapData) {
  if (!map.board) throw new Error('This map is an image, not a tile board. Create one with a board theme or a sketch first.');
  return map.board;
}
const withTiles = (map: MapData, tiles: Record<string, TilePlacement>): MapData => ({ ...map, board: { ...requireBoard(map), tiles } });
const needHexes = (map: MapData, ids: string[]) => {
  const known = new Set(map.hexes.map((h) => h.id));
  const lost = ids.filter((id) => !known.has(id));
  if (lost.length) throw new Error(`Not on this board: ${lost.slice(0, 8).join(', ')}.`);
};

/** Same grid and events, new tiles. */
export function rebuildBoard(map: MapData, o: { theme: BoardThemeId; seed: number; landmarks?: number; roads?: boolean }): MapData {
  requireBoard(map);
  const { imageWidth: width, imageHeight: height, orientation = 'pointy' } = map.config;
  return { ...map, board: generateTileBoard({ hexes: map.hexes, width, height }, orientation, o) };
}

export function paintHexes(map: MapData, hexIds: string[], terrain: string, seed = map.board?.seed ?? 1): { map: MapData; changed: string[] } {
  const board = requireBoard(map);
  needHexes(map, hexIds);
  if (!TERRAIN_IDS.includes(terrain as TerrainId)) throw new Error(`Unknown terrain "${terrain}". Use one of: ${TERRAIN_IDS.join(', ')}.`);
  const out = paintTerrain(topologyOf(map), board.tiles, hexIds, terrain as TerrainId, seed);
  return { map: withTiles(map, out.tiles), changed: out.changed };
}

/** Draw a path, river, city wall, tunnel or hall through touching hexes; `null` erases what joins them. */
export function drawOnBoard(map: MapData, hexIds: string[], feature: EdgeFeature | null, seed = map.board?.seed ?? 1): { map: MapData; changed: string[] } {
  const board = requireBoard(map);
  needHexes(map, hexIds);
  const out = drawLine(topologyOf(map), board.tiles, hexIds, feature, seed);
  return { map: withTiles(map, out.tiles), changed: out.changed };
}

/** Put one tile. Without `rot` the first rotation that fits is used. `force` accepts tiles that do not match their neighbours. */
export function placeTile(map: MapData, hexId: string, input: { tile: string; rot?: number; opacity?: number; lift?: number }, force = false): MapData {
  const board = requireBoard(map);
  needHexes(map, [hexId]);
  if (!TILE_BY_ID.has(input.tile)) throw new Error(`Unknown tile "${input.tile}".`);
  const fits = fittingTiles(topologyOf(map), board.tiles, hexId).filter((f) => f.tile === input.tile && (input.rot === undefined || f.rot === input.rot));
  if (!fits.length && !force) {
    throw new Error(`Tile "${input.tile}"${input.rot === undefined ? '' : ` with rotation ${input.rot}`} does not fit on ${hexId}. List the tiles that fit there first, or repaint the terrain.`);
  }
  const placed: TilePlacement = { ...board.tiles[hexId], ...input, rot: fits[0]?.rot ?? input.rot ?? 0 };
  return withTiles(map, { ...board.tiles, [hexId]: placed });
}

/** Ghostly or raised tiles; `undefined` leaves a value as it is. */
export function adjustTiles(map: MapData, hexIds: string[], patch: { opacity?: number; lift?: number }): MapData {
  const board = requireBoard(map);
  needHexes(map, hexIds);
  const tiles = { ...board.tiles };
  for (const id of hexIds) if (tiles[id]) tiles[id] = { ...tiles[id], ...patch };
  return withTiles(map, tiles);
}

/** Take tiles away, leaving holes in the board. */
export function removeTiles(map: MapData, hexIds: string[]): MapData {
  const board = requireBoard(map);
  needHexes(map, hexIds);
  return withTiles(map, Object.fromEntries(Object.entries(board.tiles).filter(([id]) => !hexIds.includes(id))));
}

/** Give empty hexes (or the listed ones) tiles that fit. */
export function fillHexes(map: MapData, hexIds: string[] | null, seed = map.board?.seed ?? 1): { map: MapData; changed: string[] } {
  const board = requireBoard(map);
  if (hexIds) needHexes(map, hexIds);
  const out = fillGaps(topologyOf(map), board.tiles, hexIds, seed);
  return { map: withTiles(map, out.tiles), changed: out.changed };
}

export const boardProblems = (map: MapData) => validateBoard(topologyOf(map), requireBoard(map).tiles);
export const tilesThatFit = (map: MapData, hexId: string) => { needHexes(map, [hexId]); return fittingTiles(topologyOf(map), requireBoard(map).tiles, hexId); };

/** What a figure standing on the hex needs to know; undefined on image maps and holes. */
export function groundOf(map: Pick<MapData, 'board' | 'stage'>, hexId: string) {
  const def = TILE_BY_ID.get(map.board?.tiles[hexId]?.tile ?? '');
  if (!def) return undefined;
  const { id: tile, label, walkable, moveCost, blocksSight, tags } = def;
  return { tile, label, walkable, moveCost, blocksSight, tags, zones: (map.stage?.zones ?? []).filter((z) => z.hexIds.includes(hexId)).map((z) => z.kind), objects: (map.stage?.objects ?? []).filter((o) => o.hexId === hexId).map((o) => o.name || o.object) };
}
