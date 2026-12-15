import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { mountAdventureImports } from '../server/adventureImport';

test('adventure import is created by the master and expires without changing the map', async () => {
  let now = 100000;
  const app = express();
  app.use(express.json());
  mountAdventureImports(app, (req) => req.get('X-GM-Key') === 'test-master', (map) => map, () => now);
  const listener = app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  try {
    const addr = listener.address();
    if (!addr || typeof addr === 'string') throw new Error('address missing');
    const origin = 'http://127.0.0.1:' + addr.port;
    const map = {name: 'Isla', image:'data:image/png;base64,AA==', config:{imageWidth:80,imageHeight:60},
      hexes:[], regions:[], annotations:[{title:'Clue hidden in fixture'}], chapters:[{title:'Cuevas'}]};
    const create = (key?: string) => fetch(origin + '/api/adventure/import', {
      method:'POST', headers:{'Content-Type':'application/json', ...(key ? {'X-GM-Key':key} : {})}, body:JSON.stringify({map}),
    });
    assert.equal((await create()).status, 403);
    const created = await create('test-master');
    assert.equal(created.status, 201);
    assert.equal(created.headers.get('Cache-Control'), 'no-store');
    const {path, expiresAt} = await created.json();
    assert.match(path, /^\/api\/adventure\/import\/[A-Za-z0-9_-]{32}$/);
    const preview = await fetch(origin+path);
    const html = await preview.text();
    assert.match(html, /Importar historia en PyRats/);
    assert.doesNotMatch(html, /Clue hidden in fixture/);
    const read = await fetch(origin+path, {headers:{Accept:'application/json'}});
    assert.equal(read.status, 200);
    assert.deepEqual(await read.json(), map);
    const download = await fetch(origin+path+'?download=1');
    assert.match(download.headers.get('Content-Disposition') ?? '', /attachment/);
    assert.deepEqual(await download.json(), map);
    now = expiresAt;
    assert.equal((await fetch(origin+path, {headers:{Accept:'application/json'}})).status, 404);
  } finally { listener.closeAllConnections(); listener.close(); }
});
