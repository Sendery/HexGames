import test from 'node:test';
import assert from 'node:assert/strict';
import { TablePlay } from '../server/tablePlay';
import { generateHexGrid, hydrateMapData } from '../services/hexCore';

const map=hydrateMapData({name:'Test de la gruta',image:'/map.png',hexes:generateHexGrid(460,360,35),regions:[],annotations:[],
  config:{hexSize:35,imageWidth:460,imageHeight:360}});
test('fallos consumen acción; puerta bloquea paso; botín se recoge una sola vez',()=>{
  let rolls=[1,6,2,5];
  const store=new TablePlay(()=>rolls.shift()??6);
  const act=(raw:unknown)=>store.apply(map,raw);
  const yes=(raw:unknown)=>{const a=act(raw);assert.equal(a.ok,true,JSON.stringify(a));};
  const no=(raw:unknown)=>{const a=act(raw);assert.equal(a.ok,false,JSON.stringify(a));};
  const hero='hero';
  yes({kind:'setup',pieces:[{id:hero,name:'Heroína',side:'hero',hexId:'0,0',hp:4,die:6},
    {id:'guard',name:'Vigía',side:'enemy',hexId:'3,1',hp:1,die:6}]});
  const endRound=()=>{yes({kind:'next'});yes({kind:'next'});};
  yes({kind:'place',prop:{id:'door',name:'Puerta',type:'door',hexId:'1,0',hp:1}});
  no({kind:'move',id:hero,to:'1,0'});
  const force={kind:'interact',id:hero,propId:'door',verb:'force'};
  yes(force);
  assert.equal(store.status(map).props[0].opened,false);
  no(force);
  endRound();yes(force);
  assert.equal(store.status(map).props[0].opened,true);
  yes({kind:'move',id:hero,to:'1,0'});
  const cache={kind:'interact',id:hero,propId:'cache',verb:'search'};
  yes({kind:'place',prop:{id:'cache',name:'Escondite',type:'cache',hexId:'1,1',
    loot:[{id:'map',name:'Mapa',qty:1}]}});
  endRound();yes(cache);assert.equal(store.status(map).props[1].found,false);
  endRound();yes(cache);assert.equal(store.status(map).props[1].found,true);
  const take={...cache,verb:'take'};
  no(take);endRound();yes(take);endRound();no(take);
  yes({kind:'grant',id:hero,item:{id:'map',name:'Mapa',qty:1}});
  assert.equal(store.status(map).inventories[hero][0].qty,2);
  yes({kind:'finish',text:'Cierre de prueba.'});no({kind:'next'});
});
