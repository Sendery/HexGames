import {
  AnnotationCategory,
  EventPriority,
  EventStatus,
  HexOrientation,
  ProceduralTheme,
  TimelineConfig,
  View,
  WorkspaceUIState,
} from './types';

export const DEFAULT_HEX_SIZE = 40;
export const DEFAULT_MAP_IMAGE_URL = '/map.png';
export const DEFAULT_HEX_ORIENTATION: HexOrientation = 'pointy';
export const DEFAULT_GRID_COLOR = '#ffffff';
export const DEFAULT_GRID_OPACITY = 0.25;
export const AUTOSAVE_STORAGE_KEY = 'hex-map-creator-autosave-v2';

export const DEFAULT_TIMELINE_CONFIG: TimelineConfig = {
  maxTurn: 12,
  turnLabel: 'Turn',
  playbackSpeedMs: 1400,
  milestones: [],
};

export interface CategoryStyle {
  color: string;
  hexColor: string;
  textColor: string;
  icon: string;
  shortLabel: string;
}

export const ANNOTATION_CATEGORY_STYLES: Record<AnnotationCategory, CategoryStyle> = {
  [AnnotationCategory.Interest]: {
    color: 'bg-sky-500',
    hexColor: '#0ea5e9',
    textColor: 'text-sky-400',
    icon: '📍',
    shortLabel: 'POI',
  },
  [AnnotationCategory.Resource]: {
    color: 'bg-emerald-500',
    hexColor: '#10b981',
    textColor: 'text-emerald-400',
    icon: '💎',
    shortLabel: 'Res',
  },
  [AnnotationCategory.Enemy]: {
    color: 'bg-rose-600',
    hexColor: '#e11d48',
    textColor: 'text-rose-400',
    icon: '⚔️',
    shortLabel: 'Hostile',
  },
  [AnnotationCategory.Terrain]: {
    color: 'bg-amber-600',
    hexColor: '#d97706',
    textColor: 'text-amber-400',
    icon: '⛰️',
    shortLabel: 'Terrain',
  },
  [AnnotationCategory.Objective]: {
    color: 'bg-violet-500',
    hexColor: '#8b5cf6',
    textColor: 'text-violet-400',
    icon: '🎯',
    shortLabel: 'Goal',
  },
  [AnnotationCategory.Danger]: {
    color: 'bg-yellow-500',
    hexColor: '#eab308',
    textColor: 'text-yellow-400',
    icon: '⚠️',
    shortLabel: 'Hazard',
  },
};

export const EVENT_STATUS_META: Record<
  EventStatus,
  { label: string; textColor: string; dotColor: string }
> = {
  scheduled: { label: 'Scheduled', textColor: 'text-sky-400', dotColor: '#38bdf8' },
  active: { label: 'Active', textColor: 'text-emerald-400', dotColor: '#10b981' },
  resolved: { label: 'Resolved', textColor: 'text-slate-400', dotColor: '#64748b' },
  cancelled: { label: 'Cancelled', textColor: 'text-rose-400', dotColor: '#f43f5e' },
};

export const EVENT_PRIORITY_META: Record<
  EventPriority,
  { label: string; textColor: string; borderColor: string }
> = {
  low: { label: 'Low', textColor: 'text-slate-400', borderColor: '#475569' },
  normal: { label: 'Normal', textColor: 'text-sky-300', borderColor: '#0ea5e9' },
  high: { label: 'High', textColor: 'text-amber-300', borderColor: '#f59e0b' },
  critical: { label: 'Critical', textColor: 'text-rose-300', borderColor: '#f43f5e' },
};

export const REGION_COLOR_PALETTE = [
  '#38bdf8',
  '#34d399',
  '#f59e0b',
  '#fb7185',
  '#a78bfa',
  '#2dd4bf',
  '#f97316',
  '#e879f9',
];

export const TURN_UNIT_OPTIONS = ['Turn', 'Day', 'Round', 'Week', 'Cycle'];

export const PROCEDURAL_THEMES: {
  id: ProceduralTheme;
  label: string;
  description: string;
  swatch: string;
}[] = [
  { id: 'realm', label: 'Emerald Realm', description: 'Balanced continents, forests, and river basins', swatch: '#2d6a4f' },
  { id: 'archipelago', label: 'Archipelago', description: 'Scattered volcanic islands and coral shallows', swatch: '#0284c7' },
  { id: 'highlands', label: 'Highland Peaks', description: 'Alpine ridges, valleys, and mountain passes', swatch: '#64748b' },
  { id: 'dunes', label: 'Sunlit Dunes', description: 'Arid mesas, oasis basins, and sandstone canyons', swatch: '#d97706' },
  { id: 'frost', label: 'Frostbound', description: 'Glacial fjords, frozen tundra, and ice shelves', swatch: '#7dd3fc' },
  { id: 'sector', label: 'Orbital Sector', description: 'Deep space nebula, asteroid belts, and starlanes', swatch: '#6366f1' },
];

export const CHARACTER_VOICE_OPTIONS = [
  { id: 'Puck', label: 'Puck (Expressive)' },
  { id: 'Charon', label: 'Charon (Deep / Gravelly)' },
  { id: 'Kore', label: 'Kore (Clear / Alto)' },
  { id: 'Fenrir', label: 'Fenrir (Bold / Resonant)' },
  { id: 'Zephyr', label: 'Zephyr (Warm / Calm)' },
] as const;

export const DIALOGUE_EMOTION_OPTIONS = [
  'neutral',
  'urgent',
  'whisper',
  'determined',
  'alarmed',
  'triumphant',
  'mysterious',
] as const;
export const DEFAULT_WORKSPACE_UI_STATE: WorkspaceUIState = {
  view: View.Setup,
  turnFilterEnabled: true,
  currentTurn: 1,
  isPlaying: false,
  previewEncounterId: null,
  activeEncounterId: null,
  focusedHexId: null,
  focusedEventId: null,
  measureHexIds: [null, null],
  focusedDialogueEventId: null,
  activeDialogueLineIndex: null,
  activeTool: 'inspect',
  sidebarTab: 'events',
  timelineTab: 'matrix',
  storyMode: 'player',
  storyAutoPlay: false,
  focusedChapterId: null,
  compendiumTab: 'items',
  compendiumFilters: { search: '', itemTag: '', ruleCategoryId: '', ruleStatus: 'all' },
  timelineFilters: { search: '', status: 'all', priority: 'all', category: 'all', groupBy: 'none' },
  layers: {
    showRegions: true,
    showEventLinks: true,
    showStoryPath: true,
    hoverZoom: 1,
    previewPlayerView: false,
  },
  filters: {
    categories: Object.fromEntries(
      Object.values(AnnotationCategory).map((cat) => [cat, true])
    ) as Record<AnnotationCategory, boolean>,
    statuses: { scheduled: true, active: true, resolved: true, cancelled: false },
    search: '',
  },
  viewportCommand: null,
  boardEffect: null,
  eventEditor: null,
  locale: '',
};

/** UI state for a freshly opened map: keep view prefs (layers, filters), reset focus. */
export const resetSessionUiState = (prev: WorkspaceUIState, view: View): WorkspaceUIState => ({
  ...prev,
  previewEncounterId: null,
  activeEncounterId: null,
  view,
  turnFilterEnabled: true,
  currentTurn: 1,
  isPlaying: false,
  focusedHexId: null,
  focusedEventId: null,
  measureHexIds: [null, null],
  focusedDialogueEventId: null,
  activeDialogueLineIndex: null,
  eventEditor: null,
  viewportCommand: null,
  boardEffect: null,
  storyAutoPlay: false,
  focusedChapterId: null,
  // Tags and categories belong to the old map: a leftover filter would hide everything
  compendiumFilters: DEFAULT_WORKSPACE_UI_STATE.compendiumFilters,
});

export type MapAspectRatio = '4:3' | '16:9' | '1:1' | '3:4';

export const MAP_ASPECT_OPTIONS: { id: MapAspectRatio; label: string; width: number; height: number }[] = [
  { id: '4:3', label: '4:3 Classic', width: 1200, height: 900 },
  { id: '16:9', label: '16:9 Wide', width: 1280, height: 720 },
  { id: '1:1', label: '1:1 Square', width: 1024, height: 1024 },
  { id: '3:4', label: '3:4 Portrait', width: 900, height: 1200 },
];
