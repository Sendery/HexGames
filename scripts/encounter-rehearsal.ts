import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import type { MapData } from '../types';

const [path,output]=process.argv.slice(2);
assert.ok(path && output,'Usage: node --import tsx scripts/encounter-rehearsal.ts adventure.json replay.json');
const adventure=JSON.parse(await readFile(path,'utf8')) as MapData;
assert.equal(adventure.encounters?.length,4);
const tmp=await mkdtemp(join(tmpdir(),'hexgames-island-rehearsal-'));
const patch=join(tmp,'loopback.cjs');
await writeFile(patch,`const net=require('node:net'); const original=net.Server.prototype.listen;
net.Server.prototype.listen=function(...a){if(a[1]==='0.0.0.0')a[1]='127.0.0.1'; return original.apply(this,a)};`);
const free=createServer().listen(0,'127.0.0.1');
await once(free,'listening');
const addr=free.address();
assert.ok(addr && typeof addr!=='string');
const port=addr.port;
await new Promise<void>((ok,err)=>free.close(e=>e?err(e):ok()));
const origin='http://127.0.0.1:'+port;
const master='island-rehearsal-fixture';
const headers={'Content-Type':'application/json','X-GM-Key':master};
const child=spawn(process.execPath,['--import','tsx','--require',patch,'server.ts'],{
  env:{...process.env,PORT:String(port),NGINX_PORT:'',NODE_ENV:'production',HEXMAP_GM_KEY:master},
  windowsHide:true,stdio:'ignore',
});
const mcp=new Client({name:'island-rehearsal',version:'1'});
async function stop(c:ChildProcess){if(c.exitCode!==null||c.signalCode!==null)return;const exited=once(c,'exit');c.kill();await exited;}
const body=(value:unknown)=>({method:'POST',headers,body:JSON.stringify(value)});
const characters=[
  {id:'whiskers',name:'Capitana Whiskers',side:'hero',hp:6,die:8},
  {id:'bigotes',name:'Grumete Bigotes',side:'hero',hp:6,die:6},
  {id:'vigia',name:'Vigía del Pozo',side:'enemy',hp:3,die:6},
];
type Piece={id:string;name:string;side:string;hexId:string;hp:number;retreated:boolean};
type Game={started:boolean;round:number;result:string;activeId:string|null; moved:boolean; attacked:boolean;
  pieces:Piece[]; explored:string[]; inventories:Record<string,{id:string;name:string;qty:number}[]>;
  props:{id:string;type:string;hexId:string;opened:boolean;found:boolean}[];log:Record<string,unknown>[]};
let state!:Game;
let encounterId:string|null=null;
let projectionKey='';
let projectionCursor=0;
const events:Record<string,unknown>[]=[];
const expectedRejections:string[]=[];
const summaries:Record<string,unknown>[]=[];
async function call<T>(name:string,args:Record<string,unknown>,reject=false):Promise<T>{
  const res=await mcp.callTool({name,arguments: args});
  assert.equal(Boolean(res.isError),reject,name+' '+JSON.stringify(res.content).slice(0,1000));
  const first=(res.content as {type:string;text:string}[])[0];
  return JSON.parse(first.text);
}
const act=async (action:Record<string,unknown>,reject=false)=>{
  const prior=state?.log.length??0;
  const result=await call<{ok:boolean;state:Game;error?:string}>('act_pyrats_game',{action},reject);
  if(reject){expectedRejections.push(String(result.error));return;}
  assert.ok(result.ok);
  state=result.state;
  for(const entry of state.log.slice(prior))events.push({...entry,encounterId,elapsed:events.length*2,
    pieces:state.pieces.map(p=>({id:p.id,hexId:p.hexId,hp:p.hp,retreated:p.retreated}))});
};
const enter=async (id:string|null)=>{
  await call('select_encounter',{encounterId:id});
  encounterId=id;
  state=await call<Game>('get_pyrats_game',{});
  events.push({kind:'encounter',encounterId,text:id ? adventure.encounters!.find(e=>e.id===id)!.name : 'Regreso al mapa general',
    elapsed:events.length*2,round:state.round,pieces:state.pieces});
};
const play=async (id:string,action:Record<string,unknown>)=>{
  for(let n=0;state.activeId!==id&&n<6;n++)await act({kind:'next'});
  assert.equal(state.activeId,id);
  await act({...action,id});
};
const steps=async (id:string,path:string[])=>{
  for(const to of path){
    if(state.activeId===id && state.moved)await act({kind:'next'});
    await play(id,{kind:'move',to});
  }
};
const start=async (whiskers:string,bigotes:string,vigia?:string)=>{
  const starting=vigia?[whiskers,bigotes,vigia]:[whiskers,bigotes];
  await act({kind:'setup',pieces:starting.map((hexId,i)=>({...characters[i],hexId}))});
};
const stopBoard=async (text:string)=>{
  await act({kind:'finish',text});
  summaries.push({encounterId,rounds:state.round,result:state.result,positions:state.pieces,inventory:state.inventories,events:state.log.length});
};
const visual=async (kind:'birds'|'burst',hexId:string,automatic=false)=>{
  if(automatic){
    await call('set_projection_rules',{rules:[{on:'turn',turn:3,kind,hexId}]});
    await act({kind:'scene',turn:3});
  }else await call('send_projection_effect',{command:{kind,hexId}});
  const r=await fetch(origin+'/api/projection/state?after='+projectionCursor,{headers:{'X-Projection-Observer':projectionKey}});
  assert.equal(r.status,200,'observer unchanged between encounter boards');
  const view=await r.json();
  projectionCursor=view.cursor;
  assert.equal(view.board.encounterId,encounterId);
  assert.ok(view.effects.some((f:{kind:string;hexId:string})=>f.kind===kind&&f.hexId===hexId),'effect reaches actual observer');
  events.push({kind:'effect',effect:kind,hexId,encounterId,round:state.round,elapsed:events.length*2,
    text:kind==='birds'?'Una bandada levanta el vuelo.':'Un destello mágico ilumina las piedras.',
    pieces:state.pieces});
};
const loot=(id:string,name:string)=>[{id,name,qty:1}];
const pursue=async (id:string,verb:'force'|'search',propId:string,until:()=>boolean)=>{
  for(let n=0;!until()&&n<28;n++){
    if(state.activeId===id&&state.attacked)await act({kind:'next'});
    await play(id,{kind:'interact',verb,propId});
  }
  assert.ok(until(),propId+' achieved');
};
try{
  let ready=false;
  for(let i=0;i<60&&!ready;i++){ready=await fetch(origin+'/api/workspace',{signal:AbortSignal.timeout(600)}).then(r=>r.ok,()=>false);if(!ready)await sleep(100);}
  assert.ok(ready);
  assert.equal((await fetch(origin+'/api/workspace',body({mapData:adventure,uiState:{currentTurn:1}}))).status,200);
  await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp',origin)));
  const listed=await call<{encounters:unknown[]}>('list_encounters',{});
  assert.equal(listed.encounters.length,4,'all encounter boards hydrate');
  const session=await (await fetch(origin+'/api/session')).json();
  const joinPlayer=await(await fetch(origin+'/api/table/join',body({code:session.roomCode,name:'Observadora de prueba'}))).json();
  assert.ok(joinPlayer.token);
  const playerHeaders={'X-Player-Token':joinPlayer.token};
  const getPlayer=()=>fetch(origin+'/api/table/state',{headers:playerHeaders}).then(r=>r.json());
  assert.deepEqual((await getPlayer()).encounters.map((e:{id:string})=>e.id),['desembarco']);
  assert.equal((await fetch(origin+'/api/table/encounter/cueva',{headers:playerHeaders})).status,404);
  assert.equal((await fetch(origin+'/api/table/image?encounter=cueva',{headers:playerHeaders})).status,404);
  const masterPair=await fetch(origin+'/api/play/pair',body({}));
  assert.equal(masterPair.status,201);
  const {key:playKey}=await masterPair.json();
  assert.equal((await fetch(origin+'/api/play/encounter',{...body({encounterId:'cueva'}),headers:{'Content-Type':'application/json','X-Play-Key':playKey}})).status,409);
  assert.equal((await fetch(origin+'/api/play/encounter',{...body({encounterId:'desembarco'}),headers:{'Content-Type':'application/json',...playerHeaders}})).status,403);
  const projectionPair=await fetch(origin+'/api/projection/pair',body({}));
  assert.equal(projectionPair.status,201);
  projectionKey=(await projectionPair.json()).observerKey;
  // Desembarco: separate approaches, provisions and footprints.
  await enter('desembarco'); await start('3,5','3,6');
  await act({kind:'place',prop:{id:'provisiones',name:'Cajas de provisiones',type:'chest',hexId:'5,4',loot:loot('cuerda','Cuerda de cáñamo')}});
  await steps('whiskers',['4,4']);
  await play('whiskers',{kind:'interact',verb:'open',propId:'provisiones'});
  await steps('bigotes',['4,6','5,6','5,5']);
  await play('bigotes',{kind:'interact',verb:'take',propId:'provisiones'});
  await steps('whiskers',['4,3','5,3','6,3','7,2']);
  await visual('birds','7,2');
  await act({kind:'note',text:'Whiskers siguió las huellas; Bigotes guardó la cuerda para el puente.'});
  await stopBoard('La tripulación desembarca; ya sabe dónde buscar el mapa.');
  // Pozo: real combat and discovered cache.
  await enter(null); await start('3,8','4,8');
  await act({kind:'scene',turn:2});
  await enter('pozo');
  const view=await getPlayer();
  assert.equal(view.activeEncounterId,'pozo'); assert.equal(view.map.hexes.length,162);
  assert.equal(view.map.annotations.some((e:{hiddenFromPlayers?:boolean;title:string})=>e.hiddenFromPlayers||e.title==='Puesto del vigía'),false);
  assert.equal((await fetch(origin+'/api/table/image?k='+view.imageKey,{headers:playerHeaders})).status,200);
  await start('3,3','5,4','4,3');
  await act({kind:'place',prop:{id:'botella',name:'Botella con el mapa',type:'cache',hexId:'4,4',loot:loot('mapa','Mapa de la botella')}});
  await play('whiskers',{kind:'attack',target:'vigia'});

  await pursue('bigotes','search','botella',()=>Boolean(state.props.find(p=>p.id==='botella')?.found));
  if(state.activeId==='bigotes')await act({kind:'next'});
  await play('vigia',{kind:'attack',target:'whiskers'});
  await play('bigotes',{kind:'interact',verb:'take',propId:'botella'});
  await act({kind:'retreat',id:'vigia'});
  await act({kind:'note',text:'El vigía se retira. Bigotes rescata la botella y comparte el mapa.'});
  await stopBoard('Descifran el mapa y toman dos caminos hacia el puente.');
  // Sendero: branch into independent movement trajectories and reconvene.
  await enter(null); assert.equal(state.started,true,'overview runtime survives child visits');
  await act({kind:'scene',turn:3}); await enter('sendero');
  await start('3,4','3,5');
  await steps('whiskers',['4,4','5,4','6,4','7,4','8,4']);
  await steps('bigotes',['4,5','5,5','6,5','7,5','8,5']);
  await visual('burst','8,4');
  await act({kind:'note',text:'Whiskers cruzó el puente; Bigotes rodeó por la ribera y los dos se reencontraron.'});
  await stopBoard('Los dos caminos se reúnen y abren la última etapa.');
  // Cueva: failed blocked move, real door rolls, then treasure and exploration.
  await enter(null); await act({kind:'scene',turn:4}); await enter('cueva');
  await start('3,4','3,5');
  await act({kind:'place',prop:{id:'puerta',name:'Puerta de la cueva',type:'door',hexId:'4,4',hp:2}});
  await act({kind:'place',prop:{id:'cofre',name:'Cofre de las perlas',type:'chest',hexId:'6,4',loot:loot('perla','Perla de la cueva')}});
  await act({kind:'place',prop:{id:'grieta',name:'Escondite de la caracola',type:'cache',hexId:'7,2',loot:loot('caracola','Caracola dorada')}});
  await act({kind:'move',id:'whiskers',to:'4,4'},true);
  await pursue('whiskers','force','puerta',()=>Boolean(state.props.find(p=>p.id==='puerta')?.opened));
  await steps('whiskers',['4,4','5,4']);
  await play('whiskers',{kind:'interact',verb:'open',propId:'cofre'});
  await steps('bigotes',['4,5','5,5','6,4']);
  await play('bigotes',{kind:'interact',verb:'take',propId:'cofre'});
  await steps('whiskers',['5,3','6,3']);
  await pursue('whiskers','search','grieta',()=>Boolean(state.props.find(p=>p.id==='grieta')?.found));
  await steps('bigotes',['7,4','7,3']);
  await play('bigotes',{kind:'interact',verb:'take',propId:'grieta'});
  await visual('burst','7,2');
  await act({kind:'note',text:'El máster anota un hito de experiencia por recuperar el tesoro juntos.'});
  await stopBoard('La tripulación regresa con las perlas y la caracola. ¡Tesoro encontrado!');
  await enter('desembarco'); assert.equal(state.result,'closed'); assert.ok(state.inventories.bigotes.some(i=>i.id==='cuerda'));
  await enter(null);
  assert.ok(expectedRejections.some(e=>/cerrada/.test(e)));
  assert.ok(events.some(e=>e.kind==='attack'&&e.actor==='vigia'));
  assert.ok(events.some(e=>e.kind==='force') && events.some(e=>e.kind==='take'));
  assert.equal(summaries.length,4);
  await writeFile(output,JSON.stringify({result:'tesoro recuperado en la sala de ensayo',characters,encounters:summaries,expectedRejections,events},null,2));
  console.log('Rehearsal:',events.length,'records;',summaries.length,'encounters; effect delivery and player filtering checked.');
}finally{
  await mcp.close().catch(()=>{});
  await stop(child);
  await rm(tmp,{recursive:true,force:true});
}
