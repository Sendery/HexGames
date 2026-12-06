import { MapData, View } from '../types';
import {
  DEFAULT_GRID_COLOR,
  DEFAULT_GRID_OPACITY,
  DEFAULT_HEX_ORIENTATION,
  DEFAULT_HEX_SIZE,
  DEFAULT_TIMELINE_CONFIG,
} from '../constants';
import { generateHexGrid, hydrateMapData } from '../services/hexCore';

export interface WorkspaceUIState {
  view: View;
  turnFilterEnabled: boolean;
  currentTurn: number;
  focusedHexId: string | null;
  focusedEventId: string | null;
  measureHexIds: [string | null, string | null];
  focusedDialogueEventId?: string | null;
  activeDialogueLineIndex?: number | null;
}

export interface WorkspaceSnapshot {
  version: number;
  updatedAt: string;
  source: 'ui' | 'mcp' | 'system';
  mapData: MapData | null;
  uiState: WorkspaceUIState;
}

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
  private uiState: WorkspaceUIState = {
    view: View.Setup,
    turnFilterEnabled: true,
    currentTurn: 1,
    focusedHexId: null,
    focusedEventId: null,
    measureHexIds: [null, null],
    focusedDialogueEventId: null,
    activeDialogueLineIndex: null,
  };
  private version = 1;
  private updatedAt = new Date().toISOString();
  private source: 'ui' | 'mcp' | 'system' = 'system';
  private subscribers = new Set<Subscriber>();

  getSnapshot(): WorkspaceSnapshot {
    return {
      version: this.version,
      updatedAt: this.updatedAt,
      source: this.source,
      mapData: this.mapData,
      uiState: this.uiState,
    };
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

  replaceFromSync(
    mapData: MapData | null,
    uiState?: Partial<WorkspaceUIState>,
    source: 'ui' | 'mcp' | 'system' = 'ui'
  ): WorkspaceSnapshot {
    this.mapData = mapData ? hydrateMapData(mapData) : null;
    if (uiState) {
      this.uiState = { ...this.uiState, ...uiState };
    }
    this.version += 1;
    this.updatedAt = new Date().toISOString();
    this.source = source;
    this.emit();
    return this.getSnapshot();
  }

  updateUIState(patch: Partial<WorkspaceUIState>, source: 'ui' | 'mcp' = 'mcp'): WorkspaceSnapshot {
    this.uiState = { ...this.uiState, ...patch };
    this.version += 1;
    this.updatedAt = new Date().toISOString();
    this.source = source;
    this.emit();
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
    source: 'ui' | 'mcp' = 'mcp',
    uiPatch?: Partial<WorkspaceUIState>
  ): WorkspaceSnapshot {
    const current = this.requireMap();
    this.mapData = hydrateMapData(updater(current));
    if (uiPatch) {
      this.uiState = { ...this.uiState, ...uiPatch };
    }
    this.version += 1;
    this.updatedAt = new Date().toISOString();
    this.source = source;
    this.emit();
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

    return this.replaceFromSync(
      newMap,
      {
        view: View.Editor,
        turnFilterEnabled: true,
        currentTurn: 1,
        focusedHexId: null,
        focusedEventId: null,
        measureHexIds: [null, null],
        focusedDialogueEventId: null,
        activeDialogueLineIndex: null,
      },
      'mcp'
    );
  }
}

export const workspaceStore = new WorkspaceStore();
