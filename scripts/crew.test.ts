import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createHexMapMcpServer } from '../mcp/createMcpServer';
import { createPlayerMcpServer } from '../mcp/createPlayerMcpServer';
import { mountCrew } from '../server/crew';
import { sessionStore } from '../server/sessionStore';
import { workspaceStore } from '../server/workspaceStore';
import { changeEquipment, sheetValues } from '../services/characterSheet';
import { buildCrew, mergeCrew, starterCrew, type Crew } from '../services/crew';
import { generateHexGrid, hydrateMapData } from '../services/hexCore';
import type { MapData } from '../types';

// The same file is godot/test_crew_v1.json in PyRats, whose tests expect the same values.
const example: { crew: Crew; values: Record<string, unknown> } = JSON.parse(readFileSync(new URL('../examples/crew-v1.json', import.meta.url), 'utf8'));
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const emptyMap = (): MapData =>
  hydrateMapData({
    name: 'Crew test',
    image: '/map.png',
    hexes: generateHexGrid(460, 360, 35),
    regions: [],
    annotations: [],
    config: { hexSize: 35, imageWidth: 460, imageHeight: 360 },
  });

test('a PyRats crew arrives with the same values and leaves unchanged', () => {
  const map = mergeCrew(emptyMap(), copy(example.crew));
  for (const c of map.characters!) assert.deepEqual(sheetValues({ ...c, stats: c.stats! }, map.items!), example.values[c.id], c.name);
  assert.deepEqual(copy(buildCrew(map)), example.crew);
  assert.deepEqual(copy(buildCrew(mergeCrew(map, copy(example.crew)))), example.crew);
});

test('merging keeps what only HexGames knows and deletes nobody', () => {
  let map = starterCrew(emptyMap());
  assert.equal(map.items!.length, 48);
  map = {
    ...map,
    characters: [
      { ...map.characters![0], id: 'char-old', voiceStyle: 'hoarse', description: 'Lore', stats: { ...map.characters![0].stats!, baseDie: '2d6' } },
      { id: 'narrator', name: 'Narrator', color: '#ffffff' },
      ...map.characters!.slice(1),
    ],
  };
  const crew = copy(example.crew);
  crew.characters = [crew.characters[0]];
  const merged = mergeCrew(map, crew);
  assert.deepEqual(merged.characters!.map((c) => c.id), map.characters!.map((c) => c.id));
  const captain = merged.characters![0];
  assert.equal(captain.voiceStyle, 'hoarse');
  assert.equal(captain.description, 'Lore');
  assert.equal(captain.stats!.baseDie, '2d6', 'several dice travel as one and are kept here');
  assert.equal(captain.condition!.wounds, 4);
  assert.equal(merged.items!.length, 49, 'only the home-made spoon is new');
  assert.deepEqual(starterCrew(merged).characters, merged.characters, 'loading the crew again changes nobody');
});

test('items are worn in their slot and only while carried', () => {
  const map = starterCrew(emptyMap());
  const [captain] = map.characters!;
  assert.equal(changeEquipment(map, captain.id, 'weapon', null).characters![0].equipment!.weapon, undefined);
  assert.throws(() => changeEquipment(map, captain.id, 'head', 'pyrats-0'), /not worn in the head/);
  assert.throws(() => changeEquipment(map, captain.id, 'weapon', 'pyrats-1'), /does not carry/);
  const without = { ...captain, stats: captain.stats!, inventory: [] };
  assert.equal(sheetValues(without, map.items!).attributes.strength, captain.stats!.strength);
});

test('HTTP and MCP share one crew, guarded by the Game Master', async () => {
  let allowed = false;
  const app = express();
  app.use(express.json());
  mountCrew(app, () => allowed);
  const listener = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => listener.once('listening', resolve));
  const url = `http://127.0.0.1:${(listener.address() as AddressInfo).port}/api/play/crew`;
  const post = (body: unknown) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const connect = async (server: ReturnType<typeof createHexMapMcpServer>) => {
    const [mine, theirs] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'crew-test', version: '1' });
    await server.connect(theirs);
    await client.connect(mine);
    return client;
  };
  const gm = await connect(createHexMapMcpServer());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await gm.callTool({ name, arguments: args });
    const [{ text }] = result.content as { text: string }[];
    assert.ok(!result.isError, text);
    return JSON.parse(text);
  };
  try {
    assert.equal((await fetch(url)).status, 403);
    allowed = true;
    assert.equal((await fetch(url)).status, 409, 'no map open');
    workspaceStore.replaceFromSync(emptyMap());
    const start = await (await fetch(url)).json();
    assert.deepEqual(start.crew.characters, []);
    const saved = await post({ revision: start.revision, crew: example.crew });
    assert.equal(saved.status, 200);
    assert.deepEqual((await saved.json()).crew, example.crew);
    assert.equal((await post({ revision: start.revision, crew: example.crew })).status, 409);

    const now = await call('get_crew');
    assert.deepEqual(now.crew, example.crew);
    const broken = copy(now);
    broken.crew.items = [];
    assert.equal((await post(broken)).status, 400);
    broken.crew = copy(now.crew);
    broken.crew.characters[0].stats.baseDie = 'd7';
    assert.equal((await post(broken)).status, 400);

    await call('change_equipment', { characterId: 'pyrats-crew-0', slot: 'weapon', itemId: null });
    assert.equal((await call('get_crew')).crew.characters[0].equipment.weapon, undefined);
    await call('undo');
    assert.deepEqual((await call('get_crew')).crew, example.crew);

    const { token } = sessionStore.join(sessionStore.getRoomCode(), 'Crew player');
    const player = await connect(createPlayerMcpServer(token) as ReturnType<typeof createHexMapMcpServer>);
    const names = (await player.listTools()).tools.map((tool) => tool.name);
    for (const name of ['get_crew', 'change_crew', 'load_pyrats_crew', 'change_equipment']) assert.ok(!names.includes(name), name);
    await player.close();
  } finally {
    await gm.close();
    listener.close();
  }
});
