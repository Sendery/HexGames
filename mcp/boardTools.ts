import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { BoardEffectKind, BoardZoneKind, MapData } from '../types';
import { TurnActivationType, View } from '../types';
import { resetSessionUiState } from '../constants';
import { withBoardImage } from '../server/boardRendering';
import { workspaceStore } from '../server/workspaceStore';
import { ENCOUNTER_ID, encounterSummary, upsertEncounter } from '../services/encounters';
import {
  adjustTiles, BOARD_LIMITS, boardProblems, createBoardMap, createSketchMap, drawOnBoard, fillHexes, paintHexes, placeTile, rebuildBoard, removeTiles, requireBoard,
  tilesThatFit,
} from '../services/tiles/boardOps';
import { BOARD_OBJECTS, EDGE_FEATURE_IDS, EDGE_FEATURES, TERRAIN_IDS, TERRAINS, TerrainId, TILE_BY_ID, TILE_FAMILIES, TILES, TileFamily } from '../services/tiles/catalog';
import { BOARD_THEMES, BoardThemeId } from '../services/tiles/generator';
import { BOARD_SHAPES, mainTerrain, placedSockets, rotated } from '../services/tiles/layout';
import {
  BOARD_EFFECTS, BOARD_LIGHTS, BOARD_WEATHERS, BOARD_ZONES, boardSummary, ENTRANCE_ORDERS, ENTRANCE_STYLES, OVERLAY_BLENDS, OVERLAY_LIBRARY, patchStage,
  removeObject, removeOverlay, removeZone, saveObject, saveOverlay, saveZone, stageOf,
} from '../services/tiles/stage';
import type { LiveMcpForward } from './liveMcpBridge';

const ids = <T extends string>(options: readonly { id: T }[]) => options.map((o) => o.id) as [T, ...T[]];
const hints = (options: readonly { id: string; hint?: string; description?: string }[]) =>
  options.map((o) => `${o.id}: ${o.hint ?? o.description}`).join(' ');

const HexId = z.string().regex(/^-?\d{1,5},-?\d{1,5}$/).describe('Hex id "q,r": column, row, counted from the top left');
const HexIds = z.array(HexId).min(1).max(BOARD_LIMITS.maxHexes);
const Terrain = z.enum(TERRAIN_IDS as [TerrainId, ...TerrainId[]]);
const Theme = z.enum(ids(BOARD_THEMES)).describe(hints(BOARD_THEMES));
const Seed = z.number().int().min(1).max(2_147_483_647);
const Unit = z.number().min(0).max(1);
const Side = z.number().int().min(1).max(BOARD_LIMITS.maxSide);
const EncounterRef = z.string().regex(ENCOUNTER_ID).optional()
  .describe('Work on the board of this encounter instead of the overview map');
const Turns = z.strictObject({
  type: z.enum(Object.values(TurnActivationType) as [TurnActivationType, ...TurnActivationType[]]),
  startTurn: z.number().int().min(1).optional(),
  endTurn: z.number().int().min(1).optional(),
  interval: z.number().int().min(1).optional(),
}).describe('Turns when it is on the board; it appears and vanishes with magic when the turn changes');

/** Read the board an agent is talking about. */
function boardOf(encounterId?: string): MapData {
  const root = workspaceStore.requireMap();
  if (!encounterId) return root;
  const entry = root.encounters?.find((e) => e.id === encounterId);
  if (!entry) throw new Error(`Unknown encounter "${encounterId}".`);
  return entry.map as MapData;
}
/** Change it. One call is one undo step. */
function change(encounterId: string | undefined, updater: (map: MapData) => MapData) {
  const next = updater(boardOf(encounterId));
  const snap = workspaceStore.mutateMap((root) => {
    if (!encounterId) return next;
    const entry = root.encounters!.find((e) => e.id === encounterId)!;
    return upsertEncounter(root, { ...entry, map: withBoardImage(next) });
  });
  return snap.version;
}

const tileCard = (id: string) => {
  const t = TILE_BY_ID.get(id)!;
  return {
    id: t.id, label: t.label, family: t.family, corners: t.corners, sockets: t.sockets, walkable: t.walkable, moveCost: t.moveCost,
    blocksSight: t.blocksSight, tags: t.tags, description: t.description,
  };
};

function describeBoard(map: MapData, withTiles: boolean) {
  if (!map.board) return { ...boardSummary(map), stage: stageOf(map) };
  const { tiles } = map.board;
  const rows: string[] = [];
  const width = Math.max(...map.hexes.map((h) => h.q)) + 1;
  for (const h of map.hexes) {
    const p = tiles[h.id], def = p && TILE_BY_ID.get(p.tile);
    const row = (rows[h.r] ??= '.'.repeat(width));
    const letter = def ? TERRAINS[mainTerrain(rotated(def.corners, p.rot))].letter : '_';
    rows[h.r] = row.slice(0, h.q) + letter + row.slice(h.q + 1);
  }
  return {
    ...boardSummary(map),
    stage: stageOf(map),
    orientation: map.config.orientation ?? 'pointy',
    rows: Array.from(rows, (r) => r ?? '.'.repeat(width)),
    legend: { ...Object.fromEntries(TERRAIN_IDS.map((t) => [TERRAINS[t].letter, t])), _: 'hex without a tile', '.': 'no hex' },
    landmarks: Object.entries(tiles).filter(([, p]) => TILE_BY_ID.get(p.tile)?.scene).map(([hexId, p]) => ({ hexId, tile: p.tile, label: TILE_BY_ID.get(p.tile)!.label })),
    problems: boardProblems(map).slice(0, 40),
    ...(withTiles ? {
      tiles: Object.fromEntries(Object.entries(tiles).map(([id, p]) => [id, { ...p, sockets: placedSockets(TILE_BY_ID.get(p.tile)!, p.rot) }])),
    } : {}),
  };
}

/** Tile boards, their living stage and the effects played on them (Setup > Tile board, Map editor > Board). */
export function registerBoardTools(server: McpServer, forward?: LiveMcpForward) {
  const tool = <S extends z.ZodRawShape>(
    name: string, title: string, description: string, shape: S, run: (args: z.output<z.ZodObject<S>>) => unknown, readOnly = false
  ) => server.registerTool(name, {
    title, description, inputSchema: z.strictObject(shape) as never, annotations: { readOnlyHint: readOnly },
  }, (async (args: z.output<z.ZodObject<S>>) => {
    if (forward) return forward(name, args as Record<string, unknown>);
    return { content: [{ type: 'text' as const, text: JSON.stringify(run(args)) }] };
  }) as never);

  tool('list_board_catalogue', 'Board Catalogue',
    'Read the documented pieces for tile boards, so that boards can be designed without looking at pictures. Sections: rules (how tiles join), themes, terrains (with sketch letters and what blends with what), tiles (corners, edge sockets, movement; filter them), objects, stage (lights, weather, entrances, effects, overlays, blend modes).',
    {
      section: z.enum(['rules', 'themes', 'terrains', 'tiles', 'objects', 'stage']),
      family: z.enum(ids(TILE_FAMILIES) as [TileFamily, ...TileFamily[]]).optional().describe('Only tiles of this family'),
      terrain: Terrain.optional().describe('Only tiles with this terrain on some corner'),
      tag: z.string().max(40).optional().describe('Only tiles with this tag, e.g. landmark, path, river, magic, loot, boss, rest'),
    },
    ({ section, family, terrain, tag }) => {
      if (section === 'themes') return { themes: BOARD_THEMES.map(({ id, label, description, landmarks, stage }) => ({ id, label, description, landmarks: [...new Set(landmarks)], stage })) };
      if (section === 'terrains') {
        return {
          terrains: TERRAIN_IDS.map((id) => {
            const { letter, label, parent, walkable, moveCost } = TERRAINS[id];
            return { id, letter, label, walkable, moveCost, blendsWith: TERRAIN_IDS.filter((x) => x === parent || TERRAINS[x].parent === id) };
          }),
        };
      }
      if (section === 'tiles') {
        const found = TILES.filter((t) => (!family || t.family === family) && (!terrain || t.corners.includes(terrain)) && (!tag || t.tags.includes(tag)));
        return { count: found.length, tiles: found.map((t) => tileCard(t.id)) };
      }
      if (section === 'objects') return { objects: BOARD_OBJECTS };
      if (section === 'stage') {
        return { lights: BOARD_LIGHTS, weathers: BOARD_WEATHERS, entranceStyles: ENTRANCE_STYLES, entranceOrders: ENTRANCE_ORDERS, effects: BOARD_EFFECTS, zones: BOARD_ZONES.map(({ id, label, hint }) => ({ id, label, hint })), overlays: OVERLAY_LIBRARY, blends: OVERLAY_BLENDS };
      }
      return {
        corners: 'Every tile has 6 corners with a terrain. Corner i points at 30 + 60*i degrees clockwise from the right on pointy boards (0 = lower right, 1 = bottom, 2 = lower left, 3 = upper left, 4 = top, 5 = upper right) and 30 degrees less on flat boards.',
        edges: 'Edge i goes from corner i to corner i+1 and faces neighbour i. The opposite edge is i+3.',
        sockets: 'The socket of an edge reads "terrainA>terrainB", plus "+path", "+river", "+rampart", "+tunnel" or "+hall" when one crosses it. Two tiles fit when one socket is the other one reversed: grass>sand fits sand>grass.',
        rotation: 'Rotation k (0-5) moves corner and edge i to i+k, in steps of 60 degrees clockwise.',
        blending: 'A tile mixes at most two terrains, and only a terrain with its parent (see terrains.blendsWith). Terrains that do not blend need the ones between them: forest, grass, sand, water. Painting and sketches add those by themselves.',
        paths: 'Lines join edge with edge. Paths, rivers and ramparts (city walls) run on plain grass; a gate appears where a path crosses a wall and a bridge where it crosses a river.',
        corridors: 'Tunnels run through plain rock and halls through plain dungeon wall. They end in mouths: tiles that mix floor and solid ground with the corridor on a solid edge. draw_board_line chooses all of them.',
        structures: 'Six rampart-curve tiles around a hex close a walled town (put castle, town or market inside and run a path out for the gate). Rooms are patches of dungeon in wall joined by halls. Caverns are patches of cave in rock joined by tunnels. For a zoomed-out map use peaks, city, castle, lake and forest as single hexes.',
        workflow: 'create_tile_board with a theme, or with a sketch; then draw_board_line, paint_board_terrain, list_fitting_tiles and place_tile for details; get_tile_board reports problems.',
      };
    }, true);

  tool('create_tile_board', 'Create Tile Board',
    'Create a board from catalogue tiles that always fit together (Setup > Tile board) and open it as the active map, or add it as an encounter of the current adventure. Give a theme for a procedural board (same theme, seed and size = same board), or a sketch with one letter per hex to design it yourself. Everything else (events, regions, players, projection, exports) works as on image maps. Reversible with undo.',
    {
      name: z.string().min(1).max(120).optional(),
      theme: Theme.optional(),
      cols: Side.optional().describe('Hexes per row (default 14)'),
      rows: Side.optional().describe('Rows (default 10)'),
      shape: z.enum(BOARD_SHAPES).optional().describe('Outline of the board (default rectangle)'),
      orientation: z.enum(['pointy', 'flat']).optional(),
      seed: Seed.optional().describe('Random when omitted'),
      landmarks: Unit.optional().describe('How much special scenery (villages, altars, wrecks...), default 0.5'),
      roads: z.boolean().optional().describe('Paths and rivers (default true)'),
      objects: z.boolean().optional().describe('Leave a few objects that suit the theme (default true)'),
      sketch: z.strictObject({
        rows: z.array(z.string().min(1).max(80)).min(1).max(BOARD_LIMITS.maxSide)
          .describe(`One string per row, one letter per hex: ${TERRAIN_IDS.map((t) => `${TERRAINS[t].letter}=${t}`).join(', ')}, "." = no hex. In pointy boards odd rows are shifted half a hex to the right`),
        paths: z.array(z.array(HexId).min(2).max(200)).max(40).optional().describe('Lists of touching hexes joined by a path (only over grass)'),
        rivers: z.array(z.array(HexId).min(2).max(200)).max(40).optional().describe('Lists of touching hexes joined by a river (only over grass)'),
        ramparts: z.array(z.array(HexId).min(2).max(200)).max(40).optional().describe('City walls over grass; repeat the first hex at the end to close a ring'),
        tunnels: z.array(z.array(HexId).min(2).max(200)).max(80).optional().describe('Corridors through cave rock (r), from cave to cave'),
        halls: z.array(z.array(HexId).min(2).max(200)).max(80).optional().describe('Corridors through dungeon wall (k), from room to room'),
        landmarks: z.record(HexId, z.string().max(60)).optional().describe('Hex id -> landmark tile id'),
      }).optional().describe('Design the board yourself instead of using a theme'),
      encounter: z.strictObject({
        id: z.string().regex(ENCOUNTER_ID), anchorHexId: HexId, unlockTurn: z.number().int().min(1).max(999),
      }).optional().describe('Save it as an encounter under a hex of the open map instead of replacing the map'),
    },
    ({ sketch, encounter, theme, cols = 14, rows = 10, seed = Math.floor(Math.random() * 90000) + 1, ...rest }) => {
      if (Boolean(sketch) === Boolean(theme)) throw new Error('Give either a theme or a sketch.');
      const { map, notes } = sketch
        ? createSketchMap({ ...sketch, seed, name: rest.name, orientation: rest.orientation })
        : { map: createBoardMap({ ...rest, theme: theme as BoardThemeId, cols, rows, seed }), notes: [] };
      if (encounter) {
        const name = map.name ?? 'Tile board';
        const snap = workspaceStore.mutateMap((root) => upsertEncounter(root, { ...encounter, name, map: withBoardImage(map) }));
        return { version: snap.version, encounter: encounterSummary(snap.mapData!.encounters!.find((e) => e.id === encounter.id)!), notes, board: describeBoard(map, false) };
      }
      const snap = workspaceStore.replaceFromSync(map, resetSessionUiState(workspaceStore.getSnapshot().uiState, View.Editor), 'mcp');
      return { version: snap.version, name: map.name, seed, notes, board: describeBoard(map, false) };
    });

  tool('get_tile_board', 'Read Tile Board',
    'Read the open board: one letter per hex with its main terrain, landmarks, stage (light, weather, objects, overlays, entrance) and any tile that does not fit. includeTiles adds tile, rotation and sockets of every hex. On image maps it returns only the stage.',
    { includeTiles: z.boolean().default(false), encounterId: EncounterRef },
    ({ includeTiles, encounterId }) => describeBoard(boardOf(encounterId), includeTiles), true);

  tool('list_fitting_tiles', 'List Fitting Tiles',
    'List the tiles and rotations that fit on a hex given its neighbours. The tile that is there now does not count.',
    { hexId: HexId, tag: z.string().max(40).optional().describe('Only tiles with this tag, e.g. landmark'), encounterId: EncounterRef },
    ({ hexId, tag, encounterId }) => {
      const byTile = new Map<string, number[]>();
      for (const f of tilesThatFit(boardOf(encounterId), hexId)) byTile.set(f.tile, [...(byTile.get(f.tile) ?? []), f.rot]);
      const tiles = [...byTile].filter(([id]) => !tag || TILE_BY_ID.get(id)!.tags.includes(tag));
      return { hexId, now: boardOf(encounterId).board?.tiles[hexId] ?? null, count: tiles.length, tiles: tiles.map(([id, rotations]) => ({ id, label: TILE_BY_ID.get(id)!.label, rotations, tags: TILE_BY_ID.get(id)!.tags })) };
    }, true);

  tool('paint_board_terrain', 'Paint Terrain',
    'Turn hexes into a terrain (Map editor > Board > Tiles). Neighbours change by themselves so that everything still fits, adding the terrains needed in between.',
    { hexIds: HexIds, terrain: Terrain, seed: Seed.optional().describe('Another seed gives other variants'), encounterId: EncounterRef },
    ({ hexIds, terrain, seed, encounterId }) => {
      const out = paintHexes(boardOf(encounterId), hexIds, terrain, seed);
      return { version: change(encounterId, () => out.map), changed: out.changed };
    });

  tool('draw_board_line', 'Draw Line',
    `Draw a path, river, city wall or corridor from hex to hex (Map editor > Board > Tiles), or erase it. The ground becomes what the line needs, corridors open into the caves and rooms they reach, and crossings get their gate or bridge. ${EDGE_FEATURE_IDS.map((f) => `${f}: ${EDGE_FEATURES[f].hint}`).join(' ')}`,
    {
      hexIds: HexIds.min(2).describe('Hexes in order. Hexes that do not touch are joined by the shortest way; repeat the first one at the end to close a ring'),
      line: z.enum(['erase', ...EDGE_FEATURE_IDS]),
      seed: Seed.optional(), encounterId: EncounterRef,
    },
    ({ hexIds, line, seed, encounterId }) => {
      const out = drawOnBoard(boardOf(encounterId), hexIds, line === 'erase' ? null : line, seed);
      return { version: change(encounterId, () => out.map), changed: out.changed, problems: boardProblems(out.map) };
    });

  tool('place_tile', 'Place Tile',
    'Put one catalogue tile on a hex. Without rotation the first one that fits is used. It is refused when it does not fit its neighbours, unless force is true.',
    {
      hexId: HexId, tile: z.string().max(60).describe('Tile id from the catalogue'), rotation: z.number().int().min(0).max(5).optional(),
      force: z.boolean().default(false), encounterId: EncounterRef,
    },
    ({ hexId, tile, rotation, force, encounterId }) => {
      const version = change(encounterId, (map) => placeTile(map, hexId, { tile, ...(rotation === undefined ? {} : { rot: rotation }) }, force));
      return { version, hexId, placed: boardOf(encounterId).board!.tiles[hexId] };
    });

  tool('set_tile_look', 'Set Tile Transparency And Height',
    'Make tiles see-through (opacity) or raise and sink them (lift) for as long as you want. For a passing effect use play_board_effect.',
    { hexIds: HexIds, opacity: Unit.optional(), lift: z.number().min(-1).max(1).optional().describe('In hex radii; 0 is level'), encounterId: EncounterRef },
    ({ hexIds, opacity, lift, encounterId }) => {
      if (opacity === undefined && lift === undefined) throw new Error('Give opacity, lift or both.');
      return { version: change(encounterId, (map) => adjustTiles(map, hexIds, { ...(opacity === undefined ? {} : { opacity }), ...(lift === undefined ? {} : { lift }) })), hexIds };
    });

  tool('remove_tiles', 'Remove Tiles', 'Take tiles away and leave holes in the board. The hexes and their events stay.',
    { hexIds: HexIds, encounterId: EncounterRef },
    ({ hexIds, encounterId }) => ({ version: change(encounterId, (map) => removeTiles(map, hexIds)), removed: hexIds }));

  tool('fill_board_gaps', 'Fill Gaps', 'Give tiles that fit to every hex without one, or choose new ones for the listed hexes.',
    { hexIds: HexIds.optional(), seed: Seed.optional(), encounterId: EncounterRef },
    ({ hexIds, seed, encounterId }) => {
      const out = fillHexes(boardOf(encounterId), hexIds ?? null, seed);
      return { version: change(encounterId, () => out.map), changed: out.changed };
    });

  tool('redesign_board', 'Redesign Board', 'Replace all the tiles with another procedural board on the same hexes. Events, regions and characters stay where they are.',
    { theme: Theme, seed: Seed.optional(), landmarks: Unit.optional(), roads: z.boolean().optional(), encounterId: EncounterRef },
    ({ encounterId, theme, seed = Math.floor(Math.random() * 90000) + 1, ...rest }) => {
      requireBoard(boardOf(encounterId));
      const version = change(encounterId, (map) => rebuildBoard(map, { ...rest, theme, seed }));
      return { version, seed, board: describeBoard(boardOf(encounterId), false) };
    });

  tool('set_board_stage', 'Set Board Stage',
    'Change how the board looks and moves: living board on or off, light, weather, wind, joints between tiles, depth and how it makes its entrance. Works on tile boards and on image maps (set alive to true there). Only the given values change.',
    {
      alive: z.boolean().optional(),
      light: z.enum(ids(BOARD_LIGHTS)).optional().describe(hints(BOARD_LIGHTS)),
      weather: z.enum(ids(BOARD_WEATHERS)).optional().describe(hints(BOARD_WEATHERS)),
      weatherAmount: Unit.optional(), wind: Unit.optional(), cloudShadows: z.boolean().optional(),
      joints: Unit.optional().describe('0 = seamless ground, 1 = loose pieces'),
      parallax: Unit.optional().describe('Slow sway of the point of view that gives depth on a projection'),
      entrance: z.strictObject({
        style: z.enum(ids(ENTRANCE_STYLES)).optional().describe(hints(ENTRANCE_STYLES)),
        order: z.enum(ids(ENTRANCE_ORDERS)).optional().describe(hints(ENTRANCE_ORDERS)),
        durationMs: z.number().int().min(500).max(20000).optional(),
        tremor: Unit.optional().describe('How much the board shakes when tiles land'),
      }).optional(),
      encounterId: EncounterRef,
    },
    ({ encounterId, ...patch }) => ({ version: change(encounterId, (map) => patchStage(map, patch)), stage: boardSummary(boardOf(encounterId)).stage }));

  tool('save_board_object', 'Save Board Object',
    'Put an object (chest, portal, statue...) on a hex, or change one by id. It appears with magic on every screen. With turnActivation it appears and vanishes on its turns.',
    {
      id: z.string().max(60).optional().describe('Leave out to add a new one'),
      object: z.enum(ids(BOARD_OBJECTS)).optional().describe('Required for a new object'),
      hexId: HexId.optional().describe('Required for a new object'),
      name: z.string().max(80).optional(), scale: z.number().min(0.2).max(4).optional(),
      angle: z.number().min(-360).max(360).optional().describe('Degrees clockwise'), opacity: Unit.optional(),
      turnActivation: Turns.optional(), hiddenFromPlayers: z.boolean().optional(), encounterId: EncounterRef,
    },
    ({ encounterId, ...input }) => {
      const out = saveObject(boardOf(encounterId), input);
      return { version: change(encounterId, () => out.map), object: out.object };
    });
  tool('remove_board_object', 'Remove Board Object', 'Take an object off the board; it vanishes with magic. Reversible with undo.',
    { id: z.string().max(60), encounterId: EncounterRef },
    ({ id, encounterId }) => ({ version: change(encounterId, (map) => removeObject(map, id)), removed: id }));

  tool('save_board_overlay', 'Save Board Overlay',
    'Lay an animated GIF over a hex, a region or the whole board, or change one by id. Works on tile boards and image maps. Use a built-in overlay or the address of any GIF, APNG or WebP.',
    {
      id: z.string().max(60).optional().describe('Leave out to add a new one'),
      source: z.string().max(12_000_000).optional().describe(`Required for a new overlay. Built in: ${hints(OVERLAY_LIBRARY)} Or an https URL or image data URL`),
      target: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('hex'), hexId: HexId }),
        z.strictObject({ kind: z.literal('region'), regionId: z.string().max(80) }),
        z.strictObject({ kind: z.literal('board') }),
      ]).optional().describe('Where it goes (default: the whole board)'),
      name: z.string().max(80).optional(),
      scale: z.number().min(0.1).max(10).optional().describe('In hex diameters on a hex; a multiplier on regions and the board'),
      opacity: Unit.optional(), blend: z.enum(ids(OVERLAY_BLENDS)).optional().describe(hints(OVERLAY_BLENDS)),
      angle: z.number().min(-360).max(360).optional(), visible: z.boolean().optional().describe('Show or hide it without removing it'),
      turnActivation: Turns.optional(), hiddenFromPlayers: z.boolean().optional(), encounterId: EncounterRef,
    },
    ({ encounterId, ...input }) => {
      const out = saveOverlay(boardOf(encounterId), input);
      const source = out.overlay.source.length > 300 ? `${out.overlay.source.slice(0, 60)}...` : out.overlay.source;
      return { version: change(encounterId, () => out.map), overlay: { ...out.overlay, source } };
    });
  tool('remove_board_overlay', 'Remove Board Overlay', 'Remove an animated overlay. Reversible with undo.',
    { id: z.string().max(60), encounterId: EncounterRef },
    ({ id, encounterId }) => ({ version: change(encounterId, (map) => removeOverlay(map, id)), removed: id }));

  tool('save_board_zone', 'Save Board Zone',
    `Set hexes on fire, flood, freeze or poison them for as long as you want, or change a zone by id. For a passing effect use play_board_effect. ${hints(BOARD_ZONES)}`,
    {
      id: z.string().max(60).optional().describe('Leave out to add a new one'),
      kind: z.enum(ids(BOARD_ZONES) as [BoardZoneKind, ...BoardZoneKind[]]).optional().describe('Required for a new zone'),
      hexIds: HexIds.optional().describe('All the hexes of the zone. Required for a new zone'),
      name: z.string().max(80).optional(), intensity: Unit.optional().describe('Default 0.8'),
      turnActivation: Turns.optional(), hiddenFromPlayers: z.boolean().optional(), encounterId: EncounterRef,
    },
    ({ encounterId, ...input }) => {
      const out = saveZone(boardOf(encounterId), input);
      return { version: change(encounterId, () => out.map), zone: out.zone };
    });
  tool('remove_board_zone', 'Remove Board Zone', 'Put out, drain, melt or clear a zone. Reversible with undo.',
    { id: z.string().max(60), encounterId: EncounterRef },
    ({ id, encounterId }) => ({ version: change(encounterId, (map) => removeZone(map, id)), removed: id }));

  tool('play_board_effect', 'Play Board Effect',
    `Play a one-shot effect on every screen that shows the board (editor, players and projector). ${hints(BOARD_EFFECTS)}`,
    {
      effect: z.enum(ids(BOARD_EFFECTS) as [BoardEffectKind, ...BoardEffectKind[]]),
      hexId: HexId.optional().describe('Centre of the effect; the middle of the board when missing'),
      radius: z.number().int().min(0).max(12).optional().describe('Hexes around it that take part'),
      strength: Unit.optional(),
    },
    ({ effect, ...rest }) => {
      const { mapData, uiState } = workspaceStore.getSnapshot();
      const shown = mapData?.encounters?.find((e) => e.id === (uiState.activeEncounterId ?? uiState.previewEncounterId))?.map ?? workspaceStore.requireMap();
      if (rest.hexId && !shown.hexes.some((h) => h.id === rest.hexId)) throw new Error(`Hex "${rest.hexId}" is not on the board on screen.`);
      const snap = workspaceStore.updateUIState({ boardEffect: { kind: effect, ...rest, nonce: Date.now() } });
      return { version: snap.version, played: effect, alive: stageOf(shown as MapData).alive, durationMs: BOARD_EFFECTS.find((e) => e.id === effect)!.durationMs };
    });
}
