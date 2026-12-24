/**
 * Top-level workspaces. Each one is reachable from the single header navigation
 * and through the MCP `navigate` tool.
 */
export enum View {
  Setup = 'setup',
  Editor = 'editor', // "Map" workspace
  Timeline = 'timeline',
  Story = 'story',
  Compendium = 'compendium', // Items and Rules
  Table = 'table', // Running the game: room, players, projector, companion app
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

/** Tools a person (or agent) can pick in the Map workspace toolbar. */
export type CanvasTool = 'inspect' | 'pan' | 'measure';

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
  /** Game stats (sheet). Optional: a cast member can be a pure speaker. */
  stats?: CharacterStats;
  /** Extra reference images (URLs or image data URLs). */
  gallery?: string[];
  /** Items carried, from the Compendium. Worn items are carried too. */
  inventory?: InventoryEntry[];
  /** Person who plays this character. */
  player?: string;
  /** Rival played by the Game Master. */
  opponent?: boolean;
  /** Item worn in each slot. */
  equipment?: Equipment;
  /** What changes during play. */
  condition?: CharacterCondition;
}

/** Same slots, in the same order, as the PyRats app. */
export type ItemSlot = 'weapon' | 'offhand' | 'head' | 'charm' | 'coat' | 'boots' | 'belt' | 'ring';
export type Equipment = Partial<Record<ItemSlot, string>>;

export interface CharacterCondition {
  /** Damage taken: life = maximum life − wounds. */
  wounds: number;
  courageSpent: number;
  xp: number;
  coins: number;
  /** Points trained per skill (see SKILLS in services/characterSheet.ts). */
  training: Record<string, number>;
  /** Active states, e.g. "envenenado". */
  states: string[];
  notes: string;
}

export interface CharacterStats {
  level: number;
  health: number;
  strength: number;
  dexterity: number;
  cunning: number;
  /** Dice notation, e.g. "d8" or "2d6". */
  baseDie: string;
}

export interface InventoryEntry {
  itemId: string;
  quantity: number;
}

// --- Compendium: items and rules -------------------------------------------------

export interface GameItem {
  id: string;
  name: string;
  description?: string;
  /** Image URL or image data URL. */
  image?: string;
  price?: number;
  minLevel?: number;
  /** Where it is worn. Without a slot it is only carried. */
  slot?: ItemSlot;
  /** 0 common, 1 uncommon, 2 rare, 3 epic, 4 mythic. */
  rarity?: number;
  /** What it adds while worn, e.g. { dano: 2 }. Keys in services/characterSheet.ts. */
  bonuses?: Record<string, number>;
  weight?: number;
  use?: ItemUse;
  /** One short sentence for the children's sheet in PyRats. */
  kidText?: string;
  tags: string[];
  /** Rules that apply to this item. */
  ruleIds?: string[];
}

export interface ItemUse {
  kind: 'heal' | 'courage' | 'cure' | 'spend';
  amount: number;
}

export interface RuleCategory {
  id: string;
  name: string;
}

export interface GameRule {
  id: string;
  name: string;
  description: string;
  categoryIds: string[];
  examples: string[];
  /** Reference images (URLs or image data URLs). */
  images: string[];
  /** Inactive rules stay in the book but are not in play (and players do not see them). */
  isActive: boolean;
}

// --- Story chapters ----------------------------------------------------------------

/**
 * A chapter or scene of the written story. Chapters form a tree (parentId) ordered by `order`.
 * `content` is plain text; links to other things use `@[label](type:id)` (see services/storyChapters.ts).
 */
export interface StoryChapter {
  id: string;
  parentId: string | null;
  title: string;
  content: string;
  order: number;
  /** Map event this chapter tells. */
  linkedEventId?: string;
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
  /** Decision / condition shown on the link to each follow-up event (key = target event id). */
  linkLabels?: Record<string, string>;
  /** Story thread (lane in the Story flow diagram). */
  thread?: string;
  /** Story-critical: only the Game Master sees it, never the players. */
  hiddenFromPlayers?: boolean;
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
  /** Only the Game Master sees this region. */
  hiddenFromPlayers?: boolean;
}

export interface Encounter {
  id: string;
  name: string;
  anchorHexId: string;
  unlockTurn: number;
  map: Omit<MapData, 'encounters'>;
}

export interface MapData {
  encounters?: Encounter[];
  /** Stable identity shared by JSON exports and synchronized PyRats rulebooks. */
  adventureId?: string;
  name?: string;
  image: string; // base64 data URL or asset URL
  hexes: Hex[];
  annotations: Annotation[];
  regions: Region[];
  characters?: ReferenceCharacter[];
  config: MapConfig;
  timeline?: TimelineConfig;
  /** Compendium › Items */
  items?: GameItem[];
  /** Tags available for items (Compendium › Items). */
  itemTags?: string[];
  /** Compendium › Rules */
  rules?: GameRule[];
  ruleCategories?: RuleCategory[];
  /** Story › Chapters */
  chapters?: StoryChapter[];
  /** Story › Chapters: the overall summary. */
  storySummary?: string;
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

// ===========================================================================
// Shared workspace UI state (browser <-> server <-> MCP)
// ===========================================================================

export type SidebarTab = 'events' | 'regions';
export type TimelineTab = 'matrix' | 'flow' | 'manage' | 'milestones' | 'alerts';
export type StoryMode = 'player' | 'editor' | 'cast' | 'chapters';
export type CompendiumTab = 'items' | 'rules';

export interface CompendiumFilters {
  search: string;
  /** Items: only this tag ('' = all). */
  itemTag: string;
  /** Rules: only this category id ('' = all). */
  ruleCategoryId: string;
  /** Rules: active / inactive / all. */
  ruleStatus: 'all' | 'active' | 'inactive';
}

export interface LayerSettings {
  showRegions: boolean;
  showEventLinks: boolean;
  showStoryPath: boolean;
  /** Hover magnifier strength; 1 = off. */
  hoverZoom: number;
  /** Game Master preview: show the map exactly as players see it on the current turn. */
  previewPlayerView: boolean;
}

export interface EventFilters {
  categories: Record<AnnotationCategory, boolean>;
  statuses: Record<EventStatus, boolean>;
  search: string;
}

export type ViewportAction = 'fit' | 'zoom_in' | 'zoom_out' | 'set_zoom' | 'center_hex' | 'center_region';

/** One-shot camera command applied by every connected browser (identified by nonce). */
export interface ViewportCommand {
  action: ViewportAction;
  zoom?: number;
  hexId?: string;
  regionId?: string;
  nonce: number;
}

export type EventEditorMode = 'list' | 'add' | 'edit';

/** The event editor dialog for one hex (null = closed). */
export interface EventEditorState {
  hexId: string;
  eventId: string | null;
  mode: EventEditorMode;
}

export type TimelineGroupBy = 'none' | 'category' | 'status' | 'region';

/** Filters of the Timeline workspace (Schedule + Events tabs). */
export interface TimelineFilters {
  search: string;
  status: EventStatus | 'all';
  priority: EventPriority | 'all';
  category: AnnotationCategory | 'all';
  groupBy: TimelineGroupBy;
}

export interface WorkspaceUIState {
  previewEncounterId: string | null;
  activeEncounterId: string | null;
  view: View;
  turnFilterEnabled: boolean;
  currentTurn: number;
  isPlaying: boolean;
  focusedHexId: string | null;
  focusedEventId: string | null;
  measureHexIds: [string | null, string | null];
  focusedDialogueEventId: string | null;
  activeDialogueLineIndex: number | null;
  activeTool: CanvasTool;
  sidebarTab: SidebarTab;
  timelineTab: TimelineTab;
  storyMode: StoryMode;
  /** Story player auto-advances through lines and beats. */
  storyAutoPlay: boolean;
  /** Story › Chapters: the chapter open in the editor (null = story summary). */
  focusedChapterId: string | null;
  compendiumTab: CompendiumTab;
  compendiumFilters: CompendiumFilters;
  timelineFilters: TimelineFilters;
  layers: LayerSettings;
  filters: EventFilters;
  viewportCommand: ViewportCommand | null;
  eventEditor: EventEditorState | null;
  /** Interface language of the Game Master's browsers (players pick their own). */
  locale: string;
}

/** Partial update of the UI state; nested layers/filters are merged key by key. */
export type WorkspaceUIStatePatch = Partial<
  Omit<WorkspaceUIState, 'layers' | 'filters' | 'timelineFilters' | 'compendiumFilters'>
> & {
  layers?: Partial<LayerSettings>;
  compendiumFilters?: Partial<CompendiumFilters>;
  timelineFilters?: Partial<TimelineFilters>;
  filters?: {
    categories?: Partial<Record<AnnotationCategory, boolean>>;
    statuses?: Partial<Record<EventStatus, boolean>>;
    search?: string;
  };
};

export interface WorkspaceHistoryInfo {
  canUndo: boolean;
  canRedo: boolean;
  undoDepth: number;
  redoDepth: number;
}

// ===========================================================================
// Game sessions: Game Master + players joining with a room code
// ===========================================================================

export type SessionRole = 'gm' | 'player';

export interface SessionPlayer {
  id: string;
  name: string;
  joinedAt: string;
  connected: boolean;
}

export interface SessionInfo {
  roomCode: string;
  players: SessionPlayer[];
}

/** What a player receives: only non-critical content, on the Game Master's turn. */
export interface PlayerTableState {
  activeEncounterId: string | null;
  encounters: Pick<Encounter, 'id' | 'name' | 'anchorHexId' | 'unlockTurn'>[];
  version: number;
  hasMap: boolean;
  /** Map without the image (served separately) and filtered for players. */
  map: Omit<MapData, 'image' | 'characters' | 'items' | 'itemTags' | 'chapters' | 'storySummary' | 'encounters'> | null;
  imageKey: string | null;
  currentTurn: number;
  isPlaying: boolean;
  activePhase: string | null;
  roomCode: string;
}

// ===========================================================================
// Story flow (swimlane diagram of story threads)
// ===========================================================================

export interface StoryFlowLane {
  id: string;
  name: string;
  color: string;
}

export interface StoryFlowNode {
  eventId: string;
  hexId: string;
  title: string;
  laneId: string;
  turn: number;
  category: AnnotationCategory;
  status: EventStatus;
  hiddenFromPlayers: boolean;
  /** Several threads/events lead into it. */
  isMerge: boolean;
  /** It leads to several follow-ups (a decision point). */
  isBranch: boolean;
}

export interface StoryFlowEdge {
  from: string;
  to: string;
  label?: string;
  crossesLanes: boolean;
}

export interface StoryFlow {
  lanes: StoryFlowLane[];
  nodes: StoryFlowNode[];
  edges: StoryFlowEdge[];
  maxTurn: number;
}
