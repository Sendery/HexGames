import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import express from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { generateHexGrid } from '../services/hexCore';

const fixtureKey='audio-gm-fixture-only';
const workerKey='audio-worker-fixture-only';
const gm={'X-GM-Key':fixtureKey,'Content-Type':'application/json'};

test('isolated HexGames audio HTTP and MCP preserve consent, redact mixed speech, and enforce room pairing', {timeout:30000}, async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'hexgames-audio-test-'));
  const confine=join(tmp,'loopback.cjs');
  await writeFile(confine,`const net=require('node:net'); const original=net.Server.prototype.listen;
net.Server.prototype.listen=function(...a){if(a[1]==='0.0.0.0')a[1]='127.0.0.1';return original.apply(this,a)};`);
  const fixture=express();
  const active=new Set<string>();
  const rooms:string[]=[];
  const lengths:number[]=[];
  let nextId=0;
  fixture.get('/health',(_req,res)=>{res.json({ok:true});});
  fixture.use('/api', (req,res,next)=>{
    if (req.get('Authorization')==='Bearer '+workerKey) next();
    else res.sendStatus(403);
  });
  fixture.post('/api/session',express.json(),(req,res)=>{
    assert.equal(req.body.consented,true);
    rooms.push(req.body.room);
    const id='fixture_'+(++nextId);
    active.add(id);
    res.status(201).json({id});
  });
  fixture.delete('/api/session/:id',(req,res)=>{
    if (!active.delete(req.params.id)) {res.status(404).json({error:'not found'});return;}
    res.sendStatus(204);
  });
  fixture.post('/api/session/:id/chunks/:seq',express.raw({type:'application/octet-stream'}),(req,res)=>{
    if (!active.has(req.params.id)) {res.status(404).json({error:'not found'});return;}
    lengths.push(req.body.length);
    res.status(202).json({status:'queued',seq:Number(req.params.seq),classification:null,quick:'raw conversation'});
  });
  fixture.get('/api/session/:id/chunks/:seq',(req,res)=>{
    if (!active.has(req.params.id)) {res.status(404).json({error:'not found'});return;}
    const seq=Number(req.params.seq);
    if (seq===1 || seq===2) {
      res.json({status:'quick',seq,classification:null,
        quick:'private raw conversation',refined:'private raw final',
        gameText:'must not appear before final',quickGameText:seq===1 ? 'Saco la llave':'  '});
      return;
    }
    if (seq===3) {
      res.json({status:'done',seq,classification:'unrelated',quickGameText:'Withdrawn draft',
        quick:'private raw conversation',refined:'private raw final',gameText:'Not a final game segment'});
      return;
    }
    res.json({
      status:'done',seq,classification:'game',quick:'mixed conversation',
      refined:'mixed transcript',unrelatedText:'private anecdote',gameText:'Abro el cofre',
    });
  });
  const worker=fixture.listen(0,'127.0.0.1');
  await once(worker,'listening');
  const bound=worker.address();
  assert.ok(bound && typeof bound!=='string');
  const reserved=createServer().listen(0,'127.0.0.1');
  await once(reserved,'listening');
  const addr=reserved.address();
  assert.ok(addr && typeof addr!=='string');
  await new Promise<void>((resolve)=>reserved.close(()=>resolve()));
  const origin='http://127.0.0.1:'+addr.port;
  const server=spawn(process.execPath,['--import','tsx','--require',confine,'server.ts'],{
    env:{...process.env,PORT:String(addr.port),NGINX_PORT:'',NODE_ENV:'production',HEXMAP_GM_KEY:fixtureKey,
      PYRATS_AUDIO_WORKER_TOKEN:workerKey,PYRATS_AUDIO_WORKER_URL:'http://127.0.0.1:'+bound.port},
    stdio:'ignore',windowsHide:true,
  });
  const remote=new Client({name:'audio-http-fixture',version:'1'});
  const cli=new Client({name:'audio-stdio-fixture',version:'1'});
  const player=new Client({name:'audio-player-fixture',version:'1'});
  const audio=origin+'/api/audio';
  async function rpc(client:Client,name:string,args:Record<string,unknown>) {
    const result=await client.callTool({name,arguments:args});
    assert.equal(Boolean(result.isError),false);
    assert.ok(Array.isArray(result.content));
    assert.equal(result.content[0]?.type,'text');
    return JSON.parse(result.content[0].text);
  }
  try {
    let ready=false;
    for(let i=0;i<50&&!ready;i++){
      ready=await fetch(audio+'/status',{headers:gm,signal:AbortSignal.timeout(600)}).then(r=>r.ok,()=>false);
      if(!ready) await sleep(100);
    }
    assert.ok(ready);
    assert.deepEqual(await (await fetch(audio+'/status',{headers:gm})).json(),{enabled:true,available:true});
    assert.equal((await fetch(audio+'/status')).status,403);
    const save=await fetch(origin+'/api/workspace',{
      method:'POST',headers:gm,body:JSON.stringify({mapData:{
        name:'Audio fixture', image:'data:image/png;base64,AA==',regions:[],annotations:[],
        config:{imageWidth:120,imageHeight:100,hexSize:20,orientation:'pointy'},
        hexes:generateHexGrid(120,100,20,'pointy'),
      }}),
    });
    assert.equal(save.status,200);
    const pair=await fetch(origin+'/api/play/pair',{method:'POST',headers:gm});
    assert.equal(pair.status,201);
    const {key}=await pair.json();
    const mobile={'X-Play-Key':key,'Content-Type':'application/json'};
    const start=(body:unknown,headers=mobile)=>fetch(audio+'/session',{method:'POST',headers,body:JSON.stringify(body)});
    assert.equal((await start({consented:false})).status,400);
    assert.equal((await start({consented:true,room:'other-room'})).status,400);
    assert.equal((await start({consented:true},{...mobile,'X-Play-Key':'wrong'})).status,403);
    assert.equal(rooms.length,0);
    const opened=await start({consented:true});
    assert.equal(opened.status,201);
    const {id}=await opened.json();
    assert.match(rooms[0],/^[A-Z0-9]{6}$/);
    const url=audio+'/session/'+id+'/chunks/';
    const upload=(seq:string,n:number)=>fetch(url+seq,{
      method:'POST',headers:{...mobile,'Content-Type':'application/octet-stream'},body:new Uint8Array(n),
    });
    assert.equal((await upload('65536',8000)).status,400);
    assert.equal((await upload('0',7999)).status,400);
    assert.equal((await upload('0',384002)).status,413);
    assert.deepEqual(lengths,[]);
    const uploaded=await upload('0',8000);
    assert.equal(uploaded.status,202);
    assert.deepEqual(await uploaded.json(),{status:'queued',seq:0,quick:null,refined:null,classification:null});
    assert.deepEqual(lengths,[8000]);
    assert.equal((await fetch(url+'0',{headers:gm})).status,404);
    assert.equal((await fetch(url+'0')).status,403);
    const poll=await fetch(url+'0',{headers:mobile});
    assert.equal(poll.headers.get('Cache-Control'),'no-store');
    assert.deepEqual(await poll.json(),{status:'done',seq:0,quick:null,refined:'Abro el cofre',classification:'game'});
    const pollSequence=async(seq:number)=> (await fetch(url+seq,{headers:mobile})).json();
    assert.deepEqual(await pollSequence(1),{status:'quick',seq:1,classification:'game',quick:'Saco la llave',refined:null});
    assert.deepEqual(await pollSequence(2),{status:'quick',seq:2,classification:null,quick:null,refined:null});
    assert.deepEqual(await pollSequence(3),{status:'done',seq:3,classification:'unrelated',quick:null,refined:null});
    await remote.connect(new StreamableHTTPClientTransport(new URL('/mcp',origin)));
    await cli.connect(new StdioClientTransport({
      command:process.execPath,args:['--import','tsx','mcp/stdio.ts'],
      env:{PORT:String(addr.port),NGINX_PORT:''},stderr:'ignore',
    }));
    assert.deepEqual(await rpc(remote,'get_pyrats_audio_status',{}),{enabled:true,available:true});
    assert.deepEqual(await rpc(cli,'get_pyrats_audio_status',{}),{enabled:true,available:true});
    assert.deepEqual(await rpc(cli,'delete_pyrats_audio_session',{id}),{ok:true});
    assert.equal(active.has(id),false);
    assert.equal((await fetch(url+'0',{headers:mobile})).status,404);
    const joined=await fetch(origin+'/api/table/join',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({code:rooms[0],name:'Audio fixture player'}),
    });
    assert.equal(joined.status,200);
    const {token}=await joined.json();
    assert.equal((await fetch(audio+'/status',{headers:{'X-Player-Token':token}})).status,403);
    const playerEndpoint=new URL('/mcp/player',origin);
    playerEndpoint.searchParams.set('token',token);
    await player.connect(new StreamableHTTPClientTransport(playerEndpoint));
    assert.equal((await player.listTools()).tools.some(tool=>tool.name.includes('audio')),false);
    const next=await start({consented:true});
    assert.equal(next.status,201);
    const nextRecording=await next.json();
    const rotated=await fetch(origin+'/api/session/rotate',{method:'POST',headers:gm});
    assert.equal(rotated.status,200);
    assert.equal((await fetch(audio+'/session/'+nextRecording.id+'/chunks/0',{headers:mobile})).status,403);
    for(let i=0;i<20&&active.has(nextRecording.id);i++) await sleep(20);
    assert.equal(active.has(nextRecording.id),false);
  } finally{
    await Promise.allSettled([cli.close(),remote.close(),player.close()]);
    if(server.exitCode===null && server.signalCode===null){const exited=once(server,'exit');server.kill();await exited;}
    await new Promise<void>(resolve=>worker.close(()=>resolve()));
    await rm(tmp,{recursive:true,force:true});
  }
});
