import React, { useState, useCallback, useEffect, useRef } from 'react';
import ImageSetup, { SetupConfigPayload } from './components/ImageSetup';
import MapEditor, { EditorRemoteUIState } from './components/MapEditor';
import ExportView from './components/ExportView';
import { MapData, View } from './types';
import { generateHexGrid, hydrateMapData } from './services/mapService';
import { LogoIcon } from './components/icons';
import {
  AUTOSAVE_STORAGE_KEY,
  DEFAULT_HEX_ORIENTATION,
  DEFAULT_TIMELINE_CONFIG,
} from './constants';

interface ServerWorkspaceSnapshot {
  version: number;
  updatedAt: string;
  source: 'ui' | 'mcp' | 'system';
  mapData: MapData | null;
  uiState: EditorRemoteUIState & { view: View };
}

const DEFAULT_UI_STATE: EditorRemoteUIState = {
  turnFilterEnabled: true,
  currentTurn: 1,
  focusedHexId: null,
  focusedEventId: null,
  measureHexIds: [null, null],
  focusedDialogueEventId: null,
  activeDialogueLineIndex: null,
};

const App: React.FC = () => {
  const [view, setView] = useState<View>(View.Setup);
  const [mapData, setMapData] = useState<MapData | null>(null);
  const [uiState, setUiState] = useState<EditorRemoteUIState>(DEFAULT_UI_STATE);

  const lastServerVersionRef = useRef<number>(0);
  const hasReceivedInitialSseRef = useRef<boolean>(false);
  const isApplyingRemoteRef = useRef<boolean>(false);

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

  // Subscribe to live server workspace updates (MCP <-> UI bidirectional sync)
  useEffect(() => {
    const es = new EventSource('/api/workspace/stream');

    const handleWorkspaceEvent = (event: MessageEvent<string>) => {
      try {
        const snap = JSON.parse(event.data) as ServerWorkspaceSnapshot;
        const isInitial = !hasReceivedInitialSseRef.current;
        hasReceivedInitialSseRef.current = true;

        if (snap.version <= lastServerVersionRef.current) return;
        lastServerVersionRef.current = snap.version;

        // Do not overwrite active UI edits with echoes we sent ourselves
        if (snap.source === 'ui') return;
        // On initial connect to a fresh empty server, leave Setup clean (autosave banner remains available)
        if (isInitial && snap.source === 'system' && !snap.mapData) return;

        isApplyingRemoteRef.current = true;
        setMapData(snap.mapData ? hydrateMapData(snap.mapData) : null);
        setView(snap.uiState?.view ?? (snap.mapData ? View.Editor : View.Setup));
        if (snap.uiState) {
          setUiState({
            turnFilterEnabled: snap.uiState.turnFilterEnabled,
            currentTurn: snap.uiState.currentTurn,
            focusedHexId: snap.uiState.focusedHexId,
            focusedEventId: snap.uiState.focusedEventId,
            measureHexIds: snap.uiState.measureHexIds ?? [null, null],
            focusedDialogueEventId: snap.uiState.focusedDialogueEventId ?? null,
            activeDialogueLineIndex: snap.uiState.activeDialogueLineIndex ?? null,
          });
        }
        window.requestAnimationFrame(() => {
          isApplyingRemoteRef.current = false;
        });
      } catch {
        // Ignore malformed SSE packets
      }
    };

    es.addEventListener('workspace', handleWorkspaceEvent as EventListener);
    return () => {
      es.removeEventListener('workspace', handleWorkspaceEvent as EventListener);
      es.close();
    };
  }, []);

  // Push local UI mutations to the shared workspace store so MCP agents see live state
  useEffect(() => {
    if (!hasReceivedInitialSseRef.current || isApplyingRemoteRef.current) return;

    const timer = window.setTimeout(() => {
      fetch('/api/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mapData,
          uiState: {
            view,
            ...uiState,
          },
          source: 'ui',
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as { version?: number };
          if (typeof data.version === 'number') {
            lastServerVersionRef.current = Math.max(lastServerVersionRef.current, data.version);
          }
        })
        .catch(() => {
          // Ignore transient network errors when offline
        });
    }, 150);

    return () => window.clearTimeout(timer);
  }, [mapData, view, uiState]);

  useEffect(() => {
    if (!mapData) return;
    try {
      localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(mapData));
      setSavedDraft(mapData);
    } catch {
      // Skip autosave if image exceeds browser storage quota
    }
  }, [mapData]);

  const handleUiStatePatch = useCallback((patch: Partial<EditorRemoteUIState>) => {
    setUiState((prev) => {
      const next: EditorRemoteUIState = {
        turnFilterEnabled: patch.turnFilterEnabled ?? prev.turnFilterEnabled,
        currentTurn: patch.currentTurn ?? prev.currentTurn,
        focusedHexId: patch.focusedHexId !== undefined ? patch.focusedHexId : prev.focusedHexId,
        focusedEventId:
          patch.focusedEventId !== undefined ? patch.focusedEventId : prev.focusedEventId,
        measureHexIds: patch.measureHexIds ?? prev.measureHexIds,
        focusedDialogueEventId:
          patch.focusedDialogueEventId !== undefined
            ? patch.focusedDialogueEventId
            : prev.focusedDialogueEventId,
        activeDialogueLineIndex:
          patch.activeDialogueLineIndex !== undefined
            ? patch.activeDialogueLineIndex
            : prev.activeDialogueLineIndex,
      };
      if (
        next.turnFilterEnabled === prev.turnFilterEnabled &&
        next.currentTurn === prev.currentTurn &&
        next.focusedHexId === prev.focusedHexId &&
        next.focusedEventId === prev.focusedEventId &&
        next.measureHexIds[0] === prev.measureHexIds[0] &&
        next.measureHexIds[1] === prev.measureHexIds[1] &&
        next.focusedDialogueEventId === prev.focusedDialogueEventId &&
        next.activeDialogueLineIndex === prev.activeDialogueLineIndex
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const handleMapCreation = useCallback((payload: SetupConfigPayload) => {
    const { naturalWidth: width, naturalHeight: height } = payload.imageElement;
    const orientation = payload.config.orientation ?? DEFAULT_HEX_ORIENTATION;
    const hexGrid = generateHexGrid(width, height, payload.config.hexSize, orientation);
    setMapData({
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
    setUiState(DEFAULT_UI_STATE);
    setView(View.Editor);
  }, []);

  const handleReset = () => {
    setMapData(null);
    setUiState(DEFAULT_UI_STATE);
    setView(View.Setup);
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
    setUiState(DEFAULT_UI_STATE);
    setView(View.Editor);
  };

  const renderView = () => {
    switch (view) {
      case View.Editor:
        if (!mapData) {
          return (
            <ImageSetup
              onMapCreate={handleMapCreation}
              onRehydrate={handleRehydrate}
              savedDraft={savedDraft}
              onDiscardDraft={handleDiscardDraft}
            />
          );
        }
        return (
          <MapEditor
            mapData={mapData}
            setMapData={setMapData}
            remoteUiState={uiState}
            onUiStateChange={handleUiStatePatch}
            onExport={() => setView(View.Export)}
            onBackToSetup={handleReset}
          />
        );
      case View.Export:
        if (!mapData) {
          return (
            <ImageSetup
              onMapCreate={handleMapCreation}
              onRehydrate={handleRehydrate}
              savedDraft={savedDraft}
              onDiscardDraft={handleDiscardDraft}
            />
          );
        }
        return <ExportView mapData={mapData} onBackToEditor={() => setView(View.Editor)} />;
      case View.Setup:
      default:
        return (
          <ImageSetup
            onMapCreate={handleMapCreation}
            onRehydrate={handleRehydrate}
            savedDraft={savedDraft}
            onDiscardDraft={handleDiscardDraft}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 flex flex-col">
      <header className="w-full max-w-[1440px] mx-auto flex items-center justify-between gap-8 px-4 py-4">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <LogoIcon />
          <h1 className="text-xl font-bold tracking-tight text-white">Hex Map Creator</h1>
        </div>

        <nav className="hidden sm:flex items-center gap-6 text-sm font-medium text-slate-400">
          <button
            type="button"
            onClick={() => setView(View.Setup)}
            className={`transition-colors whitespace-nowrap shrink-0 ${
              view === View.Setup ? 'text-white' : 'hover:text-slate-200'
            }`}
          >
            Setup
          </button>
          <button
            type="button"
            onClick={() => mapData && setView(View.Editor)}
            disabled={!mapData}
            className={`transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
              view === View.Editor ? 'text-white' : 'hover:text-slate-200'
            }`}
          >
            Editor
          </button>
          <button
            type="button"
            onClick={() => mapData && setView(View.Export)}
            disabled={!mapData}
            className={`transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
              view === View.Export ? 'text-white' : 'hover:text-slate-200'
            }`}
          >
            Export
          </button>
        </nav>

        <div className="shrink-0">
          {view !== View.Setup ? (
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Create New Map
            </button>
          ) : (
            <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
              Cartography Studio
            </span>
          )}
        </div>
      </header>

      <main className="w-full flex-grow flex items-start justify-center pt-1">
        {renderView()}
      </main>
    </div>
  );
};

export default App;
