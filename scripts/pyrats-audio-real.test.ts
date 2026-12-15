import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { generateHexGrid } from '../services/hexCore';
import { audioGate } from './pyrats-audio-tailcat.mjs';

const workerURL=process.env.PYRATS_AUDIO_WORKER_URL;
const workerToken=process.env.PYRATS_AUDIO_WORKER_TOKEN;
const speechSample=process.env.PYRATS_AUDIO_MIXED_SAMPLE;

function unpackWav(buf:Buffer) {
  assert.equal(buf.toString('ascii',0,4),'RIFF');
  assert.equal(buf.toString('ascii',8,12),'WAVE');
  for(let i=12;i+8<=buf.length;){
    const type=buf.toString('ascii',i,i+4), count=buf.readUInt32LE(i+4), start=i+8;
    assert.ok(start+count<=buf.length);
    if(type==='fmt ') {
      assert.equal(buf.readUInt16LE(start),1);
      assert.equal(buf.readUInt16LE(start+2),1);
      assert.equal(buf.readUInt32LE(start+4),16000);
      assert.equal(buf.readUInt16LE(start+14),16);
    }
    if(type==='data') return new Uint8Array(buf.subarray(start,start+count));
    i=start+count+(count%2);
  }
  throw Error('WAV has no data chunk');
}

test('real local models through HexGames and its restricted Tailcat ingress', {
  timeout:80000, skip:!(workerURL && workerToken && speechSample)
},async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'pyrats-model-e2e-'));
  const confine=join(tmp,'loopback.cjs');
  await writeFile(confine,`const net=require('node:net'); const original=net.Server.prototype.listen;
net.Server.prototype.listen=function(...a){if(a[1]==='0.0.0.0')a[1]='127.0.0.1';return original.apply(this,a)};`);
  const slot=createServer().listen(0,'127.0.0.1');
  await once(slot,'listening');
  const addr=slot.address();
  assert.ok(addr&&typeof addr!=='string');
  await new Promise<void>(r=>slot.close(()=>r()));
  const origin='http://127.0.0.1:'+addr.port;
  const gate=audioGate(addr.port).listen(0,'127.0.0.1');
  await once(gate,'listening');
  const gateAddr=gate.address();
  assert.ok(gateAddr && typeof gateAddr !== 'string');
  const audio='http://127.0.0.1:'+gateAddr.port;
  const key='pyrats-local-model-fixture-gm';
  const gm={'X-GM-Key':key,'Content-Type':'application/json'};
  const server=spawn(process.execPath,['--import','tsx','--require',confine,'server.ts'],{
    env:{...process.env,PORT:String(addr.port),NGINX_PORT:'',NODE_ENV:'production',HEXMAP_GM_KEY:key},
    stdio:'ignore',windowsHide:true,
  });
  let recording='',mobile:Record<string,string>={};
  try {
    let ready=false;
    for(let i=0;i<80;i++){
      ready=await fetch(origin+'/api/audio/status',{headers:gm}).then(r=>r.ok,()=>false);
      if(ready) break;
      await sleep(100);
    }
    assert.ok(ready);
    assert.deepEqual(await (await fetch(origin+'/api/audio/status',{headers:gm})).json(),{enabled:true,available:true});
    const save=await fetch(origin+'/api/workspace',{
      method:'POST',headers:gm,body:JSON.stringify({mapData:{
        name:'Voces simuladas',image:'data:image/png;base64,AA==',regions:[],annotations:[],
        config:{imageWidth:120,imageHeight:100,hexSize:20,orientation:'pointy'},
        hexes:generateHexGrid(120,100,20,'pointy'),
      }}),
    });
    assert.equal(save.status,200);
    const pair=await fetch(audio+'/api/play/pair',{method:'POST',headers:gm});
    assert.equal(pair.status,201);
    mobile={'X-Play-Key':(await pair.json()).key,'Content-Type':'application/json'};
    const start=await fetch(audio+'/api/audio/session',{method:'POST',headers:mobile,body:'{"consented":true}'});
    assert.equal(start.status,201);
    recording=(await start.json()).id;
    const endpoint=audio+'/api/audio/session/'+recording+'/chunks/0';
    const raw=unpackWav(await readFile(speechSample!));
    const begin=performance.now();
    const uploaded=await fetch(endpoint,{method:'POST',headers:{...mobile,'Content-Type':'application/octet-stream'},body:raw});
    assert.equal(uploaded.status,202);
    let final=null;
    for(let i=0;i<220;i++){
      const reply=await fetch(endpoint,{headers:mobile});
      assert.equal(reply.status,200);
      const state=await reply.json();
      assert.doesNotMatch(JSON.stringify(state),/leche/i,'out-of-game speech must not be sent over the ingress');
      if(state.status==='done'){ final=state;break; }
      assert.notEqual(state.status,'error');
      await sleep(200);
    }
    assert.ok(final);
    assert.equal(final.classification,'game');
    assert.match(final.refined,/Bigotes.*cofre/i);
    console.log('Recorded gameplay-only, offline, after '+Math.round(performance.now()-begin)+' ms. Matched Bigotes/cofre; unrelated sample blocked.');
    assert.equal((await fetch(audio+'/api/workspace',{headers:gm})).status,404);
    assert.equal((await fetch(audio+'/api/audio/session/'+recording,{method:'DELETE',headers:mobile})).status,200);
    assert.equal((await fetch(endpoint,{headers:mobile})).status,404);
    recording='';
  } finally{
    if(recording) await fetch(audio+'/api/audio/session/'+recording,{method:'DELETE',headers:mobile}).catch(()=>{});
    if(server.exitCode===null && server.signalCode===null){const exited=once(server,'exit');server.kill();await exited;}
    await new Promise<void>(r=>gate.close(()=>r()));
    await rm(tmp,{recursive:true,force:true});
  }
});
