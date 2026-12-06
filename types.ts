export enum View {
  Setup = 'setup',
  Editor = 'editor',
  Export = 'export',
}

export enum AnnotationCategory {
  Interest = 'Point of Interest',
  Resource = 'Resource',
  Enemy = 'Enemy',
  Terrain = 'Terrain',
  Objective = 'Objective',
  Danger = 'Danger',
}

export enum TurnActivationType {
  Permanent = 'permanent',
  Exact = 'exact',
  Start = 'start',
  Range = 'range',
  Interval = 'interval',
}

export type EventStatus = 'scheduled' | 'active' | 'resolved' | 'cancelled';

export type EventPriority = 'low' | 'normal' | 'high' | 'critical';

export type HexOrientation = 'pointy' | 'flat';

export type EditorTool = 'inspect' | 'pan' | 'measure' | 'region';

export interface TurnActivation {
  type: TurnActivationType;
  startTurn?: number;
  endTurn?: number;
  interval?: number;
}

export type CharacterVoiceName = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';

export interface ReferenceCharacter {
  id: string;
  name: string;
  role?: string;
  description?: string;
  color: string;
  defaultGifUrl?: string;
  voiceName?: CharacterVoiceName;
  voiceStyle?: string;
}

export interface DialogueLine {
  id: string;
  order: number;
  characterId?: string;
  speakerName: string;
  text: string;
  emotion?: string;
  gifUrl?: string;
  audioUrl?: string;
  durationSec?: number;
}

export interface DialogueSequence {
  title?: string;
  linearOrder?: number;
  sceneGifUrl?: string;
  audioTrackUrl?: string;
  audioTrackName?: string;
  fullScriptText?: string;
  lines: DialogueLine[];
}

export interface Annotation {
  id: string;
  hexId: string;
  category: AnnotationCategory;
  title?: string;
  text: string;
  turnActivation: TurnActivation;
  status?: EventStatus;
  priority?: EventPriority;
  linkedEventIds?: string[];
  tags?: string[];
  dialogue?: DialogueSequence;
}

export interface TimelineMilestone {
  id: string;
  title: string;
  startTurn: number;
  endTurn?: number;
  color: string;
  notes?: string;
}

export interface TimelineConfig {
  maxTurn: number;
  turnLabel: string;
  playbackSpeedMs: number;
  milestones: TimelineMilestone[];
}

export interface Point {
  x: number;
  y: number;
}

export interface Hex {
  id: string; // "q,r"
  q: number; // column
  r: number; // row
  center: Point;
  vertices: Point[];
}

export interface MapConfig {
  hexSize: number;
  imageWidth: number;
  imageHeight: number;
  orientation?: HexOrientation;
  gridColor?: string;
  gridOpacity?: number;
  showGrid?: boolean;
  showCoordinates?: boolean;
  showRegionFills?: boolean;
}

export interface Region {
  id: string;
  name: string;
  hexIds: string[];
  color: string;
}

export interface MapData {
  name?: string;
  image: string; // base64 data URL or asset URL
  hexes: Hex[];
  annotations: Annotation[];
  regions: Region[];
  characters?: ReferenceCharacter[];
  config: MapConfig;
  timeline?: TimelineConfig;
}

export interface RenderOptions {
  visibleCategories: Record<AnnotationCategory, boolean>;
  visibleStatuses?: Record<EventStatus, boolean>;
  currentTurn: number | null; // null = show all turns
  showGrid: boolean;
  showCoordinates: boolean;
  showRegions: boolean;
  showRegionFills: boolean;
  showEventLinks?: boolean;
  showDialoguePaths?: boolean;
  gridColor: string;
  gridOpacity: number;
  selectedRegionHexIds?: string[];
  focusedHexId?: string | null;
  focusedEventId?: string | null;
  measureHexIds?: [string | null, string | null];
}

export type ProceduralTheme =
  | 'realm'
  | 'archipelago'
  | 'highlands'
  | 'dunes'
  | 'frost'
  | 'sector';
