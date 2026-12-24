import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import {
  MapData,
  Hex,
  Point,
  Annotation,
  AnnotationCategory,
  Region,
  EventStatus,
  TimelineConfig,
  DialogueSequence,
  ReferenceCharacter,
  View,
  WorkspaceHistoryInfo,
  WorkspaceUIState,
  WorkspaceUIStatePatch,
  CanvasTool,
  SessionRole,
  TurnActivationType,
} from '../types';
import { filterMapForPlayers } from '../services/playerView';
import {
  doesAnnotationTriggerOnTurn,
  drawMap,
  findHexAt,
  formatTurnActivation,
  getAnnotationCategoryCounts,
  getAnnotationLabel,
  getCoordinationAlerts,
  linkFollowUp,
  getHexDistance,
  getLinearDialogueEvents,
  isAnnotationActiveOnTurn,
} from '../services/mapService';
import {
  DEFAULT_GRID_COLOR,
  DEFAULT_GRID_OPACITY,
  DEFAULT_HEX_ORIENTATION,
  DEFAULT_TIMELINE_CONFIG,
  EVENT_STATUS_META,
  REGION_COLOR_PALETTE,
} from '../constants';
import { EventFormModal, EventPreset } from './EventFormModal';
import { CategorySeal, Glyph, GlyphName } from './rpg';
import { CoordinatorConsole } from './CoordinatorConsole';
import { CharacterManager } from './CharacterManager';
import { DialogueStudioModal } from './DialogueStudioModal';
import { FollowUpDraft } from './EventFormModal';
import LivingBoard from './board/LivingBoard';
import BoardPanel, { BoardBrush } from './board/BoardPanel';
import { drawOnBoard, paintHexes, removeTiles } from '../services/tiles/boardOps';
import { paintZone, saveObject, saveOverlay } from '../services/tiles/stage';
import { ChaptersPanel } from './ChaptersPanel';
import { MentionKind } from '../services/storyChapters';
import { ConfirmRequest, Notify, Tabs } from './ui';
import {
  DeleteIcon,
  EditIcon,
  AddIcon,
  MinusIcon,
  CrosshairsIcon,
  EyeIcon,
  EyeOffIcon,
  ShapesIcon,
  RulerIcon,
  UndoIcon,
  RedoIcon,
  SearchIcon,
  GridIcon,
  HashIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PlayIcon,
  PauseIcon,
  GitBranchIcon,
  MessageSquareIcon,
  LayersIcon,
  SlidersIcon,
  CloseIcon,
} from './icons';
import { starterCrew } from '../services/crew';
import { t } from '../i18n';


/** @deprecated kept for backwards compatibility with older imports. */
export type EditorRemoteUIState = WorkspaceUIState;

type UiPatcher = (patch: WorkspaceUIStatePatch | ((prev: WorkspaceUIState) => WorkspaceUIStatePatch)) => void;

interface MapEditorProps {
  mapData: MapData;
  setMapData: React.Dispatch<React.SetStateAction<MapData | null>>;
  /** Shared workspace UI state (synced with the server and MCP agents). */
  ui: WorkspaceUIState;
  onUiChange: UiPatcher;
  onNavigate: (view: View) => void;
  notify: Notify;
  history: WorkspaceHistoryInfo;
  onUndo: () => void;
  onRedo: () => void;
  onConfirm: (request: ConfirmRequest) => void;
  /** 'player': read-only table view that follows the Game Master's turn. */
  role?: SessionRole;
}

type RegionEditState = {
  mode: 'inactive' | 'selecting' | 'editing';
  regionId: string | null;
  name: string;
  color: string;
  hexIds: Set<string>;
  hiddenFromPlayers: boolean;
};

const ONBOARDING_KEY = 'hex-map-creator-onboarding-dismissed';

const EMPTY_REGION_EDIT: RegionEditState = {
  mode: 'inactive',
  regionId: null,
  name: '',
  color: REGION_COLOR_PALETTE[0],
  hexIds: new Set(),
  hiddenFromPlayers: false,
};

const ToggleRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  indent?: boolean;
}> = ({ icon, label, checked, onChange, indent }) => (
  <label
    className={`flex items-center justify-between gap-3 py-1.5 px-2 rounded-lg hover:bg-slate-800/60 cursor-pointer text-sm text-slate-200 ${
      indent ? 'pl-8' : ''
    }`}
  >
    <span className="flex items-center gap-2">
      {icon}
      {label}
    </span>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="accent-sky-500 w-4 h-4"
    />
  </label>
);

const RegionEditor: React.FC<{
  regionEditState: RegionEditState;
  setRegionEditState: React.Dispatch<React.SetStateAction<RegionEditState>>;
  onSave: () => void;
  onCancel: () => void;
}> = ({ regionEditState, setRegionEditState, onSave, onCancel }) => {
  return (
    <div className="space-y-3 p-3.5 bg-slate-950/70 border border-slate-800 rounded-lg">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-white">
          {regionEditState.regionId ? t('Edit region') : t('New region')}
        </h4>
        <span className="text-xs font-mono text-sky-400 tabular-nums">
          {regionEditState.hexIds.size} {t('hexes')}</span>
      </div>

      <input
        type="text"
        placeholder={t('Region name...')}
        value={regionEditState.name}
        onChange={(e) => setRegionEditState((s) => ({ ...s, name: e.target.value }))}
        className="w-full px-3 py-2 text-sm bg-slate-900 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
      />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {REGION_COLOR_PALETTE.map((swatch) => (
            <button
              key={swatch}
              type="button"
              onClick={() => setRegionEditState((s) => ({ ...s, color: swatch }))}
              aria-label={t('Choose color {color}', { color: swatch })}
              className={`w-5 h-5 rounded-full border transition-transform ${
                regionEditState.color.toLowerCase() === swatch.toLowerCase()
                  ? 'border-white scale-110'
                  : 'border-slate-700'
              }`}
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>
        <input
          type="color"
          aria-label={t('Custom region color')}
          value={regionEditState.color}
          onChange={(e) => setRegionEditState((s) => ({ ...s, color: e.target.value }))}
          className="w-7 h-7 p-0 border border-slate-700 rounded bg-transparent cursor-pointer"
        />
      </div>

      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
        <input
          type="checkbox"
          checked={regionEditState.hiddenFromPlayers}
          onChange={(e) => setRegionEditState((s) => ({ ...s, hiddenFromPlayers: e.target.checked }))}
          className="accent-violet-500"
        />
        <EyeOffIcon className="w-3.5 h-3.5 text-violet-300" /> {t('Hidden from players')}</label>

      <button
        type="button"
        onClick={() =>
          setRegionEditState((s) => ({
            ...s,
            mode: s.mode === 'selecting' ? 'editing' : 'selecting',
          }))
        }
        className={`w-full py-2 px-3 text-xs font-semibold rounded-lg transition-colors ${
          regionEditState.mode === 'selecting'
            ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
            : 'bg-sky-600 text-white hover:bg-sky-500'
        }`}
      >
        {regionEditState.mode === 'selecting'
          ? t('Painting: click or drag hexes (Esc to stop)')
          : t('Paint hexes on the map')}
      </button>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="w-full py-2 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors"
        >
          {t('Cancel')}</button>
        <button
          type="button"
          onClick={onSave}
          disabled={!regionEditState.name.trim() || regionEditState.hexIds.size === 0}
          className="w-full py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg transition-colors"
        >
          {t('Save region')}</button>
      </div>
    </div>
  );
};


const MapEditor: React.FC<MapEditorProps> = ({
  mapData: sourceMap,
  setMapData,
  ui,
  onUiChange,
  onNavigate,
  notify,
  history,
  onUndo,
  onRedo,
  onConfirm,
  role = 'gm',
}) => {
  const isPlayer = role === 'player';
  /** Game Master "Preview as player": the Map shows exactly what players get. */
  const previewing = !isPlayer && ui.layers.previewPlayerView;
  /** Players and the preview cannot change anything on the map. */
  const readOnly = isPlayer || previewing;
  const mapData = useMemo<MapData>(
    () =>
      previewing
        ? { ...sourceMap, ...filterMapForPlayers(sourceMap, Math.max(1, ui.currentTurn)) }
        : sourceMap,
    [previewing, sourceMap, ui.currentTurn]
  );
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(new Image());
  const hasInitializedViewRef = useRef<boolean>(false);

  const timeline = mapData.timeline ?? DEFAULT_TIMELINE_CONFIG;
  const turnLabel = t(timeline.turnLabel || 'Turn');
  const maxTurn = Math.max(1, timeline.maxTurn || 12);
  const view = ui.view;
  const isMapView = view === View.Editor;

  // ---------------------------------------------------------------------------
  // Shared UI state (lives in App and on the server so MCP agents can drive it)
  // ---------------------------------------------------------------------------
  const {
    turnFilterEnabled,
    currentTurn,
    isPlaying,
    focusedHexId,
    focusedEventId,
    measureHexIds,
    activeTool,
    sidebarTab,
    layers,
    filters,
  } = ui;
  const effectiveTurn = turnFilterEnabled || readOnly ? currentTurn : null;
  const visibleCategories = filters.categories;
  const visibleStatuses = filters.statuses;
  const searchQuery = filters.search;

  const setCurrentTurn = useCallback(
    (v: number | ((t: number) => number)) =>
      onUiChange((prev) => ({
        turnFilterEnabled: true,
        currentTurn: Math.min(maxTurn, Math.max(1, typeof v === 'function' ? v(prev.currentTurn) : v)),
      })),
    [onUiChange, maxTurn]
  );
  const setActiveTool = useCallback(
    (tool: CanvasTool) =>
      onUiChange({ activeTool: tool, ...(tool !== 'measure' ? { measureHexIds: [null, null] } : {}) }),
    [onUiChange]
  );
  const setMeasureHexIds = useCallback(
    (
      v:
        | [string | null, string | null]
        | ((prev: [string | null, string | null]) => [string | null, string | null])
    ) => onUiChange((prev) => ({ measureHexIds: typeof v === 'function' ? v(prev.measureHexIds) : v })),
    [onUiChange]
  );
  const selectHex = useCallback(
    (hexId: string | null, eventId: string | null = null) =>
      onUiChange({ focusedHexId: hexId, focusedEventId: eventId }),
    [onUiChange]
  );
  const openEventEditor = useCallback(
    (hexId: string, mode: 'list' | 'add' | 'edit' = 'list', eventId: string | null = null) =>
      onUiChange({ view: View.Editor, focusedHexId: hexId, eventEditor: { hexId, mode, eventId } }),
    [onUiChange]
  );

  // ---------------------------------------------------------------------------
  // Local-only (per-device) state
  // ---------------------------------------------------------------------------
  const [hoveredHex, setHoveredHex] = useState<Hex | null>(null);
  const [viewState, setViewState] = useState({ scale: 1, offsetX: 0, offsetY: 0 });
  const [imageReady, setImageReady] = useState(false);
  /** Starting values for the event being added (cleared when the dialog closes). */
  const [eventPreset, setEventPreset] = useState<EventPreset | null>(null);
  useEffect(() => {
    if (!ui.eventEditor) setEventPreset(null);
  }, [ui.eventEditor]);
  const [isLayersOpen, setIsLayersOpen] = useState(false);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [regionEditState, setRegionEditState] = useState<RegionEditState>(EMPTY_REGION_EDIT);
  /** What a click does while the Board tab is open. */
  const [boardBrush, setBoardBrush] = useState<BoardBrush | null>(null);
  const brush = sidebarTab === 'board' && !readOnly && regionEditState.mode !== 'selecting' ? boardBrush : null;
  /** Labels and grid wait until the board has been built. */
  const [boardSettled, setBoardSettled] = useState(true);
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ONBOARDING_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Layer & visual config: grid/coords/tint are saved in the map, the rest are view prefs
  const showGrid = mapData.config.showGrid ?? true;
  const showCoordinates = mapData.config.showCoordinates ?? false;
  const showRegionFills = mapData.config.showRegionFills ?? true;
  const gridOpacity = mapData.config.gridOpacity ?? DEFAULT_GRID_OPACITY;
  const gridColor = mapData.config.gridColor ?? DEFAULT_GRID_COLOR;
  const { showRegions, showEventLinks, showStoryPath: showDialoguePaths, hoverZoom: hoverZoomLevel } = layers;

  const setMapConfig = useCallback(
    (patch: Partial<MapData['config']>) =>
      setMapData((prev) => (prev ? { ...prev, config: { ...prev.config, ...patch } } : null)),
    [setMapData]
  );

  // Pointer interaction refs
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastPanPosRef = useRef<{ x: number; y: number } | null>(null);
  const isPanningRef = useRef<boolean>(false);
  const didDragRef = useRef<boolean>(false);
  const isPaintingRegionRef = useRef<boolean>(false);
  const paintActionAddRef = useRef<boolean>(true);
  const spacePressedRef = useRef<boolean>(false);

  // Turn playback runs on the server (shared by every browser and the players).

  // ---------------------------------------------------------------------------
  // Derived data
  // ---------------------------------------------------------------------------
  const linearDialogueEvents = useMemo(() => getLinearDialogueEvents(mapData), [mapData]);
  const annotationCounts = useMemo(
    () => getAnnotationCategoryCounts(mapData.annotations, effectiveTurn),
    [mapData.annotations, effectiveTurn]
  );
  const coordinationAlerts = useMemo(() => getCoordinationAlerts(mapData), [mapData]);
  const hexMap = useMemo(() => new Map(mapData.hexes.map((h) => [h.id, h])), [mapData.hexes]);

  const filteredAnnotations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mapData.annotations.filter((ann) => {
      if (!visibleCategories[ann.category]) return false;
      if (!visibleStatuses[ann.status ?? 'scheduled']) return false;
      if (!isAnnotationActiveOnTurn(ann, effectiveTurn)) return false;
      if (!q) return true;
      return (
        getAnnotationLabel(ann).toLowerCase().includes(q) ||
        ann.text.toLowerCase().includes(q) ||
        ann.category.toLowerCase().includes(q) ||
        ann.hexId.toLowerCase().includes(q)
      );
    });
  }, [mapData.annotations, visibleCategories, visibleStatuses, effectiveTurn, searchQuery]);

  const hiddenFilterCount =
    Object.values(visibleCategories).filter((v) => !v).length +
    Object.values(visibleStatuses).filter((v) => !v).length;

  const hoveredHexEvents = useMemo(() => {
    if (!hoveredHex) return [];
    return mapData.annotations.filter(
      (ann) =>
        ann.hexId === hoveredHex.id &&
        visibleCategories[ann.category] &&
        visibleStatuses[ann.status ?? 'scheduled'] &&
        isAnnotationActiveOnTurn(ann, effectiveTurn)
    );
  }, [hoveredHex, mapData.annotations, visibleCategories, visibleStatuses, effectiveTurn]);

  const focusedHex = focusedHexId ? hexMap.get(focusedHexId) ?? null : null;
  const focusedHexEvents = useMemo(
    () => (focusedHexId ? mapData.annotations.filter((a) => a.hexId === focusedHexId) : []),
    [focusedHexId, mapData.annotations]
  );
  const focusedHexRegions = useMemo(
    () => (focusedHexId ? mapData.regions.filter((r) => r.hexIds.includes(focusedHexId)) : []),
    [focusedHexId, mapData.regions]
  );

  const measuredDistance = useMemo(() => {
    const [startId, endId] = measureHexIds;
    if (!startId) return null;
    const startHex = hexMap.get(startId);
    const endHex = endId ? hexMap.get(endId) : hoveredHex;
    if (!startHex || !endHex) return null;
    return getHexDistance(startHex, endHex, mapData.config.orientation ?? DEFAULT_HEX_ORIENTATION);
  }, [measureHexIds, hoveredHex, hexMap, mapData.config.orientation]);

  const turnTriggerSummary = useMemo(() => {
    const counts = new Map<number, { active: number; triggers: number }>();
    for (let t = 1; t <= maxTurn; t++) {
      let active = 0;
      let triggers = 0;
      for (const ann of mapData.annotations) {
        if (isAnnotationActiveOnTurn(ann, t)) active++;
        if (doesAnnotationTriggerOnTurn(ann, t)) triggers++;
      }
      counts.set(t, { active, triggers });
    }
    return counts;
  }, [mapData.annotations, maxTurn]);

  const activeMilestone = useMemo(
    () =>
      turnFilterEnabled || readOnly
        ? timeline.milestones.find(
            (m) => currentTurn >= m.startTurn && currentTurn <= (m.endTurn ?? m.startTurn)
          )
        : undefined,
    [timeline.milestones, currentTurn, turnFilterEnabled, readOnly]
  );

  // ---------------------------------------------------------------------------
  // Camera
  // ---------------------------------------------------------------------------
  const resetView = useCallback(() => {
    const wrapper = wrapperRef.current;
    const image = imageRef.current;
    if (!wrapper || !image.complete || image.naturalWidth === 0 || wrapper.clientWidth === 0) {
      return;
    }
    const { imageWidth, imageHeight } = mapData.config;
    const { clientWidth: canvasWidth, clientHeight: canvasHeight } = wrapper;
    const scale = Math.min(canvasWidth / imageWidth, canvasHeight / imageHeight) * 0.94;
    setViewState({
      scale,
      offsetX: (canvasWidth - imageWidth * scale) / 2,
      offsetY: (canvasHeight - imageHeight * scale) / 2,
    });
  }, [mapData.config]);

  const centerOnPoint = useCallback(
    (point: Point, minScale?: number) => {
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      setViewState((prev) => {
        const targetScale = minScale ? Math.max(prev.scale, minScale) : prev.scale;
        return {
          scale: targetScale,
          offsetX: wrapper.clientWidth / 2 - point.x * targetScale,
          offsetY: wrapper.clientHeight / 2 - point.y * targetScale,
        };
      });
    },
    []
  );

  const zoomBy = useCallback((factor: number, anchorX?: number, anchorY?: number) => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const cx = anchorX ?? wrapper.clientWidth / 2;
    const cy = anchorY ?? wrapper.clientHeight / 2;
    setViewState((prev) => {
      const nextScale = Math.max(0.15, Math.min(prev.scale * factor, 10));
      const worldX = (cx - prev.offsetX) / prev.scale;
      const worldY = (cy - prev.offsetY) / prev.scale;
      return {
        scale: nextScale,
        offsetX: cx - worldX * nextScale,
        offsetY: cy - worldY * nextScale,
      };
    });
  }, []);

  const jumpToHex = useCallback(
    (hexId: string, eventId?: string) => {
      const hex = hexMap.get(hexId);
      if (!hex) return;
      selectHex(hexId, eventId ?? null);
      centerOnPoint(hex.center, 1.15);
    },
    [hexMap, centerOnPoint, selectHex]
  );

  /** Jump from Timeline/Story back to the Map workspace and show the hex. */
  const locateOnMap = useCallback(
    (hexId: string, eventId?: string) => {
      onNavigate(View.Editor);
      // Wait for the map workspace to become visible (canvas has size again)
      window.requestAnimationFrame(() => jumpToHex(hexId, eventId));
    },
    [onNavigate, jumpToHex]
  );

  // Apply one-shot camera commands sent by MCP agents
  const appliedViewportNonceRef = useRef<number | null>(null);
  useEffect(() => {
    const cmd = ui.viewportCommand;
    if (!cmd || !imageReady || !isMapView || appliedViewportNonceRef.current === cmd.nonce) return;
    appliedViewportNonceRef.current = cmd.nonce;
    const run = () => {
      if (cmd.action === 'fit') resetView();
      else if (cmd.action === 'zoom_in') zoomBy(1.25);
      else if (cmd.action === 'zoom_out') zoomBy(0.8);
      else if (cmd.action === 'set_zoom' && cmd.zoom) zoomBy(cmd.zoom / viewState.scale);
      else if (cmd.action === 'center_hex' && cmd.hexId) {
        const hex = hexMap.get(cmd.hexId);
        if (hex) centerOnPoint(hex.center, cmd.zoom ?? 1.15);
      } else if (cmd.action === 'center_region' && cmd.regionId) {
        const region = mapData.regions.find((r) => r.id === cmd.regionId);
        if (region) focusRegion(region);
      }
    };
    window.requestAnimationFrame(run);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.viewportCommand, imageReady, isMapView, resetView, zoomBy, centerOnPoint, hexMap, viewState.scale]);

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    const ctx = canvas?.getContext('2d');
    const image = imageRef.current;
    if (!ctx || !canvas || !wrapper || !image.complete || image.naturalWidth === 0) return;

    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, wrapper.clientWidth, wrapper.clientHeight);
    ctx.save();
    ctx.translate(viewState.offsetX, viewState.offsetY);
    ctx.scale(viewState.scale, viewState.scale);
    // The picture itself is drawn underneath by LivingBoard
    drawMap(ctx, mapData, image, hoveredHex, hoverZoomLevel, {
      pictureBelow: true,
      visibleCategories,
      visibleStatuses,
      currentTurn: effectiveTurn,
      showGrid,
      showCoordinates,
      showRegions,
      showRegionFills,
      showEventLinks,
      showDialoguePaths,
      gridColor,
      gridOpacity,
      selectedRegionHexIds:
        regionEditState.mode === 'selecting' ? Array.from(regionEditState.hexIds) : [],
      focusedHexId,
      focusedEventId,
      measureHexIds:
        activeTool === 'measure' || (measureHexIds[0] && measureHexIds[1]) ? measureHexIds : undefined,
    });
    ctx.restore();
  }, [
    mapData,
    hoveredHex,
    viewState,
    hoverZoomLevel,
    visibleCategories,
    visibleStatuses,
    effectiveTurn,
    showGrid,
    showCoordinates,
    showRegions,
    showRegionFills,
    showEventLinks,
    showDialoguePaths,
    gridColor,
    gridOpacity,
    regionEditState,
    focusedHexId,
    focusedEventId,
    activeTool,
    measureHexIds,
  ]);

  useEffect(() => {
    hasInitializedViewRef.current = false;
    setImageReady(false);
    const image = imageRef.current;
    image.crossOrigin = 'anonymous';
    image.src = mapData.image;

    const handleLoad = () => {
      if (wrapperRef.current && wrapperRef.current.clientWidth > 0 && !hasInitializedViewRef.current) {
        hasInitializedViewRef.current = true;
        resetView();
      }
      setImageReady(true);
      redrawCanvas();
    };

    image.addEventListener('load', handleLoad);
    if (image.complete && image.naturalWidth > 0) handleLoad();
    return () => image.removeEventListener('load', handleLoad);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapData.image]);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const updateCanvasSize = () => {
      const canvas = canvasRef.current;
      if (!canvas || !wrapper) return;
      const dpr = window.devicePixelRatio || 1;
      const cssWidth = wrapper.clientWidth;
      const cssHeight = wrapper.clientHeight;
      if (cssWidth === 0 || cssHeight === 0) return;
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
      if (!hasInitializedViewRef.current && imageRef.current.complete && imageRef.current.naturalWidth > 0) {
        hasInitializedViewRef.current = true;
        resetView();
      }
      redrawCanvas();
    };
    updateCanvasSize();
    const resizeObserver = new ResizeObserver(() => window.requestAnimationFrame(updateCanvasSize));
    resizeObserver.observe(wrapper);
    return () => resizeObserver.disconnect();
  }, [resetView, redrawCanvas]);

  useEffect(() => {
    redrawCanvas();
  }, [redrawCanvas]);

  // ---------------------------------------------------------------------------
  // Keyboard
  // ---------------------------------------------------------------------------
  const isModalOpen = Boolean(ui.eventEditor);

  const moveSelection = useCallback(
    (dq: number, dr: number) => {
      const base = focusedHex ?? hoveredHex ?? mapData.hexes[0];
      if (!base) return;
      const next = hexMap.get(`${base.q + dq},${base.r + dr}`);
      if (next) jumpToHex(next.id);
    },
    [focusedHex, hoveredHex, mapData.hexes, hexMap, jumpToHex]
  );

  useEffect(() => {
    if (!isMapView) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';
      if (e.code === 'Space' && !isTyping) spacePressedRef.current = true;
      if (isTyping || isModalOpen || document.querySelector('[role="dialog"]')) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isPlayer) return;
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '1') setActiveTool('inspect');
      else if (e.key === '2') setActiveTool('pan');
      else if (e.key === '3') setActiveTool('measure');
      else if (e.key === '0') resetView();
      else if (e.key === '=' || e.key === '+') zoomBy(1.2);
      else if (e.key === '-') zoomBy(0.8);
      else if (isPlayer && ['[', ']', 'p', 'P', 'a', 'A'].includes(e.key)) return;
      else if (e.key === '[') setCurrentTurn((t) => t - 1);
      else if (e.key === ']') setCurrentTurn((t) => t + 1);
      else if (e.key.toLowerCase() === 'p') onUiChange((prev) => ({ isPlaying: !prev.isPlaying, turnFilterEnabled: true }));
      else if (e.key.toLowerCase() === 'a')
        onUiChange((prev) => ({ turnFilterEnabled: !prev.turnFilterEnabled, isPlaying: false }));
      else if (e.key.startsWith('Arrow') && document.activeElement === canvasRef.current) {
        e.preventDefault();
        if (e.key === 'ArrowLeft') moveSelection(-1, 0);
        if (e.key === 'ArrowRight') moveSelection(1, 0);
        if (e.key === 'ArrowUp') moveSelection(0, -1);
        if (e.key === 'ArrowDown') moveSelection(0, 1);
      } else if (e.key === 'Enter' && focusedHexId && document.activeElement === canvasRef.current) {
        openEventEditor(focusedHexId);
      } else if (e.key === 'Escape') {
        if (regionEditState.mode === 'selecting') {
          setRegionEditState((s) => ({ ...s, mode: 'editing' }));
          return;
        }
        onUiChange({ measureHexIds: [null, null], focusedHexId: null, focusedEventId: null });
        setIsLayersOpen(false);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spacePressedRef.current = false;
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [
    isMapView,
    isPlayer,
    isModalOpen,
    onUndo,
    onRedo,
    resetView,
    zoomBy,
    setActiveTool,
    setCurrentTurn,
    onUiChange,
    moveSelection,
    focusedHexId,
    openEventEditor,
    regionEditState.mode,
  ]);

  // ---------------------------------------------------------------------------
  // Pointer
  // ---------------------------------------------------------------------------
  const getTransformedPoint = (clientX: number, clientY: number): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: (clientX - rect.left - viewState.offsetX) / viewState.scale,
      y: (clientY - rect.top - viewState.offsetY) / viewState.scale,
    };
  };

  const brushedRef = useRef(new Set<string>());
  /** One brush stroke is applied when the button is released, so it is a single undo step. */
  const applyBrush = () => {
    const ids = [...brushedRef.current];
    brushedRef.current.clear();
    if (!brush || !ids.length) return;
    try {
      let next = mapData;
      if (brush.kind === 'terrain') next = paintHexes(next, ids, brush.terrain).map;
      else if (brush.kind === 'erase') next = removeTiles(next, ids);
      else if (brush.kind === 'zone') next = paintZone(next, ids, brush.zone);
      else if (brush.kind === 'line') {
        if (ids.length < 2) return notify(t('Drag over at least two hexes to draw it.'), { tone: 'info' });
        next = drawOnBoard(next, ids, brush.feature).map;
      }
      else if (brush.kind === 'object') next = saveObject(next, { object: brush.object, hexId: ids[0], angle: Math.floor(Math.random() * 360) }).map;
      else next = saveOverlay(next, { source: brush.source, target: { kind: 'hex', hexId: ids[0] } }).map;
      setMapData(next);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), { tone: 'warning' });
    }
  };

  const handleMouseDown = (event: React.MouseEvent<HTMLCanvasElement>) => {
    pointerDownPosRef.current = { x: event.clientX, y: event.clientY };
    lastPanPosRef.current = { x: event.clientX, y: event.clientY };
    didDragRef.current = false;
    setIsLayersOpen(false);

    if (event.button === 1 || event.shiftKey || spacePressedRef.current || activeTool === 'pan') {
      isPanningRef.current = true;
      return;
    }

    if (brush && event.button === 0) {
      const hex = findHexAt(getTransformedPoint(event.clientX, event.clientY), mapData.hexes, mapData.config.hexSize);
      if (hex) {
        isPaintingRegionRef.current = true;
        brushedRef.current.add(hex.id);
      }
      return;
    }

    if (regionEditState.mode === 'selecting' && event.button === 0) {
      const hex = findHexAt(getTransformedPoint(event.clientX, event.clientY), mapData.hexes, mapData.config.hexSize);
      if (hex) {
        isPaintingRegionRef.current = true;
        paintActionAddRef.current = !regionEditState.hexIds.has(hex.id);
        setRegionEditState((prev) => {
          const nextIds = new Set(prev.hexIds);
          if (paintActionAddRef.current) nextIds.add(hex.id);
          else nextIds.delete(hex.id);
          return { ...prev, hexIds: nextIds };
        });
      }
    }
  };

  const handleMouseMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (pointerDownPosRef.current) {
      const dist = Math.hypot(
        event.clientX - pointerDownPosRef.current.x,
        event.clientY - pointerDownPosRef.current.y
      );
      if (dist > 4) {
        didDragRef.current = true;
        if (!isPanningRef.current && !isPaintingRegionRef.current && activeTool !== 'pan') {
          isPanningRef.current = true;
        }
      }
    }

    if (isPanningRef.current && lastPanPosRef.current) {
      const dx = event.clientX - lastPanPosRef.current.x;
      const dy = event.clientY - lastPanPosRef.current.y;
      lastPanPosRef.current = { x: event.clientX, y: event.clientY };
      setViewState((prev) => ({ ...prev, offsetX: prev.offsetX + dx, offsetY: prev.offsetY + dy }));
      return;
    }

    const hex = findHexAt(getTransformedPoint(event.clientX, event.clientY), mapData.hexes, mapData.config.hexSize);
    setHoveredHex(hex || null);

    if (isPaintingRegionRef.current && brush && hex && ['terrain', 'erase', 'zone', 'line'].includes(brush.kind)) brushedRef.current.add(hex.id);
    if (isPaintingRegionRef.current && regionEditState.mode === 'selecting' && hex) {
      setRegionEditState((prev) => {
        const has = prev.hexIds.has(hex.id);
        if (paintActionAddRef.current === has) return prev;
        const nextIds = new Set(prev.hexIds);
        if (paintActionAddRef.current) nextIds.add(hex.id);
        else nextIds.delete(hex.id);
        return { ...prev, hexIds: nextIds };
      });
    }
  };

  const endPointerInteraction = () => {
    pointerDownPosRef.current = null;
    lastPanPosRef.current = null;
    isPanningRef.current = false;
    isPaintingRegionRef.current = false;
  };

  const handleMouseUp = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const wasDrag = didDragRef.current;
    const wasPainting = isPaintingRegionRef.current;
    endPointerInteraction();
    if (wasPainting && brush) return applyBrush();
    if (wasDrag || wasPainting || event.button !== 0) return;

    const hex = findHexAt(getTransformedPoint(event.clientX, event.clientY), mapData.hexes, mapData.config.hexSize);
    if (!hex || regionEditState.mode === 'selecting') return;

    if (activeTool === 'measure') {
      setMeasureHexIds(([start, end]) => {
        if (!start || (start && end)) return [hex.id, null];
        if (start === hex.id) return [null, null];
        return [start, hex.id];
      });
      return;
    }
    if (activeTool === 'inspect') {
      // Clicking a hex selects it; the details appear in the "Selected hex" panel.
      selectHex(focusedHexId === hex.id ? null : hex.id);
    }
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (activeTool !== 'inspect' || regionEditState.mode === 'selecting') return;
    const hex = findHexAt(getTransformedPoint(event.clientX, event.clientY), mapData.hexes, mapData.config.hexSize);
    if (hex) openEventEditor(hex.id, readOnly ? 'list' : 'add');
  };

  const handleWheel = (event: React.WheelEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const rect = canvasRef.current!.getBoundingClientRect();
    zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12, event.clientX - rect.left, event.clientY - rect.top);
  };

  // ---------------------------------------------------------------------------
  // Data mutations (undo/redo lives on the server, shared with MCP agents)
  // ---------------------------------------------------------------------------
  const undoAction = useMemo(() => ({ label: t('Undo'), run: onUndo }), [onUndo]);

  const handleSaveAnnotation = useCallback(
    (annotation: Annotation) => {
      setMapData((prev) => {
        if (!prev) return null;
        const exists = prev.annotations.some((a) => a.id === annotation.id);
        return {
          ...prev,
          annotations: exists
            ? prev.annotations.map((a) => (a.id === annotation.id ? annotation : a))
            : [...prev.annotations, annotation],
        };
      });
    },
    [setMapData]
  );

  /** Event dialog › Create and link follow-up: same hex and thread, N turns after the cause. */
  const handleCreateFollowUp = useCallback(
    (causeId: string, draft: FollowUpDraft): Annotation | null => {
      const cause = mapData.annotations.find((a) => a.id === causeId);
      if (!cause) return null;
      const start = (cause.turnActivation.startTurn ?? 1) + draft.turnsLater;
      const followUp: Annotation = {
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        hexId: cause.hexId,
        category: cause.category,
        title: draft.title.trim(),
        text: '',
        status: 'scheduled',
        priority: 'normal',
        turnActivation:
          cause.turnActivation.type === TurnActivationType.Permanent
            ? { type: TurnActivationType.Permanent }
            : { type: TurnActivationType.Exact, startTurn: start },
        linkedEventIds: [],
        ...(cause.thread ? { thread: cause.thread } : {}),
        ...(cause.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
      };
      try {
        const next = linkFollowUp({ ...mapData, annotations: [...mapData.annotations, followUp] }, causeId, followUp.id, draft.decision);
        setMapData(next);
        notify(t('Follow-up "{name}" created and linked', { name: followUp.title! }), { tone: 'success', action: undoAction });
        return followUp;
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), { tone: 'warning' });
        return null;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapData, setMapData, notify]
  );

  const handleBatchUpdateAnnotations = useCallback(
    (updater: (prev: Annotation[]) => Annotation[]) => {
      setMapData((prev) => (prev ? { ...prev, annotations: updater(prev.annotations) } : null));
    },
    [setMapData]
  );

  const handleDeleteAnnotation = useCallback(
    (annotationId: string) => {
      const target = mapData.annotations.find((a) => a.id === annotationId);
      setMapData((prev) => {
        if (!prev) return null;
        const cleaned = prev.annotations
          .filter((a) => a.id !== annotationId)
          .map((a) =>
            a.linkedEventIds?.includes(annotationId)
              ? { ...a, linkedEventIds: a.linkedEventIds.filter((id) => id !== annotationId) }
              : a
          );
        return { ...prev, annotations: cleaned };
      });
      if (target) notify(t('Event "{name}" deleted', { name: getAnnotationLabel(target) }), { action: undoAction });
    },
    [mapData.annotations, setMapData, notify, undoAction]
  );

  const handleUpdateTimeline = useCallback(
    (nextTimeline: TimelineConfig) => {
      setMapData((prev) => (prev ? { ...prev, timeline: nextTimeline } : null));
    },
    [setMapData]
  );

  const handleSaveCharacter = useCallback(
    (character: ReferenceCharacter) => {
      setMapData((prev) => {
        if (!prev) return null;
        const current = prev.characters || [];
        const exists = current.some((c) => c.id === character.id);
        return {
          ...prev,
          characters: exists ? current.map((c) => (c.id === character.id ? character : c)) : [...current, character],
        };
      });
    },
    [setMapData]
  );

  const handleLoadPyratsCrew = useCallback(() => {
    setMapData((prev) => prev && starterCrew(prev));
    notify(t('PyRats crew and items added'), { action: undoAction });
  }, [setMapData, notify, undoAction]);

  const handleDeleteCharacter = useCallback(
    (characterId: string) => {
      const target = (mapData.characters || []).find((c) => c.id === characterId);
      setMapData((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          characters: (prev.characters || []).filter((c) => c.id !== characterId),
          annotations: prev.annotations.map((ann) =>
            ann.dialogue
              ? {
                  ...ann,
                  dialogue: {
                    ...ann.dialogue,
                    lines: ann.dialogue.lines.map((line) =>
                      line.characterId === characterId ? { ...line, characterId: undefined } : line
                    ),
                  },
                }
              : ann
          ),
        };
      });
      if (target) notify(t('Cast member "{name}" removed', { name: target.name }), { action: undoAction });
    },
    [mapData.characters, setMapData, notify, undoAction]
  );

  const handleSaveDialogue = useCallback(
    (eventId: string, dialogue: DialogueSequence | undefined) => {
      setMapData((prev) =>
        prev
          ? { ...prev, annotations: prev.annotations.map((ann) => (ann.id === eventId ? { ...ann, dialogue } : ann)) }
          : null
      );
    },
    [setMapData]
  );

  const handleReorderLinearDialogues = useCallback(
    (orderedEventIds: string[]) => {
      setMapData((prev) => {
        if (!prev) return null;
        const orderIndex = new Map(orderedEventIds.map((id, idx) => [id, idx + 1]));
        return {
          ...prev,
          annotations: prev.annotations.map((ann) => {
            const nextOrder = orderIndex.get(ann.id);
            if (!nextOrder || !ann.dialogue) return ann;
            return { ...ann, dialogue: { ...ann.dialogue, linearOrder: nextOrder } };
          }),
        };
      });
    },
    [setMapData]
  );

  const openStoryForEvent = useCallback(
    (eventId: string | null, mode: 'player' | 'editor' = 'player') => {
      onUiChange({
        view: View.Story,
        storyMode: mode,
        eventEditor: null,
        focusedDialogueEventId: eventId,
        activeDialogueLineIndex: 0,
      });
    },
    [onUiChange]
  );

  const handleStoryActiveStateChange = useCallback(
    (evId: string | null, lineIdx: number | null) =>
      onUiChange({ focusedDialogueEventId: evId, activeDialogueLineIndex: lineIdx }),
    [onUiChange]
  );

  const handleSaveRegion = () => {
    const { regionId, name, color, hexIds } = regionEditState;
    const newRegion: Region = {
      id: regionId || `reg-${Date.now()}`,
      name: name.trim(),
      color,
      hexIds: Array.from(hexIds),
      ...(regionEditState.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
    };
    setMapData((prev) => {
      if (!prev) return null;
      const exists = prev.regions.some((r) => r.id === newRegion.id);
      return {
        ...prev,
        regions: exists ? prev.regions.map((r) => (r.id === newRegion.id ? newRegion : r)) : [...prev.regions, newRegion],
      };
    });
    setRegionEditState(EMPTY_REGION_EDIT);
    notify(t('Region "{name}" saved', { name: newRegion.name }), { tone: 'success' });
  };

  const handleEditRegion = (region: Region) => {
    onUiChange({ view: View.Editor, sidebarTab: 'regions' });
    setRegionEditState({
      mode: 'selecting',
      regionId: region.id,
      name: region.name,
      color: region.color,
      hexIds: new Set(region.hexIds),
      hiddenFromPlayers: Boolean(region.hiddenFromPlayers),
    });
  };

  const handleDeleteRegion = (regionId: string) => {
    const target = mapData.regions.find((r) => r.id === regionId);
    setMapData((prev) => (prev ? { ...prev, regions: prev.regions.filter((r) => r.id !== regionId) } : null));
    if (target) notify(t('Region "{name}" deleted', { name: target.name }), { action: undoAction });
  };

  const focusRegion = (region: Region) => {
    const regionHexes = region.hexIds.map((id) => hexMap.get(id)).filter(Boolean) as Hex[];
    if (regionHexes.length === 0) return;
    const cx = regionHexes.reduce((s, h) => s + h.center.x, 0) / regionHexes.length;
    const cy = regionHexes.reduce((s, h) => s + h.center.y, 0) / regionHexes.length;
    centerOnPoint({ x: cx, y: cy });
  };

  const dismissOnboarding = () => {
    setOnboardingDismissed(true);
    try {
      localStorage.setItem(ONBOARDING_KEY, '1');
    } catch {
      // ignore
    }
  };

  const canvasCursor =
    regionEditState.mode === 'selecting'
      ? 'crosshair'
      : activeTool === 'pan'
      ? 'grab'
      : activeTool === 'measure'
      ? 'crosshair'
      : 'pointer';

  const turnTrackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const track = turnTrackRef.current;
    const token = track?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (track && token) track.scrollTo({ left: token.parentElement!.offsetLeft - track.clientWidth / 2, behavior: 'smooth' });
  }, [currentTurn, isMapView]);

  const visibleTurns = useMemo(() => Array.from({ length: maxTurn }, (_, i) => i + 1), [maxTurn]);

  /** Add an event from the Story flow: next to the last event of that thread, or on the selected hex. */
  const createEventFromFlow = (preset: EventPreset) => {
    const before = mapData.annotations
      .filter((a) => preset.thread && a.thread?.trim() === preset.thread && (a.turnActivation.startTurn ?? 0) <= (preset.turn ?? Infinity))
      .sort((a, b) => (b.turnActivation.startTurn ?? 0) - (a.turnActivation.startTurn ?? 0))[0];
    const hexId = before?.hexId ?? focusedHexId ?? mapData.annotations[0]?.hexId ?? mapData.hexes[Math.floor(mapData.hexes.length / 2)]?.id;
    if (!hexId) return;
    setEventPreset(preset);
    onUiChange({ eventEditor: { hexId, mode: 'add', eventId: null } });
  };

  const eventPlaces = useMemo(() => {
    if (ui.eventEditor?.mode !== 'add') return undefined;
    return mapData.hexes.map((h) => {
      const region = mapData.regions.find((reg) => reg.hexIds.includes(h.id))?.name;
      return { id: h.id, label: `(${h.q}, ${h.r})${region ? ` · ${region}` : ''}` };
    });
  }, [ui.eventEditor?.mode, mapData.hexes, mapData.regions]);

  const editorHex = ui.eventEditor ? hexMap.get(ui.eventEditor.hexId) ?? null : null;
  const editorAnnotation =
    ui.eventEditor?.eventId ? mapData.annotations.find((a) => a.id === ui.eventEditor!.eventId) ?? null : null;
  const showOnboarding =
    !readOnly && !onboardingDismissed && mapData.annotations.length === 0 && mapData.regions.length === 0;

  const castPanel = (
    <CharacterManager
      variant="panel"
      characters={mapData.characters || []}
      onLoadPyratsCrew={handleLoadPyratsCrew}
      items={mapData.items || []}
      onSaveCharacter={handleSaveCharacter}
      onDeleteCharacter={handleDeleteCharacter}
    />
  );

  const openMention = (kind: MentionKind, id: string) => {
    if (kind === 'chapter') return onUiChange({ focusedChapterId: id });
    if (kind === 'character') return onUiChange({ storyMode: 'cast' });
    if (kind === 'item' || kind === 'rule') {
      const name = (kind === 'item' ? mapData.items : mapData.rules)?.find((x) => x.id === id)?.name ?? '';
      return onUiChange({
        view: View.Compendium,
        compendiumTab: kind === 'item' ? 'items' : 'rules',
        compendiumFilters: { search: name, itemTag: '', ruleCategoryId: '', ruleStatus: 'all' },
      });
    }
    if (kind === 'event') {
      const ev = mapData.annotations.find((a) => a.id === id);
      if (ev) locateOnMap(ev.hexId, ev.id);
      return;
    }
    const region = mapData.regions.find((r) => r.id === id);
    if (!region) return;
    onUiChange({ view: View.Editor, sidebarTab: 'regions' });
    window.requestAnimationFrame(() => focusRegion(region));
  };

  const chaptersPanel = (
    <ChaptersPanel
      mapData={mapData}
      setMapData={setMapData}
      focusedChapterId={ui.focusedChapterId}
      onFocusChapter={(id) => onUiChange({ focusedChapterId: id })}
      onOpenMention={openMention}
      onConfirm={onConfirm}
      onError={(message) => notify(message, { tone: 'warning' })}
    />
  );

  return (
    <div className="w-full h-full">
      {editorHex && (
        <EventFormModal
          key={`${editorHex.id}:${ui.eventEditor?.mode}:${ui.eventEditor?.eventId ?? ''}`}
          hex={editorHex}
          annotations={mapData.annotations.filter((a) => a.hexId === editorHex.id)}
          allAnnotations={mapData.annotations}
          regionNames={mapData.regions.filter((r) => r.hexIds.includes(editorHex.id)).map((r) => r.name)}
          turnLabel={turnLabel}
          maxTurn={maxTurn}
          preset={eventPreset}
          places={eventPlaces}
          initialEditAnnotation={ui.eventEditor?.mode === 'edit' ? editorAnnotation : null}
          initialMode={ui.eventEditor?.mode}
          onSave={handleSaveAnnotation}
          onDelete={handleDeleteAnnotation}
          onOpenDialogue={readOnly ? undefined : (ann) => openStoryForEvent(ann.id, 'editor')}
          onCreateFollowUp={readOnly ? undefined : handleCreateFollowUp}
          onClose={() => onUiChange({ eventEditor: null })}
          readOnly={readOnly}
        />
      )}

      {view === View.Timeline && !isPlayer && (
        <CoordinatorConsole
          mapData={sourceMap}
          currentTurn={currentTurn}
          turnFilterEnabled={turnFilterEnabled}
          activeTab={ui.timelineTab}
          onTabChange={(tab) => onUiChange({ timelineTab: tab })}
          filters={ui.timelineFilters}
          onFiltersChange={(patch) => onUiChange({ timelineFilters: patch })}
          onSelectTurn={(t) => setCurrentTurn(t)}
          onJumpToHex={locateOnMap}
          onSaveAnnotation={handleSaveAnnotation}
          onBatchUpdateAnnotations={handleBatchUpdateAnnotations}
          onDeleteAnnotation={handleDeleteAnnotation}
          onUpdateTimeline={handleUpdateTimeline}
          onEditEvent={(ann) => {
            onUiChange({
              view: View.Editor,
              focusedHexId: ann.hexId,
              focusedEventId: ann.id,
              eventEditor: { hexId: ann.hexId, eventId: ann.id, mode: 'edit' },
            });
          }}
          onEditEventInPlace={(ann) =>
            onUiChange({ focusedEventId: ann.id, eventEditor: { hexId: ann.hexId, eventId: ann.id, mode: 'edit' } })
          }
          onCreateEvent={createEventFromFlow}
          onOpenDialogue={(ann) => openStoryForEvent(ann.id, 'editor')}
          onEditRegion={handleEditRegion}
          onDeleteRegion={handleDeleteRegion}
          onClose={() => onNavigate(View.Editor)}
        />
      )}

      {view === View.Story && !isPlayer && (
        <DialogueStudioModal
          mapData={sourceMap}
          initialEventId={ui.focusedDialogueEventId}
          mode={ui.storyMode}
          onModeChange={(mode) => onUiChange({ storyMode: mode })}
          initialLineIndex={ui.activeDialogueLineIndex}
          onSaveDialogue={handleSaveDialogue}
          onReorderLinearDialogues={handleReorderLinearDialogues}
          onJumpToHex={(hexId, eventId) => selectHex(hexId, eventId ?? null)}
          onLocateHex={locateOnMap}
          onActiveStateChange={handleStoryActiveStateChange}
          castPanel={castPanel}
          chaptersPanel={chaptersPanel}
          isAutoPlaying={ui.storyAutoPlay}
          onAutoPlayChange={(playing) => onUiChange({ storyAutoPlay: playing })}
        />
      )}

      {/* Map workspace stays mounted (hidden) so the camera survives workspace switches */}
      <div
        className={`w-full p-3 lg:p-5 lg:pl-1 lg:h-full flex-col gap-4 ${
          isMapView ? 'flex' : 'hidden'
        }`}
      >
        <div className="flex-grow min-h-0 flex flex-col lg:flex-row gap-4">
          {/* Left sidebar */}
          <aside className="flex-none panel w-full order-2 lg:order-none lg:w-[19rem] flex flex-col lg:max-h-full max-h-[70vh]">
            <div className="px-5 pt-5 pb-3 border-b border-slate-700/70 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h1 className="text-[1.7rem] leading-7 text-white">{mapData.name || t('Untitled Realm')}</h1>
                <p className="text-xs text-slate-400 tabular-nums">
                  {isPlayer
                    ? t('{events} visible events · {regions} regions', { events: mapData.annotations.length, regions: mapData.regions.length })
                    : t('{events} events · {regions} regions · {hexes} hexes', { events: mapData.annotations.length, regions: mapData.regions.length, hexes: mapData.hexes.length })}
                </p>
              </div>
              {!readOnly && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!history.canUndo}
                  title={t('Undo (Ctrl+Z)')}
                  aria-label={t('Undo')}
                  className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 rounded-md transition-colors"
                >
                  <UndoIcon />
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!history.canRedo}
                  title={t('Redo (Ctrl+Shift+Z)')}
                  aria-label={t('Redo')}
                  className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 rounded-md transition-colors"
                >
                  <RedoIcon />
                </button>
              </div>
              )}
            </div>

            {/* Selected hex panel */}
            {focusedHex && (
              <section
                aria-label={t('Selected hex')}
                className="paper mx-3 mt-3 p-3.5 rounded-sm shadow-lg space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-sky-300">{t('Selected hex')}</p>
                    <p className="font-display text-2xl leading-6 text-white">
                      {focusedHex.q}, {focusedHex.r}
                    </p>
                    {focusedHexRegions.length > 0 && (
                      <p className="text-xs text-slate-300 mt-0.5">
                        {focusedHexRegions.map((r) => r.name).join(' · ')}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => selectHex(null)}
                    aria-label={t('Clear selection')}
                    className="p-1 text-slate-400 hover:text-white rounded-md"
                  >
                    <CloseIcon className="w-4 h-4" />
                  </button>
                </div>
                {focusedHexEvents.length > 0 ? (
                  <ul className="space-y-1">
                    {focusedHexEvents.map((ann) => (
                      <li key={ann.id}>
                        <button
                          type="button"
                          onClick={() => openEventEditor(focusedHex.id, readOnly ? 'list' : 'edit', readOnly ? null : ann.id)}
                          className="w-full flex items-center gap-2 px-2 py-1.5 text-sm text-left text-slate-100 bg-slate-950/50 hover:bg-slate-800 rounded-md"
                        >
                          <CategorySeal category={ann.category} className="!w-6 !h-6" />
                          <span className="truncate flex-grow">{getAnnotationLabel(ann)}</span>
                          {ann.hiddenFromPlayers && (
                            <EyeOffIcon className="w-3.5 h-3.5 text-violet-300 shrink-0" aria-label={t('Hidden from players')} />
                          )}
                          {readOnly ? (
                            <EyeIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          ) : (
                            <EditIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-400">{readOnly ? t('Nothing to see here right now.') : t('No events here yet.')}</p>
                )}
                {!readOnly && (
                  <div>
                    <p className="text-xs font-bold text-slate-300 mb-1">{t('Place an event here')}</p>
                    <div className="flex justify-between">
                      {Object.values(AnnotationCategory).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          title={t(cat)}
                          aria-label={t('Add event: {category}', { category: t(cat) })}
                          onClick={() => {
                            setEventPreset({ category: cat, turn: turnFilterEnabled ? currentTurn : undefined });
                            openEventEditor(focusedHex.id, 'add');
                          }}
                          className="hover:-translate-y-0.5 transition-transform"
                        >
                          <CategorySeal category={cat} className="!w-9 !h-9" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className={`grid gap-2 ${readOnly ? 'grid-cols-1' : 'grid-cols-2'}`}>
                  {!readOnly && (
                  <button
                    type="button"
                    onClick={() => openEventEditor(focusedHex.id, 'add')}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-lg"
                  >
                    <AddIcon /> {t('Add event')}</button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTool('measure');
                      setMeasureHexIds([focusedHex.id, null]);
                    }}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
                  >
                    <RulerIcon /> {t('Measure')}</button>
                </div>
              </section>
            )}

            <div className="px-3 pt-3">
              <Tabs
                label={t('Sidebar')}
                stretch
                value={sidebarTab}
                onChange={(tab) => onUiChange({ sidebarTab: tab })}
                items={[
                  {
                    id: 'events',
                    label: t('Events'),
                    badge: (
                      <span className="text-xs font-mono text-slate-400 tabular-nums">
                        {filteredAnnotations.length}
                      </span>
                    ),
                  },
                  {
                    id: 'regions',
                    label: t('Regions'),
                    badge: (
                      <span className="text-xs font-mono text-slate-400 tabular-nums">{mapData.regions.length}</span>
                    ),
                  },
                  ...(readOnly ? [] : [{ id: 'board' as const, label: t('Board') }]),
                ]}
              />
            </div>

            <div className="flex-grow overflow-y-auto p-3 space-y-3" role="tabpanel">
              {sidebarTab === 'events' && (
                <>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-grow">
                      <SearchIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => onUiChange({ filters: { search: e.target.value } })}
                        placeholder={t('Search events')}
                        aria-label={t('Search events')}
                        className="w-full pl-9 pr-3 py-2 text-sm bg-slate-950/70 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsFiltersOpen((v) => !v)}
                      aria-expanded={isFiltersOpen}
                      className={`relative flex items-center gap-1.5 px-2.5 py-2 text-sm font-medium rounded-lg border ${
                        isFiltersOpen || hiddenFilterCount > 0
                          ? 'text-sky-200 border-sky-700 bg-sky-950/40'
                          : 'text-slate-300 border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      <SlidersIcon /> {t('Filters')}{hiddenFilterCount > 0 && (
                        <span className="ml-0.5 px-1.5 text-xs font-mono bg-sky-600 text-white rounded-full tabular-nums">
                          {hiddenFilterCount}
                        </span>
                      )}
                    </button>
                  </div>

                  <div role="group" aria-label={t('Categories')} className="flex justify-between">
                    {Object.values(AnnotationCategory).map((category) => {
                      const on = visibleCategories[category];
                      return (
                        <button
                          key={category}
                          type="button"
                          aria-pressed={on}
                          aria-label={t(category)}
                          title={`${t(category)} · ${on ? t('Click to hide') : t('Click to show')}`}
                          onClick={() => onUiChange({ filters: { categories: { [category]: !on } } })}
                          className={`flex flex-col items-center text-xs tabular-nums ${on ? 'text-slate-300' : 'text-slate-500'}`}
                        >
                          <CategorySeal category={category} off={!on} className="!w-8 !h-8" />
                          {annotationCounts[category] || 0}
                        </button>
                      );
                    })}
                  </div>

                  {isFiltersOpen && (
                    <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg space-y-3">
                      <fieldset className="space-y-1.5">
                        <legend className="text-xs font-semibold text-slate-400 mb-1">{t('Status')}</legend>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(Object.keys(EVENT_STATUS_META) as EventStatus[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              aria-pressed={visibleStatuses[st]}
                              onClick={() => onUiChange({ filters: { statuses: { [st]: !visibleStatuses[st] } } })}
                              className={`px-2.5 py-1.5 text-sm rounded-md border text-left transition-colors ${
                                visibleStatuses[st]
                                  ? 'bg-slate-900 border-slate-700 text-slate-100'
                                  : 'bg-transparent border-slate-800 text-slate-400 line-through'
                              }`}
                            >
                              {t(EVENT_STATUS_META[st].label)}
                            </button>
                          ))}
                        </div>
                      </fieldset>
                      {hiddenFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onUiChange({
                              filters: {
                                categories: Object.fromEntries(
                                  Object.values(AnnotationCategory).map((c) => [c, true])
                                ),
                                statuses: { scheduled: true, active: true, resolved: true, cancelled: true },
                              },
                            })
                          }
                          className="text-sm font-medium text-sky-300 hover:text-sky-200"
                        >
                          {t('Show everything')}</button>
                      )}
                    </div>
                  )}

                  {filteredAnnotations.length > 0 ? (
                    <ul className="space-y-1.5">
                      {filteredAnnotations.map((ann) => {
                        const isTrigger = doesAnnotationTriggerOnTurn(ann, effectiveTurn);
                        const status = ann.status ?? 'scheduled';
                        const selected = focusedEventId === ann.id;
                        return (
                          <li key={ann.id} className="group relative">
                            <button
                              type="button"
                              onClick={() => jumpToHex(ann.hexId, ann.id)}
                              aria-current={selected ? 'true' : undefined}
                              className={`w-full text-left p-2 pr-9 grid grid-cols-[auto_1fr] items-center gap-x-2.5 rounded-sm border-l-[3px] transition-colors ${
                                selected || focusedHexId === ann.hexId
                                  ? 'bg-sky-950 border-sky-400'
                                  : 'bg-slate-950/45 border-slate-700 hover:bg-slate-800/70'
                              }`}
                            >
                              <CategorySeal category={ann.category} className="row-span-2 !w-8 !h-8" off={status === 'resolved' || status === 'cancelled'} />
                              <span className="flex items-center gap-2 text-sm font-bold text-slate-100 min-w-0">
                                <span className="leading-tight">{getAnnotationLabel(ann)}</span>
                                {ann.hiddenFromPlayers && (
                                  <span title={t('Hidden from players')} className="shrink-0">
                                    <EyeOffIcon className="w-3.5 h-3.5 text-violet-300" />
                                  </span>
                                )}
                              </span>
                              <span className="flex items-center justify-between gap-2 text-xs">
                                <span className="text-slate-400">
                                  {formatTurnActivation(ann.turnActivation, turnLabel)}
                                  {isTrigger ? ` · ${t('starts now')}` : ''}
                                  {ann.dialogue?.linearOrder ? ` · beat #${ann.dialogue.linearOrder}` : ''}
                                </span>
                                <span className={`shrink-0 ${EVENT_STATUS_META[status].textColor}`}>
                                  {t(EVENT_STATUS_META[status].label)}
                                </span>
                              </span>
                            </button>
                            {!readOnly && (
                            <button
                              type="button"
                              onClick={() => openEventEditor(ann.hexId, 'edit', ann.id)}
                              aria-label={t('Edit {name}', { name: getAnnotationLabel(ann) })}
                              title={t('Edit event')}
                              className="absolute top-2 right-2 p-1.5 text-slate-400 hover:text-sky-300 hover:bg-slate-700 rounded-md opacity-70 group-hover:opacity-100 focus:opacity-100"
                            >
                              <EditIcon className="w-3.5 h-3.5" />
                            </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="text-center py-8 px-2 space-y-1.5">
                      <p className="text-sm text-slate-200 font-medium">
                        {readOnly && mapData.annotations.length === 0
                          ? t('Nothing visible yet')
                          : mapData.annotations.length === 0
                          ? t('No events yet')
                          : t('No events match')}
                      </p>
                      <p className="text-sm text-slate-400">
                        {readOnly && mapData.annotations.length === 0
                          ? t('Events appear here when the Game Master reveals them on this turn.')
                          : mapData.annotations.length === 0
                          ? t('Select a hex on the map, then choose "Add event". Double-click a hex to add one directly.')
                          : turnFilterEnabled
                          ? t('Nothing is active on {turn} with the current filters. Try "All turns" in the timeline bar.', { turn: `${turnLabel} ${currentTurn}` })
                          : t('Adjust the search or filters to see more events.')}
                      </p>
                    </div>
                  )}
                </>
              )}

              {sidebarTab === 'board' && !readOnly && (
                <BoardPanel
                  mapData={mapData}
                  setMapData={setMapData}
                  focusedHexId={focusedHexId}
                  currentTurn={currentTurn}
                  turnLabel={turnLabel}
                  brush={boardBrush}
                  onBrush={setBoardBrush}
                  onEffect={(boardEffect) => onUiChange({ boardEffect })}
                  onError={(message) => notify(message, { tone: 'warning' })}
                />
              )}

              {sidebarTab === 'regions' && (
                <div className="space-y-3">
                  {regionEditState.mode !== 'inactive' && !readOnly ? (
                    <RegionEditor
                      regionEditState={regionEditState}
                      setRegionEditState={setRegionEditState}
                      onSave={handleSaveRegion}
                      onCancel={() => setRegionEditState(EMPTY_REGION_EDIT)}
                    />
                  ) : (
                    <>
                      {mapData.regions.length > 0 ? (
                        <ul className="space-y-1.5">
                          {mapData.regions.map((region) => (
                            <li
                              key={region.id}
                              className="flex items-center justify-between p-2 bg-slate-950/45 rounded-sm gap-2"
                            >
                              <button
                                type="button"
                                onClick={() => focusRegion(region)}
                                className="flex items-center gap-2.5 min-w-0 text-left flex-grow"
                                title={t('Center the map on this region')}
                              >
                                <span
                                  className="w-3.5 h-3.5 rounded-sm shrink-0 border border-white/20"
                                  style={{ backgroundColor: region.color }}
                                />
                                <span className="min-w-0">
                                  <span className="block text-sm font-semibold text-slate-100 truncate">
                                    {region.name}
                                  </span>
                                  <span className="flex items-center gap-1.5 text-xs text-slate-400 tabular-nums">
                                    {t('{n} hexes', { n: region.hexIds.length })}{region.hiddenFromPlayers && (
                                      <span className="inline-flex items-center gap-1 text-violet-300">
                                        <EyeOffIcon className="w-3 h-3" /> {t('GM only')}</span>
                                    )}
                                  </span>
                                </span>
                              </button>
                              {!readOnly && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleEditRegion(region)}
                                  aria-label={t('Edit {name}', { name: region.name })}
                                  className="p-1.5 text-slate-400 hover:text-sky-400 rounded-md hover:bg-slate-800 transition-colors"
                                >
                                  <EditIcon />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRegion(region.id)}
                                  aria-label={t('Delete {name}', { name: region.name })}
                                  className="p-1.5 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800 transition-colors"
                                >
                                  <DeleteIcon />
                                </button>
                              </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-slate-400 text-center py-6 px-2">
                          {readOnly ? t('No regions to show.') : t('No regions yet. Group hexes into territories, biomes or factions.')}
                        </p>
                      )}
                      {!readOnly && (
                      <button
                        type="button"
                        onClick={() =>
                          setRegionEditState({
                            mode: 'selecting',
                            regionId: null,
                            name: '',
                            color: REGION_COLOR_PALETTE[mapData.regions.length % REGION_COLOR_PALETTE.length],
                            hexIds: new Set(),
                            hiddenFromPlayers: false,
                          })
                        }
                        className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-lg transition-colors flex items-center justify-center gap-2"
                      >
                        <AddIcon /> {t('New region')}</button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </aside>

          {/* Canvas */}
          <div className="panel flex-grow min-w-0 h-[60vh] lg:h-auto min-h-[360px]">
          <section
            ref={wrapperRef}
            aria-label={t('Map canvas')}
            className="h-full bg-[#0d0805] relative overflow-hidden shadow-[inset_0_0_50px_rgb(0_0_0/0.8)]"
          >
            <LivingBoard
              mapData={mapData}
              view={viewState}
              turn={effectiveTurn}
              effect={ui.boardEffect}
              active={isMapView}
              onSettled={setBoardSettled}
            />
            <canvas
              ref={canvasRef}
              tabIndex={0}
              aria-label={`${t('Hex map.')} ${
                focusedHex ? t('Selected hex {q}, {r}.', { q: focusedHex.q, r: focusedHex.r }) : t('No hex selected.')
              } ${t('Use arrow keys to move the selection and Enter to open its events.')}`}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onDoubleClick={handleDoubleClick}
              onMouseLeave={() => {
                if (isPaintingRegionRef.current && brush) applyBrush();
                setHoveredHex(null);
                endPointerInteraction();
              }}
              onWheel={handleWheel}
              style={{
                cursor: brush ? 'cell' : canvasCursor,
                opacity: boardSettled ? 1 : 0,
                transform: 'translate(var(--shake-x, 0), var(--shake-y, 0))',
              }}
              className="relative block w-full h-full select-none transition-opacity duration-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            />

            {/* Tools (top left) */}
            <div
              role="toolbar"
              aria-label={t('Map tools')}
              className="absolute top-4 left-4 flex items-center gap-1 p-1 bg-slate-900/95 ring-1 ring-slate-600 rounded-md shadow-lg"
            >
              {[
                { id: 'inspect' as CanvasTool, label: t('Select'), icon: <Glyph name="inspect" />, keyHint: '1' },
                { id: 'pan' as CanvasTool, label: t('Pan'), icon: <Glyph name="hand" />, keyHint: '2' },
                { id: 'measure' as CanvasTool, label: t('Measure'), icon: <Glyph name="measure" />, keyHint: '3' },
              ].map((tool) => {
                const active = activeTool === tool.id && regionEditState.mode !== 'selecting';
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => setActiveTool(tool.id)}
                    aria-pressed={active}
                    title={`${tool.label} (${tool.keyHint})`}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                      active ? 'bg-sky-600 text-white' : 'text-slate-200 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    {tool.icon}
                    <span className="sr-only sm:not-sr-only">{tool.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Player preview banner (Game Master) */}
            {previewing && (
              <div className="absolute top-14 left-1/2 -translate-x-1/2 px-3.5 py-1.5 bg-violet-950/95 backdrop-blur-sm border border-violet-600 rounded-lg text-sm text-violet-100 shadow-lg flex items-center gap-3 whitespace-nowrap z-[5]">
                <EyeIcon className="w-4 h-4" />
                <span>
                  {t('Previewing what players see on')}{' '}<strong>{turnLabel} {currentTurn}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => onUiChange({ layers: { previewPlayerView: false } })}
                  className="font-semibold text-white underline-offset-2 hover:underline"
                >
                  {t('Exit preview')}</button>
              </div>
            )}

            {/* Contextual banner (top center) */}
            {!previewing && (activeTool === 'measure' || regionEditState.mode === 'selecting') && (
              <div className="absolute top-14 left-1/2 -translate-x-1/2 px-3.5 py-1.5 bg-slate-900/95 backdrop-blur-sm border border-slate-700 rounded-lg text-sm text-slate-200 shadow-lg flex items-center gap-3 whitespace-nowrap">
                {regionEditState.mode === 'selecting' ? (
                  <span>
                    {t('Painting')}{' '}<strong className="text-white">{regionEditState.name || 'new region'}</strong>{t(': click or drag hexes · Esc to stop')}</span>
                ) : !measureHexIds[0] ? (
                  <span>{t('Click a starting hex to measure distance')}</span>
                ) : measuredDistance !== null ? (
                  <>
                    <span className="font-mono font-semibold text-sky-300 tabular-nums">
                      {measuredDistance} {measuredDistance === 1 ? 'hex' : 'hexes'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setMeasureHexIds([null, null])}
                      className="text-slate-300 hover:text-white underline-offset-2 hover:underline"
                    >
                      {t('Clear')}</button>
                  </>
                ) : (
                  <span>{t('Hover or click the destination hex')}</span>
                )}
              </div>
            )}

            {/* View controls (top right): layers + zoom */}
            <div className="absolute top-4 right-4 flex items-start gap-2">
              <div role="group" aria-label={t('Layers')} className="hidden md:flex lg:hidden xl:flex gap-1 p-1 bg-slate-900/95 ring-1 ring-slate-600 rounded-md shadow-lg">
                {(
                  [
                    ['grid', t('Hex grid'), t('Grid'), showGrid, (v: boolean) => setMapConfig({ showGrid: v })],
                    ['coords', t('Coordinates'), t('Coords'), showCoordinates, (v: boolean) => setMapConfig({ showCoordinates: v })],
                    ['region', t('Regions'), t('Regions'), showRegions, (v: boolean) => onUiChange({ layers: { showRegions: v } })],
                    ['link', t('Event links'), t('Links'), showEventLinks, (v: boolean) => onUiChange({ layers: { showEventLinks: v } })],
                    ...(isPlayer
                      ? []
                      : [
                          ['path', t('Story path'), t('Story'), showDialoguePaths, (v: boolean) => onUiChange({ layers: { showStoryPath: v } })],
                          ['mask', t('Preview as player'), t('Player'), previewing, (v: boolean) => onUiChange({ layers: { previewPlayerView: v } })],
                        ]),
                  ] as [GlyphName, string, string, boolean, (v: boolean) => void][]
                ).map(([glyph, label, short, on, set]) => (
                  <button
                    key={glyph}
                    type="button"
                    aria-pressed={on}
                    aria-label={label}
                    title={`${label} · ${on ? t('Click to hide') : t('Click to show')}`}
                    onClick={() => set(!on)}
                    className={`p-2 min-[1400px]:px-1.5 min-[1400px]:py-1 min-[1400px]:min-w-[3.4rem] flex flex-col items-center rounded-sm transition-colors ${on ? 'text-sky-300 bg-sky-950' : 'text-slate-400 hover:text-slate-100'}`}
                  >
                    <Glyph name={glyph} className="w-5 h-5" />
                    <span className="hidden min-[1400px]:block text-xs leading-4">{short}</span>
                  </button>
                ))}
              </div>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsLayersOpen((v) => !v)}
                  aria-expanded={isLayersOpen}
                  aria-haspopup="true"
                  className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium rounded-md border shadow-lg ${
                    isLayersOpen
                      ? 'bg-slate-800 border-slate-600 text-white'
                      : 'bg-slate-900/95 border-slate-600 text-slate-200 hover:text-white'
                  }`}
                >
                  <LayersIcon /> <span className="sr-only sm:max-lg:not-sr-only">{t('Layers')}</span></button>
                {isLayersOpen && (
                  <div className="absolute right-0 mt-2 w-72 p-4 paper rounded-sm shadow-2xl space-y-3 z-10">
                    <div className="space-y-0.5">
                      <ToggleRow
                        icon={<GridIcon className="w-4 h-4 text-slate-400" />}
                        label={t('Hex grid')}
                        checked={showGrid}
                        onChange={(v) => setMapConfig({ showGrid: v })}
                      />
                      <ToggleRow
                        icon={<HashIcon className="w-4 h-4 text-slate-400" />}
                        label={t('Coordinates')}
                        checked={showCoordinates}
                        onChange={(v) => setMapConfig({ showCoordinates: v })}
                      />
                      <ToggleRow
                        icon={<ShapesIcon className="w-4 h-4 text-slate-400" />}
                        label={t('Regions')}
                        checked={showRegions}
                        onChange={(v) => onUiChange({ layers: { showRegions: v } })}
                      />
                      {showRegions && (
                        <ToggleRow
                          icon={null}
                          indent
                          label={t('Tint region interiors')}
                          checked={showRegionFills}
                          onChange={(v) => setMapConfig({ showRegionFills: v })}
                        />
                      )}
                      <ToggleRow
                        icon={<GitBranchIcon className="w-4 h-4 text-slate-400" />}
                        label={t('Event links')}
                        checked={showEventLinks}
                        onChange={(v) => onUiChange({ layers: { showEventLinks: v } })}
                      />
                      {!isPlayer && (
                        <ToggleRow
                          icon={<MessageSquareIcon className="w-4 h-4 text-slate-400" />}
                          label={t('Story path')}
                          checked={showDialoguePaths}
                          onChange={(v) => onUiChange({ layers: { showStoryPath: v } })}
                        />
                      )}
                    </div>
                    {!isPlayer && (
                      <div className="pt-2 border-t border-slate-800">
                        <ToggleRow
                          icon={<EyeIcon className="w-4 h-4 text-violet-300" />}
                          label={t('Preview as player')}
                          checked={previewing}
                          onChange={(v) => onUiChange({ layers: { previewPlayerView: v } })}
                        />
                      </div>
                    )}
                    <div className="pt-3 border-t border-slate-800 space-y-3">
                      <label className="block">
                        <span className="flex justify-between text-sm text-slate-300 mb-1">
                          {t('Grid opacity')}<span className="font-mono text-sky-300 tabular-nums">{Math.round(gridOpacity * 100)}%</span>
                        </span>
                        <input
                          type="range"
                          min="0.05"
                          max="0.9"
                          step="0.05"
                          value={gridOpacity}
                          onChange={(e) => setMapConfig({ gridOpacity: parseFloat(e.target.value) })}
                          className="w-full"
                        />
                      </label>
                      <label className="block">
                        <span className="flex justify-between text-sm text-slate-300 mb-1">
                          {t('Hover magnifier')}<span className="font-mono text-sky-300 tabular-nums">
                            {hoverZoomLevel <= 1.02 ? t('Off') : `${hoverZoomLevel.toFixed(1)}×`}
                          </span>
                        </span>
                        <input
                          type="range"
                          min="1.0"
                          max="4.0"
                          step="0.1"
                          value={hoverZoomLevel}
                          onChange={(e) => onUiChange({ layers: { hoverZoom: parseFloat(e.target.value) } })}
                          className="w-full"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1 p-1 bg-slate-900/95 ring-1 ring-slate-600 rounded-md shadow-lg">
                <button
                  type="button"
                  onClick={() => zoomBy(1.25)}
                  title={t('Zoom in (+)')}
                  aria-label={t('Zoom in')}
                  className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
                >
                  <AddIcon />
                </button>
                <button
                  type="button"
                  onClick={() => zoomBy(0.8)}
                  title={t('Zoom out (−)')}
                  aria-label={t('Zoom out')}
                  className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
                >
                  <MinusIcon />
                </button>
                <button
                  type="button"
                  onClick={resetView}
                  title={t('Fit map to screen (0)')}
                  aria-label={t('Fit map to screen')}
                  className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
                >
                  <CrosshairsIcon />
                </button>
              </div>
            </div>

            {/* Status readout (bottom left) */}
            <div className="absolute bottom-4 left-4 px-3 py-1.5 bg-slate-900/90 rounded-md text-xs text-slate-300 font-mono tabular-nums flex items-center gap-2 pointer-events-none">
              <span>{hoveredHex ? `Hex ${hoveredHex.q},${hoveredHex.r}` : t('Hover a hex')}</span>
              <span className="text-slate-600">·</span>
              <span>{Math.round(viewState.scale * 100)}%</span>
            </div>

            {/* Hovered hex preview (bottom right) */}
            {hoveredHex && hoveredHexEvents.length > 0 && (
              <div className="absolute bottom-4 right-4 max-w-xs p-3.5 paper rounded-sm shadow-xl pointer-events-none space-y-1.5">
                <div className="flex items-center justify-between gap-3 text-xs font-mono text-slate-400">
                  <span>
                    {t('Hex {q},{r}', { q: hoveredHex.q, r: hoveredHex.r })}
                  </span>
                  <span>{hoveredHexEvents.length} {t('active')}</span>
                </div>
                {hoveredHexEvents.slice(0, 3).map((ev) => (
                  <div key={ev.id} className="flex items-center gap-2 text-sm">
                    <CategorySeal category={ev.category} className="!w-6 !h-6" />
                    <span className="text-slate-100 font-medium truncate">{getAnnotationLabel(ev)}</span>
                    <span className="text-xs font-mono text-sky-300 ml-auto shrink-0">
                      {formatTurnActivation(ev.turnActivation, turnLabel)}
                    </span>
                  </div>
                ))}
                {hoveredHexEvents.length > 3 && (
                  <p className="text-xs text-slate-400">+{hoveredHexEvents.length - 3} {t('more on this hex')}</p>
                )}
              </div>
            )}

            {/* First-run guide */}
            {showOnboarding && (
              <div className="absolute bottom-14 left-1/2 -translate-x-1/2 w-[min(92%,30rem)] p-5 paper rounded-sm shadow-2xl">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-2xl text-white flex items-center gap-2">
                    <Glyph name="compass" className="w-6 h-6 text-sky-400" /> {t('Get started')}</h2>
                  <button
                    type="button"
                    onClick={dismissOnboarding}
                    aria-label={t('Dismiss guide')}
                    className="p-1 text-slate-400 hover:text-white rounded-md"
                  >
                    <CloseIcon className="w-4 h-4" />
                  </button>
                </div>
                <ol className="mt-2 space-y-1.5 text-sm text-slate-300 list-decimal list-inside">
                  <li>
                    <strong className="text-slate-100">{t('Click a hex')}</strong> {t('to select it, then')}{' '}
                    <strong className="text-slate-100">{t('Add event')}</strong> {t('(or double-click a hex).')}</li>
                  <li>
                    {t('Group hexes in')}{' '}<strong className="text-slate-100">{t('Regions → New region')}</strong>.
                  </li>
                  <li>
                    {t('Plan turns in')}{' '}<strong className="text-slate-100">{t('Timeline')}</strong> {t('and write dialogue in')}{' '}
                    <strong className="text-slate-100">{t('Story')}</strong> {t('(top bar).')}</li>
                </ol>
                <p className="mt-2 text-xs text-slate-400">{t('Press ? for keyboard shortcuts.')}</p>
              </div>
            )}
          </section>
          </div>
        </div>

        {/* Timeline bar: players only see the turn the Game Master sets */}
        {isPlayer ? (
          <div
            role="group"
            aria-label={t('Timeline')}
            className="panel flex-none px-6 py-3 flex flex-wrap items-center gap-x-4 gap-y-1"
          >
            <span className="font-display text-3xl leading-8 text-white" aria-live="polite">
              {turnLabel} {currentTurn}
            </span>
            {isPlaying && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <PlayIcon className="w-3.5 h-3.5" /> {t('Playing')}</span>
            )}
            {activeMilestone && (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-200">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: activeMilestone.color }} />
                {activeMilestone.title}
              </span>
            )}
            <span className="ml-auto text-xs text-slate-400">{t('The Game Master sets the turn for everyone.')}</span>
          </div>
        ) : (
        <div
          role="group"
          aria-label={t('Timeline')}
          className="panel flex-none px-5 py-2.5 flex flex-wrap lg:flex-nowrap items-center gap-3"
        >
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 lg:shrink-0">
            <Tabs
              label={t('Turn filter')}
              size="sm"
              value={turnFilterEnabled ? 'turn' : 'all'}
              onChange={(v) => onUiChange({ turnFilterEnabled: v === 'turn', isPlaying: false })}
              items={[
                { id: 'all', label: t('All turns') },
                { id: 'turn', label: t('By {label}', { label: turnLabel.toLowerCase() }) },
              ]}
            />
            <button
              type="button"
              onClick={() => onUiChange({ isPlaying: !isPlaying, turnFilterEnabled: true })}
              title={isPlaying ? t('Pause (P)') : t('Play (P)')}
              aria-label={isPlaying ? t('Pause timeline') : t('Play timeline')}
              aria-pressed={isPlaying}
              className={`p-2 rounded-lg border transition-colors ${
                isPlaying
                  ? 'bg-amber-500 border-amber-400 text-slate-950'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              }`}
            >
              {isPlaying ? <PauseIcon /> : <PlayIcon />}
            </button>
            <div className="flex items-center rounded-md bg-slate-950 overflow-hidden">
              <button
                type="button"
                onClick={() => setCurrentTurn((t) => t - 1)}
                title={`${t('Previous {label}', { label: turnLabel })} ([)`}
                aria-label={t('Previous {label}', { label: turnLabel })}
                className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <ChevronLeftIcon />
              </button>
              <span className="px-1 min-w-[5.2rem] text-center font-display text-2xl leading-8 text-white whitespace-nowrap" aria-live="polite">
                {turnFilterEnabled ? `${turnLabel} ${currentTurn}` : t('All')}
              </span>
              <button
                type="button"
                onClick={() => setCurrentTurn((t) => t + 1)}
                title={`${t('Next {label}', { label: turnLabel })} (])`}
                aria-label={t('Next {label}', { label: turnLabel })}
                className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <ChevronRightIcon />
              </button>
            </div>
          </div>

          <div ref={turnTrackRef} className="flex-grow min-w-0 overflow-x-auto">
            <div className="relative inline-flex items-end gap-1 px-1 pb-0.5 pt-5">
              <span className="absolute left-3 right-3 bottom-[1.4rem] h-1 bg-slate-700" aria-hidden="true" />
              {visibleTurns.map((turn) => {
                const info = turnTriggerSummary.get(turn) ?? { active: 0, triggers: 0 };
                const isSelected = turnFilterEnabled && turn === currentTurn;
                const ms = timeline.milestones.find((m) => turn >= m.startTurn && turn <= (m.endTurn ?? m.startTurn));
                const startsPhase = ms && (ms.startTurn === turn || turn === 1);
                return (
                  <span key={turn} className="relative">
                    {ms && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-[1.05rem] left-0 -right-1 h-[0.95rem] text-xs leading-[0.95rem] font-bold text-slate-50 whitespace-nowrap overflow-visible pl-1"
                        style={{ background: `color-mix(in srgb, ${ms.color} 38%, #241a12)`, zIndex: startsPhase ? 1 : 0 }}
                      >
                        {startsPhase && ms.title}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setCurrentTurn(turn)}
                      aria-pressed={isSelected}
                      title={`${t('{label} {n}: {active} active, {starting} starting', {
                        label: turnLabel,
                        n: turn,
                        active: info.active,
                        starting: info.triggers,
                      })}${ms ? ` · ${ms.title}` : ''}`}
                      className="hex-turn"
                    >
                      <span className={info.active ? '-mt-1.5' : ''}>{turn}</span>
                      {info.active > 0 && (
                        <span className="!absolute bottom-[0.42rem] flex gap-0.5">
                          {Array.from({ length: Math.min(3, info.active) }, (_, i) => (
                            <span key={i} className={`w-1.5 h-1.5 rotate-45 ${isSelected ? 'bg-[#7d2a1f]' : i < info.triggers ? 'bg-rose-500' : 'bg-slate-500'}`} />
                          ))}
                        </span>
                      )}
                    </button>
                  </span>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 text-sm">
            {coordinationAlerts.length > 0 && (
              <button
                type="button"
                onClick={() => onUiChange({ view: View.Timeline, timelineTab: 'alerts' })}
                className="px-2.5 py-1 text-xs font-semibold text-amber-200 bg-amber-950/50 border border-amber-800/60 rounded-full whitespace-nowrap"
                title={t('Open Timeline › Alerts')}
              >
                {coordinationAlerts.length === 1 ? t('1 alert') : t('{n} alerts', { n: coordinationAlerts.length })}
              </button>
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
};

export default MapEditor;
