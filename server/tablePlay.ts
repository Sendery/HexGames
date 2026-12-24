import { randomBytes, randomInt } from 'node:crypto';
import type { Application, Request } from 'express';
import { z } from 'zod';
import type { MapData } from '../types';
import { getHexDistance } from '../services/hexCore';
import type { RuntimeMap } from '../services/encounters';
import { imageKeyOf } from '../services/playerView';
import { workspaceStore } from './workspaceStore';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const hex = z.string().regex(/^-?\d{1,5},-?\d{1,5}$/);
const text = z.string().trim().min(1).max(500);
const pieceSchema = z.object({
  id, name:z.string().trim().min(1).max(48),side:z.enum(['hero','enemy']),
  hexId:hex,hp:z.number().int().min(1).max(999),die:z.union([z.literal(4),z.literal(6),z.literal(8),z.literal(10),z.literal(12),z.literal(20)]),
}).strict();
const lootSchema=z.object({id:z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),name:z.string().trim().min(1).max(64),qty:z.number().int().min(1).max(20)}).strict();
const propSchema=z.object({id,name:z.string().trim().min(1).max(64),
  type:z.enum(['door','chest','cache']),hexId:hex,hp:z.number().int().min(1).max(8).optional(),
  loot:z.array(lootSchema).max(8).optional()}).strict();
export const PlayActionSchema = z.discriminatedUnion('kind',[
  z.object({kind:z.literal('setup'),pieces:z.array(pieceSchema).min(2).max(12)}).strict(),
  z.object({kind:z.literal('move'),id,to:hex}).strict(),
  z.object({kind:z.literal('attack'),id,target:id}).strict(),
  z.object({kind:z.literal('next')}).strict(),
  z.object({kind:z.literal('scene'),turn:z.number().int().min(1).max(999)}).strict(),
  z.object({kind:z.literal('discover'),hexId:hex}).strict(),
  z.object({kind:z.literal('retreat'),id}).strict(),
  z.object({kind:z.literal('place'),prop:propSchema}).strict(),
  z.object({kind:z.literal('interact'),id,propId:id,verb:z.enum(['force','open','search','take'])}).strict(),
  z.object({kind:z.literal('grant'),id,item:lootSchema}).strict(),  z.object({kind:z.literal('note'),text}).strict(),
  z.object({kind:z.literal('finish'),text}).strict(),
]);

type Piece = z.infer<typeof pieceSchema> & {maxHp:number;retreated:boolean};
type Loot=z.infer<typeof lootSchema>;
type Prop={id:string;name:string;type:'door'|'chest'|'cache';hexId:string;hp:number;opened:boolean;found:boolean;loot:Loot[]};type Result = 'active'|'victory'|'defeat'|'closed';
type Log = {kind:string;text:string;round:number;actor?:string;target?:string;from?:string;to?:string;roll?:number;hit?:boolean};
const failure = (error:string) => ({ok:false as const,error});
const alive = (piece:Piece) => piece.hp>0 && !piece.retreated;
const identity = (map:MapData|null) => map
  ? JSON.stringify([map.adventureId,(map as RuntimeMap).encounterId,imageKeyOf(map.image),map.config.imageWidth,map.config.imageHeight,
      map.config.hexSize,map.config.orientation ?? 'pointy',map.hexes.length])
  : '';

export class TablePlay {
  private boardIdentity = '';
  private scope = '';
  private rootIdentity = '';
  private boards = new Map<string,{pieces:Piece[];index:number;round:number;moved:boolean;attacked:boolean;
    explored:Set<string>;props:Prop[];inventories:Map<string,Loot[]>;log:Log[];result:Result}>();
  private pieces:Piece[] = [];
  private index = 0;
  private round = 1;
  private scene = 1;
  private moved = false;
  private attacked = false;
  private explored = new Set<string>();
  private props:Prop[] = [];
  private inventories = new Map<string,Loot[]>();
  private log:Log[] = [];
  private result:Result = 'active';
  private key = '';
  private expiresAt = 0;

  constructor(private roll = (sides:number)=>randomInt(1,sides+1), private now = Date.now, private changeScene:(turn:number)=>void = ()=>{}) {}

  updateScope(scope:string,map:MapData|null,root:MapData|null=map){
    const rootId=identity(root);
    if (this.scope !== scope || this.rootIdentity !== rootId) {
      this.scope = scope;
      this.rootIdentity = rootId;
      this.boardIdentity = '';
      this.boards.clear();
      this.clearBoard();
      this.key=''; this.expiresAt=0;
    }
    this.board(map);
  }
  observeScene(turn:number) { this.scene = Math.max(1,turn); }
  private clearBoard(){
    this.pieces=[]; this.index=0; this.round=1; this.moved=this.attacked=false;
    this.explored=new Set(); this.log=[]; this.result='active'; this.props=[]; this.inventories=new Map();
  }
  private board(map:MapData|null){
    const value=identity(map);
    if(value===this.boardIdentity)return;
    if(this.boardIdentity && this.rootIdentity){
      this.boards.set(this.boardIdentity,{ pieces:this.pieces,index:this.index,round:this.round,moved:this.moved,
        attacked:this.attacked,explored:this.explored,props:this.props,inventories:this.inventories,log:this.log,result:this.result });
      if(this.boards.size>13)this.boards.delete(this.boards.keys().next().value!);
    }else if(!this.rootIdentity){
      this.key=''; this.expiresAt=0;
    }
    this.boardIdentity=value;
    const saved=this.boards.get(value);
    this.clearBoard();
    if(saved)Object.assign(this,saved);
  }
  pair(){
    this.key=randomBytes(24).toString('base64url');
    this.expiresAt=this.now()+60*60*1000;
    return {key:this.key,expiresAt:this.expiresAt};
  }
  canPlay(key:string|undefined){
    return !!key && key===this.key && this.now()<this.expiresAt;
  }

  status(map:MapData|null){
    this.board(map);
    return {
      encounterId:(map as RuntimeMap|null)?.encounterId??null,boardName:map?.name??null,
      started:this.pieces.length>0,round:this.round,
      scene:this.scene,maxScene:map?.timeline?.maxTurn??1,
      activeId:this.result==='closed'||this.result==='defeat'?null:this.pieces[this.index]?.id??null,
      moved:this.moved,attacked:this.attacked,result:this.result,
      pieces:this.pieces.map(p=>({...p})), explored:[...this.explored], log:this.log.map(l=>({...l})),
      props:this.props.map(p=>({...p,loot:p.loot.map(x=>({...x}))})),
      inventories:Object.fromEntries([...this.inventories].map(([key,items])=>[key,items.map(x=>({...x}))])),
    };
  }
  private record(kind:string,text:string,extra:Partial<Log>={}){
    this.log.push({kind,text,round:this.round,...extra});
    if(this.log.length>400)this.log.shift();
  }
  private addLoot(actor:string,items:Loot[]){
    const inventory=this.inventories.get(actor)??[];
    for(const item of items){
      const previous=inventory.find(i=>i.id===item.id);
      if(previous)previous.qty+=item.qty;
      else inventory.push({...item});
    }
    this.inventories.set(actor,inventory);
  }
  private outcome(){
    if(!this.pieces.some(p=>p.side==='hero'&&alive(p)))this.result='defeat';
    else if(!this.pieces.some(p=>p.side==='enemy'&&alive(p)))this.result='victory';
  }
  private next(){
    for(let i=1;i<=this.pieces.length;i++){
      const cursor=(this.index+i)%this.pieces.length;
      const p=this.pieces[cursor];
      if(!alive(p))continue;
      if(cursor<=this.index)this.round++;
      this.index=cursor;
      this.moved=this.attacked=false;
      this.record('next',`Le toca a ${p.name}.`,{actor:p.id});
      return;
    }
  }

  apply(map:MapData|null, raw:unknown){
    this.board(map);
    if(!map)return failure('Abre primero un tablero en HexGames.');
    const parsed=PlayActionSchema.safeParse(raw);
    if(!parsed.success)return failure('Acción de partida no válida.');
    const a=parsed.data;
    const hexes=new Map(map.hexes.map(cell=>[cell.id,cell]));
    const ok=()=>({ok:true as const,state:this.status(map)});
    if(a.kind==='setup'){
      if(this.pieces.length)return failure('Ya hay una partida en marcha o archivada en esta sala.');
      if(new Set(a.pieces.map(p=>p.id)).size!==a.pieces.length ||
          new Set(a.pieces.map(p=>p.hexId)).size!==a.pieces.length ||
          a.pieces.some(p=>!hexes.has(p.hexId)) || !a.pieces.some(p=>p.side==='hero'))
        return failure('Las fichas deben tener ID y casilla distintos, casilla válida y al menos un héroe.');
      this.pieces=a.pieces.map(p=>({...p,maxHp:p.hp,retreated:false}));
      for(const p of this.pieces)if(p.side==='hero')this.explored.add(p.hexId);
      this.record('setup','Empieza la partida. '+this.pieces[0].name+' juega primero.');
      return ok();
    }
    if(!this.pieces.length)return failure('Antes de dirigir, coloca las fichas iniciales.');
    if(this.result==='closed')return failure('El acta está cerrada.');
    if(a.kind==='finish'){
      this.record('finish',a.text);
      this.result='closed';return ok();
    }
    if(a.kind==='note'){this.record('note',a.text);return ok();}
    if(a.kind==='place'){
      const incoming=a.prop;
      if(this.props.length>=60 || !hexes.has(incoming.hexId) ||
          this.props.some(p=>p.id===incoming.id||p.hexId===incoming.hexId))
        return failure('El elemento necesita un ID y una casilla disponibles.');
      if(incoming.type==='door' && this.pieces.some(p=>alive(p)&&p.hexId===incoming.hexId))
        return failure('No se puede poner una puerta cerrada en una casilla ocupada.');
      if(incoming.type==='door' && incoming.loot?.length)
        return failure('El botín se coloca en un cofre o escondite.');
      const loot=(incoming.loot??[]).map(l=>({...l}));
      if(new Set(loot.map(l=>l.id)).size!==loot.length)return failure('El botín repite identificadores.');
      this.props.push({...incoming,loot,hp:incoming.type==='door'?incoming.hp??1:0,opened:false,found:incoming.type!=='cache'});
      this.record('place','El máster coloca '+incoming.name+'.',{to:incoming.hexId});
      return ok();
    }
    if(a.kind==='grant'){
      const recipient=this.pieces.find(p=>p.id===a.id && alive(p));
      if(!recipient)return failure('Elige una ficha activa para recibir el objeto.');
      this.addLoot(recipient.id,[a.item]);
      this.record('grant',recipient.name+' recibe '+a.item.qty+' × '+a.item.name+'.',{actor:a.id});
      return ok();
    }
    if(a.kind==='discover'){
      if(!hexes.has(a.hexId))return failure('Esa casilla no existe en el tablero.');
      if(!this.explored.has(a.hexId)){
        this.explored.add(a.hexId);
        this.record('discover',`Se descubre ${a.hexId}.`,{to:a.hexId});
      }
      return ok();
    }
    if(this.result==='defeat')return failure('Los héroes han quedado fuera de combate. Cierra la partida para guardar el desenlace.');
    if(a.kind==='next'){this.next();return ok();}
    if(a.kind==='scene'){
      if(a.turn>(map.timeline?.maxTurn??1))return failure('Esa fase no existe en el tablero.');
      this.changeScene(a.turn);
      this.scene=a.turn;
      this.record('scene','El máster pasa a la fase '+a.turn+'.');
      return ok();
    }
    if(a.kind==='retreat'){
      const rival=this.pieces.find(p=>p.id===a.id && p.side==='enemy' && alive(p));
      if(!rival)return failure('Selecciona un rival activo.');
      rival.retreated=true;
      this.record('retreat',`${rival.name} se retira.`,{actor:rival.id});
      this.outcome();
      if(this.pieces[this.index]===rival)this.next();
      return ok();
    }
    const p=this.pieces[this.index];
    if(!p||p.id!==a.id||!alive(p))return failure('Esa ficha no está activa en este turno.');
    const origin=hexes.get(p.hexId);
    if(!origin)return failure('La casilla de origen ya no existe.');
    const orientation=map.config.orientation ?? 'pointy';
    if(a.kind==='move'){
      if(this.moved)return failure('La ficha ya se movió este turno.');
      const target=hexes.get(a.to);
      if(!target||getHexDistance(origin,target,orientation)!==1)
        return failure('Solo se puede avanzar a un hexágono vecino.');
      if(this.pieces.some(q=>alive(q)&&q.hexId===a.to))return failure('La casilla está ocupada.');
      if(this.props.some(q=>q.type==='door'&&!q.opened&&q.hexId===a.to))return failure('La puerta aún está cerrada.');
      p.hexId=a.to;this.moved=true;
      if(p.side==='hero')this.explored.add(a.to);
      this.record('move',`${p.name} avanza a ${a.to}.`,{actor:p.id,from:origin.id,to:a.to});
      return ok();
    }
    if(this.attacked)return failure('La ficha ya gastó su acción este turno.');
    if(a.kind==='interact'){
      const prop=this.props.find(q=>q.id===a.propId);
      const at=prop && hexes.get(prop.hexId);
      if(!prop || !at || getHexDistance(origin,at,orientation)>1)
        return failure('Elige un elemento en tu casilla o una vecina.');
      if(a.verb==='force'){
        if(prop.type!=='door'||prop.opened)return failure('Esa puerta no se puede forzar.');
        const roll=this.roll(p.die), hit=roll>=4;
        if(hit)prop.hp=Math.max(0,prop.hp-1);
        prop.opened=prop.hp===0;
        this.record('force',p.name+' tira d'+p.die+': '+roll+'. '+
          (prop.opened?'Abre '+prop.name+'.':hit?'La puerta cede un poco.':'La puerta aguanta.'),{actor:p.id,target:prop.id,roll,hit});
      }else if(a.verb==='open'){
        if(prop.type!=='chest'||prop.opened)return failure('Elige un cofre cerrado.');
        prop.opened=true;
        this.record('open',p.name+' abre '+prop.name+'.',{actor:p.id,target:prop.id});
      }else if(a.verb==='search'){
        if(prop.type!=='cache'||prop.found)return failure('Elige un escondite que aún no se haya encontrado.');
        const roll=this.roll(p.die), hit=roll>=4;
        prop.found=hit; prop.opened=hit;
        this.record('search',p.name+' busca (d'+p.die+': '+roll+'). '+
          (hit?'Encuentra '+prop.name+'.':'No encuentra nada por ahora.'),{actor:p.id,target:prop.id,roll,hit});
      }else{
        if(prop.type==='door'||!prop.opened||!prop.loot.length)return failure('No hay botín accesible en ese elemento.');
        const names=prop.loot.map(x=>x.qty+' × '+x.name).join(', ');
        this.addLoot(p.id,prop.loot);
        prop.loot=[];
        this.record('take',p.name+' recoge '+names+'.',{actor:p.id,target:prop.id});
      }
      this.attacked=true;
      return ok();
    }
    const target=this.pieces.find(q=>q.id===a.target && alive(q) && p.side!==q.side);
    const destination=target && hexes.get(target.hexId);
    if(!target||!destination||getHexDistance(origin,destination,orientation)!==1)
      return failure('Elige un rival activo en un hexágono vecino.');
    const roll=this.roll(p.die);
    const hit=roll>=4;
    this.attacked=true;
    if(hit)target.hp=Math.max(0,target.hp-1);
    this.record('attack',`${p.name} tira d${p.die}: ${roll}. ${hit?'Acierta a '+target.name+'.':'No acierta.'}`,
      {actor:p.id,target:target.id,roll,hit});
    if(hit && !target.hp)this.record('down',`${target.name} queda fuera de combate.`,{actor:target.id});
    this.outcome();
    return ok();
  }
}

export const tablePlay=new TablePlay(undefined,undefined,(turn)=>{workspaceStore.updateUIState({currentTurn:turn,turnFilterEnabled:true}, 'ui');});

export function mountTablePlay(app:Application, master:(request:Request)=>boolean, getMap:()=>MapData|null, scope:()=>string, getRoot=getMap){
  const current=()=>{ const map=getMap();tablePlay.updateScope(scope(),map,getRoot());return map; };
  app.use('/api/play',(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  app.post('/api/play/pair',(req,res)=>{
    const map=current();
    if(!master(req)){res.status(403).json(failure('Se necesita permiso de máster.'));return;}
    if(!map){res.status(409).json(failure('Abre primero un tablero.'));return;}
    res.status(201).json(tablePlay.pair());
  });
  app.get('/api/play/state',(req,res)=>{
    const map=current();
    if(!master(req)&&!tablePlay.canPlay(req.get('X-Play-Key'))){res.status(403).json(failure('Mando de partida no vinculado.'));return;}
    res.json({ok:true,state:tablePlay.status(map)});
  });
  app.post('/api/play/actions',(req,res)=>{
    const map=current();
    if(!master(req)&&!tablePlay.canPlay(req.get('X-Play-Key'))){res.status(403).json(failure('Mando de partida no vinculado.'));return;}
    const result=tablePlay.apply(map,req.body);
    res.status(result.ok?200:400).json(result);
  });
}
