/**
 * Tile catalogue: the single source of truth for every board piece. DOM-free.
 *
 * HOW PIECES FIT (read this before placing tiles by hand):
 *
 * - A tile is a hexagon with 6 corners. Every corner carries one TERRAIN. Corners go clockwise and
 *   corner 0 is the lower-right one on pointy-top boards (same order as `getHexVertices`).
 * - Edge i joins corner i and corner i+1, and faces neighbour i (`NEIGHBOR_DIRECTIONS_*`).
 * - An edge has a SOCKET: `terrainA>terrainB`, read clockwise, plus an optional crossing feature
 *   (`+path`, `+river`), e.g. `grass>sand`, `grass>grass+path`.
 * - Two touching edges fit when one socket is the other one read backwards:
 *   `grass>sand` fits `sand>grass`; `grass>grass+path` only fits itself.
 * - Rotating a tile k steps moves corner i to corner i+k (clockwise, 60 degrees per step).
 *
 * Every pair of terrains joined in TERRAINS (child -> parent) has all 12 mixed patterns, so any
 * corner layout that mixes at most one such pair per hex can always be built.
 */

export type TerrainId =
  | 'grass' | 'forest' | 'sand' | 'water' | 'temple' | 'abyss' | 'swamp'
  | 'snow' | 'ice' | 'cave' | 'rock' | 'lava' | 'dungeon' | 'wall';

export type EdgeFeature = 'path' | 'river';
export type FluidId = 'none' | 'water' | 'lava' | 'swamp' | 'mist' | 'ice';
export type TileFamily =
  | 'vegetation' | 'islands' | 'temples' | 'caverns' | 'dungeon' | 'swamp' | 'frost' | 'roads' | 'landmarks';

export interface TerrainDef {
  id: TerrainId;
  label: string;
  /** Terrain it blends into. `grass` is the root: any two terrains connect by walking up this tree. */
  parent: TerrainId | null;
  family: TileFamily;
  walkable: boolean;
  /** Movement points to enter (0 = cannot enter). */
  moveCost: number;
  blocksSight: boolean;
  fluid: FluidId;
  /** One letter for text sketches (see `boardFromSketch`). */
  letter: string;
  color: string;
}

const T = (
  id: TerrainId, label: string, parent: TerrainId | null, family: TileFamily, letter: string,
  moveCost: number, blocksSight: boolean, fluid: FluidId, color: string
): TerrainDef => ({ id, label, parent, family, letter, moveCost, walkable: moveCost > 0, blocksSight, fluid, color });

export const TERRAINS: Record<TerrainId, TerrainDef> = {
  grass: T('grass', 'Grass', null, 'vegetation', 'g', 1, false, 'none', '#6f9a3e'),
  forest: T('forest', 'Forest', 'grass', 'vegetation', 'f', 2, true, 'none', '#2f5d2c'),
  sand: T('sand', 'Sand', 'grass', 'islands', 's', 1, false, 'none', '#dcc184'),
  water: T('water', 'Sea', 'sand', 'islands', 'w', 0, false, 'water', '#1f7fa6'),
  temple: T('temple', 'Temple floor', 'grass', 'temples', 't', 1, false, 'none', '#b9a986'),
  abyss: T('abyss', 'Abyss', 'temple', 'temples', 'a', 0, false, 'mist', '#1c1a2b'),
  swamp: T('swamp', 'Swamp', 'grass', 'swamp', 'm', 3, false, 'swamp', '#4d5a35'),
  snow: T('snow', 'Snow', 'grass', 'frost', 'n', 2, false, 'none', '#e6eef5'),
  ice: T('ice', 'Ice', 'snow', 'frost', 'i', 2, false, 'ice', '#9fd0e6'),
  cave: T('cave', 'Cave floor', 'grass', 'caverns', 'c', 1, false, 'none', '#6d6058'),
  rock: T('rock', 'Cave rock', 'cave', 'caverns', 'r', 0, true, 'none', '#3a3431'),
  lava: T('lava', 'Lava', 'cave', 'caverns', 'l', 0, false, 'lava', '#ff6a1c'),
  dungeon: T('dungeon', 'Dungeon floor', 'cave', 'dungeon', 'd', 1, false, 'none', '#7b7a80'),
  wall: T('wall', 'Dungeon wall', 'dungeon', 'dungeon', 'k', 0, true, 'none', '#34343c'),
};
export const TERRAIN_IDS = Object.keys(TERRAINS) as TerrainId[];

export const terrainDepth = (id: TerrainId): number => {
  let depth = 0;
  for (let p = TERRAINS[id].parent; p; p = TERRAINS[p].parent) depth++;
  return depth;
};
/** Can these two terrains share a tile? */
export const terrainsBlend = (a: TerrainId, b: TerrainId): boolean =>
  a === b || TERRAINS[a].parent === b || TERRAINS[b].parent === a;

/** Mixed patterns: which corners (0-5, before rotation) carry the child terrain of the pair. */
export const CORNER_PATTERNS = {
  tip: { corners: [0], hint: 'one corner' },
  side: { corners: [0, 1], hint: 'two neighbouring corners (one whole edge)' },
  split: { corners: [0, 2], hint: 'two corners with one between them' },
  poles: { corners: [0, 3], hint: 'two opposite corners' },
  half: { corners: [0, 1, 2], hint: 'three neighbouring corners (half the tile)' },
  hookl: { corners: [0, 1, 3], hint: 'two neighbouring corners plus one further clockwise' },
  hookr: { corners: [0, 2, 3], hint: 'one corner, a gap, then two neighbouring corners' },
  star: { corners: [0, 2, 4], hint: 'every other corner' },
  wide: { corners: [0, 1, 2, 3], hint: 'four neighbouring corners' },
  fork: { corners: [0, 1, 2, 4], hint: 'three neighbouring corners plus the opposite one' },
  pass: { corners: [0, 1, 3, 4], hint: 'two opposite edges: the parent terrain keeps two opposite corners' },
  cove: { corners: [0, 1, 2, 3, 4], hint: 'all corners but one' },
} as const;
export type CornerPattern = keyof typeof CORNER_PATTERNS;

export interface TileDef {
  id: string;
  label: string;
  family: TileFamily;
  /** Terrain of corners 0-5 with rotation 0. */
  corners: TerrainId[];
  /** Crossing feature of edges 0-5 with rotation 0. */
  features: (EdgeFeature | null)[];
  /** Socket of edges 0-5 with rotation 0 (derived from corners + features). */
  sockets: string[];
  /** Name of the mixed pattern, when the tile mixes two terrains. */
  pattern: CornerPattern | null;
  /** Special scenery built on the tile, e.g. `village`. */
  scene: string | null;
  walkable: boolean;
  moveCost: number;
  blocksSight: boolean;
  fluid: FluidId;
  /** What moves when the board is alive. */
  living: ('wind' | 'waves' | 'glow' | 'mist')[];
  tags: string[];
  description: string;
  /** Relative frequency when the generator picks between tiles with the same sockets. */
  weight: number;
}

export const socketOf = (a: TerrainId, b: TerrainId, feature: EdgeFeature | null): string =>
  `${a}>${b}${feature ? `+${feature}` : ''}`;

export const reverseSocket = (socket: string): string => {
  const [terrain, feature] = socket.split('+');
  const [a, b] = terrain.split('>');
  return `${b}>${a}${feature ? `+${feature}` : ''}`;
};
export const socketsFit = (a: string, b: string): boolean => a === reverseSocket(b);

type Six<X> = [X, X, X, X, X, X];
const six = <X,>(v: X): Six<X> => [v, v, v, v, v, v];
const NO_FEATURES = six<EdgeFeature | null>(null);
const edgesWith = (feature: EdgeFeature, edges: number[], base: (EdgeFeature | null)[] = NO_FEATURES) =>
  base.map((f, i) => (edges.includes(i) ? feature : f));

const LIVING_BY_TERRAIN: Partial<Record<TerrainId, TileDef['living']>> = {
  grass: ['wind'], forest: ['wind'], water: ['waves'], lava: ['glow', 'waves'], swamp: ['waves', 'wind'], abyss: ['mist'], ice: ['glow'],
};
const FLUID_ORDER: FluidId[] = ['lava', 'water', 'swamp', 'mist', 'ice', 'none'];

const make = (
  id: string, label: string, family: TileFamily, corners: TerrainId[],
  opts: Partial<Omit<TileDef, 'id' | 'label' | 'family' | 'corners' | 'sockets'>> = {}
): TileDef => {
  const features = opts.features ?? NO_FEATURES;
  const kinds = [...new Set(corners)];
  const floor = kinds.filter((k) => TERRAINS[k].walkable);
  // A tile can be entered when at least 3 of its corners are walkable ground.
  const walkable = opts.walkable ?? corners.filter((c) => TERRAINS[c].walkable).length >= 3;
  const moveCost = !walkable ? 0 : opts.moveCost ?? (features.includes('path') ? 1 : Math.max(...floor.map((k) => TERRAINS[k].moveCost)));
  const fluid = opts.fluid ?? FLUID_ORDER.find((f) => kinds.some((k) => TERRAINS[k].fluid === f) || (f === 'water' && features.includes('river')))!;
  return {
    id, label, family, corners, features,
    sockets: corners.map((c, i) => socketOf(c, corners[(i + 1) % 6], features[i])),
    pattern: opts.pattern ?? null,
    scene: opts.scene ?? null,
    walkable, moveCost,
    blocksSight: opts.blocksSight ?? corners.filter((c) => TERRAINS[c].blocksSight).length >= 4,
    fluid,
    living: opts.living ?? [...new Set([...kinds.flatMap((k) => LIVING_BY_TERRAIN[k] ?? []), ...(features.includes('river') ? ['waves' as const] : [])])],
    tags: [...new Set([...kinds, ...(opts.tags ?? [])])],
    description: opts.description ?? '',
    weight: opts.weight ?? 1,
  };
};

const PURE_VARIANTS: Record<TerrainId, number> = {
  grass: 4, forest: 3, sand: 3, water: 2, temple: 3, abyss: 1, swamp: 2, snow: 3, ice: 2, cave: 3, rock: 2, lava: 2, dungeon: 3, wall: 1,
};

/** Variants that catch the eye appear less often. */
const RARE: Record<string, number> = { 'water-2': 0.12, 'sand-2': 0.3, 'sand-3': 0.5, 'snow-2': 0.35, 'grass-4': 0.5 };

const pureTiles = TERRAIN_IDS.flatMap((id) =>
  Array.from({ length: PURE_VARIANTS[id] }, (_, v) =>
    make(v ? `${id}-${v + 1}` : id, TERRAINS[id].label, TERRAINS[id].family, six(id), {
      weight: v ? RARE[`${id}-${v + 1}`] ?? 0.8 : 1,
      description: `Plain ${TERRAINS[id].label.toLowerCase()} on every side.`,
    })
  )
);

const mixedTiles = TERRAIN_IDS.filter((id) => TERRAINS[id].parent).flatMap((child) => {
  const parent = TERRAINS[child].parent!;
  return (Object.keys(CORNER_PATTERNS) as CornerPattern[]).map((pattern) => {
    const set = CORNER_PATTERNS[pattern].corners as readonly number[];
    return make(
      `${parent}-${child}-${pattern}`, `${TERRAINS[parent].label} / ${TERRAINS[child].label}`, TERRAINS[child].family,
      [0, 1, 2, 3, 4, 5].map((i) => (set.includes(i) ? child : parent)),
      { pattern, tags: ['blend', pattern], description: `${TERRAINS[child].label} on ${CORNER_PATTERNS[pattern].hint}, ${TERRAINS[parent].label.toLowerCase()} elsewhere.` }
    );
  });
});

const road = (id: string, label: string, edges: number[], description: string) =>
  make(id, label, 'roads', six('grass'), { features: edgesWith('path', edges), tags: ['path'], description });
const river = (id: string, label: string, edges: number[], description: string) =>
  make(id, label, 'roads', six('grass'), { features: edgesWith('river', edges), tags: ['river'], description, moveCost: 3 });

const roadTiles = [
  road('path-end', 'Path end', [0], 'The path stops at a small clearing.'),
  road('path-straight', 'Path, straight', [0, 3], 'Joins two opposite edges.'),
  road('path-curve', 'Path, wide curve', [0, 2], 'Joins two edges with one between them.'),
  road('path-bend', 'Path, tight bend', [0, 1], 'Joins two neighbouring edges.'),
  road('path-fork', 'Path, fork', [0, 2, 4], 'Three exits, evenly spread.'),
  road('path-tee-left', 'Path, junction (left)', [0, 1, 3], 'A straight path with an exit next to edge 0.'),
  road('path-tee-right', 'Path, junction (right)', [0, 2, 3], 'A straight path with an exit next to edge 3.'),
  road('path-trident', 'Path, trident', [0, 1, 2], 'Three neighbouring exits.'),
  road('path-cross', 'Path, crossroads', [0, 1, 3, 4], 'Two paths that cross.'),
  road('path-hub', 'Path, six ways', [0, 1, 2, 3, 4, 5], 'A plaza with an exit on every edge.'),
  river('river-spring', 'River spring', [0], 'The river is born between rocks.'),
  river('river-straight', 'River, straight', [0, 3], 'Joins two opposite edges.'),
  river('river-curve', 'River, wide curve', [0, 2], 'Joins two edges with one between them.'),
  river('river-bend', 'River, tight bend', [0, 1], 'Joins two neighbouring edges.'),
  river('river-fork', 'River, fork', [0, 2, 4], 'Two streams join into one.'),
  make('river-bridge', 'Bridge over the river', 'roads', six('grass'), {
    features: edgesWith('path', [1, 4], edgesWith('river', [0, 3])), moveCost: 1, scene: 'bridge', tags: ['path', 'river', 'bridge'],
    description: 'A plank bridge carries the path (edges 1 and 4) over the river (edges 0 and 3).',
  }),
  make('river-mouth', 'River mouth', 'roads', ['sand', 'sand', 'grass', 'grass', 'grass', 'grass'], {
    features: edgesWith('river', [3]), scene: 'mouth', tags: ['river'],
    description: 'The river (edge 3) sinks into a lagoon behind the beach (edge 0).',
  }),
];

const landmark = (
  id: string, label: string, terrain: TerrainId, description: string,
  tags: string[], opts: Partial<TileDef> = {}
) => make(id, label, 'landmarks', opts.corners ?? six(terrain), { scene: id, tags: ['landmark', ...tags], description, weight: 0, ...opts });

const corridor: TerrainId[] = ['dungeon', 'dungeon', 'wall', 'dungeon', 'dungeon', 'wall'];
const pathTo = (edges: number[]) => ({ features: edgesWith('path', edges) });

const landmarkTiles = [
  landmark('village', 'Village', 'grass', 'Cottages with lit windows around a crossing of paths (edges 0 and 3).', ['settlement'], pathTo([0, 3])),
  landmark('castle', 'Castle', 'grass', 'A keep with four towers and banners. Its gate opens to edge 0.', ['settlement', 'fort'], { ...pathTo([0]), blocksSight: true }),
  landmark('farm', 'Farm', 'grass', 'Ploughed fields, a barn and hay bales.', ['settlement']),
  landmark('windmill', 'Windmill', 'grass', 'A windmill in a wheat field; the path ends at its door (edge 0).', ['settlement'], pathTo([0])),
  landmark('camp', 'Adventurers camp', 'grass', 'Tents around a lit campfire.', ['rest', 'fire']),
  landmark('standing-stones', 'Standing stones', 'grass', 'A stone circle with a glowing rune.', ['magic']),
  landmark('graveyard', 'Graveyard', 'grass', 'Crooked gravestones, a crypt and dead trees.', ['undead']),
  landmark('watchtower', 'Watchtower', 'grass', 'A stone tower with a signal fire on top.', ['fort', 'fire']),
  landmark('hill', 'Rocky hill', 'grass', 'A steep hill with exposed rock. High ground.', ['height'], { moveCost: 2, blocksSight: true }),
  landmark('meadow', 'Flower meadow', 'grass', 'A clearing full of flowers.', ['flowers']),
  landmark('great-tree', 'Great tree', 'forest', 'One enormous ancient tree.', ['magic', 'nature']),
  landmark('glade', 'Hidden glade', 'forest', 'A clearing with a pond and a ring of mushrooms.', ['magic', 'rest']),
  landmark('cabin', "Hunter's cabin", 'forest', 'A log cabin with a wood pile.', ['settlement', 'rest']),
  landmark('palms', 'Palm grove', 'sand', 'Palm trees over a small oasis.', ['nature']),
  landmark('treasure', 'Buried treasure', 'sand', 'A half buried chest full of gold.', ['loot']),
  landmark('shipwreck', 'Shipwreck', 'sand', 'The broken hull of a galleon.', ['loot', 'pirates']),
  landmark('reef', 'Reef', 'water', 'Sharp rocks breaking the waves.', ['danger']),
  landmark('galleon', 'Galleon', 'water', 'A ship under full sail.', ['pirates', 'ship']),
  landmark('kraken', 'Kraken', 'water', 'Tentacles coming out of the sea.', ['danger', 'boss']),
  landmark('altar', 'Altar', 'temple', 'A stepped altar with a glowing gem.', ['magic', 'boss']),
  landmark('columns', 'Hall of columns', 'temple', 'A ring of columns, some of them fallen.', ['cover']),
  landmark('idol', 'Stone idol', 'temple', 'A colossal head with burning eyes.', ['magic']),
  landmark('braziers', 'Ritual circle', 'temple', 'A rune circle lit by six braziers.', ['magic', 'fire']),
  landmark('ziggurat', 'Ziggurat', 'temple', 'A stepped pyramid with a shrine on top.', ['height', 'boss'], { moveCost: 2, blocksSight: true }),
  landmark('crystals', 'Crystal cluster', 'cave', 'Large glowing crystals.', ['magic', 'light']),
  landmark('mushrooms', 'Glowing mushrooms', 'cave', 'Giant luminous mushrooms.', ['light', 'nature']),
  landmark('stalagmites', 'Stalagmites', 'cave', 'A forest of stone spikes.', ['cover'], { moveCost: 2 }),
  landmark('cave-pool', 'Underground pool', 'cave', 'A still pool of blue light.', ['rest'], { fluid: 'water', living: ['waves', 'glow'] }),
  landmark('dragon-bones', 'Dragon bones', 'cave', 'The skeleton of a huge beast.', ['loot', 'boss']),
  landmark('volcano', 'Volcanic vent', 'lava', 'A cone of rock with a burning crater.', ['danger', 'fire'], { walkable: false }),
  landmark('dungeon-door', 'Dungeon door', 'dungeon', 'An iron-bound door closing a corridor between edges 0 and 3.', ['door'], { corners: corridor, blocksSight: true }),
  landmark('dungeon-chest', 'Treasure room', 'dungeon', 'A chest, coins and torches.', ['loot', 'light']),
  landmark('dungeon-library', 'Library', 'dungeon', 'Bookshelves and a reading table.', ['lore']),
  landmark('dungeon-spikes', 'Spike trap', 'dungeon', 'A pit full of spikes.', ['trap', 'danger'], { moveCost: 2 }),
  landmark('dungeon-portal', 'Portal', 'dungeon', 'A stone ring holding a swirling portal.', ['magic', 'travel']),
  landmark('dungeon-pillars', 'Pillared room', 'dungeon', 'Four square pillars with torches.', ['cover', 'light']),
  landmark('witch-hut', "Witch's hut", 'swamp', 'A crooked hut on stilts with a green cauldron.', ['magic', 'settlement']),
  landmark('dead-trees', 'Dead trees', 'swamp', 'Bare trunks among reeds.', ['cover']),
  landmark('frozen-pines', 'Snowy pines', 'snow', 'Pine trees loaded with snow.', ['nature', 'cover'], { blocksSight: true }),
  landmark('ice-spires', 'Ice spires', 'ice', 'Blue ice spikes.', ['magic', 'cover'], { moveCost: 3 }),
  landmark('mountain', 'Snowy peak', 'snow', 'A mountain that cannot be crossed.', ['height'], { walkable: false, blocksSight: true }),
];

export const TILES: TileDef[] = [...pureTiles, ...mixedTiles, ...roadTiles, ...landmarkTiles];
export const TILE_BY_ID: ReadonlyMap<string, TileDef> = new Map(TILES.map((t) => [t.id, t]));

export const TILE_FAMILIES: { id: TileFamily; label: string }[] = [
  { id: 'vegetation', label: 'Vegetation' }, { id: 'islands', label: 'Islands' }, { id: 'temples', label: 'Temples' },
  { id: 'caverns', label: 'Caverns' }, { id: 'dungeon', label: 'Dungeon' }, { id: 'swamp', label: 'Swamp' },
  { id: 'frost', label: 'Frost' }, { id: 'roads', label: 'Paths and rivers' }, { id: 'landmarks', label: 'Landmarks' },
];

/** Free-standing objects that can be put on any hex and appear or vanish on demand. */
export interface BoardObjectDef { id: string; label: string; tags: string[]; /** Default size, in hex radii. */ scale: number; glow: boolean }
const O = (id: string, label: string, scale: number, glow: boolean, ...tags: string[]): BoardObjectDef => ({ id, label, scale, glow, tags });
export const BOARD_OBJECTS: BoardObjectDef[] = [
  O('chest', 'Chest', 0.62, false, 'loot'), O('gold', 'Pile of gold', 0.62, true, 'loot'), O('barrels', 'Barrels and crates', 0.66, false, 'cover'),
  O('campfire', 'Campfire', 0.6, true, 'fire', 'light'), O('brazier', 'Brazier', 0.5, true, 'fire', 'light'), O('tent', 'Tent', 0.72, false, 'rest'),
  O('oak', 'Oak', 0.85, false, 'nature'), O('pine', 'Pine', 0.75, false, 'nature'), O('palm', 'Palm tree', 0.85, false, 'nature'),
  O('boulder', 'Boulder', 0.66, false, 'cover'), O('crystal', 'Crystal', 0.6, true, 'magic', 'light'), O('obelisk', 'Obelisk', 0.55, true, 'magic'),
  O('statue', 'Statue', 0.6, false, 'temple'), O('portal', 'Portal', 0.85, true, 'magic', 'travel'), O('well', 'Well', 0.6, false, 'settlement'),
  O('cauldron', 'Cauldron', 0.55, true, 'magic'), O('skulls', 'Skull pile', 0.55, false, 'undead'), O('throne', 'Throne', 0.6, false, 'boss'),
  O('signpost', 'Signpost', 0.55, false, 'travel'), O('dragon-egg', 'Dragon egg', 0.55, true, 'boss'), O('banner', 'War banner', 0.6, false, 'fort'),
  O('rowboat', 'Rowing boat', 0.75, false, 'pirates', 'ship'),
];
export const OBJECT_BY_ID: ReadonlyMap<string, BoardObjectDef> = new Map(BOARD_OBJECTS.map((o) => [o.id, o]));

/** Tile assets live in public/tiles: `<id>.jpg` (colour) and `<id>.data.jpg` (normals, height and living masks). */
export const tileAssetPaths = (id: string) => ({ color: `/tiles/${id}.jpg`, data: `/tiles/${id}.data.jpg` });
export const objectAssetPaths = (id: string) => ({ color: `/tiles/objects/${id}.jpg`, data: `/tiles/objects/${id}.data.jpg` });
