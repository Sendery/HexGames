import type { HexOrientation, MapData, TilePlacement } from '../../types';
import { generateHexGrid, NEIGHBOR_DIRECTIONS_ODD_Q, NEIGHBOR_DIRECTIONS_ODD_R } from '../hexCore';
import type { Hex } from '../../types';
import {
  EDGE_FEATURES, EdgeFeature, socketOf, TERRAINS, TERRAIN_IDS, terrainDepth, TerrainId, TileDef, TILES, TILE_BY_ID, terrainsBlend, reverseSocket,
} from './catalog';

/**
 * Board topology and tile matching. DOM-free: used by the generator, the MCP tools and the editor.
 * Terrains live on CORNERS (shared by up to three hexes) and paths/rivers live on EDGES (shared by two),
 * so a tile chosen from its corners and edges always fits its neighbours.
 */

export type Cell = Pick<Hex, 'id' | 'q' | 'r'>;

export interface Topology {
  cells: Cell[];
  index: Map<string, number>;
  /** neighbours[h][e] = index of the hex across edge e, or -1. */
  neighbours: number[][];
  /** corners[h][i] = shared corner number. */
  corners: number[][];
  cornerCount: number;
  /** Hexes that touch each corner. */
  cornerHexes: number[][];
  orientation: HexOrientation;
}

export function buildTopology(cells: Cell[], orientation: HexOrientation = 'pointy'): Topology {
  const index = new Map(cells.map((c, i) => [c.id, i]));
  const neighbours = cells.map((c) => {
    const parity = Math.abs((orientation === 'pointy' ? c.r : c.q) % 2);
    const dirs = (orientation === 'pointy' ? NEIGHBOR_DIRECTIONS_ODD_R : NEIGHBOR_DIRECTIONS_ODD_Q)[parity];
    return dirs.map(([dq, dr]) => index.get(`${c.q + dq},${c.r + dr}`) ?? -1);
  });
  // Corner i of a hex is corner i+4 of the hex across edge i, and corner i+2 of the hex across edge i-1.
  const parent = Array.from({ length: cells.length * 6 }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  neighbours.forEach((ns, h) =>
    ns.forEach((n, e) => {
      if (n < 0) return;
      parent[find(h * 6 + e)] = find(n * 6 + ((e + 4) % 6));
      parent[find(h * 6 + ((e + 1) % 6))] = find(n * 6 + ((e + 3) % 6));
    })
  );
  const ids = new Map<number, number>();
  const corners = cells.map((_, h) =>
    [0, 1, 2, 3, 4, 5].map((i) => {
      const root = find(h * 6 + i);
      if (!ids.has(root)) ids.set(root, ids.size);
      return ids.get(root)!;
    })
  );
  const cornerHexes: number[][] = Array.from({ length: ids.size }, () => []);
  corners.forEach((cs, h) => cs.forEach((c) => cornerHexes[c].push(h)));
  return { cells, index, neighbours, corners, cornerCount: ids.size, cornerHexes, orientation };
}

export const opposite = (edge: number) => (edge + 3) % 6;

// --- Rotation and lookup --------------------------------------------------------------

/** Rotation k moves corner/edge i of the tile to corner/edge i+k of the board. */
export const rotated = <X,>(six: readonly X[], rot: number): X[] => six.map((_, i) => six[(i - rot + 12) % 6]);
export const placedSockets = (def: TileDef, rot: number): string[] => rotated(def.sockets, rot);

const signature = (corners: readonly TerrainId[], features: readonly (EdgeFeature | null)[]) =>
  corners.map((c, i) => `${TERRAINS[c].letter}${features[i] ? EDGE_FEATURES[features[i]!].letter : '-'}`).join('');

export interface TileFit { tile: string; rot: number }

const FITS = (() => {
  const map = new Map<string, TileFit[]>();
  for (const def of TILES) {
    for (let rot = 0; rot < 6; rot++) {
      const key = signature(rotated(def.corners, rot), rotated(def.features, rot));
      const list = map.get(key);
      if (list) list.push({ tile: def.id, rot });
      else map.set(key, [{ tile: def.id, rot }]);
    }
  }
  return map;
})();

/** Every tile and rotation with exactly these corners and edge features. */
export const tilesFor = (corners: readonly TerrainId[], features: readonly (EdgeFeature | null)[]): TileFit[] =>
  FITS.get(signature(corners, features)) ?? [];

// --- Corner fields ----------------------------------------------------------------------

const parentOf = (t: TerrainId) => TERRAINS[t].parent;
const ancestry = (t: TerrainId): TerrainId[] => {
  const out = [t];
  for (let p = parentOf(t); p; p = parentOf(p)) out.push(p);
  return out;
};
/** Next terrain when walking from `from` to `to` through terrains that blend. */
export function stepTowards(from: TerrainId, to: TerrainId): TerrainId {
  if (from === to) return to;
  const up = ancestry(to);
  const at = up.indexOf(from);
  return at > 0 ? up[at - 1] : parentOf(from)!;
}
export const terrainDistance = (a: TerrainId, b: TerrainId): number => {
  let n = 0;
  for (let t = a; t !== b; t = stepTowards(t, b)) n++;
  return n;
};

const legal = (set: TerrainId[]) => set.length < 2 || (set.length === 2 && terrainsBlend(set[0], set[1]));

/**
 * Change as few corners as needed so every hex mixes at most two terrains that blend.
 * Locked corners keep their terrain: the ground around them gives way (water painted on grass grows a beach).
 */
export function settleCorners(topo: Topology, corners: TerrainId[], locked: ReadonlySet<number> = new Set()): TerrainId[] {
  const out = [...corners];
  if (locked.size) {
    for (let pass = 0; pass < 24; pass++) {
      let changed = false;
      for (const cs of topo.corners) {
        const held = cs.filter((c) => locked.has(c));
        const set = [...new Set(cs.map((c) => out[c]))];
        if (legal(set) || !held.length) continue;
        const anchor = out[held[0]];
        const free = cs.filter((c) => !locked.has(c));
        const next = free.map((c) => (out[c] === anchor ? anchor : terrainDistance(anchor, out[c]) > 1 ? stepTowards(anchor, out[c]) : out[c]));
        const others = next.filter((t) => t !== anchor);
        const main = others.sort((a, b) => others.filter((t) => t === b).length - others.filter((t) => t === a).length)[0];
        free.forEach((c, i) => {
          const want = next[i] === anchor || next[i] === main ? next[i] : main ?? anchor;
          if (out[c] !== want) {
            out[c] = want;
            changed = true;
          }
        });
      }
      if (!changed) break;
    }
  }
  // Safety net with guaranteed end: the deepest terrain of a bad hex always steps up towards grass.
  const queue = topo.corners.map((_, h) => h);
  while (queue.length) {
    const h = queue.pop()!;
    const cs = topo.corners[h];
    const set = [...new Set(cs.map((c) => out[c]))];
    if (legal(set)) continue;
    const depth = Math.max(...set.map(terrainDepth));
    const deepest = set.filter((t) => terrainDepth(t) === depth);
    const count = (t: TerrainId) => cs.filter((c) => out[c] === t).length;
    const target = deepest.sort((a, b) => count(a) - count(b))[0];
    for (const c of cs) {
      if (out[c] !== target) continue;
      out[c] = parentOf(target)!;
      queue.push(...topo.cornerHexes[c]);
    }
    queue.push(h);
  }
  return out;
}

// --- Reading and checking a board ---------------------------------------------------------

export type Placements = Record<string, TilePlacement>;

export interface BoardProblem {
  kind: 'mismatch' | 'empty' | 'unknown_tile';
  hexId: string;
  neighbourId?: string;
  edge?: number;
  message: string;
}

export function validateBoard(topo: Topology, tiles: Placements): BoardProblem[] {
  const problems: BoardProblem[] = [];
  const sockets = topo.cells.map((c) => {
    const p = tiles[c.id];
    const def = p && TILE_BY_ID.get(p.tile);
    if (!p) problems.push({ kind: 'empty', hexId: c.id, message: `Hex ${c.id} has no tile.` });
    else if (!def) problems.push({ kind: 'unknown_tile', hexId: c.id, message: `Hex ${c.id} uses the unknown tile "${p.tile}".` });
    return def ? placedSockets(def, p.rot) : null;
  });
  topo.neighbours.forEach((ns, h) =>
    ns.forEach((n, e) => {
      if (n <= h || !sockets[h] || !sockets[n]) return;
      const mine = sockets[h]![e], theirs = sockets[n]![opposite(e)];
      if (mine === reverseSocket(theirs)) return;
      const a = topo.cells[h].id, b = topo.cells[n].id;
      problems.push({
        kind: 'mismatch', hexId: a, neighbourId: b, edge: e,
        message: `Edge ${e} of ${a} is ${mine}, but ${b} offers ${theirs} (it needs ${reverseSocket(mine)}).`,
      });
    })
  );
  return problems;
}

/** Corner terrains and edge features that the tiles already on the board impose. */
export function readBoard(topo: Topology, tiles: Placements, skip: ReadonlySet<number> = new Set()) {
  const corners: (TerrainId | null)[] = Array(topo.cornerCount).fill(null);
  const features = topo.cells.map(() => Array<EdgeFeature | null | undefined>(6).fill(undefined));
  topo.cells.forEach((cell, h) => {
    const p = tiles[cell.id];
    const def = p && TILE_BY_ID.get(p.tile);
    if (!def || skip.has(h)) return;
    rotated(def.corners, p.rot).forEach((t, i) => { corners[topo.corners[h][i]] = t; });
    rotated(def.features, p.rot).forEach((f, e) => {
      features[h][e] = f;
      const n = topo.neighbours[h][e];
      if (n >= 0) features[n][opposite(e)] = f;
    });
  });
  return { corners, features };
}

/** Tiles that can go on a hex without breaking any border with the tiles around it. */
export function fittingTiles(topo: Topology, tiles: Placements, hexId: string): TileFit[] {
  const h = topo.index.get(hexId);
  if (h === undefined) throw new Error(`Hex "${hexId}" is not on this board.`);
  const need = topo.neighbours[h].map((n, e) => {
    const p = n >= 0 ? tiles[topo.cells[n].id] : undefined;
    const def = p && TILE_BY_ID.get(p.tile);
    return def ? reverseSocket(placedSockets(def, p.rot)[opposite(e)]) : null;
  });
  const out: TileFit[] = [];
  for (const def of TILES) {
    for (let rot = 0; rot < 6; rot++) {
      const s = placedSockets(def, rot);
      if (need.every((want, e) => !want || want === s[e])) out.push({ tile: def.id, rot });
    }
  }
  return out;
}

/** Pick one tile for corners + features; landmarks (weight 0) are never picked at random. */
export function pickTile(corners: TerrainId[], features: (EdgeFeature | null)[], rng: () => number): TileFit | null {
  const fits = tilesFor(corners, features).filter((f) => TILE_BY_ID.get(f.tile)!.weight > 0);
  const options = fits.length ? fits : tilesFor(corners, features);
  if (!options.length) return null;
  const weight = (f: TileFit) => TILE_BY_ID.get(f.tile)!.weight || 1;
  let left = rng() * options.reduce((s, f) => s + weight(f), 0);
  for (const f of options) if ((left -= weight(f)) <= 0) return f;
  return options[options.length - 1];
}

export const cornerHex = (corners: TerrainId[], topo: Topology, h: number) => topo.corners[h].map((c) => corners[c]);
export const mainTerrain = (six: readonly TerrainId[]): TerrainId =>
  TERRAIN_IDS.reduce((best, t) => (six.filter((x) => x === t).length > six.filter((x) => x === best).length ? t : best), six[0]);
export { socketOf };

// --- Board shapes ---------------------------------------------------------------------------

export const BOARD_SHAPES = ['rectangle', 'hexagon', 'round', 'ragged'] as const;
export type BoardShape = (typeof BOARD_SHAPES)[number];

/**
 * Grid for a tile board. Centres follow the same formula as `generateHexGrid`, so everything that
 * rebuilds the grid from the map size (projection viewers, exports) stays aligned.
 */
export function buildBoardGrid(
  cols: number, rows: number, hexSize: number, orientation: HexOrientation, shape: BoardShape = 'rectangle', seed = 1
): { hexes: Hex[]; width: number; height: number } {
  const long = 2 * hexSize, short = Math.sqrt(3) * hexSize;
  const width = Math.ceil(orientation === 'pointy' ? short * (cols + (rows > 1 ? 0.5 : 0)) : long * 0.75 * (cols - 1) + long);
  const height = Math.ceil(orientation === 'pointy' ? long * 0.75 * (rows - 1) + long : short * (rows + (cols > 1 ? 0.5 : 0)));
  const all = generateHexGrid(width, height, hexSize, orientation).filter((h) => h.q >= 0 && h.r >= 0 && h.q < cols && h.r < rows);
  const wobble = (a: number) => 0.09 * Math.sin(a * 3 + seed) + 0.07 * Math.sin(a * 5 + seed * 1.7) + 0.05 * Math.sin(a * 9 + seed * 0.3);
  const keep = all.filter((h) => {
    const x = (h.center.x - width / 2) / (width / 2 - hexSize * 0.7), y = (h.center.y - height / 2) / (height / 2 - hexSize * 0.7);
    if (shape === 'round') return Math.hypot(x, y) <= 1.02;
    if (shape === 'ragged') return Math.hypot(x, y) ** 1 <= 1.08 + wobble(Math.atan2(y, x));
    if (shape === 'hexagon') {
      return orientation === 'pointy' ? Math.abs(x) + Math.abs(y) * 0.5 <= 1.04 : Math.abs(y) + Math.abs(x) * 0.5 <= 1.04;
    }
    return true;
  });
  return { hexes: keep, width, height };
}

export const topologyOf = (map: Pick<MapData, 'hexes' | 'config'>): Topology =>
  buildTopology(map.hexes, map.config.orientation ?? 'pointy');
