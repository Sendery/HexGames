import {
  MapData,
  View,
  WorkspaceHistoryInfo,
  WorkspaceUIState,
  WorkspaceUIStatePatch,
} from '../types';
import {
  DEFAULT_GRID_COLOR,
  DEFAULT_GRID_OPACITY,
  DEFAULT_HEX_ORIENTATION,
  DEFAULT_HEX_SIZE,
  DEFAULT_TIMELINE_CONFIG,
  DEFAULT_WORKSPACE_UI_STATE,
  resetSessionUiState,
} from '../constants';
import { generateHexGrid, hydrateMapData } from '../services/hexCore';
import { mergeUiState } from '../services/uiState';

export { mergeUiState };

export type { WorkspaceUIState };

export type WorkspaceSource = 'ui' | 'mcp' | 'system';

export interface WorkspaceSnapshot {
  version: number;
  updatedAt: string;
  source: WorkspaceSource;
  mapData: MapData | null;
  uiState: WorkspaceUIState;
  history: WorkspaceHistoryInfo;
  /** ISO timestamp of the last MCP tool call, or null if no agent has acted yet. */
  lastAgentActivityAt: string | null;
}

const HISTORY_LIMIT = 40;
/** Consecutive browser syncs closer than this are merged into one undo step. */
const UI_HISTORY_COALESCE_MS = 700;

type Subscriber = (snapshot: WorkspaceSnapshot) => void;

export const createDefaultSvgDataUrl = (
  width: number,
  height: number,
  title = 'Hex Map'
): string => {
  const safeTitle = title.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <radialGradient id="bg" cx="50%" cy="45%" r="70%">
      <stop offset="0%" stop-color="#1e3a5f"/>
      <stop offset="65%" stop-color="#0f253e"/>
      <stop offset="100%" stop-color="#091526"/>
    </radialGradient>
    <linearGradient id="land" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#2d5a43"/>
      <stop offset="55%" stop-color="#3a6b4c"/>
      <stop offset="100%" stop-color="#244736"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#bg)"/>
  <path d="M ${width * 0.16} ${height * 0.58} C ${width * 0.14} ${height * 0.25}, ${width * 0.42} ${height * 0.14}, ${width * 0.62} ${height * 0.24} C ${width * 0.82} ${height * 0.34}, ${width * 0.88} ${height * 0.68}, ${width * 0.66} ${height * 0.82} C ${width * 0.44} ${height * 0.92}, ${width * 0.2} ${height * 0.78}, ${width * 0.16} ${height * 0.58} Z" fill="url(#land)" stroke="#d9c696" stroke-opacity="0.45" stroke-width="4"/>
  <path d="M ${width * 0.32} ${height * 0.42} Q ${width * 0.48} ${height * 0.52}, ${width * 0.62} ${height * 0.48} T ${width * 0.78} ${height * 0.62}" fill="none" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="5" stroke-linecap="round"/>
  <text x="24" y="${height - 20}" fill="#94a3b8" fill-opacity="0.45" font-family="sans-serif" font-size="14">${safeTitle}</text>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

export class WorkspaceStore {
  private mapData: MapData | null = null;
  private uiState: WorkspaceUIState = { ...DEFAULT_WORKSPACE_UI_STATE };
  private version = 1;
  private updatedAt = new Date().toISOString();
  private source: WorkspaceSource = 'system';
  private subscribers = new Set<Subscriber>();
  private undoStack: (MapData | null)[] = [];
  private redoStack: (MapData | null)[] = [];
  private lastHistoryPushAt = 0;
  private lastHistorySource: WorkspaceSource | null = null;
  private lastAgentActivityAt: string | null = null;
  /**
   * When set (stdio MCP bridged to a running HTTP server), undo/redo are executed
   * by the HTTP server so there is a single shared history.
   */
  historyDelegate: ((action: 'undo' | 'redo') => Promise<WorkspaceHistoryInfo>) | null = null;
  /**
   * Turn playback runs here, on the server, so every browser (Game Master and players)
   * sees the same turn at the same time. Only the HTTP server enables it.
   */
  playbackEnabled = false;
  private playbackTimer: ReturnType<typeof setInterval> | null = null;
  private playbackSpeedMs = 0;

  getSnapshot(): WorkspaceSnapshot {
    return {
      version: this.version,
      updatedAt: this.updatedAt,
      source: this.source,
      mapData: this.mapData,
      uiState: this.uiState,
      history: this.getHistoryInfo(),
      lastAgentActivityAt: this.lastAgentActivityAt,
    };
  }

  getHistoryInfo(): WorkspaceHistoryInfo {
    return {
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      undoDepth: this.undoStack.length,
      redoDepth: this.redoStack.length,
    };
  }

  /** Mark that an MCP agent just acted (shown as "Agent active" in the browser header). */
  noteAgentActivity() {
    this.lastAgentActivityAt = new Date().toISOString();
  }

  subscribe(listener: Subscriber): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  private emit() {
    const snap = this.getSnapshot();
    for (const listener of this.subscribers) {
      listener(snap);
    }
  }

  private bump(source: WorkspaceSource) {
    this.version += 1;
    this.updatedAt = new Date().toISOString();
    this.source = source;
    if (source === 'mcp') this.noteAgentActivity();
    this.emit();
    this.syncPlayback();
  }

  private syncPlayback() {
    if (!this.playbackEnabled) return;
    const shouldPlay = Boolean(this.mapData) && this.uiState.isPlaying;
    const speed = Math.max(400, this.mapData?.timeline?.playbackSpeedMs ?? 1400);
    if (!shouldPlay) {
      if (this.playbackTimer) clearInterval(this.playbackTimer);
      this.playbackTimer = null;
      return;
    }
    if (this.playbackTimer && speed === this.playbackSpeedMs) return;
    if (this.playbackTimer) clearInterval(this.playbackTimer);
    this.playbackSpeedMs = speed;
    this.playbackTimer = setInterval(() => {
      const maxTurn = Math.max(1, this.mapData?.timeline?.maxTurn ?? 12);
      const turn = this.uiState.currentTurn >= maxTurn ? 1 : this.uiState.currentTurn + 1;
      this.uiState = mergeUiState(this.uiState, { currentTurn: turn, turnFilterEnabled: true });
      this.bump('system');
    }, speed);
  }

  /**
   * Record the current map as an undo step before it is replaced.
   * Browser syncs arriving in quick succession collapse into one step.
   */
  private recordHistory(next: MapData | null, source: WorkspaceSource) {
    const now = Date.now();
    const coalesce =
      source === 'ui' &&
      this.lastHistorySource === 'ui' &&
      now - this.lastHistoryPushAt < UI_HISTORY_COALESCE_MS &&
      this.undoStack.length > 0;
    if (!coalesce) {
      this.undoStack.push(this.mapData);
      if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    }
    this.redoStack = [];
    this.lastHistoryPushAt = now;
    this.lastHistorySource = source;
    // Share the (large) image string with the previous version to keep history cheap.
    if (next && this.mapData && next.image === this.mapData.image) {
      next.image = this.mapData.image;
    }
  }

  replaceFromSync(
    mapData: MapData | null,
    uiState?: WorkspaceUIStatePatch,
    source: WorkspaceSource = 'ui'
  ): WorkspaceSnapshot {
    const next = mapData ? hydrateMapData(mapData) : null;
    this.recordHistory(next, source);
    this.mapData = next;
    this.uiState = mergeUiState(this.uiState, uiState);
    this.bump(source);
    return this.getSnapshot();
  }

  updateUIState(patch: WorkspaceUIStatePatch, source: 'ui' | 'mcp' = 'mcp'): WorkspaceSnapshot {
    this.uiState = mergeUiState(this.uiState, patch);
    this.bump(source);
    return this.getSnapshot();
  }

  /** Replace only the picture of the current map (redrawn tile board). Not an edit: no undo step. */
  amendImage(image: string): WorkspaceSnapshot {
    const current = this.requireMap();
    if (current.image !== image) {
      this.mapData = { ...current, image };
      this.bump('system');
    }
    return this.getSnapshot();
  }

  /** Undo the last map change (from the browser or an agent). */
  undo(source: WorkspaceSource = 'mcp'): WorkspaceSnapshot {
    if (this.undoStack.length === 0) throw new Error('Nothing to undo.');
    const previous = this.undoStack.pop() ?? null;
    this.redoStack.push(this.mapData);
    return this.restore(previous, source);
  }

  redo(source: WorkspaceSource = 'mcp'): WorkspaceSnapshot {
    if (this.redoStack.length === 0) throw new Error('Nothing to redo.');
    const next = this.redoStack.pop() ?? null;
    this.undoStack.push(this.mapData);
    return this.restore(next, source);
  }

  private restore(mapData: MapData | null, source: WorkspaceSource): WorkspaceSnapshot {
    const hadMap = Boolean(this.mapData);
    this.mapData = mapData;
    this.lastHistorySource = null;
    if (!mapData) {
      this.uiState = resetSessionUiState(this.uiState, View.Setup);
    } else if (!hadMap || this.uiState.view === View.Setup) {
      this.uiState = resetSessionUiState(this.uiState, View.Editor);
    }
    // Broadcast history restores as 'system' so every browser and bridged stdio process applies them.
    if (source === 'mcp') this.noteAgentActivity();
    this.bump('system');
    return this.getSnapshot();
  }

  requireMap(): MapData {
    if (!this.mapData) {
      throw new Error(
        'No active map in workspace. Call create_map or import_map_json first, or open a map in the browser UI.'
      );
    }
    return this.mapData;
  }

  mutateMap(
    updater: (current: MapData) => MapData,
    source: WorkspaceSource = 'mcp',
    uiPatch?: WorkspaceUIStatePatch
  ): WorkspaceSnapshot {
    const current = this.requireMap();
    const next = hydrateMapData(updater(current));
    this.recordHistory(next, source);
    this.mapData = next;
    this.uiState = mergeUiState(this.uiState, uiPatch);
    this.bump(source);
    return this.getSnapshot();
  }

  createNewMap(params: {
    name?: string;
    width?: number;
    height?: number;
    hexSize?: number;
    orientation?: 'pointy' | 'flat';
    imageDataUrl?: string;
    gridColor?: string;
    gridOpacity?: number;
    maxTurn?: number;
    turnLabel?: string;
  }): WorkspaceSnapshot {
    const width = params.width ?? 1200;
    const height = params.height ?? 900;
    const hexSize = params.hexSize ?? DEFAULT_HEX_SIZE;
    const orientation = params.orientation ?? DEFAULT_HEX_ORIENTATION;
    const name = params.name?.trim() || 'Agent Campaign Map';
    const image = params.imageDataUrl || createDefaultSvgDataUrl(width, height, name);
    const hexes = generateHexGrid(width, height, hexSize, orientation);

    const newMap: MapData = {
      name,
      image,
      hexes,
      annotations: [],
      regions: [],
      characters: [],
      config: {
        hexSize,
        imageWidth: width,
        imageHeight: height,
        orientation,
        gridColor: params.gridColor ?? DEFAULT_GRID_COLOR,
        gridOpacity: params.gridOpacity ?? DEFAULT_GRID_OPACITY,
        showGrid: true,
        showCoordinates: false,
        showRegionFills: true,
      },
      timeline: {
        ...DEFAULT_TIMELINE_CONFIG,
        maxTurn: params.maxTurn ?? DEFAULT_TIMELINE_CONFIG.maxTurn,
        turnLabel: params.turnLabel ?? DEFAULT_TIMELINE_CONFIG.turnLabel,
        milestones: [],
      },
    };

    return this.replaceFromSync(newMap, resetSessionUiState(this.uiState, View.Editor), 'mcp');
  }
}

export const workspaceStore = new WorkspaceStore();
