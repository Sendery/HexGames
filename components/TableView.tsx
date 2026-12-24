import React from 'react';
import { MapData, SessionInfo } from '../types';
import { t } from '../i18n';
import { Glyph } from './rpg';
import { SessionPanel } from './session';
import AdventureQr from './AdventureQr';
import ProjectionControl from './ProjectionControl';
import PlayPair from './PlayPair';

/** Everything used while the group is playing: room and players, projector effects and the PyRats app. */
export const TableView: React.FC<{
  mapData: MapData;
  session: SessionInfo | null;
  gmKey: string | null;
  onRotate: () => void;
  onRemovePlayer: (playerId: string) => void;
  onPreview: () => void;
  onEffects: () => void;
}> = ({ mapData, session, gmKey, onRotate, onRemovePlayer, onPreview, onEffects }) => (
  <div className="w-full max-w-[1320px] mx-auto p-4 lg:p-5 space-y-5">
    <div className="flex items-end gap-4">
      <Glyph name="table" className="w-12 h-12 text-sky-400" />
      <div>
        <h1 className="text-4xl leading-none text-slate-50">{t('Game table')}</h1>
        <p className="text-slate-300 mt-1">{t('Players, projector and the PyRats app, for when the game is on.')}</p>
      </div>
    </div>
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 items-start">
      <section className="paper sheet p-5 sm:p-7 min-w-0">
        <h2 className="text-2xl mb-3">{t('Game session')}</h2>
        <SessionPanel session={session} gmKey={gmKey} onRotate={onRotate} onRemovePlayer={onRemovePlayer} onPreview={onPreview} />
      </section>
      <div className="space-y-6 min-w-0">
        <section className="panel space-y-3 p-6 text-slate-200">
          <h2 className="text-2xl leading-7 text-slate-50">{t('Projector screen')}</h2>
          <p className="text-sm">{t('Only the board, full screen, for the projector over the table. It follows the turn, the open encounter and every effect.')}</p>
          <div className="flex flex-wrap gap-2">
            <a href="/?screen=board" target="_blank" rel="noreferrer" className="btn btn-primary">{t('Open the projector screen')}</a>
            <button type="button" className="btn btn-quiet" onClick={onEffects}>{t('Board and effects')}</button>
          </div>
        </section>
        <ProjectionControl mapData={mapData} gmKey={gmKey} />
        <PlayPair gmKey={gmKey} />
        <AdventureQr mapData={mapData} gmKey={gmKey} />
      </div>
    </div>
  </div>
);
