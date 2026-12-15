import { randomBytes } from 'node:crypto';
import type { Application, Request } from 'express';
import type { RuntimeMap } from '../services/encounters';
import type { MapData } from '../types';
import { isEventVisibleToPlayers } from '../services/playerView';
import { tablePlay } from './tablePlay';

type EffectKind = 'birds' | 'burst';
type Rule = {on:'turn';turn:number;kind:EffectKind;hexId:string} |
  {on:'reveal';annotationId:string;kind:EffectKind;hexId:string};
type Action = {kind:EffectKind;hexId:string} | {kind:'ambient';enabled:boolean};
type Result = {ok:true;id?:string} | {ok:false;error:string};
type Effect = {id:string;kind:EffectKind;hexId:string;seq:number;until:number;source:string};
type Board = {encounterId:string|null;name:string;width:number;height:number;hexSize:number;orientation:string};
const TTL = 60 * 60 * 1000;
const isEffect = (s: unknown): s is EffectKind => s === 'birds' || s === 'burst';
const idMatches = (map: MapData, value: unknown): value is string =>
  typeof value === 'string' && /^-?\d+,-?\d+$/.test(value) && map.hexes.some((h) => h.id === value);
const bad = (error:string): Result => ({ok:false,error});
const asObject = (value:unknown): Record<string,unknown> | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : null;

function boardInfo(map: MapData | null): Board | null {
  if (!map) return null;
  const {imageWidth, imageHeight, orientation, hexSize} = map.config;
  return {encounterId:(map as RuntimeMap).encounterId??null,name:map.name ?? '',width:imageWidth,height:imageHeight,orientation:orientation ?? 'pointy',hexSize};
}

export class Projection {
  private scope = '';
  private boardIdentity = '';
  private key = '';
  private observerKey = '';
  private expiresAt = 0;
  private seq = 0;
  private ambient = true;
  private effects: Effect[] = [];
  private rules: Rule[] = [];
  private lastTurn: number | null = null;
  private visible = new Set<string>();

  constructor(private now = Date.now) {}

  updateScope(scope:string, map:MapData|null) {
    const next = JSON.stringify(boardInfo(map));
    if (scope === this.scope && next === this.boardIdentity) return;
    if (scope !== this.scope) {
      this.effects = [];
      this.expiresAt = 0;
      this.key = this.observerKey = '';
      this.lastTurn = null;
      this.visible.clear();
    }
    this.scope = scope;
    this.ensureBoard(map);
  }

  private ensureBoard(map: MapData | null) {
    const next = JSON.stringify(boardInfo(map));
    if (next === this.boardIdentity) return;
    this.boardIdentity = next;
    this.effects = [];
    this.rules = [];
    this.ambient = true;
    this.lastTurn = null;
    this.visible.clear();
  }

  pair() {
    this.key = randomBytes(24).toString('base64url');
    this.observerKey = randomBytes(24).toString('base64url');
    this.expiresAt = this.now() + TTL;
    return {key:this.key, observerKey:this.observerKey, expiresAt:this.expiresAt};
  }

  canSend(key:string|undefined) {
    return !!key && key === this.key && this.now() < this.expiresAt;
  }

  canObserve(key:string|undefined) {
    return !!key && key === this.observerKey && this.now() < this.expiresAt;
  }

  command(map:MapData|null, raw:unknown, source='manual'): Result {
    this.ensureBoard(map);
    if (!map) return bad('No hay tablero activo.');
    const body = asObject(raw);
    if (body?.kind === 'ambient' && typeof body.enabled === 'boolean') {
      this.ambient = body.enabled;
      return {ok:true};
    }
    if (!body || !isEffect(body.kind) || !idMatches(map,body.hexId))
      return bad('Elige un efecto y una casilla del tablero activo.');
    this.effects = this.effects.filter((entry) => entry.until > this.now());
    if (this.effects.length > 63) return bad('Demasiados efectos recientes. Espera un momento.');
    const action:Action = {kind:body.kind,hexId:body.hexId};
    const seq = ++this.seq;
    const id = randomBytes(8).toString('hex');
    this.effects.push({...action,id,seq,until:this.now()+12000,source});
    return {ok:true,id};
  }

  setRules(map:MapData|null, raw:unknown): Result {
    this.ensureBoard(map);
    if (!map || !Array.isArray(raw) || raw.length > 40) return bad('Reglas de proyección no válidas.');
    const rules:Rule[] = [];
    for (const value of raw) {
      const row = asObject(value);
      if (!row || !isEffect(row.kind) || !idMatches(map,row.hexId))
        return bad('Una regla referencia un efecto o una casilla no válida.');
      const action = {kind:row.kind,hexId:row.hexId};
      if (row.on === 'turn' && typeof row.turn === 'number' && Number.isSafeInteger(row.turn) && row.turn > 0) {
        rules.push({on:'turn',turn:row.turn,...action});
      } else if (row.on === 'reveal' && typeof row.annotationId === 'string') {
        const annotation = map.annotations.find(a => a.id === row.annotationId);
        if (!annotation || annotation.hiddenFromPlayers) return bad('La regla de aparición requiere una pista visible para los jugadores.');
        rules.push({on:'reveal',annotationId:row.annotationId,...action});
      } else return bad('Elige un turno o una pista visible.');
    }
    this.rules = rules;
    return {ok:true};
  }

  observeTurn(map:MapData|null, turn:number) {
    this.ensureBoard(map);
    const visible = new Set((map?.annotations ?? []).filter(a=>isEventVisibleToPlayers(a,turn)).map(a=>a.id));
    if (this.lastTurn !== null) {
      for (const rule of this.rules) {
        const fired = rule.on === 'turn'
          ? turn !== this.lastTurn && turn === rule.turn
          : !this.visible.has(rule.annotationId) && visible.has(rule.annotationId);
        if (fired) this.command(map,rule,'automatic');
      }
    }
    this.lastTurn = turn;
    this.visible = visible;
  }

  status(map:MapData|null, after=0) {
    this.ensureBoard(map);
    return {
      cursor:this.seq,ambient:this.ambient,board:boardInfo(map),rules:this.rules,
      effects:this.effects.filter(e=>e.seq>after && e.until>this.now()).map(({id,kind,hexId})=>({id,kind,hexId})),
    };
  }
}

export const projection = new Projection();

export function mountProjection(app:Application, master:(req:Request)=>boolean,
  getMap:()=>MapData|null, getScope:()=>string, getAdventureScope=getScope, getRoot=getMap) {
  function current() {
    const map = getMap();
    projection.updateScope(getScope(),map);
    return map;
  }
  app.use('/api/projection', (_req,res,next)=>{
    res.set('Cache-Control','no-store');
    next();
  });
  app.post('/api/projection/pair',(req,res)=>{
    const map=current();
    if (!master(req)) {res.status(403).json(bad('Se necesita permiso de máster.'));return;}
    if (!map) {res.status(409).json(bad('Abre primero un tablero en HexGames.'));return;}
    res.status(201).json(projection.pair());
  });
  app.post('/api/projection/effects',(req,res)=>{
    const map=current();
    if (!master(req) && !projection.canSend(req.get('X-Projection-Key'))) {
      res.status(403).json(bad('El mando de proyección no está vinculado.'));return;
    }
    const result=projection.command(map,req.body);
    res.status(result.ok?202:400).json(result);
  });
  app.get('/api/projection/state',(req,res)=>{
    const map=current();
    if (!projection.canObserve(req.get('X-Projection-Observer'))) {
      res.status(403).json(bad('Vista de proyección no vinculada.'));return;
    }
    const raw = Number(req.query.after);
    const s = projection.status(map,Number.isSafeInteger(raw) && raw >= 0 ? raw : Number.MAX_SAFE_INTEGER);
    const {cursor,ambient,effects,board}=s;
    tablePlay.updateScope(getAdventureScope(),map,getRoot());
    const game=tablePlay.status(map);
    const play=game.started ? {
      heroes:game.pieces.filter(p => p.side==='hero' && p.hp>0 && !p.retreated)
        .map(p => ({id:p.id,hexId:p.hexId})),
      explored:game.explored,
    } : null;
    res.json({cursor,ambient,effects,board,play});
  });
  app.get('/api/projection/rules',(req,res)=>{
    const map=current();
    if (!master(req)) {res.status(403).json(bad('Se necesita permiso de máster.'));return;}
    res.json({rules:projection.status(map).rules});
  });
  app.post('/api/projection/rules',(req,res)=>{
    const map=current();
    if (!master(req)) {res.status(403).json(bad('Se necesita permiso de máster.'));return;}
    const result=projection.setRules(map,req.body?.rules);
    res.status(result.ok?200:400).json(result);
  });
}
