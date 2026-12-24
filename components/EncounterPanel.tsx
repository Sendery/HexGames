import React from 'react';
import { t } from '../i18n';
import { Glyph } from './rpg';
import { UploadIcon } from './icons';
import type { Encounter, MapData, WorkspaceUIState, WorkspaceUIStatePatch } from '../types';
import { deleteEncounter, selectEncounter, upsertEncounter, visibleEncounters } from '../services/encounters';

const button = 'btn btn-quiet';
const field = 'px-2.5 py-1.5 text-sm rounded-md border border-slate-700 bg-slate-950 text-slate-100';

export function EncounterBoard({map}:{map: Pick<MapData,'image'|'config'|'hexes'|'annotations'>}) {
  const {imageWidth:w,imageHeight:h} = map.config;
  const cells=new Map(map.hexes.map(cell=>[cell.id,cell]));
  return <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={t('Independent encounter board')} className="mx-auto max-h-[60vh] w-full rounded-lg bg-slate-950">
    <image href={map.image} width={w} height={h}/>
    <g fill="none" stroke="#fef3c7" strokeOpacity=".38" strokeWidth="1">
      {map.hexes.map(cell=><polygon key={cell.id} points={cell.vertices.map(v=>[v.x,v.y].join(',')).join(' ')}/>)}
    </g>
    {map.annotations.map(event=>{
      const cell=cells.get(event.hexId); if(!cell)return null;
      return <g key={event.id}><circle cx={cell.center.x} cy={cell.center.y} r="9" fill="#ca8a04" stroke="#fffbeb"/>
        <text x={cell.center.x} y={cell.center.y-14} textAnchor="middle" fill="#fff7ed" stroke="#1c1917" strokeWidth="2.5" paintOrder="stroke" fontSize="13">{event.title || event.hexId}</text></g>;
    })}
  </svg>;
}

export default function EncounterPanel({map,ui,onMap,onUI,report}:{
  map:MapData; ui:WorkspaceUIState; onMap:(map:MapData)=>void;
  onUI:(patch:WorkspaceUIStatePatch)=>void; report:(message:string)=>void;
}) {
  const rows=map.encounters ?? [];
  const preview=rows.find(e=>e.id===ui.previewEncounterId);
  const showing=visibleEncounters(map,ui.currentTurn).find(e=>e.id===ui.activeEncounterId);
  const anchors=rows.filter(e=>e.anchorHexId===ui.focusedHexId);
  const select=(id:string|null,mode:'play'|'preview')=>{
    try { onUI(selectEncounter(map,ui.currentTurn,id,mode)); } catch(error) { report(String(error)); }
  };
  return <section className="shrink-0 px-4 pt-3 lg:pl-3 lg:pr-6 -mb-1" aria-label={t('Encounters')}>
    <div className="flex flex-wrap items-center gap-2">
      <strong className="flex items-center gap-2 font-display font-normal text-2xl leading-7"><Glyph name="encounter" className="w-6 h-6 text-sky-400"/>{t('Encounters')}</strong>
      {showing && <button className={button} type="button" onClick={()=>select(null,'play')}>{t('Return table to overview')}</button>}
      {anchors.map(e=><button type="button" key={e.id} className="btn btn-primary" onClick={()=>select(e.id,'preview')}>{t('Open encounter: {name}',{name:e.name})}</button>)}
      <select aria-label={t('Choose encounter to preview')} className={field} value={preview?.id ?? ''} onChange={event=>select(event.target.value || null,'preview')}>
        <option value="">{t('Overview map')}</option>{rows.map(e=><option key={e.id} value={e.id}>{e.name} · {e.anchorHexId}</option>)}
      </select>
      <label className={button+' focus-within:ring-2 ring-sky-400'}>
        <UploadIcon/> {t('Import encounter JSON')}
        <input aria-label={t('Import encounter JSON')} className="sr-only" type="file" accept=".json,application/json" onChange={async event=>{
          const file=event.target.files?.[0]; event.target.value='';
          if(!file)return;
          try {
            if(file.size>7_000_000)throw Error(t('Encounter file too large.'));
            const payload=JSON.parse(await file.text()) as Encounter|MapData;
            let data:Encounter;
            if ('map' in payload) data=payload;
            else {
              const anchor=ui.focusedHexId;
              if(!anchor)throw Error(t('Select a hex on the overview before importing.'));
              const name=payload.name || file.name.replace(/\.json$/i,'');
              const id=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,39);
              if(!id)throw Error(t('Give the encounter a name in its source file.'));
              const suffix=globalThis.crypto.getRandomValues(new Uint16Array(1))[0].toString(16);
              data={id:id+'-'+suffix,name,anchorHexId:anchor,unlockTurn:ui.currentTurn,map:payload};
            }
            onMap(upsertEncounter(map,data));
            onUI({previewEncounterId:data.id});
          } catch(error){report(String(error));}
        }}/>
      </label>
    </div>
    {preview && <div className="paper sheet space-y-2 p-6 my-3" aria-label={preview.name}>
      <div className="flex flex-wrap items-center gap-2"><strong className="font-display font-normal text-2xl">{preview.name}</strong>
        <span className="text-sm text-slate-300">{t('Overview hex {hex} · Phase {phase}',{hex:preview.anchorHexId,phase:String(preview.unlockTurn)})}</span>
        <button type="button" className={button} onClick={()=>select(preview.id,'play')} disabled={preview.unlockTurn>ui.currentTurn || showing?.id===preview.id}>{t('Open at the table')}</button>
        <button type="button" className={button} onClick={()=>select(null,'preview')}>{t('Close encounter preview')}</button>
        <button type="button" className={button} onClick={()=>{
          if(window.confirm(t('Remove this encounter from the adventure?'))){
            onMap(deleteEncounter(map,preview.id));
            onUI({previewEncounterId:null,...(showing?.id===preview.id?{activeEncounterId:null}:{})});
          }
        }}>{t('Remove encounter')}</button>
      </div>
      <EncounterBoard map={preview.map}/>
    </div>}
  </section>;
}
