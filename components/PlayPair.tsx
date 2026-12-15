import React, { useState } from 'react';

export default function PlayPair({gmKey}:{gmKey:string|null}) {
  const [key,setKey]=useState('');
  const [status,setStatus]=useState('');
  const [pending,setPending]=useState(false);
  async function pair(){
    if(!gmKey || pending)return;
    setKey('');setStatus('');setPending(true);
    try {
      const response=await fetch('/api/play/pair',{
        method:'POST',headers:{'X-GM-Key':gmKey,'Content-Type':'application/json'},body:'{}',
      });
      const packet=await response.json();
      if(!response.ok)throw Error(packet.error??'No se pudo vincular PyRats.');
      if(typeof packet.key!=='string')throw Error('No se recibió el código.');
      setKey(packet.key);setStatus('Código válido durante una hora.');
    }catch(error){setStatus(error instanceof Error?error.message:'No se pudo generar el código.');}
    finally{setPending(false);}
  }
  return <section className="space-y-2 rounded-xl border border-emerald-900 bg-slate-950/60 p-4 text-slate-200" aria-label="Dirigir partida de PyRats">
    <h3 className="font-semibold text-emerald-200">Dirigir partida de PyRats</h3>
    <p className="text-sm">Vincula el modo máster de PyRats a la partida activa. Este código permite dirigir; no lo compartas con los jugadores.</p>
    <button type="button" disabled={!gmKey||pending} onClick={pair}
      className="rounded-lg bg-emerald-800 px-3 py-1.5 disabled:opacity-50">{pending?'Vinculando…':'Generar código de partida'}</button>
    {key && <input aria-label="Código de dirección de PyRats" readOnly value={key} onFocus={e=>e.currentTarget.select()}
      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100" />}
    <p className="text-sm" role="status">{status}</p>
  </section>;
}
