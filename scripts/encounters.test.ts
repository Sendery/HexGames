import assert from 'node:assert/strict';
import test from 'node:test';
import { AnnotationCategory, TurnActivationType, type MapData } from '../types';
import { generateHexGrid, hydrateMapData } from '../services/hexCore';
import { playbackMap, selectEncounter, upsertEncounter } from '../services/encounters';
import { buildPlayerTableState } from '../services/playerView';
import { TablePlay } from '../server/tablePlay';
import { Projection } from '../server/projection';

const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgAB48oJ6QAAAABJRU5ErkJggg==';
function makeMap(name:string,size:number):MapData {
  return hydrateMapData({name,image,annotations:[],regions:[],hexes:generateHexGrid(200,150,size,'pointy'),
    config:{imageWidth:200,imageHeight:150,hexSize:size,orientation:'pointy',showGrid:true}});
}
function create(){
  const root=makeMap('Isla',30);
  const cueva=makeMap('Cueva',18);
  const clue={id:'a',hexId:'1,1',category:AnnotationCategory.Interest,title:'Cofre',text:'Público',turnActivation:{type:TurnActivationType.Permanent}};
  cueva.annotations=[clue,{...clue,id:'private',title:'Secreto',text:'No debe llegar',hiddenFromPlayers:true}];
  const row={id:'cueva',name:'Cueva',anchorHexId:'1,1',unlockTurn:2,map:cueva};
  return {root:hydrateMapData(upsertEncounter(root,row)),row};
}
test('encounter JSON hydration keeps a distinct board, rejecting missing anchors and nested maps',()=>{
  const {root,row}=create();
  assert.throws(()=>upsertEncounter(root,{...row,anchorHexId:'99,99'}),/anchor/);
  assert.throws(()=>upsertEncounter(root,{...row,map:{...row.map,encounters:[row]}}),/nested/);
  assert.throws(()=>upsertEncounter(root,{...row,map:{...row.map,image:'https://example.com/image.png'}}),/raster/);
  assert.equal(root.encounters?.length,1);
  assert.notEqual(root.hexes.length,root.encounters![0].map.hexes.length);
  assert.equal(root.encounters![0].map.adventureId,row.map.adventureId);
});
test('locked encounters remain private, while active child shows only visible events',()=>{
  const {root}=create();
  const ui={activeEncounterId:'cueva',currentTurn:1,isPlaying:false};
  assert.throws(()=>selectEncounter(root,1,'cueva','play'),/not unlocked/);
  assert.deepEqual(selectEncounter(root,1,'cueva','preview'),{previewEncounterId:'cueva'});
  const before=buildPlayerTableState(root,ui,1,'room');
  assert.equal(before.activeEncounterId,null);
  assert.deepEqual(before.encounters,[]);
  assert.equal(before.map?.name,'Isla');
  ui.currentTurn++;
  const after=buildPlayerTableState(root,ui,2,'room');
  assert.equal(after.activeEncounterId,'cueva');
  assert.equal(after.map?.name,'Cueva');
  assert.equal(after.map?.annotations.length,1);
  assert.doesNotMatch(JSON.stringify(after),/Secreto|iVBOR/);
});
test('same adventure retains board-specific state and paired keys; new room revokes them',()=>{
  const {root}=create();
  const board=playbackMap(root,{currentTurn:2,activeEncounterId:'cueva'});
  assert.ok(board);
  const p=new TablePlay();
  const fx=new Projection();
  p.updateScope('room',root,root);
  fx.updateScope('room/adventure',root);
  const playKey=p.pair().key;
  const observer=fx.pair().observerKey;
  const wh={id:'whiskers',name:'Capitana Whiskers',side:'hero',hexId:'1,1',hp:6,die:8};
  assert.equal(p.apply(root,{kind:'setup',pieces:[wh,{...wh,id:'bigotes',hexId:'0,1'}]}).ok,true);
  p.updateScope('room',board,root);
  fx.updateScope('room/adventure',board);
  assert.equal(p.canPlay(playKey),true);
  assert.equal(fx.canObserve(observer),true);
  assert.equal(p.status(board).started,false);
  assert.equal(fx.status(board).board?.encounterId,'cueva');
  p.updateScope('room',root,root);
  assert.equal(p.status(root).started,true);
  p.updateScope('new-room',root,root);
  fx.updateScope('new-room/adventure',root);
  assert.equal(p.canPlay(playKey),false);
  assert.equal(fx.canObserve(observer),false);
  assert.equal(p.status(root).started,false);
});
