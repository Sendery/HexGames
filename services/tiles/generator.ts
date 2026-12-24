import type { BoardStage, HexOrientation, TileBoard, TilePlacement } from '../../types';
import { createRng } from '../proceduralCore';
import { fbm } from './noise';
import type { Hex } from '../../types';
import { EdgeFeature, TERRAINS, TERRAIN_IDS, TerrainId, TILE_BY_ID, EDGE_FEATURES } from './catalog';
import {
  BoardShape, buildTopology, cornerHex, opposite, pickTile, readBoard, rotated, settleCorners, terrainDistance, tilesFor, Topology,
} from './layout';

/** Procedural themed boards. The same seed always builds the same board. DOM-free. */

export type BoardThemeId =
  | 'overworld' | 'greenwood' | 'islands' | 'temple' | 'caverns' | 'dungeon' | 'swamp' | 'frost' | 'inferno';

export interface BoardTheme {
  id: BoardThemeId;
  label: string;
  description: string;
  swatch: string;
  stage: Partial<BoardStage>;
  /** Scenery the generator places, most important first. */
  landmarks: string[];
  objects: string[];
}

export const BOARD_THEMES: BoardTheme[] = [
  { id: 'overworld', label: 'Classic RPG', description: 'A small continent: coast, forests, mountains, a snowy north, a ruined temple, roads and walled towns.', swatch: '#7aa04a',
    stage: { light: 'day' }, landmarks: ['castle', 'city', 'village', 'altar', 'mountain', 'dragon-lair', 'windmill', 'lake', 'pier', 'watchtower', 'galleon', 'arena', 'mine', 'farm', 'great-tree', 'cathedral', 'camp', 'lighthouse', 'standing-stones', 'treasure', 'ice-palace', 'hill', 'frozen-pines', 'reef', 'market', 'pyramid'], objects: [] },
  { id: 'greenwood', label: 'Deep forest', description: 'Dense woods with clearings, a river, paths and hidden places.', swatch: '#2f5d2c',
    stage: { light: 'dawn', weather: 'leaves', weatherAmount: 0.35 }, landmarks: ['village', 'great-tree', 'glade', 'cabin', 'lake', 'hill', 'watchtower', 'standing-stones', 'camp', 'mine', 'meadow', 'graveyard'], objects: [] },
  { id: 'islands', label: 'Pirate islands', description: 'An archipelago with beaches, palm groves, wrecks and something in the deep.', swatch: '#1f8fae',
    stage: { light: 'day', wind: 0.7 }, landmarks: ['galleon', 'kraken', 'pier', 'lighthouse', 'treasure', 'palms', 'shipwreck', 'reef', 'camp', 'palms', 'hill', 'reef'], objects: [] },
  { id: 'temple', label: 'Lost temple', description: 'Ruins swallowed by the jungle, around a bottomless chasm.', swatch: '#b9a986',
    stage: { light: 'dusk', weather: 'fireflies', weatherAmount: 0.5 }, landmarks: ['ziggurat', 'abyss-bridge', 'altar', 'floating-shrine', 'idol', 'columns', 'braziers', 'great-tree', 'columns', 'glade', 'standing-stones'], objects: ['statue', 'brazier'] },
  { id: 'caverns', label: 'Caverns', description: 'Caves joined by tunnels, with crystals, pools, a mine and a vein of lava.', swatch: '#6d6058',
    stage: { light: 'cavern', cloudShadows: false, weather: 'none' }, landmarks: ['dragon-bones', 'spider-nest', 'crystals', 'goblin-camp', 'mushrooms', 'cave-pool', 'lava-bridge', 'crystals', 'stalagmites', 'mushrooms', 'stalagmites'], objects: ['crystal'] },
  { id: 'dungeon', label: 'Dungeon', description: 'Rooms, corridors and doors.', swatch: '#5d5c66',
    stage: { light: 'cavern', cloudShadows: false }, landmarks: ['throne-room', 'dungeon-portal', 'prison', 'dungeon-chest', 'summoning', 'dungeon-library', 'dungeon-spikes', 'dungeon-pillars', 'dungeon-chest'], objects: ['barrels', 'skulls'] },
  { id: 'swamp', label: 'Swamp', description: 'Stagnant water, dead trees and a witch.', swatch: '#4d5a35',
    stage: { light: 'dusk', weather: 'fog', weatherAmount: 0.45, wind: 0.2 }, landmarks: ['witch-hut', 'sunken-ruins', 'dead-trees', 'graveyard', 'dead-trees', 'standing-stones', 'glade', 'dead-trees'], objects: ['cauldron'] },
  { id: 'frost', label: 'Frozen north', description: 'Snowfields, pines and a frozen lake.', swatch: '#cfe3f0',
    stage: { light: 'day', weather: 'snow', weatherAmount: 0.5 }, landmarks: ['ice-palace', 'mountain', 'ice-spires', 'frozen-pines', 'mountain', 'cabin', 'frozen-pines', 'camp', 'frozen-pines', 'watchtower'], objects: [] },
  { id: 'inferno', label: 'Inferno', description: 'Islands of rock in a sea of lava.', swatch: '#ff6a1c',
    stage: { light: 'infernal', cloudShadows: false, weather: 'embers', weatherAmount: 0.7 }, landmarks: ['volcano', 'lava-bridge', 'dragon-bones', 'goblin-camp', 'crystals', 'stalagmites', 'volcano', 'stalagmites'], objects: ['skulls'] },
];
export const THEME_BY_ID: ReadonlyMap<string, BoardTheme> = new Map(BOARD_THEMES.map((t) => [t.id, t]));

export interface GenerateOptions {
  theme: BoardThemeId;
  seed: number;
  /** 0..1: how much the special scenery fills the board (default 0.5). */
  landmarks?: number;
  /** Roads and rivers (default true). */
  roads?: boolean;
}

type Grid = { hexes: Hex[]; width: number; height: number };

/** Mutable state while a board is being designed. */
class Draft {
  topo: Topology;
  corners: TerrainId[];
  features: (EdgeFeature | null)[][];
  fixed = new Map<number, TilePlacement>();
  locked = new Set<number>();
  /** Hexes kept for a landmark that needs roads. */
  towns = new Map<number, string>();
  px: { x: number; y: number }[];

  constructor(public grid: Grid, orientation: HexOrientation, fill: TerrainId, public rng: () => number) {
    this.topo = buildTopology(grid.hexes, orientation);
    this.corners = Array(this.topo.cornerCount).fill(fill);
    this.features = grid.hexes.map(() => Array(6).fill(null));
    this.px = [];
    grid.hexes.forEach((h, i) => h.vertices.forEach((v, k) => { this.px[this.topo.corners[i][k]] = v; }));
  }
  /** Set every corner from a function of the position: x, y in -1..1 plus u, v in hexes. */
  paint(fn: (x: number, y: number, u: number, v: number) => TerrainId | null) {
    const { width, height, hexes } = this.grid;
    const size = Math.hypot(hexes[0].vertices[0].x - hexes[0].center.x, hexes[0].vertices[0].y - hexes[0].center.y);
    this.px.forEach((p, c) => {
      const t = fn((p.x / width) * 2 - 1, (p.y / height) * 2 - 1, p.x / size / 1.73, p.y / size / 1.73);
      if (t) this.corners[c] = t;
    });
  }
  settle() { this.corners = settleCorners(this.topo, this.corners, this.locked); }
  /** Give a hex one terrain for good; the ground around it adapts. */
  carve(h: number, t: TerrainId) {
    this.setHex(h, t);
    this.topo.corners[h].forEach((c) => this.locked.add(c));
  }
  six(h: number) { return cornerHex(this.corners, this.topo, h); }
  isAll(h: number, t: TerrainId) { return this.six(h).every((c) => c === t); }
  setHex(h: number, t: TerrainId) { this.topo.corners[h].forEach((c) => { this.corners[c] = t; }); }
  walkable(h: number) { return this.six(h).filter((t) => TERRAINS[t].walkable).length >= 3; }
  link(h: number, e: number, f: EdgeFeature | null) {
    this.features[h][e] = f;
    const n = this.topo.neighbours[h][e];
    if (n >= 0) this.features[n][opposite(e)] = f;
  }
  can(h: number, extra: number[], f: EdgeFeature) {
    const next = this.features[h].map((x, e) => (extra.includes(e) ? f : x));
    const town = this.towns.get(h);
    if (town) return this.townFits(h, town, next).length > 0;
    return tilesFor(this.six(h), next).length > 0;
  }
  /** Rotations of a landmark that keep the exits already there. */
  townFits(h: number, id: string, exits: (EdgeFeature | null)[]) {
    const def = TILE_BY_ID.get(id)!;
    if (!this.six(h).every((t) => t === def.corners[0])) return [];
    return [0, 1, 2, 3, 4, 5].map((rot) => ({ rot, features: rotated(def.features, rot) }))
      .filter(({ features }) => exits.every((f, e) => !f || features[e] === f));
  }
  interior(h: number) { return this.topo.neighbours[h].every((n) => n >= 0); }
  pick<T>(list: T[]): T | undefined { return list[Math.floor(this.rng() * list.length)]; }
}

/** Shortest legal route for a path or river; every hex on it must have a tile for its exits. */
function route(d: Draft, from: number, goal: (h: number) => boolean, f: EdgeFeature, cost: (h: number) => number, offBoard = false): boolean {
  type Node = { h: number; inEdge: number; g: number; prev: Node | null; out: number };
  const open: Node[] = [{ h: from, inEdge: -1, g: 0, prev: null, out: -1 }];
  const best = new Map<string, number>();
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].g < open[bi].g) bi = i;
    const node = open.splice(bi, 1)[0];
    const key = `${node.h}/${node.inEdge}`;
    if ((best.get(key) ?? Infinity) <= node.g) continue;
    best.set(key, node.g);
    const finish = (out: number) => {
      if (out >= 0) d.link(node.h, out, f);
      for (let n: Node | null = node; n?.prev; n = n.prev) d.link(n.prev.h, n.prev.out, f);
      return true;
    };
    if (node.prev && goal(node.h) && d.can(node.h, [node.inEdge], f)) return finish(-1);
    for (let e = 0; e < 6; e++) {
      if (e === node.inEdge) continue;
      const exits = node.inEdge >= 0 ? [node.inEdge, e] : [e];
      const n = d.topo.neighbours[node.h][e];
      if (n < 0) {
        if (offBoard && node.prev && node.g > 4 && d.can(node.h, exits, f)) return finish(e);
        continue;
      }
      if (!d.can(node.h, exits, f)) continue;
      let loop = false;
      for (let p: Node | null = node; p; p = p.prev) if (p.h === n) loop = true;
      if (loop) continue;
      const join = d.features[node.h][e] === f ? 0.3 : 1;      // reuse roads that already exist
      open.push({ h: n, inEdge: opposite(e), g: node.g + cost(n) * join, prev: { ...node, out: e }, out: -1 });
    }
  }
  return false;
}

/** Which walkable area every hex belongs to (corridors that already exist do not count). */
function areas(d: Draft): { group: Map<number, number>; sizes: number[] } {
  const group = new Map<number, number>();
  const sizes: number[] = [];
  d.topo.cells.forEach((_, start) => {
    if (group.has(start) || !d.walkable(start)) return;
    const id = sizes.length;
    const stack = [start];
    group.set(start, id);
    let size = 0;
    while (stack.length) {
      const h = stack.pop()!;
      size++;
      d.topo.neighbours[h].forEach((n, e) => {
        if (n < 0 || group.has(n) || !d.walkable(n)) return;
        const c = d.topo.corners[h];
        if (![c[e], c[(e + 1) % 6]].some((k) => TERRAINS[d.corners[k]].walkable)) return;
        group.set(n, id);
        stack.push(n);
      });
    }
    sizes.push(size);
  });
  return { group, sizes };
}

/** Hexes outside every area with some floor of exactly one of them. */
function touching(d: Draft, group: ReadonlyMap<number, number>): [number, number][] {
  return d.topo.cells.flatMap((_, h): [number, number][] => {
    if (group.has(h)) return [];
    const floor = d.topo.corners[h].filter((c) => TERRAINS[d.corners[c]].walkable);
    const near = new Set(floor.flatMap((c) => d.topo.cornerHexes[c]).flatMap((n) => group.get(n) ?? []));
    return near.size === 1 ? [[h, [...near][0]]] : [];
  });
}

/** Open the smallest passages that make every walkable area reachable. */
function connect(d: Draft, floor: TerrainId) {
  for (let guard = 0; guard < 30; guard++) {
    const { group, sizes } = areas(d);
    if (sizes.length < 2) return;
    const main = sizes.indexOf(Math.max(...sizes));
    // breadth-first from the largest area to the nearest other one, then carve that corridor
    const from = new Map<number, number>();
    const queue = [...group.entries()].filter(([, g]) => g === main).map(([h]) => h);
    queue.forEach((h) => from.set(h, -1));
    let hit = -1;
    for (let i = 0; i < queue.length && hit < 0; i++) {
      for (const n of d.topo.neighbours[queue[i]]) {
        if (n < 0 || from.has(n)) continue;
        from.set(n, queue[i]);
        if (group.has(n) && group.get(n) !== main) { hit = n; break; }
        queue.push(n);
      }
    }
    if (hit < 0) return;
    for (let h = hit; h >= 0; h = from.get(h)!) d.setHex(h, floor);
    d.settle();
  }
}

/**
 * Join the walkable areas with corridors through solid ground, then add a few loops and dead ends.
 * Returns false, leaving the board as it was, when some area cannot be reached that way.
 */
function burrow(d: Draft, f: 'tunnel' | 'hall', branches: number): boolean {
  const { group, sizes } = areas(d);
  // hexes that are mostly solid but touch one area can hold its mouth
  for (const [h, g] of touching(d, group)) group.set(h, g);
  const before = d.features.map((x) => [...x]);
  const dist = (a: number, b: number) => Math.hypot(d.grid.hexes[a].center.x - d.grid.hexes[b].center.x, d.grid.hexes[a].center.y - d.grid.hexes[b].center.y);
  const unit = dist(0, d.topo.neighbours[0].find((n) => n >= 0) ?? 0) || 1;
  const cost = () => 0.7 + d.rng() * 0.8;
  const mouths = [...group.keys()].filter((h) => [0, 1, 2, 3, 4, 5].some((e) => d.topo.neighbours[h][e] >= 0 && d.can(h, [e], f)));
  const joined = new Set([sizes.indexOf(Math.max(...sizes))]);
  while (joined.size < sizes.length) {
    const inside = mouths.filter((h) => joined.has(group.get(h)!));
    const pairs = mouths.filter((h) => !joined.has(group.get(h)!))
      .map((h) => ({ h, near: Math.min(...inside.map((x) => dist(x, h))) }))
      .sort((a, b) => a.near - b.near).slice(0, 12);
    const start = pairs.find(({ h }) => route(d, h, (g) => joined.has(group.get(g) ?? -1), f, cost));
    if (!start) { d.features = before; return false; }
    joined.add(group.get(start.h)!);
  }
  const solid = d.topo.cells.map((_, h) => h).filter((h) => d.interior(h) && d.isAll(h, EDGE_FEATURES[f].ground));
  for (let i = 0; i < branches; i++) {
    const h = d.pick(mouths.filter((m) => d.features[m].every((x) => !x)));
    if (h === undefined) break;
    // one in three is a loop to another part of the board, the rest end in the dark
    const end = d.pick(solid.filter((x) => dist(x, h) > unit * 1.6 && dist(x, h) < unit * 4.5 && d.features[x].every((y) => !y)));
    if (i % 3 === 0) route(d, h, (g) => group.has(g) && dist(g, h) > unit * 3.2, f, cost);
    else if (end !== undefined) route(d, h, (g) => g === end, f, cost);
  }
  return true;
}

/** A walled town: ramparts on the six hexes around `h`. Roads that leave it open the gates. */
function wallIn(d: Draft, h: number) {
  const ring = d.topo.neighbours[h];
  ring.forEach((n) => d.carve(n, 'grass'));
  // open country before one of the walls, for the gate
  const outside = ring.map((n, k) => d.topo.neighbours[n][k]).filter((n) => n >= 0 && d.interior(n));
  if (outside.length) d.carve(outside[Math.floor(d.rng() * outside.length)], 'grass');
  d.settle();
  ring.forEach((n, k) => d.link(n, d.topo.neighbours[n].indexOf(ring[(k + 1) % 6]), 'rampart'));
}

/** Make sure the ground has room for the scenery: clearings for each landmark and open country between the towns. */
function prepare(d: Draft, list: string[], unit: number, roads: boolean, walled: boolean) {
  const all = d.topo.cells.map((_, h) => h).filter((h) => d.interior(h));
  const dist = (a: number, b: number) => Math.hypot(d.grid.hexes[a].center.x - d.grid.hexes[b].center.x, d.grid.hexes[a].center.y - d.grid.hexes[b].center.y);
  const taken: number[] = [];
  /** How much ground would have to change; Infinity when the terrains cannot meet there. */
  const effort = (h: number, t: TerrainId) => d.topo.corners[h].reduce((sum, c) => sum + (d.locked.has(c) && d.corners[c] !== t ? 99 : terrainDistance(d.corners[c], t)), 0);
  const claim = (t: TerrainId, gap: number) => {
    const best = all.map((h) => ({ h, cost: effort(h, t) + d.rng() * 1.5 })).filter(({ h, cost }) => cost < 20 && taken.every((x) => dist(x, h) > unit * gap)).sort((a, b) => a.cost - b.cost)[0];
    if (!best) return -1;
    taken.push(best.h);
    d.carve(best.h, t);
    d.settle();
    return best.h;
  };
  const towns: number[] = [];
  if (walled) {
    // the walled town needs seven hexes of open country, so it chooses first
    const ringOf = (h: number) => d.topo.neighbours[h];
    const h = all.filter((x) => ringOf(x).every((n) => d.interior(n)))
      .map((x) => ({ x, cost: [x, ...ringOf(x)].reduce((sum, n) => sum + effort(n, 'grass'), 0) + d.rng() * 6 })).sort((a, b) => a.cost - b.cost)[0]?.x;
    if (h !== undefined) {
      d.carve(h, 'grass');
      wallIn(d, h);
      towns.push(h);
      d.towns.set(h, 'castle');
      taken.push(h, ...ringOf(h));
    }
  }
  for (const id of list) {
    const def = TILE_BY_ID.get(id)!;
    if (id === 'castle' && towns.length && walled) continue;
    if (new Set(def.corners).size > 1) {
      // bridges, piers and mines straddle a border: bend the nearest one that almost fits
      const spots = all.filter((h) => taken.every((x) => dist(x, h) > unit * 1.6)).flatMap((h) => [0, 1, 2, 3, 4, 5].map((rot) => {
        const want = rotated(def.corners, rot);
        const cost = d.topo.corners[h].reduce((sum, c, i) => sum + (d.corners[c] === want[i] ? 0 : d.locked.has(c) ? 99 : terrainDistance(d.corners[c], want[i])), 0);
        return { h, want, cost: cost + d.rng() * 0.5 };
      })).filter((x) => x.cost < 3.6).sort((a, b) => a.cost - b.cost);
      const spot = spots[0];
      if (!spot) continue;
      const before = [...d.corners];
      const fresh = d.topo.corners[spot.h].filter((c) => !d.locked.has(c));
      d.topo.corners[spot.h].forEach((c, i) => { d.corners[c] = spot.want[i]; d.locked.add(c); });
      d.settle();
      if (d.six(spot.h).every((t, i) => t === spot.want[i])) taken.push(spot.h);
      else { d.corners = before; fresh.forEach((c) => d.locked.delete(c)); }
      continue;
    }
    const h = claim(def.corners[0], 1.6);
    if (h >= 0 && roads && def.features.includes('path')) { towns.push(h); d.towns.set(h, id); }
  }
  for (let i = 1; i < towns.length; i++) {
    // walk from town to town, preferring grass and never crossing water
    const cost = new Map([[towns[i - 1], 0]]), from = new Map<number, number>();
    const open = [towns[i - 1]];
    while (open.length) {
      const h = open.splice(open.reduce((m, x, j) => (cost.get(x)! < cost.get(open[m])! ? j : m), 0), 1)[0];
      if (h === towns[i]) break;
      for (const n of d.topo.neighbours[h]) {
        if (n < 0 || !d.interior(n)) continue;
        const e = effort(n, 'grass');
        if (e > 9) continue;
        const g = cost.get(h)! + 1 + e * 0.5;
        if (g < (cost.get(n) ?? Infinity)) { cost.set(n, g); from.set(n, h); if (!open.includes(n)) open.push(n); }
      }
    }
    for (let h = from.get(towns[i]) ?? -1; h >= 0 && h !== towns[i - 1]; h = from.get(h) ?? -1) d.carve(h, 'grass');
    d.settle();
  }
}

const THEME_FIELDS: Record<BoardThemeId, (d: Draft, seed: number) => void> = {
  overworld(d, s) {
    d.paint((x, y, u, v) => {
      const land = fbm(u * 0.26 + 9, v * 0.26, s, 4) + 0.36 - Math.pow(Math.hypot(x, y * 1.05), 2.6) * 0.52;
      const wet = fbm(u * 0.31 + 40, v * 0.31, s + 71, 3), wild = fbm(u * 0.34, v * 0.34 + 30, s + 17, 3);
      if (land < 0.42) return 'water';
      if (land < 0.49) return 'sand';
      if (y < -0.38 + (wet - 0.5) * 0.7) return y < -0.62 + (wild - 0.5) && wet > 0.52 ? 'ice' : 'snow';
      if (Math.hypot(x - 0.42, y - 0.32) < 0.22) return 'temple';
      if (y > 0.3 && x < -0.05 && wet > 0.57) return 'swamp';
      if (land > 0.52 && fbm(u * 0.33 + 80, v * 0.33, s + 5, 3) > 0.535) return 'peaks';
      return wild > 0.515 ? 'forest' : 'grass';
    });
  },
  greenwood(d, s) {
    d.paint((x, y, u, v) => {
      const w = fbm(u * 0.31, v * 0.31, s, 4), m = fbm(u * 0.25 + 50, v * 0.25, s + 33, 3);
      if (m > 0.68) return 'swamp';
      return w + Math.hypot(x, y) * 0.08 > 0.49 ? 'forest' : 'grass';
    });
  },
  islands(d, s) {
    d.paint((x, y, u, v) => {
      const e = fbm(u * 0.31 + 3, v * 0.31, s, 4) - Math.pow(Math.max(Math.abs(x), Math.abs(y)), 5) * 0.3;
      if (e < 0.5) return 'water';
      if (e < 0.575) return 'sand';
      return fbm(u * 0.5, v * 0.5 + 20, s + 5, 3) > 0.5 && e > 0.6 ? 'forest' : 'grass';
    });
  },
  temple(d, s) {
    const a = d.rng() * 6.28, hx = Math.cos(a) * 0.38, hy = Math.sin(a) * 0.32;
    d.paint((x, y, u, v) => {
      const n = fbm(u * 0.37, v * 0.37, s, 3) - 0.5;
      if (Math.hypot(x - hx, y - hy) + n * 0.5 < 0.24) return 'abyss';
      if (Math.max(Math.abs(x) * 0.95, Math.abs(y)) + n * 0.55 < 0.66) return 'temple';
      return fbm(u * 0.37 + 30, v * 0.37, s + 9, 3) > 0.44 ? 'forest' : 'grass';
    });
  },
  caverns(d, s) {
    d.paint((x, y, u, v) => {
      const n = fbm(u * 0.34, v * 0.34, s, 4), l = fbm(u * 0.28 + 60, v * 0.28, s + 21, 3);
      if (Math.max(Math.abs(x), Math.abs(y)) > 0.93) return 'rock';
      if (Math.abs(l - 0.5) < 0.035) return 'lava';
      return n > 0.465 ? 'rock' : 'cave';
    });
    d.settle();
    // hollows too small to stand in are filled, so that every cave on the map can be reached
    const { topo } = d;
    d.corners.map((t, c) => t === 'cave' && topo.cornerHexes[c].every((h) => !d.walkable(h))).forEach((x, c) => { if (x) d.corners[c] = 'rock'; });
  },
  dungeon(d) {
    const { topo, rng } = d;
    const centre = topo.cells.map((_, h) => h).filter((h) => d.interior(h));
    const rooms: number[] = [];
    const hexDist = (a: number, b: number) => Math.hypot(d.grid.hexes[a].center.x - d.grid.hexes[b].center.x, d.grid.hexes[a].center.y - d.grid.hexes[b].center.y);
    const step = topo.neighbours[centre[0]].map((n) => hexDist(centre[0], n))[0];
    for (let i = 0; i < 400 && rooms.length < 4 + topo.cells.length / 12; i++) {
      const h = d.pick(centre)!;
      if (rooms.every((r) => hexDist(r, h) > step * 2.6)) rooms.push(h);
    }
    const corridor = new Set<number>();
    const owner = new Map<number, number>();
    for (const r of rooms) {
      d.setHex(r, 'dungeon');
      topo.corners[r].forEach((c) => owner.set(c, r));
    }
    // rooms grow while a full hex of wall stays between them, so that there is something to dig corridors through
    for (const r of rooms) {
      const size = 1 + Math.floor(rng() * 3);
      const near = topo.neighbours[r].filter((n) => n >= 0 && d.interior(n)).sort(() => rng() - 0.5);
      let grown = 0;
      for (const n of near) {
        if (grown >= size) break;
        const around = [n, ...topo.neighbours[n]].filter((x) => x >= 0).flatMap((x) => topo.corners[x]);
        if (around.some((c) => owner.has(c) && owner.get(c) !== r)) continue;
        d.setHex(n, 'dungeon');
        topo.corners[n].forEach((c) => owner.set(c, r));
        grown++;
      }
    }
    // join every room with the closest one that is already joined, plus one extra loop
    const joined = [rooms[0]];
    const rest = rooms.slice(1);
    const dig = (a: number, b: number) => {
      for (let h = a, k = 0; h !== b && k < 60; k++) {
        h = topo.neighbours[h].filter((n) => n >= 0).sort((p, q) => hexDist(p, b) - hexDist(q, b))[0];
        if (!d.six(h).every((t) => t === 'dungeon')) corridor.add(h);
        d.setHex(h, 'dungeon');
      }
    };
    const digAll = () => {
      while (rest.length) {
        let best: [number, number, number] = [0, 0, Infinity];
        rest.forEach((r, i) => joined.forEach((j) => { if (hexDist(r, j) < best[2]) best = [i, j, hexDist(r, j)]; }));
        dig(best[1], rest[best[0]]);
        joined.push(...rest.splice(best[0], 1));
      }
      if (rooms.length > 3) dig(rooms[1], rooms[rooms.length - 1]);
    };
    d.settle();
    // corridors through the walls; only a layout that cannot be joined that way gets wide passages
    if (!burrow(d, 'hall', Math.round(topo.cells.length / 26))) digAll();
    // no lonely blocks of wall in the middle of a room
    const lone = d.corners.map((t, c) => t === 'wall' && topo.cornerHexes[c].length === 3 && topo.cornerHexes[c].every((h) => {
      const i = topo.corners[h].indexOf(c);
      return [1, 5].every((k) => d.corners[topo.corners[h][(i + k) % 6]] !== 'wall');
    }));
    lone.forEach((x, c) => { if (x && topo.cornerHexes[c].every((h) => d.features[h].every((f) => !f))) d.corners[c] = 'dungeon'; });
    d.settle();
    // doors: a corridor hex that keeps floor on two opposite edges and wall on the corners between them
    let doors = 0;
    for (const h of [...corridor].sort(() => rng() - 0.5)) {
      if (doors >= Math.max(2, rooms.length - 2) || !d.interior(h)) continue;
      for (let e = 0; e < 3; e++) {
        const [a, b] = [topo.neighbours[h][e], topo.neighbours[h][e + 3]];
        const sides = [(e + 2) % 6, (e + 5) % 6].map((i) => topo.corners[h][i]);
        if (![a, b].every((n) => d.walkable(n))) continue;
        const before = [...d.corners];
        // doors hang from the walls of a corridor, not in the middle of a room
        const outward = (c: number) => topo.cornerHexes[c].filter((x) => x !== h).flatMap((x) => {
          const i = topo.corners[x].indexOf(c);
          return [1, 5].map((k) => topo.corners[x][(i + k) % 6]);
        }).filter((x) => !topo.corners[h].includes(x));
        if (!sides.every((c) => outward(c).some((x) => before[x] === 'wall'))) continue;
        sides.forEach((c) => { d.corners[c] = 'wall'; });
        const open = [e, (e + 1) % 6, e + 3, (e + 4) % 6].every((i) => d.corners[topo.corners[h][i]] === 'dungeon');
        const near = topo.neighbours[h].some((n) => n >= 0 && d.fixed.has(n));
        if (open && !near && [a, b].every((n) => d.walkable(n))) {
          const door = tilesFor(d.six(h), d.features[h]).find((f) => f.tile === 'dungeon-door');
          if (door) { d.fixed.set(h, door); doors++; break; }
        }
        d.corners = before;
      }
    }
  },
  swamp(d, s) {
    d.paint((x, y, u, v) => {
      const m = fbm(u * 0.31, v * 0.31, s, 4), w = fbm(u * 0.34 + 20, v * 0.34, s + 3, 3);
      if (m + 0.1 * (1 - Math.hypot(x, y)) > 0.53) return 'swamp';
      return w > 0.53 ? 'forest' : 'grass';
    });
  },
  frost(d, s) {
    const lx = d.rng() * 0.6 - 0.3, ly = d.rng() * 0.5 - 0.1;
    d.paint((x, y, u, v) => {
      const n = fbm(u * 0.31, v * 0.31, s, 4) - 0.5;
      if (Math.hypot((x - lx) * 0.8, y - ly) + n * 0.8 < 0.36) return 'ice';
      if (y + n * 1.1 > 0.66) return fbm(u * 0.43, v * 0.43, s + 8, 3) > 0.5 ? 'forest' : 'grass';
      return 'snow';
    });
  },
  inferno(d, s) {
    d.paint((x, y, u, v) => {
      const n = fbm(u * 0.31, v * 0.31, s, 4);
      if (n > 0.6) return 'rock';
      return n + 0.05 * Math.hypot(x, y) < 0.485 ? 'lava' : 'cave';
    });
    d.settle();
    connect(d, 'cave');
  },
};

export function generateTileBoard(grid: Grid, orientation: HexOrientation, options: GenerateOptions): TileBoard {
  const theme = THEME_BY_ID.get(options.theme);
  if (!theme) throw new Error(`Unknown board theme "${options.theme}".`);
  const seed = Math.max(1, Math.floor(options.seed));
  const rng = createRng(seed * 7919 + 13);
  for (let i = 0; i < 8; i++) rng();
  const base: TerrainId = { dungeon: 'wall', caverns: 'rock', inferno: 'cave' }[options.theme as string] as TerrainId ?? 'grass';
  const d = new Draft(grid, orientation, base, rng);
  THEME_FIELDS[options.theme](d, seed);
  d.settle();

  const all = d.topo.cells.map((_, h) => h);
  const density = options.landmarks ?? 0.5;
  const want = Math.min(Math.ceil(all.length / 4.5), Math.round(theme.landmarks.length * Math.min(1, density * 2) * Math.min(1, all.length / 70) + (density > 0.5 ? (density - 0.5) * 8 : 0)));
  const list = Array.from({ length: want }, (_, i) => theme.landmarks[i % theme.landmarks.length]);
  const dist = (a: number, b: number) => Math.hypot(grid.hexes[a].center.x - grid.hexes[b].center.x, grid.hexes[a].center.y - grid.hexes[b].center.y);
  const unit = d.topo.neighbours[0].map((n) => (n < 0 ? 0 : dist(0, n))).find(Boolean) ?? 1;
  const spaced = (h: number, k: number) => [...d.fixed.keys()].every((x) => dist(x, h) > unit * k);

  const roads = options.roads !== false;
  if (options.theme !== 'dungeon') prepare(d, list, unit, roads, options.theme === 'overworld' && roads && all.length >= 60 && list.includes('castle'));
  if (options.theme === 'caverns') {
    const branches = Math.round(all.length / 13);
    if (!burrow(d, 'tunnel', branches)) { connect(d, 'cave'); burrow(d, 'tunnel', branches); }
  }

  // 1. Roads first: they join the places that need one.
  const exits = (h: number) => (d.towns.has(h) ? TILE_BY_ID.get(d.towns.get(h)!)!.features.filter(Boolean).length : 1);
  if (roads) {
    const meadow = all.filter((h) => d.isAll(h, 'grass'));
    if (meadow.length > 8 && options.theme !== 'temple') {
      const coast = all.filter((h) => d.can(h, [0], 'river') || [1, 2, 3, 4, 5].some((e) => d.can(h, [e], 'river')));
      const mouths = coast.filter((h) => !d.isAll(h, 'grass'));
      for (let tries = 0; tries < 12; tries++) {
        const from = d.pick(meadow.filter((h) => d.interior(h)));
        if (from === undefined) break;
        if (route(d, from, (h) => mouths.includes(h) && dist(h, from) > unit * 2.5, 'river', () => 0.6 + rng() * 1.4, !mouths.length)) break;
      }
    }
    const spots = [...d.towns.keys()];
    if (spots.length < 2) {
      const h = d.pick(meadow.filter((m) => d.features[m].every((f) => !f) && spots.every((x) => dist(x, m) > unit * 3)));
      if (h !== undefined) spots.push(h);
    }
    // A landmark with one exit ends a road; the others can sit in the middle of one.
    spots.sort((a, b) => exits(b) - exits(a));
    for (let i = 1; i < spots.length; i++) {
      const near = spots.slice(0, i).sort((a, b) => dist(a, spots[i]) - dist(b, spots[i]));
      near.some((to) => route(d, spots[i], (h) => h === to, 'path', () => 0.7 + rng() * 0.9));
    }
    if (spots.length && options.theme !== 'islands') route(d, spots[0], () => false, 'path', () => 0.7 + rng() * 0.9, true);
    // a walled town always has a way out
    for (const h of d.towns.keys()) {
      const ring = d.topo.neighbours[h].filter((n) => n >= 0);
      if (ring.some((n) => d.features[n].includes('rampart')) && !d.features[h].includes('path')
        && !route(d, h, (g) => dist(g, h) > unit * 1.5, 'path', () => 0.7 + rng() * 0.9)) {
        ring.forEach((n) => d.features[n].forEach((f, e) => { if (f === 'rampart') d.link(n, e, null); }));
      }
    }
    for (const [h, id] of d.towns) {
      // finish the exits no road used with a short stub, or give the place up
      const fits = d.townFits(h, id, d.features[h]).filter(({ features }) => features.every((f, e) => {
        if (!f || d.features[h][e]) return true;
        const n = d.topo.neighbours[h][e];
        return n < 0 || (!d.towns.has(n) && d.can(n, [opposite(e)], f));
      }));
      const fit = d.pick(fits);
      if (!fit) { d.towns.delete(h); continue; }
      fit.features.forEach((f, e) => { if (f) d.link(h, e, f); });
      d.fixed.set(h, { tile: id, rot: fit.rot });
    }
  }

  // 2. Landmarks go on hexes that already have the right corners and exits.
  const done = [...d.fixed.values()].map((f) => f.tile);
  for (const id of list) {
    if (done.includes(id)) { done.splice(done.indexOf(id), 1); continue; }
    const strict = [2.1, 1.1];
    for (const k of strict) {
      const options_ = all.filter((h) => !d.fixed.has(h) && spaced(h, k)).flatMap((h) =>
        tilesFor(d.six(h), d.features[h]).filter((f) => f.tile === id).map((f) => ({ h, f, score: (d.interior(h) ? 1 : 0) + rng() * 0.8 }))
      );
      if (!options_.length) continue;
      const best = options_.sort((a, b) => b.score - a.score)[Math.floor(rng() * Math.min(4, options_.length))];
      d.fixed.set(best.h, best.f);
      break;
    }
  }
  return { theme: theme.id, seed, tiles: finish(d) };
}

function finish(d: Draft): Record<string, TilePlacement> {
  const tiles: Record<string, TilePlacement> = {};
  d.topo.cells.forEach((cell, h) => {
    const fit = d.fixed.get(h) ?? pickTile(d.six(h), d.features[h], d.rng);
    if (!fit) throw new Error(`No tile fits hex ${cell.id}.`);
    tiles[cell.id] = { tile: fit.tile, rot: fit.rot };
  });
  return tiles;
}

/** Scenery objects that suit the theme, on walkable hexes without a landmark. */
export function suggestObjects(board: TileBoard, count = 4): { object: string; hexId: string; angle: number }[] {
  const theme = THEME_BY_ID.get(board.theme);
  if (!theme?.objects.length) return [];
  const rng = createRng(board.seed * 31 + 5);
  const free = Object.entries(board.tiles).filter(([, p]) => {
    const def = TILE_BY_ID.get(p.tile)!;
    return def.walkable && !def.scene && new Set(def.corners).size === 1;
  });
  return Array.from({ length: Math.min(count, free.length) }, (_, i) => ({
    object: theme.objects[i % theme.objects.length],
    hexId: free.splice(Math.floor(rng() * free.length), 1)[0][0],
    angle: Math.floor(rng() * 360),
  }));
}

// --- Drawing boards by hand (people and agents) ---------------------------------------------

const LETTER = new Map(TERRAIN_IDS.map((t) => [TERRAINS[t].letter, t]));

/** Terrain for each hex -> corners. Lonely hexes count more, so a one-hex pond survives. */
function cornersFromHexes(topo: Topology, terrain: (TerrainId | null)[], fallback: TerrainId): TerrainId[] {
  const weight = terrain.map((t, h) => (t ? 1 + (topo.neighbours[h].filter((n) => n >= 0 && terrain[n] !== t).length / 6) * 1.6 : 0));
  return Array.from({ length: topo.cornerCount }, (_, c) => {
    const score = new Map<TerrainId, number>();
    for (const h of topo.cornerHexes[c]) if (terrain[h]) score.set(terrain[h]!, (score.get(terrain[h]!) ?? 0) + weight[h] + h * 1e-6);
    return [...score.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
  });
}

export interface SketchInput {
  /** One string per row, one terrain letter per hex; "." leaves the hex out of the board. */
  rows: string[];
  /** Lists of touching hexes joined by a path or a river. */
  paths?: string[][];
  rivers?: string[][];
  /** City walls, on grass; a gate appears where a path crosses. */
  ramparts?: string[][];
  /** Corridors through cave rock (r) and through dungeon wall (k). They open into the caves and rooms they reach. */
  tunnels?: string[][];
  halls?: string[][];
  /** Landmarks to try to place: hex id -> tile id. */
  landmarks?: Record<string, string>;
  seed?: number;
}

export function parseSketch(rows: string[]): { cols: number; terrain: (TerrainId | null)[][] } {
  const clean = rows.map((r) => r.replace(/\s+/g, '').toLowerCase()).filter(Boolean);
  if (!clean.length) throw new Error('The sketch is empty.');
  const terrain = clean.map((row, r) =>
    [...row].map((ch, q) => {
      if (ch === '.') return null;
      const t = LETTER.get(ch);
      if (!t) throw new Error(`Unknown letter "${ch}" at row ${r}, column ${q}. Letters: ${TERRAIN_IDS.map((x) => `${TERRAINS[x].letter}=${x}`).join(', ')}, "." = no hex.`);
      return t;
    })
  );
  return { cols: Math.max(...clean.map((r) => r.length)), terrain };
}

/** Build tiles for a sketch. Returns notes about anything that could not be placed as asked. */
export function boardFromSketch(grid: Grid, orientation: HexOrientation, sketch: SketchInput): { board: TileBoard; notes: string[] } {
  const seed = sketch.seed ?? 1;
  const d = new Draft(grid, orientation, 'grass', createRng(seed * 104729 + 7));
  const { terrain } = parseSketch(sketch.rows);
  const perHex = grid.hexes.map((h) => terrain[h.r]?.[h.q] ?? null);
  d.corners = cornersFromHexes(d.topo, perHex, 'grass');
  // Scenery, paths and rivers need their whole hex on one terrain: the ground around them gives way.
  const claim = (hexId: string, t: TerrainId) => {
    const h = d.topo.index.get(hexId);
    if (h !== undefined && d.topo.corners[h].every((c) => !d.locked.has(c) || d.corners[c] === t)) d.carve(h, t);
  };
  for (const [hexId, id] of Object.entries(sketch.landmarks ?? {})) {
    const kinds = [...new Set(TILE_BY_ID.get(id)?.corners ?? [])];
    if (kinds.length === 1) claim(hexId, kinds[0]);
  }
  const lines: [string[][], EdgeFeature][] = [
    [sketch.rivers ?? [], 'river'], [sketch.ramparts ?? [], 'rampart'], [sketch.paths ?? [], 'path'], [sketch.tunnels ?? [], 'tunnel'], [sketch.halls ?? [], 'hall'],
  ];
  for (const [list, f] of lines) {
    const { ground } = EDGE_FEATURES[f];
    for (const hexId of list.flat()) if (perHex[d.topo.index.get(hexId) ?? -1] === ground) claim(hexId, ground);
  }
  d.settle();
  const notes: string[] = [];
  for (const [list, f] of lines) {
    for (const line of list) {
      for (let i = 1; i < line.length; i++) {
        const a = d.topo.index.get(line[i - 1]), b = d.topo.index.get(line[i]);
        const e = a === undefined || b === undefined ? -1 : d.topo.neighbours[a].indexOf(b);
        if (e < 0) { notes.push(`${f}: ${line[i - 1]} and ${line[i]} do not touch.`); continue; }
        d.link(a!, e, f);
      }
    }
  }
  // Drop crossings that no tile offers instead of failing the whole board.
  for (let pass = 0; pass < 6; pass++) {
    let bad = false;
    d.topo.cells.forEach((cell, h) => {
      if (tilesFor(d.six(h), d.features[h]).length) return;
      bad = true;
      const e = d.features[h].findIndex((f) => f);
      if (e < 0) return;
      notes.push(`No tile carries ${d.features[h].filter(Boolean).join(' + ')} through ${cell.id} on this terrain; edge ${e} was closed. Paths, rivers and city walls need plain grass; tunnels need rock and halls need wall, or a mouth into a room.`);
      const n = d.topo.neighbours[h][e];
      d.features[h][e] = null;
      if (n >= 0) d.features[n][opposite(e)] = null;
    });
    if (!bad) break;
    pass = Math.min(pass, 4);
    if (d.topo.cells.every((_, h) => tilesFor(d.six(h), d.features[h]).length)) break;
  }
  for (const [hexId, id] of Object.entries(sketch.landmarks ?? {})) {
    const h = d.topo.index.get(hexId);
    const fit = h === undefined ? undefined : tilesFor(d.six(h), d.features[h]).find((f) => f.tile === id);
    if (fit) d.fixed.set(h!, fit);
    else notes.push(`Landmark "${id}" does not fit on ${hexId}: it needs ${TILE_BY_ID.get(id)?.sockets.join(' | ') ?? 'a known tile id'}.`);
  }
  return { board: { theme: 'custom', seed, tiles: finish(d) }, notes };
}

/** Repaint some hexes with a terrain and rebuild whatever tiles around them have to change. */
export function paintTerrain(topo: Topology, tiles: Record<string, TilePlacement>, hexIds: string[], terrain: TerrainId, seed: number) {
  const target = hexIds.map((id) => topo.index.get(id)).filter((h): h is number => h !== undefined);
  const { corners: read, features } = readBoard(topo, tiles);
  const before = read.map((c) => c ?? 'grass');
  const locked = new Set(target.flatMap((h) => topo.corners[h]));
  const next = settleCorners(topo, before.map((c, i) => (locked.has(i) ? terrain : c)), locked);
  return rebuild(topo, tiles, next, features, new Set(topo.cells.map((_, h) => h).filter((h) => target.includes(h) || topo.corners[h].some((c) => next[c] !== read[c]))), seed);
}

/** Complete a list of hexes so that each one touches the next. */
function walk(topo: Topology, hexIds: string[]): number[] {
  const out: number[] = [];
  for (const id of hexIds) {
    const to = topo.index.get(id);
    if (to === undefined) throw new Error(`Hex "${id}" is not on this board.`);
    const from = out[out.length - 1];
    if (from === undefined) { out.push(to); continue; }
    const prev = new Map([[from, -1]]);
    const queue = [from];
    for (let i = 0; i < queue.length && !prev.has(to); i++) for (const n of topo.neighbours[queue[i]]) if (n >= 0 && !prev.has(n)) { prev.set(n, queue[i]); queue.push(n); }
    if (!prev.has(to)) throw new Error(`There is no way over the board from ${topo.cells[from].id} to ${id}.`);
    const leg: number[] = [];
    for (let h = to; h !== from; h = prev.get(h)!) leg.unshift(h);
    out.push(...leg);
  }
  return out;
}

/**
 * Draw a path, river, city wall, tunnel or hall through a list of hexes, or erase what joins them (null).
 * The ground becomes what the line needs, except in the caves and rooms a corridor reaches: there it opens a mouth.
 */
export function drawLine(topo: Topology, tiles: Record<string, TilePlacement>, hexIds: string[], feature: EdgeFeature | null, seed: number) {
  const way = walk(topo, hexIds);
  if (way.length < 2) throw new Error('A line needs at least two hexes.');
  const { corners: read, features } = readBoard(topo, tiles);
  let corners: TerrainId[] = read.map((c) => c ?? 'grass');
  const feats = features.map((x) => x.map((f) => f ?? null));
  if (feature) {
    const { ground } = EDGE_FEATURES[feature];
    const corridor = feature === 'tunnel' || feature === 'hall';
    const floor = TERRAINS[ground].parent!;
    const solid = way.filter((h) => !corridor || topo.corners[h].filter((c) => corners[c] === floor).length < 2);
    const locked = new Set(solid.flatMap((h) => topo.corners[h]));
    corners = settleCorners(topo, corners.map((c, i) => (locked.has(i) ? ground : c)), locked);
  }
  for (let i = 1; i < way.length; i++) {
    const e = topo.neighbours[way[i - 1]].indexOf(way[i]);
    const [a, b] = [corners[topo.corners[way[i - 1]][e]], corners[topo.corners[way[i - 1]][(e + 1) % 6]]];
    if (feature && (a !== EDGE_FEATURES[feature].ground || b !== a)) continue;      // both hexes are already open floor
    feats[way[i - 1]][e] = feature;
    feats[way[i]][opposite(e)] = feature;
  }
  const which = new Set(topo.cells.map((_, h) => h).filter((h) => way.includes(h) || topo.corners[h].some((c) => corners[c] !== read[c])));
  return rebuild(topo, tiles, corners, feats, which, seed);
}

/** Give every empty hex (or the ones listed) a tile that fits around it. */
export function fillGaps(topo: Topology, tiles: Record<string, TilePlacement>, hexIds: string[] | null, seed: number) {
  const holes = new Set(topo.cells.map((c, h) => ({ c, h })).filter(({ c }) => (hexIds ? hexIds.includes(c.id) : !tiles[c.id])).map(({ h }) => h));
  const { corners, features } = readBoard(topo, tiles, holes);
  // Unknown corners copy the nearest known one, then give way until everything blends.
  const known = new Set(corners.flatMap((c, i) => (c ? [i] : [])));
  const full = [...corners];
  for (let pass = 0; pass < topo.cornerCount && full.includes(null); pass++) {
    const snap = [...full];
    topo.corners.forEach((cs) => cs.forEach((c, i) => { snap[c] ??= full[cs[(i + 1) % 6]] ?? full[cs[(i + 5) % 6]]; }));
    if (snap.every((x, i) => x === full[i])) break;
    snap.forEach((x, i) => { full[i] = x; });
  }
  const settled = settleCorners(topo, full.map((c) => c ?? 'grass'), known);
  return rebuild(topo, tiles, settled, features, holes, seed);
}

function rebuild(
  topo: Topology, tiles: Record<string, TilePlacement>, corners: TerrainId[], features: (EdgeFeature | null | undefined)[][], which: Set<number>, seed: number
): { tiles: Record<string, TilePlacement>; changed: string[] } {
  const rng = createRng(seed * 193 + 11);
  const out = { ...tiles };
  const changed: string[] = [];
  const feats = features.map((fs) => fs.map((f) => f ?? null));
  const todo = [...which];
  const seen = new Map<number, number>();
  while (todo.length) {
    const h = todo.shift()!;
    const six = cornerHex(corners, topo, h);
    if (!tilesFor(six, feats[h]).length) {
      // The ground no longer carries this path or river: end it here and let the neighbours adapt.
      const tries = (seen.get(h) ?? 0) + 1;
      seen.set(h, tries);
      const e = feats[h].findIndex((f, i) => f && (tries > 3 || topo.neighbours[h][i] < 0 || which.has(topo.neighbours[h][i]))) ;
      const cut = e >= 0 ? e : feats[h].findIndex(Boolean);
      if (cut < 0) throw new Error(`No tile fits hex ${topo.cells[h].id}.`);
      feats[h][cut] = null;
      const n = topo.neighbours[h][cut];
      if (n >= 0) { feats[n][opposite(cut)] = null; if (!todo.includes(n)) todo.push(n); }
      todo.unshift(h);
      continue;
    }
    const cell = topo.cells[h].id;
    const now = tiles[cell];
    const def = now && TILE_BY_ID.get(now.tile);
    const same = def && rotated(def.corners, now.rot).every((t, i) => t === six[i]) && rotated(def.features, now.rot).every((f, i) => f === feats[h][i]);
    if (same) { out[cell] = now; continue; }
    const fit = pickTile(six, feats[h], rng)!;
    out[cell] = { ...now, tile: fit.tile, rot: fit.rot };
    changed.push(cell);
  }
  return { tiles: out, changed: [...new Set(changed)] };
}

export { terrainDistance };
export type { BoardShape };
