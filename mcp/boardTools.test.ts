import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createHexMapMcpServer } from './createMcpServer';
import { createPlayerMcpServer } from './createPlayerMcpServer';
import { sessionStore } from '../server/sessionStore';
import { workspaceStore } from '../server/workspaceStore';
import { boardProblems } from '../services/tiles/boardOps';
import { filterMapForPlayers } from '../services/playerView';

async function connectTo(server: McpServer) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'board-test', version: '1' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

async function raw(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const content = (result.content as { type: string; text: string }[])[0];
  return { failed: Boolean(result.isError), text: content.text };
}
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const { failed, text } = await raw(client, name, args);
  assert.equal(failed, false, text);
  return JSON.parse(text);
}

// Uses the actual MCP tools in an isolated process; never connects to a live campaign.
test('an agent designs, edits and animates a tile board, and players do not see what is hidden', async () => {
  const gmServer = createHexMapMcpServer();
  const gm = await connectTo(gmServer);
  let playerServer: McpServer | undefined;
  let player: Client | undefined;
  const openMap = () => { const { mapData } = workspaceStore.getSnapshot(); assert.ok(mapData); return mapData; };
  const problems = () => boardProblems(openMap());
  try {
    await call(gm, 'create_tile_board', { theme: 'overworld', seed: 7, name: 'Board fixture' });
    assert.deepEqual(problems(), []);

    // Painting keeps every tile fitting, and is one step in the shared history.
    const before = openMap().board!.tiles;
    await call(gm, 'paint_board_terrain', { hexIds: ['5,5', '6,5'], terrain: 'lava' });
    assert.deepEqual(problems(), []);
    assert.notDeepEqual(openMap().board!.tiles, before);
    await call(gm, 'undo');
    assert.deepEqual(openMap().board!.tiles, before);

    // Every tile listed as fitting is accepted; one that does not fit is refused.
    const { tiles } = await call(gm, 'list_fitting_tiles', { hexId: '5,5' });
    assert.ok(tiles.length > 0);
    await call(gm, 'place_tile', { hexId: '5,5', tile: tiles[0].id, rotation: tiles[0].rotations[0] });
    assert.deepEqual(problems(), []);
    assert.equal((await raw(gm, 'place_tile', { hexId: '0,0', tile: 'volcano' })).failed, true);

    // Unknown names and out-of-range values never reach the board.
    const { version } = workspaceStore.getSnapshot();
    for (const [name, args] of [
      ['play_board_effect', { effect: 'nope' }],
      ['save_board_overlay', { source: 'nope' }],
      ['set_board_stage', { wind: 4 }],
      ['paint_board_terrain', { hexIds: ['5,5'], terrain: 'cheese' }],
      ['set_tile_look', { hexIds: ['5,5'], opacity: -1 }],
    ] as const) assert.equal((await raw(gm, name, args)).failed, true, name);
    assert.equal(workspaceStore.getSnapshot().version, version);

    await call(gm, 'set_board_stage', { light: 'night', weather: 'storm', entrance: { style: 'spiral' } });
    await call(gm, 'save_board_object', { object: 'chest', hexId: '4,4', name: 'Open chest' });
    await call(gm, 'save_board_object', { object: 'throne', hexId: '3,4', name: 'Secret throne', hiddenFromPlayers: true });
    await call(gm, 'save_board_overlay', { source: 'fire', target: { kind: 'hex', hexId: '4,4' }, name: 'Open fire' });
    await call(gm, 'save_board_overlay', { source: 'portal', target: { kind: 'hex', hexId: '3,4' }, name: 'Secret portal', hiddenFromPlayers: true });
    await call(gm, 'save_board_zone', { kind: 'fire', hexIds: ['4,4', '5,4'], name: 'Open blaze' });
    const secret = await call(gm, 'save_board_zone', { kind: 'poison', hexIds: ['3,4'], name: 'Secret fumes', hiddenFromPlayers: true });
    assert.deepEqual((await call(gm, 'inspect_hex', { hexId: '3,4' })).ground.zones, ['poison']);
    assert.equal((await raw(gm, 'save_board_zone', { kind: 'cheese', hexIds: ['3,4'] })).failed, true);
    assert.equal((await raw(gm, 'save_board_zone', { kind: 'fire' })).failed, true);
    assert.equal(openMap().stage!.zones!.find((z) => z.id === secret.zone.id)?.hiddenFromPlayers, true);
    await call(gm, 'draw_board_line', { hexIds: ['2,2', '5,2'], line: 'rampart' });
    assert.ok(Object.values(openMap().board!.tiles).some((p) => p.tile.startsWith('rampart')));
    assert.deepEqual(problems(), []);
    assert.equal((await raw(gm, 'draw_board_line', { hexIds: ['2,2', '5,2'], line: 'cheese' })).failed, true);
    await call(gm, 'play_board_effect', { effect: 'meteor', hexId: '5,5' });
    const snapshot = workspaceStore.getSnapshot();
    assert.equal(openMap().stage?.light, 'night');
    assert.equal(snapshot.uiState.boardEffect?.kind, 'meteor');

    const shown = JSON.stringify(filterMapForPlayers(openMap(), snapshot.uiState.currentTurn));
    assert.ok(shown.includes('Open chest') && shown.includes('Open fire'));
    assert.ok(!shown.includes('Secret throne') && !shown.includes('Secret portal'));

    const { token } = sessionStore.join(sessionStore.getRoomCode(), 'Player fixture');
    playerServer = createPlayerMcpServer(token);
    player = await connectTo(playerServer);
    const names = (await player.listTools()).tools.map((tool) => tool.name);
    assert.deepEqual(names.filter((name) => /board|tile/.test(name)), []);
    assert.ok(!JSON.stringify(await call(player, 'get_table_state')).includes('Secret'));
  } finally {
    await Promise.allSettled([gm.close(), gmServer.close(), player?.close(), playerServer?.close()]);
  }
});
