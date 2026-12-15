import React, { useEffect, useState } from 'react';
import type { MapData } from '../types';

type Kind = 'birds'|'burst';
type Rule = {on:'turn';turn:number;kind:Kind;hexId:string} | {on:'reveal';annotationId:string;kind:Kind;hexId:string};
type Keys = {key:string;observerKey:string;expiresAt:number};
const kinds:Record<Kind,string>={birds:'Bandada',burst:'Estallido mágico'};

export default function ProjectionControl({mapData,gmKey}:{mapData:MapData;gmKey:string|null}) {
  const hints=mapData.annotations.filter(a=>!a.hiddenFromPlayers);
  const [hex,setHex]=useState(hints[0]?.hexId ?? mapData.hexes[0]?.id ?? '');
  const [kind,setKind]=useState<Kind>('birds');
  const [trigger,setTrigger]=useState<'turn'|'reveal'>('turn');
  const [turn,setTurn]=useState(2);
  const [clue,setClue]=useState(hints[0]?.id ?? '');
  const [keys,setKeys]=useState<Keys|null>(null);
  const [rules,setRules]=useState<Rule[]>([]);
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const opts={className:'rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100'};
  const button='rounded-lg bg-slate-700 px-3 py-1.5 hover:bg-slate-600 disabled:opacity-50';
  const base='/api/projection';

  async function request(path:string,body?:unknown) {
    if(!gmKey) throw new Error('Conecta el máster a HexGames.');
    const reply=await fetch(base+path,{
      method:body===undefined?'GET':'POST',
      headers:{'X-GM-Key':gmKey,...(body===undefined?{}:{'Content-Type':'application/json'})},
      body:body===undefined?undefined:JSON.stringify(body),
    });
    const data=await reply.json();
    if(!reply.ok) throw new Error(data.error ?? 'No se pudo completar la orden.');
    return data;
  }

  useEffect(()=>{
    if(!gmKey) return;
    let active=true;
    request('/rules').then(x=>{ if(active) setRules(x.rules); }).catch(()=>{});
    return ()=>{active=false;};
  },[gmKey,mapData.name]);

  async function act(callback:()=>Promise<void>) {
    setBusy(true);setStatus('');
    try {await callback();}
    catch(error) {setStatus(error instanceof Error ? error.message : 'Error del proyector.');}
    finally {setBusy(false);}
  }
  async function save(next:Rule[]) {
    await request('/rules',{rules:next});
    setRules(next);setStatus('Reglas guardadas para el tablero activo.');
  }
  const action={kind,hexId:hex.trim()};
  const row:Rule = trigger==='turn'?{on:'turn',turn,...action}:{on:'reveal',annotationId:clue,...action};

  return <section className="space-y-3 rounded-xl border border-sky-900 bg-slate-950/60 p-4 text-slate-200" aria-label="Efectos de proyección">
    <h3 className="font-semibold text-sky-200">Efectos de proyección</h3>
    <p className="text-sm">El mismo mando sirve para el visor de desarrollo y el proyector vinculado. La niebla sigue aplicándose.</p>
    <button className={button} disabled={!gmKey || busy} type="button" onClick={()=>act(async()=>{setKeys(await request('/pair',{}));setStatus('Vinculación válida durante una hora.');})}>Vincular mando y visor</button>
    {keys && <div className="grid gap-1 text-sm">
      <label>Mando de PyRats <input {...opts} readOnly value={keys.key} onFocus={e=>e.currentTarget.select()} /></label>
      <label>Visor / proyector <input {...opts} readOnly value={keys.observerKey} onFocus={e=>e.currentTarget.select()} /></label>
      <span className="text-xs text-slate-400">Cada código tiene su propio permiso. Usa la dirección del servidor de tu red.</span>
    </div>}
    <div className="flex flex-wrap gap-2">
      <select {...opts} aria-label="Efecto" value={kind} onChange={e=>setKind(e.target.value as Kind)}>{Object.entries(kinds).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select>
      <input {...opts} aria-label="Casilla de HexGames" list="projector-cells" value={hex} onChange={e=>setHex(e.target.value)} />
      <datalist id="projector-cells">{hints.map(a=><option key={a.id} value={a.hexId}>{a.title}</option>)}</datalist>
      <button className={button} disabled={!gmKey || busy} type="button" onClick={()=>act(async()=>{await request('/effects',action);setStatus('Efecto enviado al visor.');})}>Lanzar</button>
    </div>
    <div className="flex flex-wrap gap-2">
      {[true,false].map(enabled=><button key={String(enabled)} className={button} disabled={!gmKey || busy}
        type="button" onClick={()=>act(async()=>{await request('/effects',{kind:'ambient',enabled});setStatus(enabled?'Ambiente activado.':'Ambiente pausado.');})}>{enabled?'Activar ambiente':'Pausar ambiente'}</button>)}
    </div>
    <div className="flex flex-wrap gap-2">
      <select {...opts} aria-label="Disparo automático" value={trigger} onChange={e=>setTrigger(e.target.value as 'turn'|'reveal')}>
        <option value="turn">Al entrar en el turno</option><option value="reveal">Cuando aparezca la pista</option>
      </select>
      {trigger==='turn'
        ? <input {...opts} aria-label="Número de turno" type="number" min={1} value={turn} onChange={e=>setTurn(Number(e.target.value))} />
        : <select {...opts} aria-label="Pista visible" value={clue} onChange={e=>setClue(e.target.value)}>
            <option value="">Elige una pista</option>
            {hints.map(a=><option key={a.id} value={a.id}>{a.title ?? a.id}</option>)}
          </select>}
      <button className={button} disabled={!gmKey || busy || (trigger==='reveal'&&!clue)} type="button"
        onClick={()=>act(()=>save([...rules,row]))}>Añadir regla</button>
    </div>
    <ul className="space-y-1 text-sm">{rules.map((r,i)=><li className="flex flex-wrap justify-between gap-2" key={i}>
      <span>{r.on==='turn'?'Turno '+r.turn:'Pista '+(hints.find(a=>a.id===r.annotationId)?.title ?? r.annotationId)} · {kinds[r.kind]} · {r.hexId}</span>
      <button aria-label={'Quitar regla '+(i+1)} className={button} disabled={busy} type="button" onClick={()=>act(()=>save(rules.filter((_,j)=>i!==j)))}>Quitar</button>
    </li>)}</ul>
    <p className="text-sm" role="status">{status}</p>
  </section>;
}
