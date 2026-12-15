import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { audioRoute, audioGate } from './pyrats-audio-tailcat.mjs';

const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',()=>r('http://127.0.0.1:'+s.address().port)));
const close=s=>new Promise(r=>s.close(r));
test('only audio and the existing explicit GM pairing are exposed',()=>{
  assert.equal(audioRoute('POST','/api/play/pair').pair,true);
  for (const [method,path] of [['POST','/mcp'],['GET','/api/workspace'],['GET','/api/play/state'],
    ['POST','/api/play/actions'],['GET','/api/audio/status?foo'],['GET','/api/audio/%73tatus'],
    ['GET','http://x/api/audio/status'],['OPTIONS','/api/audio/status']])
    assert.equal(audioRoute(method,path),null,path);
});
test('loopback gate relays bounded PCM and strips inherited headers',async()=>{
  let called=0;
  const remote=http.createServer(async(req,res)=>{
    called++;
    const bytes=[];
    for await(const part of req) bytes.push(part);
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify({headers:req.headers,size:Buffer.concat(bytes).length}));
  });
  await listen(remote);
  const gate=audioGate(remote.address().port);
  const url=await listen(gate);
  try {
    const target=url+'/api/audio/session/qa/chunks/0';
    const result=await fetch(target,{method:'POST',headers:{'X-Play-Key':'pair','X-Gm-Key':'ignore','Cookie':'ignore','Content-Type':'application/octet-stream'},body:Buffer.alloc(8000)});
    assert.equal(result.status,200);
    const relayed=await result.json();
    assert.equal(relayed.headers['x-play-key'],'pair');
    assert.equal(relayed.headers['x-gm-key'],undefined);
    assert.equal(relayed.headers.cookie,undefined);
    assert.equal(relayed.size,8000);
    assert.equal((await fetch(target,{method:'POST',body:Buffer.alloc(384001)})).status,413);
    assert.equal((await fetch(url+'/api/workspace')).status,404);
    assert.equal(called,1);
  } finally {await close(gate);await close(remote);}
});
