import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createHexMapMcpServer } from './createMcpServer';
import { createPlayerMcpServer } from './createPlayerMcpServer';
import { sessionStore } from '../server/sessionStore';

async function connectTo(server: McpServer) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'adventure-content-test', version: '1' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.equal(Boolean(result.isError), false, JSON.stringify(result.content));
  assert.ok(Array.isArray(result.content));
  const content = result.content[0];
  assert.ok(content?.type === 'text');
  return JSON.parse(content.text);
}

// Uses the actual MCP tools in an isolated process; never connects to a live campaign.
test('HexGames MCP authors area events and a carried item without leaking master data', async () => {
  const gmServer = createHexMapMcpServer();
  const gm = await connectTo(gmServer);
  let playerServer: McpServer | undefined;
  let player: Client | undefined;
  const eventIds: Record<string, string> = {};
  try {
    await call(gm, 'create_map', { name: 'Isla de prueba MCP', width: 240, height: 240, hexSize: 24, maxTurn: 6 });
    for (const row of [
      { title: 'Puerta', category: 'Point of Interest', turnActivation: { type: 'permanent' } },
      { title: 'Cofre', category: 'Resource', turnActivation: { type: 'exact', startTurn: 2 } },
      { title: 'Rival', category: 'Enemy', turnActivation: { type: 'start', startTurn: 3 } },
      { title: 'Paso', category: 'Terrain', turnActivation: { type: 'range', startTurn: 2, endTurn: 4 } },
      { title: 'Pista de búsqueda', category: 'Objective', turnActivation: { type: 'interval', startTurn: 1, endTurn: 5, interval: 2 } },
      { title: 'Trampa secreta', category: 'Danger', hiddenFromPlayers: true, turnActivation: { type: 'permanent' } },
    ]) {
      const args = { hexId: '1,1', text: 'Contenido del escenario de prueba', ...row };
      const { created } = await call(gm, 'create_event', args);
      assert.equal(created.category, row.category);
      assert.equal(created.hexId, '1,1');
      eventIds[row.title] = created.id;
      const matching = await call(gm, 'list_events', { category: row.category, hexId: '1,1' });
      assert.deepEqual(matching.events.map((event: { id: string }) => event.id), [created.id]);
    }
    const turnSequence = [
      ['Pista de búsqueda', 'Puerta'],
      ['Cofre', 'Paso', 'Puerta'],
      ['Paso', 'Pista de búsqueda', 'Puerta', 'Rival'],
      ['Paso', 'Puerta', 'Rival'],
      ['Pista de búsqueda', 'Puerta', 'Rival'],
      ['Puerta', 'Rival'],
    ];
    for (const [i, expected] of turnSequence.entries()) {
      const { visibleEvents } = await call(gm, 'get_player_view', { turn: i + 1 });
      assert.deepEqual(visibleEvents.map((e: { title: string }) => e.title).sort(), expected.sort(), `visibility on turn ${i + 1}`);
    }
    const repeated = await call(gm, 'list_events', { turn: 3, onlyTriggeringOnTurn: true });
    assert.deepEqual(repeated.events.map((e: { title: string }) => e.title).sort(), ['Pista de búsqueda', 'Rival']);

    await call(gm, 'link_events', { sourceEventId: eventIds.Puerta, targetEventIds: [eventIds.Cofre], mode: 'add', decision: 'Al abrir la puerta' });
    const inspected = await call(gm, 'inspect_hex', { hexId: '1,1' });
    const door = inspected.events.find((event: {id:string}) => event.id === eventIds.Puerta);
    assert.deepEqual(door.linkedEventIds, [eventIds.Cofre]);
    assert.equal(door.linkLabels[eventIds.Cofre], 'Al abrir la puerta');

    const item = (await call(gm, 'create_item', { name: 'Llave del puente', tags: ['llave'], description: 'Objeto de prueba' })).created;
    const castMember = (await call(gm, 'create_character', { name: 'Rata guardiana de prueba' })).created;
    const carried = await call(gm, 'change_inventory', { characterId: castMember.id, itemId: item.id, quantity: 2 });
    assert.deepEqual(carried.inventory, [{ itemId: item.id, quantity: 2 }]);
    const catalog = await call(gm, 'list_items', { tag: 'llave' });
    assert.deepEqual(catalog.items[0].carriedBy, [{ characterId: castMember.id, name: castMember.name, quantity: 2 }]);

    await call(gm, 'set_active_turn', { currentTurn: 1 });
    const { token } = sessionStore.join(sessionStore.getRoomCode(), 'Player fixture');
    playerServer = createPlayerMcpServer(token);
    player = await connectTo(playerServer);
    const tools = (await player.listTools()).tools.map((tool) => tool.name);
    for (const tool of ['create_event', 'create_item', 'change_inventory', 'act_pyrats_game']) {
      assert.ok(!tools.includes(tool), `player MCP must not expose ${tool}`);
    }
    const beforeChest = await call(player, 'inspect_hex', { hexId: '1,1' });
    const visibleDoorBefore = beforeChest.events.find((event: { id: string }) => event.id === eventIds.Puerta);
    assert.deepEqual(visibleDoorBefore.linkedEventIds, [], 'locked follow-up ID is not yet visible');
    assert.ok(!('linkLabels' in visibleDoorBefore), 'master-only decision text is filtered');
    await call(gm, 'set_active_turn', { currentTurn: 2 });

    const firstView = await call(player, 'inspect_hex', { hexId: '1,1' });
    assert.deepEqual(firstView.events.map((e: { title: string }) => e.title).sort(), ['Cofre', 'Paso', 'Puerta']);
    assert.ok(!JSON.stringify(firstView).includes('Llave del puente'));
    await call(gm, 'update_event', { eventId: eventIds['Trampa secreta'], hiddenFromPlayers: false, status: 'active' });
    const revealedView = await call(player, 'inspect_hex', { hexId: '1,1' });
    assert.ok(revealedView.events.some((event: { id: string }) => event.id === eventIds['Trampa secreta']));
    await call(gm, 'update_event', { eventId: eventIds['Trampa secreta'], status: 'cancelled' });
    const cancelledView = await call(player, 'inspect_hex', { hexId: '1,1' });
    assert.ok(!cancelledView.events.some((event: { id: string }) => event.id === eventIds['Trampa secreta']));
  } finally {
    await Promise.allSettled([gm.close(), gmServer.close(), player?.close(), playerServer?.close()]);
  }
});
