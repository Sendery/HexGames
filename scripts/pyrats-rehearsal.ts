import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import type { TablePlay } from '../server/tablePlay';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const [origin, file, out] = process.argv.slice(2);
if (!origin || !file || !out || !process.env.PYRATS_REHEARSAL_GM_KEY)
  throw new Error('Uso: sesión aislada, archivo JSON y acta de salida.');
const url = new URL(origin);
if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:') throw new Error('Solo una sala local de ensayo.');
const key = process.env.PYRATS_REHEARSAL_GM_KEY;
const client = new Client({name:'pyrats-master-rehearsal',version:'1.0'});
const transport = new StreamableHTTPClientTransport(new URL('/mcp',url), {
  requestInit:{headers:{'X-GM-Key':key}}
});
type Game = ReturnType<TablePlay['status']>;
const payload=JSON.parse(readFileSync(file,'utf8'));
const rows=Array.isArray(payload)?payload:payload.commands??payload.actions??payload.steps;
if(!Array.isArray(rows) || !rows.length)throw Error('Guion sin acciones.');
await client.connect(transport);
try{
  async function tool(name:string,args:Record<string,unknown> = {}):Promise<any>{
    const reply=await client.callTool({name,arguments:args});
    const text=reply.content && Array.isArray(reply.content)?reply.content.find(x=>x.type==='text')?.text:undefined;
    const value=reply.structuredContent ?? (text && typeof text==='string'?JSON.parse(text):null);
    if(reply.isError || value?.ok===false || !value) throw Error(value?.error??String(text));
    return value;
  }
  async function play(action:Record<string,unknown>):Promise<Game>{
    return (await tool('act_pyrats_game',{action})).state;
  }
  const initial=await tool('get_pyrats_game');
  let state:Game = initial.state??initial;
  assert.equal(state.started,false,'La sala no está vacía; no se tocará.');
  const available=(s:Game,item:unknown)=>s.pieces.some(p=>p.id===item && p.hp>0 && !p.retreated);
  const skips:string[]=[];
  const catalog=new Map<string,string>();
  if(payload.requiresInteractions){
    for(const [id,name] of [['mapa-botella','Mapa de la botella'],['brujula','Brújula de latón'],['ficha-concha','Ficha de concha']]){
      const item=await tool('create_item',{name,description:'Objeto del ensayo de La Isla del Tesoro Rateril.',tags:['ensayo-pyrats']});
      assert(typeof item.created?.id==='string','El objeto no se pudo crear.');
      catalog.set(id,item.created.id);
    }
    await tool('set_projection_rules',{rules:[{on:'turn',turn:3,kind:'birds',hexId:'8,5'}]});
    await tool('set_active_turn',{currentTurn:1,turnFilterEnabled:true});
  }
  async function advanceTo(id:string, newAction=false) {
    for(let i=0;(state.activeId!==id || (newAction && state.attacked))&&i<=state.pieces.length;i++)
      state=await play({kind:'next'});
    assert.equal(state.activeId,id,'No pudo asignarse el turno.');
  }
  for(const entry of rows){
    const row=entry.action??entry;
    const {ifAlive, actor, label, repeatUntil, ...action}=row;
    const condition=entry.ifAlive??ifAlive;
    if(payload.requiresInteractions){
      if(action.kind==='grant'&&action.item?.id){
        const id=catalog.get(action.item.id); if(id)action.item.id=id;
      }
      if(action.kind==='place'||action.kind==='grant'){
        const loot=action.prop?.loot??[];
        for(const item of loot){const id=catalog.get(item.id);if(id)item.id=id;}
      }
      if(action.kind==='discover'&&action.hexId==='5,6')state=await play({kind:'scene',turn:2});
      if(action.kind==='discover'&&action.hexId==='8,5'){
        state=await play({kind:'scene',turn:3});
        const projected=await tool('get_projection_state');
        assert(projected.effects.some((e:any)=>e.kind==='birds'&&e.hexId==='8,5'),'No llegó la bandada automática.');
      }
      if(action.kind==='place'&&action.prop?.type==='door')state=await play({kind:'scene',turn:4});
    }
    if(condition && !available(state,condition)){skips.push('Omitido: la ficha '+condition+' ya no está activa.');continue;}
    if(action.kind==='move'||action.kind==='attack'||action.kind==='interact'){
      const id=actor??action.id;
      if(!available(state,id)){skips.push('Omitido: no está activa '+id+'.');continue;}
      if(action.kind==='attack' && !available(state,action.target)){
        skips.push('Ya no queda rival activo en este encuentro.');continue;
      }
      await advanceTo(id, action.kind==='interact');
    }
    if(action.kind==='retreat'&&!available(state,action.id))continue;
    if(action.kind==='interact' && (repeatUntil==='opened'||repeatUntil==='found')){
      const propId=action.propId;
      for(let i=0;i<10;i++){
        state=await play(action);
        if(state.props.some(p=>p.id===propId&&(repeatUntil==='opened'?p.opened:p.found)))break;
        await advanceTo(action.id,true);
      }
      assert(state.props.some(p=>p.id===propId&&(repeatUntil==='opened'?p.opened:p.found)),'No se completó el objetivo tras diez intentos.');
    }else state=await play(action);
  }
  assert.equal(state.result,'closed','El guion debe cerrar el acta.');
  assert(state.log.some(e=>e.kind==='attack'),'El guion no probó combate.');
  assert(state.log.filter(e=>e.kind==='move').length>=10,'El guion no probó suficientes movimientos.');
  for(const kind of ['force','open','search','take','grant']){
    if(payload.requiresInteractions)assert(state.log.some(e=>e.kind===kind),'Falta verificar '+kind);
  }
  const inventory=Object.entries(state.inventories??{}).map(([id,items])=>'- '+id+': '+items.map(item=>item.qty+' × '+item.name).join(', '));
  const head='# Acta del ensayo PyRats: La Isla del Tesoro Rateril';
  const lines=state.log.map(e=>'- Ronda '+e.round+': '+e.text);
  const end=state.pieces.map(p=>'- '+p.name+': '+p.hexId+' · '+p.hp+' PV'+(p.retreated?' · se retiró':''));
  writeFileSync(out,[head,'','Ensayo automatizado por el MCP de HexGames en una sala local aislada. Tiradas reales del motor de prueba del servidor, no de jugadores reales.','','## Diario',...lines,'','## Inventarios',...inventory,'','## Cierre',...end,'','## Pasos adaptados',...skips,''].join('\n'));
  console.log(JSON.stringify({round:state.round,events:state.log.length,moves:state.log.filter(x=>x.kind==='move').length,
    rolls:state.log.filter(x=>x.kind==='attack').map(x=>x.roll),closed:state.result==='closed'}));
}finally{await client.close();}
