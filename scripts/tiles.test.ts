import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { TurnActivationType, type MapData } from '../types';
import { hydrateMapData } from '../services/hexCore';
import { filterMapForPlayers } from '../services/playerView';
import { boardProblems, createBoardMap, createSketchMap, fillHexes, paintHexes, placeTile, rebuildBoard, removeTiles, tilesThatFit } from '../services/tiles/boardOps';
import { BOARD_OBJECTS, reverseSocket, socketsFit, TERRAIN_IDS, terrainsBlend, TILE_BY_ID, tileAssetPaths, objectAssetPaths, TILES } from '../services/tiles/catalog';
import { BOARD_THEMES, generateTileBoard } from '../services/tiles/generator';
import { BOARD_SHAPES, buildBoardGrid, buildTopology, validateBoard } from '../services/tiles/layout';
import { OVERLAY_LIBRARY, patchStage, saveObject, saveOverlay, stageOf } from '../services/tiles/stage';

const root = path.resolve(import.meta.dirname, '..');
const board = (over = {}) => createBoardMap({ theme: 'overworld', cols: 12, rows: 9, seed: 7, ...over });

test('the catalogue is coherent and every piece has its pictures', () => {
  assert.equal(TILE_BY_ID.size, TILES.length);
  for (const t of TILES) {
    const kinds = [...new Set(t.corners)];
    assert.ok(kinds.length <= 2 && (kinds.length < 2 || terrainsBlend(kinds[0], kinds[1])), t.id);
    t.features.forEach((f, i) => { if (f) assert.ok(t.corners[i] === t.corners[(i + 1) % 6], `${t.id}: crossing on a mixed edge`); });
    for (const s of t.sockets) assert.ok(socketsFit(s, reverseSocket(s)));
    for (const file of Object.values(tileAssetPaths(t.id))) assert.ok(fs.existsSync(path.join(root, 'public', file)), file);
  }
  for (const o of BOARD_OBJECTS) for (const file of Object.values(objectAssetPaths(o.id))) assert.ok(fs.existsSync(path.join(root, 'public', file)), file);
  for (const o of OVERLAY_LIBRARY) assert.ok(fs.existsSync(path.join(root, 'public', o.file)), o.file);
});

test('every theme, shape and orientation gives a board where all tiles fit, also after painting and filling', () => {
  for (const orientation of ['pointy', 'flat'] as const) {
    for (const theme of BOARD_THEMES) {
      for (let seed = 1; seed <= 8; seed++) {
        const at = `${theme.id} ${orientation} ${seed}`;
        const grid = buildBoardGrid(12, 9, 64, orientation, BOARD_SHAPES[seed % BOARD_SHAPES.length], seed);
        const made = generateTileBoard(grid, orientation, { theme: theme.id, seed });
        assert.deepEqual(validateBoard(buildTopology(grid.hexes, orientation), made.tiles), [], at);
        const map = { ...board({ orientation }), hexes: grid.hexes, board: made } as MapData;
        const hex = grid.hexes[(seed * 17) % grid.hexes.length].id;
        for (const terrain of TERRAIN_IDS) assert.deepEqual(boardProblems(paintHexes(map, [hex], terrain).map), [], `${at} ${terrain}`);
        const holed = removeTiles(map, grid.hexes.filter((_, i) => i % 3 === 0).map((h) => h.id));
        assert.ok(boardProblems(holed).length > 0);
        assert.deepEqual(boardProblems(fillHexes(holed, null).map), [], `${at} filled`);
      }
    }
  }
});

test('the same theme, seed and size always give the same board', () => {
  assert.deepEqual(board().board, board().board);
  assert.notDeepEqual(board().board, board({ seed: 8 }).board);
});

test('tiles are placed only where they fit, unless forced', () => {
  const map = board();
  const plain = map.hexes.find((h) => map.board!.tiles[h.id].tile === 'grass')!.id;
  const fits = tilesThatFit(map, plain);
  assert.ok(fits.some((f) => f.tile === 'camp'));
  assert.equal(placeTile(map, plain, { tile: 'camp' }).board!.tiles[plain].tile, 'camp');
  assert.throws(() => placeTile(map, plain, { tile: 'volcano' }), /does not fit/);
  assert.ok(boardProblems(placeTile(map, plain, { tile: 'volcano' }, true)).length > 0);
  assert.throws(() => placeTile(map, '99,99', { tile: 'camp' }), /Not on this board/);
});

test('a sketch becomes a board with its landmarks, and says what is wrong with a bad one', () => {
  const { map, notes } = createSketchMap({ rows: ['wwwwwww', 'wsssssw', 'wsggg.w', 'wsgggsw', 'wsssssw', 'wwwwwww'], landmarks: { '3,3': 'camp' } });
  assert.deepEqual(notes, []);
  assert.equal(map.hexes.length, 41);
  assert.equal(map.board!.tiles['3,3'].tile, 'camp');
  assert.deepEqual(boardProblems(map), []);
  assert.throws(() => createSketchMap({ rows: ['gzg'] }), /Unknown letter/);
});

test('a new design keeps hexes and stage', () => {
  const map = patchStage(board(), { light: 'night' });
  const next = rebuildBoard(map, { theme: 'frost', seed: 3 });
  assert.equal(next.hexes, map.hexes);
  assert.equal(stageOf(next).light, 'night');
  assert.equal(next.board!.theme, 'frost');
});

test('image maps stay still pictures until somebody wakes them up', () => {
  const { board: _board, stage: _stage, ...rest } = board();
  const image: MapData = rest;
  assert.equal(stageOf(image).alive, false);
  assert.throws(() => paintHexes(image, ['1,1'], 'grass'), /not a tile board/);
  assert.equal(stageOf(patchStage(image, { alive: true, weather: 'rain' })).weather, 'rain');
});

test('imported boards are cleaned', () => {
  const map = board();
  const dirty = JSON.parse(JSON.stringify(map));
  dirty.board.tiles['0,0'] = { tile: '../../secret', rot: 2 };
  dirty.board.tiles['1,0'].rot = 'x';
  dirty.stage.overlays = [{ id: 'a', source: 'javascript:alert(1)', target: { kind: 'board' } }];
  dirty.stage.light = 'disco';
  const clean = hydrateMapData(dirty);
  assert.equal(clean.board!.tiles['0,0'], undefined);
  assert.equal(clean.board!.tiles['1,0'].rot, 0);
  assert.deepEqual(clean.stage!.overlays, []);
  assert.equal(clean.stage!.light, 'day');
});

test('players never receive what is hidden or has not appeared yet', () => {
  let map = board();
  const hexId = map.hexes[20].id;
  map = saveObject(map, { object: 'chest', hexId }).map;
  map = saveObject(map, { object: 'portal', hexId, hiddenFromPlayers: true }).map;
  map = saveObject(map, { object: 'throne', hexId, turnActivation: { type: TurnActivationType.Start, startTurn: 3 } }).map;
  map = saveOverlay(map, { source: 'fire', target: { kind: 'hex', hexId }, hiddenFromPlayers: true }).map;
  const seen = (turn: number) => filterMapForPlayers(hydrateMapData(map), turn).stage!;
  assert.deepEqual(seen(1).objects.map((o) => o.object), ['chest']);
  assert.deepEqual(seen(3).objects.map((o) => o.object), ['chest', 'throne']);
  assert.deepEqual(seen(3).overlays, []);
});
