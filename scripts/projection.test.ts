import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { mountProjection, Projection, projection } from '../server/projection';
import { generateHexGrid, hydrateMapData } from '../services/hexCore';
import { AnnotationCategory, TurnActivationType } from '../types';

const map = hydrateMapData({
  name:'Fixture',image:'/map.png',hexes:generateHexGrid(200,150,30),regions:[],
  config:{hexSize:30,imageWidth:200,imageHeight:150},annotations:[
    {id:'open',hexId:'0,0',category:AnnotationCategory.Interest,text:'Visible in turn 2',
      turnActivation:{type:TurnActivationType.Start,startTurn:2}},
    {id:'hidden',hexId:'0,0',category:AnnotationCategory.Interest,text:'Secret',
      hiddenFromPlayers:true,turnActivation:{type:TurnActivationType.Start,startTurn:2}},
  ],
});
const birds={kind:'birds',hexId:'0,0'};
const burst={kind:'burst',hexId:'0,0'};

test('turn and reveal auto-rules fire once per change and reject secret clues',()=>{
  let now=0;
  const store=new Projection(()=>now);
  store.updateScope('A',map);
  store.observeTurn(map,1);
  assert.equal(store.setRules(map,[{...birds,on:'reveal',annotationId:'hidden'}]).ok,false);
  assert.equal(store.setRules(map,[{...birds,on:'reveal',annotationId:'open'},{...burst,on:'turn',turn:2}]).ok,true);
  store.observeTurn(map,2);
  store.observeTurn(map,2);
  const items=store.status(map).effects;
  assert.deepEqual(items.map(i=>i.kind),['birds','burst']);
  assert.equal(store.status(map,2).effects.length,0);
  now=12001;
  assert.equal(store.status(map).effects.length,0);
});

test('manual controller and observer are independently scoped, neither is a master key',async()=>{
  let room='ROOMA';
  const app=express();
  app.use(express.json());
  mountProjection(app, req=>req.get('X-GM-Key')==='gm-test',()=>map,()=>room);
  const srv=app.listen(0,'127.0.0.1');
  await once(srv,'listening');
  try {
    const addr=srv.address();
    if(!addr || typeof addr==='string') throw Error('address');
    const base='http://127.0.0.1:'+addr.port+'/api/projection';
    const post=(path:string, headers:Record<string,string>,body:unknown)=>fetch(base+path,{
      method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body),
    });
    const joined=await post('/pair',{'X-GM-Key':'gm-test'},{});
    assert.equal(joined.status,201);
    const {key,observerKey}=await joined.json();
    assert.notEqual(key,observerKey);
    assert.equal((await post('/effects',{'X-Projection-Key':observerKey},birds)).status,403);
    assert.equal((await post('/effects',{'X-Projection-Key':key},birds)).status,202);
    assert.equal((await post('/effects',{'X-Projection-Key':key},{...birds,hexId:'99,99'})).status,400);
    assert.equal((await post('/effects',{'X-Projection-Key':key},{kind:'ambient',enabled:false})).status,202);
    const get= async (token:string)=>fetch(base+'/state?after=0',{headers:{'X-Projection-Observer':token}});
    assert.equal((await get(key)).status,403);
    const observed=await get(observerKey);
    assert.equal(observed.status,200);
    const data=await observed.json();
    assert.equal(data.ambient,false);
    assert.equal(data.effects[0].kind,'birds');
    assert.equal(data.rules,undefined);
    assert.equal(data.board.width,200);
    room='ROOMB';
    assert.equal((await get(observerKey)).status,403);
    assert.equal(projection.status(map).effects.length,0);
  } finally { srv.closeAllConnections(); srv.close(); }
});
