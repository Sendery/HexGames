import type {
  Annotation, BoardEffectKind, BoardLight, BoardObject, BoardOverlay, BoardStage, BoardWeather, BoardZone, BoardZoneKind, EntranceOrder, EntranceStyle, MapData, OverlayBlend,
  TilePlacement, TurnActivation,
} from '../../types';
import { isAnnotationActiveOnTurn, isSafeMediaUrl } from '../hexCore';
import { OBJECT_BY_ID, TILE_BY_ID } from './catalog';

/** Everything about the living board that is not a tile. DOM-free: UI, MCP and the player filter share it. */

interface Option<T extends string> { id: T; label: string; hint: string }
const opt = <T extends string>(id: T, label: string, hint: string): Option<T> => ({ id, label, hint });

export const BOARD_LIGHTS = [
  opt<BoardLight>('day', 'Daylight', 'Warm sun from the upper left.'),
  opt<BoardLight>('dawn', 'Dawn', 'Low pink light and long shadows.'),
  opt<BoardLight>('dusk', 'Dusk', 'Low orange light and long shadows.'),
  opt<BoardLight>('night', 'Night', 'Moonlight; fires, windows and crystals light the board.'),
  opt<BoardLight>('cavern', 'Cavern', 'Almost dark; only glowing things light the board.'),
  opt<BoardLight>('infernal', 'Infernal', 'Red light from below.'),
];
export const BOARD_WEATHERS = [
  opt<BoardWeather>('none', 'Clear sky', 'No weather.'),
  opt<BoardWeather>('rain', 'Rain', 'Rain and rings on the water.'),
  opt<BoardWeather>('storm', 'Storm', 'Heavy rain with lightning.'),
  opt<BoardWeather>('snow', 'Snowfall', 'Slow snow.'),
  opt<BoardWeather>('fog', 'Fog', 'Banks of fog drifting over the board.'),
  opt<BoardWeather>('embers', 'Embers', 'Sparks rising from the ground.'),
  opt<BoardWeather>('fireflies', 'Fireflies', 'Small lights that wander and blink.'),
  opt<BoardWeather>('leaves', 'Falling leaves', 'Leaves carried by the wind.'),
  opt<BoardWeather>('sandstorm', 'Sandstorm', 'Streaks of sand crossing the board.'),
];
export const ENTRANCE_STYLES = [
  opt<EntranceStyle>('drop', 'Fall from the ceiling', 'Tiles drop onto the table, bounce and shake the board.'),
  opt<EntranceStyle>('rise', 'Rise from the depths', 'Tiles climb out of a dark pit.'),
  opt<EntranceStyle>('flip', 'Domino flip', 'Tiles turn over one after another.'),
  opt<EntranceStyle>('assemble', 'Fly in', 'Tiles glide in from outside and lock together.'),
  opt<EntranceStyle>('spiral', 'Whirlwind', 'Tiles spin down in a spiral.'),
  opt<EntranceStyle>('materialize', 'Magic', 'Tiles burn into existence with a glowing edge.'),
  opt<EntranceStyle>('none', 'No entrance', 'The board is simply there.'),
];
export const ENTRANCE_ORDERS = [
  opt<EntranceOrder>('center', 'From the centre', 'Rings growing outwards.'),
  opt<EntranceOrder>('edges', 'From the edges', 'Rings closing in.'),
  opt<EntranceOrder>('sweep', 'Sweep', 'A wave from one side to the other.'),
  opt<EntranceOrder>('random', 'Random', 'No order.'),
  opt<EntranceOrder>('snake', 'Row by row', 'One tile after another, like writing.'),
];
export type EffectGroup = 'board' | 'fire' | 'sky' | 'water' | 'magic' | 'ground';
/** How the panel sorts the effects. */
export const EFFECT_GROUPS: { id: EffectGroup; label: string }[] = [
  { id: 'fire', label: 'Fire' }, { id: 'sky', label: 'Sky and space' }, { id: 'water', label: 'Water and ice' },
  { id: 'magic', label: 'Magic' }, { id: 'ground', label: 'Ground' },
];
export const BOARD_EFFECTS: (Option<BoardEffectKind> & { needsHex: boolean; group: EffectGroup; durationMs: number })[] = [
  { ...opt<BoardEffectKind>('entrance', 'Replay the entrance', 'The board is built again.'), needsHex: false, group: 'board', durationMs: 0 },
  { ...opt<BoardEffectKind>('exit', 'Take the board away', 'Tiles fly off. Replay the entrance to bring them back.'), needsHex: false, group: 'board', durationMs: 0 },
  { ...opt<BoardEffectKind>('quake', 'Earthquake', 'The whole board shakes and tiles jump.'), needsHex: false, group: 'ground', durationMs: 2600 },
  { ...opt<BoardEffectKind>('shockwave', 'Shock wave', 'A ring lifts the tiles as it passes.'), needsHex: true, group: 'ground', durationMs: 2200 },
  { ...opt<BoardEffectKind>('ripple', 'Ripple', 'The board moves like water for a moment.'), needsHex: true, group: 'water', durationMs: 4200 },
  { ...opt<BoardEffectKind>('lightning', 'Lightning', 'A bolt strikes the hex and lights up the board.'), needsHex: true, group: 'sky', durationMs: 1500 },
  { ...opt<BoardEffectKind>('meteor', 'Meteor', 'A fireball lands on the hex.'), needsHex: true, group: 'fire', durationMs: 2600 },
  { ...opt<BoardEffectKind>('burst', 'Magic burst', 'Sparks and a ring of light.'), needsHex: true, group: 'magic', durationMs: 1800 },
  { ...opt<BoardEffectKind>('birds', 'Flock of birds', 'Birds cross the board with their shadows.'), needsHex: false, group: 'ground', durationMs: 9000 },
  { ...opt<BoardEffectKind>('pit', 'Open a pit', 'The hexes sink into the table and come back.'), needsHex: true, group: 'ground', durationMs: 5200 },
  { ...opt<BoardEffectKind>('pillar', 'Raise the ground', 'The hexes rise towards the viewer and come back.'), needsHex: true, group: 'ground', durationMs: 5200 },
  { ...opt<BoardEffectKind>('flip', 'Flip', 'The hexes turn over in the air.'), needsHex: true, group: 'ground', durationMs: 1900 },
  { ...opt<BoardEffectKind>('ghost', 'Ghost', 'The hexes fade until the table shows through, then return.'), needsHex: true, group: 'magic', durationMs: 4200 },
  { ...opt<BoardEffectKind>('dissolve', 'Dissolve', 'The hexes burn away and are made again.'), needsHex: true, group: 'magic', durationMs: 4600 },
  { ...opt<BoardEffectKind>('firecolumn', 'Fire column', 'A pillar of fire rises from the hex up to the ceiling.'), needsHex: true, group: 'fire', durationMs: 5500 },
  { ...opt<BoardEffectKind>('blaze', 'Blaze', 'Fire spreads from the hex, burns and dies out. For fire that stays, use a zone.'), needsHex: true, group: 'fire', durationMs: 11000 },
  { ...opt<BoardEffectKind>('meteors', 'Meteor shower', 'Fireballs rain around the hex and leave it burning.'), needsHex: true, group: 'fire', durationMs: 7500 },
  { ...opt<BoardEffectKind>('dragon', 'Dragon', 'A dragon flies over the hex and burns everything on its way.'), needsHex: true, group: 'fire', durationMs: 7500 },
  { ...opt<BoardEffectKind>('fissure', 'Fissure', 'The ground cracks open and lava shows below.'), needsHex: true, group: 'fire', durationMs: 7000 },
  { ...opt<BoardEffectKind>('supernova', 'Supernova', 'A star gathers light over the hex and blows up.'), needsHex: true, group: 'sky', durationMs: 7000 },
  { ...opt<BoardEffectKind>('blackhole', 'Black hole', 'It bends the light, swallows the tiles around it and gives them back.'), needsHex: true, group: 'sky', durationMs: 10500 },
  { ...opt<BoardEffectKind>('tornado', 'Tornado', 'A whirlwind wanders around the hex and lifts the tiles.'), needsHex: true, group: 'sky', durationMs: 9000 },
  { ...opt<BoardEffectKind>('waterfall', 'Waterfall', 'Water falls from the ceiling on the hex, spreads and runs over the border.'), needsHex: true, group: 'water', durationMs: 11000 },
  { ...opt<BoardEffectKind>('flood', 'Flood', 'Water covers the whole board and spills over its borders.'), needsHex: false, group: 'water', durationMs: 12000 },
  { ...opt<BoardEffectKind>('tsunami', 'Tsunami', 'A huge wave crosses the board from side to side.'), needsHex: false, group: 'water', durationMs: 6500 },
  { ...opt<BoardEffectKind>('freeze', 'Ice nova', 'Ice bursts from the hex, freezes the ground and melts.'), needsHex: true, group: 'water', durationMs: 8000 },
  { ...opt<BoardEffectKind>('toxic', 'Poison cloud', 'Green fumes spread from the hex.'), needsHex: true, group: 'magic', durationMs: 9000 },
  { ...opt<BoardEffectKind>('summon', 'Summoning circle', 'Rune circles are drawn over the hex and the tiles float.'), needsHex: true, group: 'magic', durationMs: 7500 },
  { ...opt<BoardEffectKind>('ray', 'Ray of light', 'A golden beam comes down on the hex.'), needsHex: true, group: 'magic', durationMs: 5500 },
  { ...opt<BoardEffectKind>('dome', 'Magic dome', 'A dome of force covers the hexes.'), needsHex: true, group: 'magic', durationMs: 7000 },
  { ...opt<BoardEffectKind>('chain', 'Chain lightning', 'A bolt jumps from hex to hex.'), needsHex: true, group: 'sky', durationMs: 2600 },
  { ...opt<BoardEffectKind>('starfall', 'Falling stars', 'Blue stars rain and burst into sparkles.'), needsHex: true, group: 'sky', durationMs: 6000 },
];
/** Zones stay on the board until they are removed. `tint` is their colour in the still picture. */
export const BOARD_ZONES: (Option<BoardZoneKind> & { tint: [number, number, number] })[] = [
  { ...opt<BoardZoneKind>('fire', 'On fire', 'Flames over burnt ground.'), tint: [255, 96, 20] },
  { ...opt<BoardZoneKind>('water', 'Flooded', 'Water over the ground; it spills over the border of the board.'), tint: [40, 130, 190] },
  { ...opt<BoardZoneKind>('ice', 'Frozen', 'Ice and frost.'), tint: [200, 235, 255] },
  { ...opt<BoardZoneKind>('poison', 'Poisoned', 'Green fumes and bubbles.'), tint: [110, 200, 40] },
];
export const OVERLAY_BLENDS = [
  opt<OverlayBlend>('screen', 'Light', 'Black is transparent. Best for fire, magic and glows.'),
  opt<OverlayBlend>('normal', 'Normal', 'The image as it is, with its own transparency.'),
  opt<OverlayBlend>('multiply', 'Shadow', 'White is transparent. Best for smoke and shadows.'),
  opt<OverlayBlend>('overlay', 'Tint', 'Mixes with the colours below.'),
];

export interface OverlayDef extends Option<string> { blend: OverlayBlend; scale: number; opacity: number; file: string; /** Drawn as a pointy hex: turned on flat boards. */ hexShaped?: boolean }
const L = (id: string, label: string, hint: string, scale = 1.2, blend: OverlayBlend = 'screen', opacity = 1): OverlayDef => ({
  id, label, hint, scale, blend, opacity, file: `/overlays/${id}.gif`,
});
/** Built-in animated GIFs (public/overlays). Seamless loops drawn on black, shown with the Light blend. */
export const OVERLAY_LIBRARY: OverlayDef[] = [
  L('fire', 'Fire', 'Flames seen from above.', 1.1),
  L('blue-fire', 'Blue fire', 'Cold magical flames.', 1.1),
  L('magic-circle', 'Magic circle', 'Two rune rings turning against each other.', 1.5),
  L('portal', 'Portal', 'A swirling vortex.', 1.4),
  L('smoke', 'Smoke', 'Grey smoke drifting up.', 1.6, 'screen', 0.7),
  L('poison', 'Poison cloud', 'Green bubbling gas.', 1.8, 'screen', 0.8),
  L('lightning', 'Electricity', 'Arcs jumping inside the hex.', 1.2),
  L('sparkles', 'Sparkles', 'Golden glitter, good for treasure.', 1.2),
  L('heal', 'Healing', 'Rising green lights.', 1.2),
  { ...L('shield', 'Shield', 'A hexagonal force field.', 1.12), hexShaped: true },
  L('ripples', 'Ripples', 'Rings on water.', 1.4, 'screen', 0.7),
  L('fog', 'Fog', 'Slow fog for regions or the whole board.', 1, 'screen', 0.55),
  L('target', 'Target', 'A pulsing marker for the hex in play.', 1.15),
  L('frost', 'Frost', 'Ice crystals growing and melting.', 1.2),
  L('shadow', 'Dark aura', 'Violet tendrils.', 1.5),
  L('butterflies', 'Butterflies', 'Butterflies over a meadow.', 1.5),
];
export const OVERLAY_BY_ID: ReadonlyMap<string, OverlayDef> = new Map(OVERLAY_LIBRARY.map((o) => [o.id, o]));
export const overlayUrl = (o: Pick<BoardOverlay, 'source'>): string | null =>
  OVERLAY_BY_ID.get(o.source)?.file ?? (isSafeMediaUrl(o.source) ? o.source : null);

export const DEFAULT_STAGE: BoardStage = {
  alive: true, light: 'day', weather: 'none', weatherAmount: 0.6, wind: 0.5, cloudShadows: true, joints: 0.2, parallax: 0.35,
  entrance: { style: 'drop', order: 'center', durationMs: 4200, tremor: 0.6 },
  objects: [], overlays: [], zones: [],
};
/** Image maps stay a still picture until somebody turns the living board on. */
export const IMAGE_STAGE: BoardStage = { ...DEFAULT_STAGE, alive: false, joints: 0, parallax: 0, cloudShadows: false };

const LIMITS = { objects: 120, overlays: 40, zones: 40 };
const within = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
const oneOf = <T extends string>(options: { id: T }[], v: unknown, fallback: T): T =>
  options.some((o) => o.id === v) ? (v as T) : fallback;

/** Fill in defaults and drop anything invalid (imported JSON is not trusted). */
export function normalizeStage(raw: Partial<BoardStage> | undefined, isTileBoard: boolean): BoardStage {
  const d = isTileBoard ? DEFAULT_STAGE : IMAGE_STAGE;
  if (!raw || typeof raw !== 'object') return { ...d, objects: [], overlays: [], zones: [] };
  const e: Partial<BoardStage['entrance']> = raw.entrance ?? {};
  return {
    alive: typeof raw.alive === 'boolean' ? raw.alive : d.alive,
    light: oneOf(BOARD_LIGHTS, raw.light, d.light),
    weather: oneOf(BOARD_WEATHERS, raw.weather, d.weather),
    weatherAmount: within(raw.weatherAmount, 0, 1, d.weatherAmount),
    wind: within(raw.wind, 0, 1, d.wind),
    cloudShadows: typeof raw.cloudShadows === 'boolean' ? raw.cloudShadows : d.cloudShadows,
    joints: within(raw.joints, 0, 1, d.joints),
    parallax: within(raw.parallax, 0, 1, d.parallax),
    entrance: {
      style: oneOf(ENTRANCE_STYLES, e.style, d.entrance.style),
      order: oneOf(ENTRANCE_ORDERS, e.order, d.entrance.order),
      durationMs: within(e.durationMs, 500, 20000, d.entrance.durationMs),
      tremor: within(e.tremor, 0, 1, d.entrance.tremor),
    },
    objects: (Array.isArray(raw.objects) ? raw.objects : [])
      .filter((o) => o && typeof o.id === 'string' && typeof o.hexId === 'string' && OBJECT_BY_ID.has(o.object))
      .slice(0, LIMITS.objects)
      .map((o) => ({ ...o, scale: within(o.scale, 0.2, 4, 1), angle: within(o.angle, -360, 360, 0), opacity: within(o.opacity, 0, 1, 1) })),
    overlays: (Array.isArray(raw.overlays) ? raw.overlays : [])
      .filter((o) => o && typeof o.id === 'string' && typeof o.source === 'string' && o.target && overlayUrl(o))
      .slice(0, LIMITS.overlays)
      .map((o) => ({
        ...o, name: String(o.name ?? o.source).slice(0, 80), scale: within(o.scale, 0.1, 10, 1), opacity: within(o.opacity, 0, 1, 1),
        angle: within(o.angle, -360, 360, 0), blend: oneOf(OVERLAY_BLENDS, o.blend, 'normal'), visible: o.visible !== false,
      })),
    zones: (Array.isArray(raw.zones) ? raw.zones : [])
      .filter((z) => z && typeof z.id === 'string' && Array.isArray(z.hexIds) && BOARD_ZONES.some((k) => k.id === z.kind))
      .slice(0, LIMITS.zones)
      .map((z) => ({ ...z, hexIds: [...new Set(z.hexIds.filter((id) => typeof id === 'string'))], intensity: within(z.intensity, 0, 1, 0.8) })),
  };
}

/** Drop anything invalid from an imported board (imported JSON is not trusted). */
export function normalizeBoard(raw: MapData['board'], hexes: MapData['hexes']): MapData['board'] {
  if (!raw || typeof raw !== 'object' || !raw.tiles || typeof raw.tiles !== 'object') return undefined;
  const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
  const tiles: Record<string, TilePlacement> = {};
  for (const { id } of hexes) {
    const p = raw.tiles[id];
    if (!p || !TILE_BY_ID.has(p.tile)) continue;
    const opacity = num(p.opacity, 0, 1), lift = num(p.lift, -1, 1);
    tiles[id] = { tile: p.tile, rot: ((Math.round(num(p.rot, -600, 600) ?? 0) % 6) + 6) % 6, ...(opacity === undefined ? {} : { opacity }), ...(lift ? { lift } : {}) };
  }
  return { theme: String(raw.theme ?? 'custom').slice(0, 40), seed: num(raw.seed, 0, 2 ** 31) ?? 1, tiles };
}

export const stageOf = (map: Pick<MapData, 'stage' | 'board'>): BoardStage =>
  map.stage ?? (map.board ? DEFAULT_STAGE : IMAGE_STAGE);

/** On the board on this turn? (null = all turns) */
export const isStagedOnTurn = (x: { turnActivation?: TurnActivation }, turn: number | null): boolean =>
  !x.turnActivation || isAnnotationActiveOnTurn({ turnActivation: x.turnActivation } as Annotation, turn);

/** What players receive: nothing hidden and nothing that has not appeared yet. */
export const filterStageForPlayers = (stage: BoardStage, currentTurn: number): BoardStage => ({
  ...stage,
  objects: stage.objects
    .filter((o) => !o.hiddenFromPlayers && isStagedOnTurn(o, currentTurn))
    .map(({ turnActivation: _t, ...o }) => o),
  overlays: stage.overlays
    .filter((o) => !o.hiddenFromPlayers && o.visible && isStagedOnTurn(o, currentTurn))
    .map(({ turnActivation: _t, ...o }) => o),
  zones: (stage.zones ?? [])
    .filter((z) => !z.hiddenFromPlayers && isStagedOnTurn(z, currentTurn))
    .map(({ turnActivation: _t, ...z }) => z),
});

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const needHex = (map: MapData, hexId: string) => {
  if (!map.hexes.some((h) => h.id === hexId)) throw new Error(`Hex "${hexId}" is not on this board.`);
};

/** Pure MapData -> MapData operations shared by the browser and MCP. */
export const patchStage = (map: MapData, patch: Partial<Omit<BoardStage, 'entrance'>> & { entrance?: Partial<BoardStage['entrance']> }): MapData => {
  const now = stageOf(map);
  return { ...map, stage: normalizeStage({ ...now, ...patch, entrance: { ...now.entrance, ...patch.entrance } }, Boolean(map.board)) };
};

export function saveObject(map: MapData, input: Partial<BoardObject> & { object?: string; hexId?: string }): { map: MapData; object: BoardObject } {
  const stage = stageOf(map);
  const old = input.id ? stage.objects.find((o) => o.id === input.id) : undefined;
  if (input.id && !old) throw new Error(`Object "${input.id}" not found.`);
  const object = { ...old, ...input, id: old?.id ?? newId('obj') } as BoardObject;
  if (!OBJECT_BY_ID.has(object.object)) throw new Error(`Unknown object "${object.object}". Use one of: ${[...OBJECT_BY_ID.keys()].join(', ')}.`);
  needHex(map, object.hexId);
  if (!old && stage.objects.length >= LIMITS.objects) throw new Error(`A board holds up to ${LIMITS.objects} objects.`);
  const objects = old ? stage.objects.map((o) => (o.id === object.id ? object : o)) : [...stage.objects, object];
  return { map: patchStage(map, { objects }), object };
}
export function removeObject(map: MapData, id: string): MapData {
  const stage = stageOf(map);
  if (!stage.objects.some((o) => o.id === id)) throw new Error(`Object "${id}" not found.`);
  return patchStage(map, { objects: stage.objects.filter((o) => o.id !== id) });
}

export function saveOverlay(map: MapData, input: Partial<BoardOverlay>): { map: MapData; overlay: BoardOverlay } {
  const stage = stageOf(map);
  const old = input.id ? stage.overlays.find((o) => o.id === input.id) : undefined;
  if (input.id && !old) throw new Error(`Overlay "${input.id}" not found.`);
  const def = OVERLAY_BY_ID.get(input.source ?? old?.source ?? '');
  const overlay = {
    name: def?.label ?? 'Overlay', scale: def?.scale ?? 1, opacity: def?.opacity ?? 1, blend: def?.blend ?? 'normal', visible: true, target: { kind: 'board' },
    ...old, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)), id: old?.id ?? newId('ovl'),
  } as BoardOverlay;
  if (!overlay.source || !overlayUrl(overlay)) {
    throw new Error(`Use a built-in overlay (${OVERLAY_LIBRARY.map((o) => o.id).join(', ')}), an https URL or an image data URL.`);
  }
  const { target } = overlay;
  if (target.kind === 'hex') needHex(map, target.hexId);
  if (target.kind === 'region' && !map.regions.some((r) => r.id === target.regionId)) throw new Error(`Region "${target.regionId}" not found.`);
  if (!old && stage.overlays.length >= LIMITS.overlays) throw new Error(`A board holds up to ${LIMITS.overlays} overlays.`);
  const overlays = old ? stage.overlays.map((o) => (o.id === overlay.id ? overlay : o)) : [...stage.overlays, overlay];
  return { map: patchStage(map, { overlays }), overlay };
}
export function removeOverlay(map: MapData, id: string): MapData {
  const stage = stageOf(map);
  if (!stage.overlays.some((o) => o.id === id)) throw new Error(`Overlay "${id}" not found.`);
  return patchStage(map, { overlays: stage.overlays.filter((o) => o.id !== id) });
}

/** Add a zone, or change one by id. An empty list of hexes removes it. */
export function saveZone(map: MapData, input: Partial<BoardZone>): { map: MapData; zone: BoardZone | null } {
  const stage = stageOf(map), zones = stage.zones ?? [];
  const old = input.id ? zones.find((z) => z.id === input.id) : undefined;
  if (input.id && !old) throw new Error(`Zone "${input.id}" not found.`);
  const zone = { intensity: 0.8, hexIds: [], ...old, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)), id: old?.id ?? newId('zone') } as BoardZone;
  if (!BOARD_ZONES.some((k) => k.id === zone.kind)) throw new Error(`Unknown zone "${zone.kind}". Use one of: ${BOARD_ZONES.map((k) => k.id).join(', ')}.`);
  zone.hexIds = [...new Set(zone.hexIds)];
  const known = new Set(map.hexes.map((h) => h.id)), missing = zone.hexIds.find((id) => !known.has(id));
  if (missing) throw new Error(`Hex "${missing}" is not on this board.`);
  if (!zone.hexIds.length) {
    if (!old) throw new Error('A zone needs at least one hex.');
    return { map: removeZone(map, old.id), zone: null };
  }
  if (!old && zones.length >= LIMITS.zones) throw new Error(`A board holds up to ${LIMITS.zones} zones.`);
  return { map: patchStage(map, { zones: old ? zones.map((z) => (z.id === zone.id ? zone : z)) : [...zones, zone] }), zone };
}
export function removeZone(map: MapData, id: string): MapData {
  const zones = stageOf(map).zones ?? [];
  if (!zones.some((z) => z.id === id)) throw new Error(`Zone "${id}" not found.`);
  return patchStage(map, { zones: zones.filter((z) => z.id !== id) });
}
/** Paint hexes with a zone in the map editor: they join the zone of that kind that is always there and leave the others. */
export function paintZone(map: MapData, hexIds: string[], kind: BoardZoneKind | null): MapData {
  const painted = new Set(hexIds);
  const zones = (stageOf(map).zones ?? []).map((z) => ({ ...z, hexIds: z.hexIds.filter((id) => !painted.has(id)) }));
  const mine = kind && zones.find((z) => z.kind === kind && !z.turnActivation && !z.hiddenFromPlayers);
  if (mine) mine.hexIds.push(...painted);
  const next = patchStage(map, { zones: zones.filter((z) => z.hexIds.length) });
  return kind && !mine ? saveZone(next, { kind, hexIds: [...painted] }).map : next;
}

/** Short description of the living board for agents. */
export const boardSummary = (map: MapData) => {
  const { objects, overlays, zones, ...look } = stageOf(map);
  return {
    kind: map.board ? 'tiles' : 'image',
    ...(map.board ? { theme: map.board.theme, seed: map.board.seed, tiles: Object.keys(map.board.tiles).length } : {}),
    stage: look, objects: objects.length, overlays: overlays.length, zones: zones?.length ?? 0,
  };
};
