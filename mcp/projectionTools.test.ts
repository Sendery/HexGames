import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join as pathJoin } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { generateHexGrid } from '../services/hexCore';

const fixtureKey = 'projection-mcp-test-only';
const httpHeaders = { 'Content-Type': 'application/json', 'X-GM-Key': fixtureKey };

async function freePort(): Promise<number> {
  const net = createServer().listen(0, '127.0.0.1');
  await once(net, 'listening');
  const addr = net.address();
  if (!addr || typeof addr === 'string') throw new Error('test port missing');
  await new Promise<void>((resolve, reject) => net.close((err) => err ? reject(err) : resolve()));
  return addr.port;
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill();
  await exited;
}

test('HTTP and bridged stdio MCP share projection, game and adventure rules; player scope stays read-only', { timeout: 60000 }, async () => {
  const tmp = await mkdtemp(pathJoin(tmpdir(), 'hexgames-projection-test-'));
  const preventPublicListen = pathJoin(tmp, 'loopback.cjs');
  await writeFile(preventPublicListen, `const net = require('node:net');
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  if (args[1] === '0.0.0.0') args[1] = '127.0.0.1';
  return listen.apply(this, args);
};`);

  const port = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  const server = spawn(process.execPath, ['--import', 'tsx', '--require', preventPublicListen, 'server.ts'], {
    env: { ...process.env, PORT: String(port), NGINX_PORT: '', NODE_ENV: 'production', HEXMAP_GM_KEY: fixtureKey },
    stdio: 'ignore',
    windowsHide: true,
  });
  const remote = new Client({ name: 'projection-http-fixture', version: '1' });
  const stdio = new Client({ name: 'projection-stdio-fixture', version: '1' });
  const readOnly = new Client({ name: 'projection-player-fixture', version: '1' });
  try {
    let ready = false;
    for (let i = 0; i < 50 && !ready; i++) {
      ready = await fetch(origin + '/api/workspace', { signal: AbortSignal.timeout(600) })
        .then((r) => r.ok, () => false);
      if (!ready) await sleep(100);
    }
    assert.ok(ready, 'isolated HexGames server started');

    const workspace = await fetch(origin + '/api/workspace', {
      method: 'POST', headers: httpHeaders,
      body: JSON.stringify({ mapData: {
        name: 'Isla de prueba',
        image: 'data:image/png;base64,AA==',
        config: { imageWidth: 180, imageHeight: 120, hexSize: 20, orientation: 'pointy' },
        hexes: generateHexGrid(180, 120, 20, 'pointy'),
        regions: [],
        annotations: [
          { id: 'public', title: 'Bridge', text: 'Public', category: 'Point of Interest', hexId: '1,1', turnActivation: { type: 'start', startTurn: 2 } },
          { id: 'private', title: 'Hidden', text: 'Private fixture', category: 'Point of Interest', hexId: '1,1', hiddenFromPlayers: true, turnActivation: { type: 'start', startTurn: 2 } },
        ],
      }, uiState: { currentTurn: 1 } }),
    });
    assert.equal(workspace.status, 200);
    const opts = { timeout: 5000 };
    await remote.connect(new StreamableHTTPClientTransport(new URL('/mcp', origin)), opts);
    await stdio.connect(new StdioClientTransport({
      command: process.execPath, args: ['--import', 'tsx', 'mcp/stdio.ts'],
      env: { PORT: String(port), NGINX_PORT: '' }, stderr: 'ignore',
    }), opts);

    const list = await remote.listTools();
    for (const name of ['get_projection_state', 'send_projection_effect', 'set_projection_rules', 'get_pyrats_game', 'act_pyrats_game']) {
      assert.ok(list.tools.some((tool) => tool.name === name), `registered ${name}`);
    }

    async function call(client: Client, name: string, args: Record<string, unknown>, isError = false) {
      const result = await client.callTool({ name, arguments: args }, undefined, opts);
      assert.equal(Boolean(result.isError), isError);
      assert.ok(Array.isArray(result.content));
      const first = result.content[0];
      assert.ok(first?.type === 'text');
      return JSON.parse(first.text);
    }
    const snap = await (await fetch(origin + '/api/workspace')).json();
    const adventureId: string = snap.mapData.adventureId;
    assert.match(adventureId, /^[0-9a-f]{32}$/);
    const originalRules = await call(remote, 'get_adventure_rules', { adventureId });
    const starter = await call(stdio, 'change_adventure_rules', { adventureId, revision: originalRules.revision, action: { kind: 'starter' } });
    assert.equal(starter.rules.length, 7);
    assert.deepEqual(await call(remote, 'get_adventure_rules', { adventureId }), starter);
    const paired = await fetch(origin + '/api/play/pair', { method: 'POST', headers: httpHeaders });
    assert.equal(paired.status, 201);
    const { key: playKey } = await paired.json();
    const mobileHeaders = { 'Content-Type': 'application/json', 'X-Play-Key': playKey };
    const rulesUrl = origin + '/api/play/rules';
    assert.equal((await fetch(rulesUrl + '?adventureId=' + adventureId)).status, 403);
    assert.equal((await fetch(rulesUrl + '?adventureId=' + '0'.repeat(32), {headers:mobileHeaders})).status, 409);
    assert.deepEqual(await (await fetch(rulesUrl + '?adventureId=' + adventureId, {headers:mobileHeaders})).json(), starter);
    const modify = (revision: string, action: Record<string, unknown>, headers = mobileHeaders) => fetch(rulesUrl, {
      method:'POST', headers, body: JSON.stringify({ adventureId, revision, action }),
    });
    const movement = starter.rules[0];
    const change = {kind:'update', ruleId:movement.id, rule:{description:'Movimiento de ensayo'}};
    assert.equal((await modify(originalRules.revision, change)).status, 409);
    assert.equal((await modify(starter.revision, change, {'Content-Type':'application/json','X-Play-Key':'wrong'})).status, 403);
    const updated = await (await modify(starter.revision, change)).json();
    assert.equal(updated.rules[0].description, 'Movimiento de ensayo');
    assert.deepEqual(await call(stdio, 'get_adventure_rules', { adventureId }), updated);
    const privateRule = await call(remote, 'create_rule', {name:'Secreto para el máster', description:'No debe llegar al jugador', isActive:false});
    assert.ok(privateRule.created.id);
    const nowRules = await call(stdio, 'get_adventure_rules', { adventureId });
    assert.equal(nowRules.rules.length, 8);
    assert.equal((await modify(updated.revision, change)).status, 409);
    // Browser workspace writes cannot silently overwrite a mobile rule change.
    const browserSave = (ruleSync: string, mapData: unknown) =>
      fetch(origin + '/api/workspace', {method:'POST', headers:httpHeaders, body:JSON.stringify({ruleSync,mapData})});
    assert.equal((await browserSave(updated.revision, snap.mapData)).status, 409);
    const latestMap = (await (await fetch(origin + '/api/workspace')).json()).mapData;
    latestMap.rules[0].description = 'Movimiento de ensayo';
    latestMap.rules[0].examples.push('Ejemplo añadido en HexGames.');
    const savedInBrowser = await browserSave(nowRules.revision, latestMap);
    assert.equal(savedInBrowser.status, 200);
    assert.equal((await browserSave('preserve', snap.mapData)).status, 200);
    const afterBrowser = await (await fetch(rulesUrl + '?adventureId=' + adventureId, {headers:mobileHeaders})).json();
    assert.equal(afterBrowser.rules[0].examples[0], 'Ejemplo añadido en HexGames.');
    if (process.env.PYRATS_TEST_GODOT && process.env.PYRATS_TEST_PROJECT) {
      const fixture = pathJoin(tmp, 'adventure.json');
      const map = (await (await fetch(origin + '/api/workspace')).json()).mapData;
      await writeFile(fixture, JSON.stringify({...map, image:'/fixture.png'}));
      const clientResult = execFileSync(process.env.PYRATS_TEST_GODOT, [
        '--headless', '--path', process.env.PYRATS_TEST_PROJECT, '--script', 'res://test_adventure_rules_live.gd', '--',
        origin, playKey, fixture, pathJoin(tmp, 'mobile-archive'),
      ], { encoding:'utf8', windowsHide:true, timeout:30000 });
      assert.match(clientResult, /versioned offline copies OK/);
      const afterGodot = await call(remote, 'get_adventure_rules', { adventureId });
      assert.ok(afterGodot.rules.some((r: {name:string}) => r.name === 'Regla escrita en Godot'));
    }
    const imported = await call(remote, 'get_pyrats_game', {});
    assert.equal(imported.started, false, 'reading the fixture does not start a game');
    const setup = await call(stdio, 'act_pyrats_game', { action: {
      kind: 'setup',
      pieces: [
        { id: 'hero', name: 'Test hero', side: 'hero', hexId: '1,1', hp: 5, die: 6 },
        { id: 'guard', name: 'Test guard', side: 'enemy', hexId: '2,2', hp: 4, die: 8 },
      ],
    } });
    assert.equal(setup.ok, true);
    assert.deepEqual(await call(remote, 'get_pyrats_game', {}), setup.state);
    const moves = await call(remote, 'act_pyrats_game', { action: { kind: 'move', id: 'hero', to: '1,2' } });
    assert.equal(moves.ok, true);
    assert.equal(moves.state.pieces.find((piece: { id: string }) => piece.id === 'hero').hexId, '1,2');
    assert.deepEqual(await call(stdio, 'get_pyrats_game', {}), moves.state);
    const posted = await fetch(origin + '/api/play/actions', {
      method: 'POST', headers: httpHeaders,
      body: JSON.stringify({kind:'note',text:'UI fixture note'}),
    });
    assert.ok(posted.ok);
    const noteByUi = await call(remote, 'get_pyrats_game', {});
    assert.equal(noteByUi.log.at(-1)?.text, 'UI fixture note');
    const denied = await fetch(origin + '/api/play/actions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({kind:'next'}),
    });
    assert.ok([401,403].includes(denied.status));

    const attack = await call(stdio, 'act_pyrats_game', { action: { kind: 'attack', id: 'hero', target: 'guard' } });
    assert.equal(attack.ok, true);
    assert.equal(attack.state.attacked, true);
    const dice = attack.state.log.findLast((event: {kind:string}) => event.kind === 'attack');
    assert.ok(dice.roll >= 1 && dice.roll <= 6);
    assert.equal((await call(remote, 'act_pyrats_game', { action: { kind: 'attack', id: 'hero', target: 'guard' } }, true)).ok, false);
    const retreat = await call(remote, 'act_pyrats_game', { action: { kind: 'retreat', id: 'guard' } });
    assert.equal(retreat.state.result, 'victory');
    const finish = await call(stdio, 'act_pyrats_game', { action: { kind: 'finish', text: 'Ends the isolated MCP fixture.' } });
    assert.equal(finish.state.result, 'closed');
    assert.deepEqual(await call(remote, 'get_pyrats_game', {}), finish.state);

    const before = await call(remote, 'get_projection_state', {});
    assert.equal(before.board.name, 'Isla de prueba');
    assert.equal((await call(stdio, 'send_projection_effect', {
      command: { kind: 'birds', hexId: '1,1' },
    })).ok, true);
    assert.deepEqual((await call(remote, 'get_projection_state', { after: before.cursor })).effects.map((e: { kind: string }) => e.kind), ['birds']);
    assert.equal((await call(stdio, 'set_projection_rules', {
      rules: [{ on: 'reveal', annotationId: 'private', kind: 'birds', hexId: '1,1' }],
    }, true)).ok, false);
    assert.equal((await call(remote, 'set_projection_rules', {
      rules: [{ on: 'reveal', annotationId: 'public', kind: 'burst', hexId: '1,1' }],
    })).ok, true);

    const pair = await fetch(origin + '/api/projection/pair', { method: 'POST', headers: httpHeaders });
    assert.equal(pair.status, 201);
    const secret = await pair.json();
    assert.notEqual(secret.key, secret.observerKey);
    const observer = { 'X-Projection-Observer': secret.observerKey };
    const manual = { 'Content-Type': 'application/json', 'X-Projection-Key': secret.key };
    assert.equal((await fetch(origin + '/api/projection/state', { headers: manual })).status, 403);
    assert.equal((await fetch(origin + '/api/projection/effects', {
      method: 'POST', headers: observer,
    })).status, 403);
    assert.equal((await fetch(origin + '/api/projection/effects', {
      method: 'POST', headers: manual, body: JSON.stringify({kind:'ambient',enabled:false}),
    })).status, 202);

    assert.equal((await fetch(origin + '/api/workspace', {
      method: 'POST', headers: httpHeaders, body: JSON.stringify({uiState:{currentTurn:2}}),
    })).status, 200);
    const observed = await (await fetch(origin + '/api/projection/state?after=' + before.cursor, { headers: observer })).json();
    assert.equal(observed.ambient, false);
    assert.deepEqual(observed.effects.map((e: { kind: string }) => e.kind), ['birds', 'burst']);
    assert.ok(!('rules' in observed));
    assert.ok(!JSON.stringify(observed).includes('Private fixture'));

    const room = await (await fetch(origin + '/api/session', { headers: httpHeaders })).json();
    const join = await fetch(origin + '/api/table/join', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({code:room.roomCode,name:'MCP player fixture'}),
    });
    assert.equal(join.status, 200);
    const player = await join.json();
    const playerEndpoint = new URL('/mcp/player', origin);
    playerEndpoint.searchParams.set('token', player.token);
    await readOnly.connect(new StreamableHTTPClientTransport(playerEndpoint), opts);
    assert.ok(!(await readOnly.listTools()).tools.some((tool) => tool.name.includes('adventure_rules')));
    const visibleRules = await call(readOnly, 'list_rules', {});
    assert.doesNotMatch(JSON.stringify(visibleRules), /Secreto para el máster/);
    assert.match(JSON.stringify(visibleRules), /Movimiento de ensayo/);
    assert.ok(!(await readOnly.listTools()).tools.some((tool) => tool.name.includes('projection') || tool.name.includes('pyrats_game')));
  } finally {
    await Promise.allSettled([remote.close(), stdio.close(), readOnly.close()]);
    await stop(server);
    await rm(tmp, { recursive: true, force: true });
  }
});
