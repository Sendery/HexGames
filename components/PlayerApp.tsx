import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EncounterBoard } from './EncounterPanel';
import MapEditor from './MapEditor';
import { LanguageMenu } from './session';
import { Modal, Notify, Toast, ToastStack } from './ui';
import { LogOutIcon, ScrollIcon, SearchIcon, UsersIcon } from './icons';
import { filterRules } from '../services/compendium';
import { Glyph } from './rpg';
import { t } from '../i18n';
import {
  MapConfig,
  MapData,
  PlayerTableState,
  View,
  WorkspaceUIState,
  WorkspaceUIStatePatch,
} from '../types';
import { DEFAULT_WORKSPACE_UI_STATE } from '../constants';
import { hydrateMapData } from '../services/mapService';
import { mergeUiState } from '../services/uiState';
import { PlayerCredentials } from '../services/sessionClient';

const NO_HISTORY = { canUndo: false, canRedo: false, undoDepth: 0, redoDepth: 0 };

/** Display settings a player can change for themselves (never sent to the server). */
type LocalConfig = Partial<Pick<MapConfig, 'showGrid' | 'showCoordinates' | 'showRegionFills' | 'gridOpacity'>>;

/**
 * Player view of the table: read-only map that follows the Game Master's turn.
 * The server only ever sends the non-critical content (services/playerView.ts).
 * Selection, camera, layers and filters are local to this device.
 */
const PlayerApp: React.FC<{
  credentials: PlayerCredentials;
  locale: string;
  onLocaleChange: (locale: string) => void;
  onLeave: (notice?: string) => void;
}> = ({ credentials, locale, onLocaleChange, onLeave }) => {
  const [table, setTable] = useState<PlayerTableState | null>(null);
  const [connection, setConnection] = useState<'connecting' | 'live' | 'retrying'>('connecting');
  const [localUi, setLocalUi] = useState<WorkspaceUIState>({
    ...DEFAULT_WORKSPACE_UI_STATE,
    view: View.Editor,
    layers: { ...DEFAULT_WORKSPACE_UI_STATE.layers, showStoryPath: false },
  });
  const [localConfig, setLocalConfig] = useState<LocalConfig>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [pickedEncounter,setPickedEncounter]=useState<string|null>(null);
  const [preview,setPreview]=useState<{id:string;map:MapData}|null>(null);
  const lastTurnRef = useRef<number | null>(null);

  const dismissToast = useCallback((id: number) => setToasts((prev) => prev.filter((x) => x.id !== id)), []);
  const notify: Notify = useCallback(
    (message, options) => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev.slice(-2), { id, message, ...options }]);
      window.setTimeout(() => dismissToast(id), 3500);
    },
    [dismissToast]
  );

  useEffect(() => {
    const es = new EventSource(`/api/table/stream?token=${encodeURIComponent(credentials.token)}`);
    es.addEventListener('table', (event) => {
      setConnection('live');
      try {
        setTable(JSON.parse((event as MessageEvent<string>).data) as PlayerTableState);
      } catch {
        // Ignore malformed packets
      }
    });
    es.addEventListener('kicked', () => {
      es.close();
      onLeave(t('The Game Master closed this room or removed you. Ask for the new room code.'));
    });
    es.onerror = async () => {
      setConnection('retrying');
      // A rejected seat (new room code, server restart) cannot reconnect: go back to the join screen.
      try {
        const res = await fetch(`/api/table/state?token=${encodeURIComponent(credentials.token)}`);
        if (res.status === 401) {
          es.close();
          onLeave(t('Your seat at the table expired. Join again with the room code.'));
        }
      } catch {
        // Server unreachable: EventSource keeps retrying
      }
    };
    return () => es.close();
  }, [credentials.token, onLeave]);

  // Announce turn changes made by the Game Master
  useEffect(() => {
    if (!table) return;
    if (lastTurnRef.current !== null && lastTurnRef.current !== table.currentTurn) {
      const label = table.map?.timeline?.turnLabel ?? 'Turn';
      notify(t('{label} {n} begins', { label, n: table.currentTurn }), { tone: 'info' });
      setLocalUi((prev) => ({ ...prev, eventEditor: null }));
    }
    lastTurnRef.current = table.currentTurn;
  }, [table, notify]);

  const permitted = Boolean(pickedEncounter && table?.encounters?.some(e=>e.id===pickedEncounter));
  useEffect(()=>{
    if(!pickedEncounter || !permitted){setPreview(null);return;}
    const ctrl=new AbortController();
    const token=encodeURIComponent(credentials.token), id=encodeURIComponent(pickedEncounter);
    fetch('/api/table/encounter/'+id+'?token='+token,{signal:ctrl.signal})
      .then(async r=>{
        if(!r.ok)throw Error('Could not open encounter');
        const {map,imageKey}=await r.json();
        if(ctrl.signal.aborted)return;
        setPreview({id:pickedEncounter,map:{...map,image:'/api/table/image?encounter='+id+'&token='+token+'&k='+encodeURIComponent(imageKey)}});
      })
      .catch(()=>{if(!ctrl.signal.aborted){setPreview(null);setPickedEncounter(null);notify(t('Could not open this encounter.'),{tone:'warning'});}});
    return ()=>ctrl.abort();
  },[pickedEncounter,permitted,credentials.token,table?.currentTurn,table?.version,notify]);

  const mapData = useMemo<MapData | null>(() => {
    if (!table?.map || !table.imageKey) return null;
    const image = `/api/table/image?token=${encodeURIComponent(credentials.token)}&k=${table.imageKey}`;
    const map = hydrateMapData({ ...table.map, image, characters: [] } as MapData);
    return { ...map, config: { ...map.config, ...localConfig } };
  }, [table, credentials.token, localConfig]);

  const setMapData: React.Dispatch<React.SetStateAction<MapData | null>> = useCallback(
    (action) => {
      // Players can only change their own display settings (grid, coordinates, tint).
      if (!mapData || typeof action !== 'function') return;
      const next = action(mapData);
      if (!next) return;
      const { showGrid, showCoordinates, showRegionFills, gridOpacity } = next.config;
      setLocalConfig({ showGrid, showCoordinates, showRegionFills, gridOpacity });
    },
    [mapData]
  );

  const patchUi = useCallback(
    (patch: WorkspaceUIStatePatch | ((prev: WorkspaceUIState) => WorkspaceUIStatePatch)) => {
      setLocalUi((prev) => {
        const resolved = typeof patch === 'function' ? patch(prev) : patch;
        // The turn, playback and workspace belong to the Game Master.
        const { currentTurn: _t, isPlaying: _p, turnFilterEnabled: _f, view: _v, ...allowed } = resolved;
        return mergeUiState(prev, allowed);
      });
    },
    []
  );

  const ui: WorkspaceUIState = useMemo(
    () => ({
      ...localUi,
      view: View.Editor,
      currentTurn: table?.currentTurn ?? 1,
      isPlaying: table?.isPlaying ?? false,
      turnFilterEnabled: true,
      boardEffect: table?.boardEffect ?? null,
    }),
    [localUi, table?.currentTurn, table?.isPlaying, table?.boardEffect]
  );

  const noop = useCallback(() => undefined, []);

  return (
    <div className="min-h-screen lg:h-screen text-slate-100 flex flex-col">
      <header className="w-full flex flex-wrap items-center justify-between gap-3 px-4 lg:px-5 py-3">
        <div className="flex items-center gap-2.5">
          <Glyph name="compass" className="w-8 h-8 text-sky-300" />
          <span className="text-2xl text-slate-50 font-display">Hex Map Creator</span>
          <span className="ml-2 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-sky-200 bg-sky-950/70 border border-sky-800/70 rounded-full">
            {t('Player')}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden sm:flex items-center gap-2 px-2.5 py-1.5 text-sm text-slate-300 bg-slate-900 border border-slate-800 rounded-lg">
            <UsersIcon className="w-4 h-4 text-sky-300" />
            <span className="font-mono tracking-wider text-white">{credentials.roomCode}</span>
            <span className="text-slate-500">·</span>
            <span>{credentials.name}</span>
            <span
              className={`w-2 h-2 rounded-full ${connection === 'live' ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`}
              title={connection === 'live' ? t('Connected') : t('Reconnecting…')}
            />
          </span>
          {(table?.map?.rules?.length ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg"
            >
              <ScrollIcon /> {t('Rules')}
              <span className="font-mono text-xs text-slate-400 tabular-nums">{table?.map?.rules?.length}</span>
            </button>
          )}
          <LanguageMenu value={locale} onChange={onLocaleChange} />
          <button
            type="button"
            onClick={() => onLeave()}
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg"
          >
            <LogOutIcon /> {t('Leave')}
          </button>
        </div>
      </header>

      {(table?.encounters?.length ?? 0)>0 && <section className="mx-auto w-full max-w-[1440px] px-4 pb-2 flex flex-wrap items-center gap-2" aria-label={t('Encounters')}>
        <strong>{t('Encounters')}</strong>
        {table!.encounters.map(e=><button type="button" className={'rounded-md border px-2 py-1 text-sm '+(localUi.focusedHexId===e.anchorHexId?'border-amber-400 bg-amber-900':'border-slate-600')}
          key={e.id} onClick={()=>setPickedEncounter(e.id)}>{e.name} · {e.anchorHexId}</button>)}
      </section>}
      <main className="w-full flex-grow min-h-0 flex items-start justify-center">
        {mapData ? (
          <MapEditor
            role="player"
            mapData={mapData}
            setMapData={setMapData}
            ui={ui}
            onUiChange={patchUi}
            onNavigate={noop}
            notify={notify}
            history={NO_HISTORY}
            onUndo={noop}
            onRedo={noop}
            onConfirm={noop}
          />
        ) : (
          <div className="mt-24 text-center space-y-2 px-4">
            <p className="text-lg font-semibold text-white">
              {table ? t('Waiting for the Game Master to open a map…') : t('Connecting to the table…')}
            </p>
            <p className="text-sm text-slate-400">{t('The map appears here as soon as the game starts.')}</p>
          </div>
        )}
      </main>
      {permitted && preview && preview.id===pickedEncounter && <Modal title={preview.map.name || t('Encounters')} onClose={()=>setPickedEncounter(null)}>
        <EncounterBoard map={preview.map}/>
        <button type="button" className="mt-3 rounded border border-slate-600 px-2 py-1" onClick={()=>setPickedEncounter(null)}>{t('Follow the table')}</button>
      </Modal>}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      {rulesOpen && table?.map && (
        <PlayerRules rules={table.map.rules ?? []} categories={table.map.ruleCategories ?? []} onClose={() => setRulesOpen(false)} />
      )}
    </div>
  );
};

/** The rules in play (the Game Master's active rules), read-only. */
const PlayerRules: React.FC<{
  rules: NonNullable<NonNullable<PlayerTableState['map']>['rules']>;
  categories: { id: string; name: string }[];
  onClose: () => void;
}> = ({ rules, categories, onClose }) => {
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const shown = filterRules(rules, { search, ruleCategoryId: categoryId, ruleStatus: 'active' });
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  return (
    <Modal title={t('Rules in play')} onClose={onClose} closeOnBackdrop widthClass="max-w-2xl">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <label className="relative flex-grow min-w-[180px]">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500">
              <SearchIcon />
            </span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Search rules')}
              aria-label={t('Search rules')}
              className="w-full pl-8 pr-2.5 py-1.5 text-sm bg-slate-950 border border-slate-800 rounded-md text-slate-100"
            />
          </label>
          {categories.length > 0 && (
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              aria-label={t('Filter by category')}
              className="px-2.5 py-1.5 text-sm bg-slate-950 border border-slate-800 rounded-md text-slate-100"
            >
              <option value="">{t('All Categories')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <ul className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
          {shown.length === 0 && <li className="text-sm text-slate-400 py-6 text-center">{t('No rules match the filters.')}</li>}
          {shown.map((rule) => (
            <li key={rule.id} className="p-3 rounded-lg border border-slate-800 bg-slate-950/60 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-white">{rule.name}</p>
                <div className="flex flex-wrap gap-1">
                  {rule.categoryIds.map((id) => (
                    <span key={id} className="px-1.5 py-0.5 text-[10px] rounded bg-slate-800 text-slate-300">
                      {catName.get(id) ?? id}
                    </span>
                  ))}
                </div>
              </div>
              {rule.description && <p className="text-sm text-slate-300 whitespace-pre-wrap">{rule.description}</p>}
              {rule.examples.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-slate-400 space-y-0.5">
                  {rule.examples.map((ex, i) => (
                    <li key={i}>{ex}</li>
                  ))}
                </ul>
              )}
              {rule.images.length > 0 && (
                <div className="flex gap-1.5 flex-wrap">
                  {rule.images.map((src, i) => (
                    <img key={i} src={src} alt="" className="w-16 h-16 object-cover rounded border border-slate-800" />
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
};

export default PlayerApp;
