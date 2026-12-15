import React, { useState, useCallback, useEffect, useRef } from 'react';
import ImageSetup, { SetupConfigPayload } from './components/ImageSetup';
import EncounterPanel from './components/EncounterPanel';
import MapEditor from './components/MapEditor';
import ExportView from './components/ExportView';
import { CompendiumWorkspace } from './components/CompendiumView';
import {
  MapData,
  SessionInfo,
  View,
  WorkspaceHistoryInfo,
  WorkspaceUIState,
  WorkspaceUIStatePatch,
} from './types';
import { LanguageMenu, RoomButton, SessionDialog } from './components/session';
import { loadStoredLocale, setLocale, t } from './i18n';
import { generateHexGrid, hydrateMapData } from './services/mapService';
import { newAdventureId } from './services/hexCore';
import { mergeUiState } from './services/uiState';
import { gmFetch, gmUrl } from './services/sessionClient';
import {
  BotIcon,
  BookOpenIcon,
  CalendarClockIcon,
  ExportIcon,
  KeyboardIcon,
  LogoIcon,
  MapWorkspaceIcon,
  PackageIcon,
  SavedIcon,
  SaveErrorIcon,
} from './components/icons';
import {
  ConfirmDialog,
  ConfirmRequest,
  Notify,
  ShortcutsDialog,
  Toast,
  ToastStack,
} from './components/ui';
import {
  AUTOSAVE_STORAGE_KEY,
  DEFAULT_HEX_ORIENTATION,
  DEFAULT_TIMELINE_CONFIG,
  DEFAULT_WORKSPACE_UI_STATE,
  resetSessionUiState,
} from './constants';

interface ServerWorkspaceSnapshot {
  version: number;
  updatedAt: string;
  source: 'ui' | 'mcp' | 'system';
  mapData: MapData | null;
  uiState: WorkspaceUIState;
  history?: WorkspaceHistoryInfo;
  rulesRevision?: string | null;
  lastAgentActivityAt?: string | null;
}

type SaveStatus = { state: 'idle' } | { state: 'saved'; at: Date } | { state: 'error' };

const EMPTY_HISTORY: WorkspaceHistoryInfo = { canUndo: false, canRedo: false, undoDepth: 0, redoDepth: 0 };
const AGENT_ACTIVE_WINDOW_MS = 2 * 60 * 1000;

/** Cheap fingerprint of the editable map content (ignores the large image string). */
const mapSignature = (m: MapData | null) =>
  m
    ? JSON.stringify([m.adventureId, m.name, m.annotations, m.regions, m.characters, m.timeline, m.config, m.items, m.itemTags, m.rules, m.ruleCategories, m.chapters, m.storySummary, m.encounters?.map(e=>[e.id,e.name,e.anchorHexId,e.unlockTurn,e.map.annotations,e.map.hexes.length]), m.hexes.length, m.image.length])
    : 'none';

// Labels are English source strings, translated at render time with t().
const NAV_ITEMS: { view: View; label: string; icon: React.ReactNode }[] = [
  { view: View.Editor, label: 'Map', icon: <MapWorkspaceIcon /> },
  { view: View.Timeline, label: 'Timeline', icon: <CalendarClockIcon /> },
  { view: View.Story, label: 'Story', icon: <BookOpenIcon /> },
  { view: View.Compendium, label: 'Compendium', icon: <PackageIcon /> },
  { view: View.Export, label: 'Export', icon: <ExportIcon /> },
];

const App: React.FC<{ onDeviceLocaleChange: (locale: string) => void }> = ({ onDeviceLocaleChange }) => {
  const [mapData, setMapData] = useState<MapData | null>(null);
  const [uiState, setUiState] = useState<WorkspaceUIState>(DEFAULT_WORKSPACE_UI_STATE);
  const [history, setHistory] = useState<WorkspaceHistoryInfo>(EMPTY_HISTORY);
  const [lastAgentActivityAt, setLastAgentActivityAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ state: 'idle' });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [isSessionOpen, setIsSessionOpen] = useState(false);
  const [gmKey, setGmKeyState] = useState<string | null>(null);
  const view = uiState.view;

  const lastServerVersionRef = useRef<number>(0);
  const rulesRevisionRef = useRef<string | null>(null);
  const hasReceivedInitialSseRef = useRef<boolean>(false);
  const isApplyingRemoteRef = useRef<boolean>(false);
  /** The map object the server already has (so we only upload real local edits). */
  const serverMapRef = useRef<MapData | null>(null);
  const lastAgentToastAtRef = useRef<number>(0);
  const pendingSyncRef = useRef<(() => Promise<void>) | null>(null);
  const mapDataRef = useRef<MapData | null>(null);
  mapDataRef.current = mapData;

  const [savedDraft, setSavedDraft] = useState<MapData | null>(() => {
    try {
      const raw = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as MapData;
      if (parsed && parsed.image && Array.isArray(parsed.hexes) && parsed.config) {
        return hydrateMapData(parsed);
      }
    } catch {
      // Ignore corrupt localStorage data
    }
    return null;
  });

  // ---------------------------------------------------------------------------
  // Toasts
  // ---------------------------------------------------------------------------
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify: Notify = useCallback(
    (message, options) => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev.slice(-2), { id, message, ...options }]);
      window.setTimeout(() => dismissToast(id), options?.action ? 7000 : 4000);
    },
    [dismissToast]
  );

  // Re-evaluate "agent active" indicator periodically
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  // ---------------------------------------------------------------------------
  // Live server workspace (MCP <-> UI bidirectional sync)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const es = new EventSource(gmUrl('/api/workspace/stream'));

    const handleWorkspaceEvent = (event: MessageEvent<string>) => {
      try {
        const snap = JSON.parse(event.data) as ServerWorkspaceSnapshot;
        const isInitial = !hasReceivedInitialSseRef.current;
        hasReceivedInitialSseRef.current = true;

        if (snap.history) setHistory(snap.history);
        if (snap.lastAgentActivityAt) setLastAgentActivityAt(Date.parse(snap.lastAgentActivityAt));

        if (snap.version <= lastServerVersionRef.current) return;
        lastServerVersionRef.current = snap.version;

        // Do not overwrite active UI edits with echoes we sent ourselves (but always load the
        // workspace on first connect, e.g. after a reload).
        if (snap.source === 'ui' && !isInitial) return;
        // On initial connect to a fresh empty server, leave Setup clean (autosave banner remains available)
        if (isInitial && snap.source === 'system' && !snap.mapData) return;

        const mapChanged = mapSignature(snap.mapData) !== mapSignature(mapDataRef.current);
        if (
          snap.source === 'mcp' &&
          mapChanged &&
          !isInitial &&
          Date.now() - lastAgentToastAtRef.current > 3000
        ) {
          lastAgentToastAtRef.current = Date.now();
          notify(snap.mapData ? t('An agent updated the map') : t('An agent closed the map'), { tone: 'agent' });
        }

        isApplyingRemoteRef.current = true;
        const nextMap = snap.mapData ? hydrateMapData(snap.mapData) : null;
        serverMapRef.current = nextMap;
        rulesRevisionRef.current = snap.rulesRevision ?? null;
        setMapData(nextMap);
        setUiState(mergeUiState(DEFAULT_WORKSPACE_UI_STATE, snap.uiState ?? { view: nextMap ? View.Editor : View.Setup }));
        window.requestAnimationFrame(() => {
          isApplyingRemoteRef.current = false;
        });
      } catch {
        // Ignore malformed SSE packets
      }
    };

    const handleSessionEvent = (event: MessageEvent<string>) => {
      try {
        setSession(JSON.parse(event.data) as SessionInfo);
      } catch {
        // Ignore malformed SSE packets
      }
    };

    es.addEventListener('workspace', handleWorkspaceEvent as EventListener);
    es.addEventListener('session', handleSessionEvent as EventListener);
    return () => {
      es.removeEventListener('workspace', handleWorkspaceEvent as EventListener);
      es.removeEventListener('session', handleSessionEvent as EventListener);
      es.close();
    };
  }, [notify]);

  // Push local UI mutations to the shared workspace store so MCP agents see live state.
  // The map itself is only uploaded when it actually changed locally.
  useEffect(() => {
    if (!hasReceivedInitialSseRef.current || isApplyingRemoteRef.current) return;

    const send = async () => {
      pendingSyncRef.current = null;
      const base = serverMapRef.current;
      const includeMap = mapData !== base;
      const sameAdventure = Boolean(mapData && base && mapData.adventureId === base.adventureId);
      const rulesEdited = Boolean(sameAdventure && (mapData?.rules !== base?.rules || mapData?.ruleCategories !== base?.ruleCategories));
      const ruleSync = sameAdventure ? (rulesEdited ? rulesRevisionRef.current ?? undefined : 'preserve') : undefined;
      if (includeMap) serverMapRef.current = mapData;
      try {
        const res = await gmFetch('/api/workspace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(includeMap ? { mapData, ruleSync } : {}),
            uiState,
            source: 'ui',
          }),
        });
        if (res.status === 409) {
          const conflict = (await res.json()) as Pick<MapData, 'adventureId' | 'rules' | 'ruleCategories'> & { rulesRevision: string };
          const latest = mapDataRef.current;
          if (latest && latest.adventureId === conflict.adventureId) {
            rulesRevisionRef.current = conflict.rulesRevision;
            setMapData({ ...latest, rules: conflict.rules, ruleCategories: conflict.ruleCategories });
            notify(t('The rules changed in another client. Review the latest rules before saving again.'), { tone: 'warning' });
          }
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as { version?: number; rulesRevision?: string | null };
        if (typeof data.version === 'number' && data.version >= lastServerVersionRef.current) {
          rulesRevisionRef.current = data.rulesRevision ?? null;
        }
        if (typeof data.version === 'number') {
          lastServerVersionRef.current = Math.max(lastServerVersionRef.current, data.version);
        }
      } catch {
        // Ignore transient network errors when offline
      }
    };
    pendingSyncRef.current = send;
    const timer = window.setTimeout(send, 150);
    return () => window.clearTimeout(timer);
  }, [mapData, uiState, notify]);

  // ---------------------------------------------------------------------------
  // Autosave to this browser
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!mapData) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(mapData));
        setSavedDraft(mapData);
        setSaveStatus({ state: 'saved', at: new Date() });
      } catch {
        setSaveStatus((prev) => {
          if (prev.state !== 'error') {
            notify(t('Autosave failed: this map is too large for browser storage. Export a JSON copy.'), {
              tone: 'warning',
            });
          }
          return { state: 'error' };
        });
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [mapData, notify]);

  // ---------------------------------------------------------------------------
  // Language: shared by the Game Master's browsers (and MCP set_language)
  // ---------------------------------------------------------------------------
  // Only after the first server snapshot: before it, uiState is the local default ('') and applying
  // it would switch the language back (and remount the app) before the shared choice arrives.
  useEffect(() => {
    if (!hasReceivedInitialSseRef.current) return;
    setLocale(uiState.locale || loadStoredLocale());
  }, [uiState.locale]);

  const changeLocale = useCallback(
    async (pref: string) => {
      try {
        await gmFetch('/api/workspace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uiState: { locale: pref }, source: 'ui' }),
        });
      } catch {
        // Offline: the choice still applies to this browser
      }
      onDeviceLocaleChange(pref);
    },
    [onDeviceLocaleChange]
  );

  // ---------------------------------------------------------------------------
  // Game session (room code, players)
  // ---------------------------------------------------------------------------
  const openSession = useCallback(async () => {
    setIsSessionOpen(true);
    try {
      const res = await gmFetch('/api/session');
      const body = (await res.json()) as SessionInfo & { gmKey?: string };
      setSession({ roomCode: body.roomCode, players: body.players });
      setGmKeyState(body.gmKey ?? null);
    } catch {
      // Keep the last known session
    }
  }, []);

  const rotateRoomCode = useCallback(() => {
    setConfirmRequest({
      title: t('Create a new room code?'),
      message: <p>{t('Everyone at the table is disconnected and must join with the new code.')}</p>,
      confirmLabel: t('New room code'),
      tone: 'danger',
      onConfirm: async () => {
        const res = await gmFetch('/api/session/rotate', { method: 'POST' });
        if (res.ok) setSession((await res.json()) as SessionInfo);
      },
    });
  }, []);

  const removePlayer = useCallback(async (playerId: string) => {
    const res = await gmFetch(`/api/session/players/${encodeURIComponent(playerId)}`, { method: 'DELETE' });
    if (res.ok) setSession(((await res.json()) as { session: SessionInfo }).session);
  }, []);

  // ---------------------------------------------------------------------------
  // UI state helpers
  // ---------------------------------------------------------------------------
  const patchUi = useCallback(
    (patch: WorkspaceUIStatePatch | ((prev: WorkspaceUIState) => WorkspaceUIStatePatch)) => {
      setUiState((prev) => {
        const resolved = typeof patch === 'function' ? patch(prev) : patch;
        const next = mergeUiState(prev, resolved);
        return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
      });
    },
    []
  );

  const navigate = useCallback(
    (nextView: View) => {
      if (nextView !== View.Setup && !mapDataRef.current) return;
      patchUi({ view: nextView });
    },
    [patchUi]
  );

  const runHistory = useCallback(
    async (action: 'undo' | 'redo') => {
      // Make sure the latest local edit reached the server before rewinding.
      if (pendingSyncRef.current) await pendingSyncRef.current();
      try {
        const res = await gmFetch(`/api/workspace/${action}`, { method: 'POST' });
        const data = (await res.json()) as { ok: boolean; error?: string; history?: WorkspaceHistoryInfo };
        if (data.history) setHistory(data.history);
        if (!data.ok && data.error) notify(data.error);
      } catch {
        notify(action === 'undo' ? t('Could not undo: the workspace server is not reachable.') : t('Could not redo: the workspace server is not reachable.'), { tone: 'warning' });
      }
    },
    [notify]
  );
  const handleUndo = useCallback(() => runHistory('undo'), [runHistory]);
  const handleRedo = useCallback(() => runHistory('redo'), [runHistory]);

  // ---------------------------------------------------------------------------
  // Map lifecycle
  // ---------------------------------------------------------------------------
  const handleMapCreation = useCallback((payload: SetupConfigPayload) => {
    const { naturalWidth: width, naturalHeight: height } = payload.imageElement;
    const orientation = payload.config.orientation ?? DEFAULT_HEX_ORIENTATION;
    const hexGrid = generateHexGrid(width, height, payload.config.hexSize, orientation);
    setMapData({
      adventureId: newAdventureId(),
      name: payload.name,
      image: payload.imageSrc,
      hexes: hexGrid,
      annotations: [],
      regions: [],
      characters: [],
      config: {
        ...payload.config,
        imageWidth: width,
        imageHeight: height,
        orientation,
      },
      timeline: { ...DEFAULT_TIMELINE_CONFIG, milestones: [] },
    });
    setUiState((prev) => resetSessionUiState(prev, View.Editor));
  }, []);

  const closeMap = useCallback(() => {
    setMapData(null);
    setUiState((prev) => resetSessionUiState(prev, View.Setup));
    notify(t('Map closed. It is kept as a draft you can resume.'), {
      action: { label: t('Undo'), run: () => void runHistory('undo') },
    });
  }, [notify, runHistory]);

  const requestNewMap = () => {
    if (!mapData) {
      navigate(View.Setup);
      return;
    }
    setConfirmRequest({
      title: t('Start a new map?'),
      message: (
        <>
          <p>
            <strong className="text-white">{mapData.name || t('Untitled Realm')}</strong> {t('will be closed.')}</p>
          <p className="text-slate-400">
            {t('It stays saved as a draft in this browser and you can undo this step.')}{saveStatus.state === 'error' && ` ${t('Autosave failed for this map, so export a JSON copy first.')}`}
          </p>
        </>
      ),
      confirmLabel: t('Close map and start new'),
      tone: 'primary',
      onConfirm: closeMap,
    });
  };

  const handleDiscardDraft = () => {
    try {
      localStorage.removeItem(AUTOSAVE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setSavedDraft(null);
  };

  const handleRehydrate = (data: MapData) => {
    setMapData(hydrateMapData(data));
    setUiState((prev) => resetSessionUiState(prev, View.Editor));
  };

  // Global "?" shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const agentActive = lastAgentActivityAt !== null && now - lastAgentActivityAt < AGENT_ACTIVE_WINDOW_MS;
  const isWorkspaceView = view === View.Editor || view === View.Timeline || view === View.Story;

  const setupScreen = (
    <ImageSetup
      onMapCreate={handleMapCreation}
      onRehydrate={handleRehydrate}
      savedDraft={savedDraft}
      onDiscardDraft={handleDiscardDraft}
    />
  );

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 flex flex-col">
      <header className="w-full max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <LogoIcon />
          <span className="text-lg font-bold tracking-tight text-white font-display">Hex Map Creator</span>
        </div>

        <nav aria-label={t('Workspaces')} className="order-3 lg:order-none w-full lg:w-auto overflow-x-auto">
          <ul className="flex items-center gap-1 p-1 bg-slate-900/80 border border-slate-800 rounded-xl w-max">
            {NAV_ITEMS.map((item) => {
              const active = view === item.view;
              return (
                <li key={item.view}>
                  <button
                    type="button"
                    onClick={() => navigate(item.view)}
                    disabled={!mapData}
                    aria-current={active ? 'page' : undefined}
                    title={!mapData ? t('Create or open a map first') : undefined}
                    className={`flex items-center gap-2 px-3 py-1.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed ${
                      active ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    {item.icon}
                    {t(item.label)}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <RoomButton session={session} onClick={openSession} />
          {agentActive && (
            <span
              className="hidden md:flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-violet-200 bg-violet-950/60 border border-violet-700/60 rounded-full"
              title={t('An AI agent is working on this workspace through MCP. Its changes appear here live.')}
            >
              <BotIcon className="w-3.5 h-3.5" /> <span className="sr-only 2xl:not-sr-only">{t('Agent active')}</span></span>
          )}
          {mapData && saveStatus.state === 'saved' && (
            <span
              className="hidden md:flex items-center gap-1.5 text-xs text-slate-400"
              title={t('Autosaved in this browser at {time}', { time: saveStatus.at.toLocaleTimeString() })}
            >
              <SavedIcon className="w-4 h-4 text-emerald-400" /> <span className="sr-only 2xl:not-sr-only">{t('Saved')}</span></span>
          )}
          {mapData && saveStatus.state === 'error' && (
            <button
              type="button"
              onClick={() => navigate(View.Export)}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-amber-200 bg-amber-950/60 border border-amber-700/60 rounded-full"
              title={t('This map is too large for browser storage. Export a JSON copy to keep your work.')}
            >
              <SaveErrorIcon className="w-4 h-4" /> {t('Not saved locally')}</button>
          )}
          <LanguageMenu value={uiState.locale} onChange={(pref) => void changeLocale(pref)} />
          <button
            type="button"
            onClick={() => setIsShortcutsOpen(true)}
            aria-label={t('Keyboard shortcuts')}
            title={t('Keyboard shortcuts (?)')}
            className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg"
          >
            <KeyboardIcon />
          </button>
          {view !== View.Setup && (
            <button
              type="button"
              onClick={requestNewMap}
              className="px-3.5 py-2 text-sm font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              {t('New map')}</button>
          )}
        </div>
      </header>

      {mapData && view === View.Editor && !uiState.layers.previewPlayerView && <EncounterPanel map={mapData} ui={uiState}
        onMap={setMapData} onUI={patchUi} report={(message)=>notify(message,{tone:'warning'})}/>}
      <main className="w-full flex-grow flex items-start justify-center">
        {!mapData || view === View.Setup ? (
          setupScreen
        ) : view === View.Compendium ? (
          <CompendiumWorkspace
            mapData={mapData}
            setMapData={setMapData}
            tab={uiState.compendiumTab}
            filters={uiState.compendiumFilters}
            onUiChange={patchUi}
            onOpenCharacter={() => patchUi({ view: View.Story, storyMode: 'cast' })}
            onOpenChapter={(id) => patchUi({ view: View.Story, storyMode: 'chapters', focusedChapterId: id })}
            onConfirm={setConfirmRequest}
            notify={notify}
          />
        ) : view === View.Export ? (
          <ExportView mapData={mapData} gmKey={gmKey} onBackToEditor={() => navigate(View.Editor)} />
        ) : isWorkspaceView ? (
          <MapEditor
            mapData={mapData}
            setMapData={setMapData}
            ui={uiState}
            onUiChange={patchUi}
            onNavigate={navigate}
            notify={notify}
            history={history}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onConfirm={setConfirmRequest}
          />
        ) : (
          setupScreen
        )}
      </main>

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      {confirmRequest && (
        <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />
      )}
      {isShortcutsOpen && <ShortcutsDialog onClose={() => setIsShortcutsOpen(false)} />}
      {isSessionOpen && (
        <SessionDialog
          session={session}
          gmKey={gmKey}
          onClose={() => setIsSessionOpen(false)}
          onRotate={rotateRoomCode}
          onRemovePlayer={(id) => void removePlayer(id)}
          onPreview={() => {
            setIsSessionOpen(false);
            if (mapDataRef.current) patchUi({ view: View.Editor, layers: { previewPlayerView: true } });
          }}
        />
      )}
    </div>
  );
};

export default App;
