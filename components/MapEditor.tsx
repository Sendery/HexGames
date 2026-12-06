import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import {
  MapData,
  Hex,
  Point,
  Annotation,
  AnnotationCategory,
  Region,
  EditorTool,
  EventStatus,
  TimelineConfig,
  DialogueSequence,
  ReferenceCharacter,
} from '../types';
import {
  doesAnnotationTriggerOnTurn,
  drawMap,
  findHexAt,
  formatTurnActivation,
  getAnnotationCategoryCounts,
  getAnnotationLabel,
  getCoordinationAlerts,
  getHexDistance,
  getLinearDialogueEvents,
  isAnnotationActiveOnTurn,
} from '../services/mapService';
import {
  ANNOTATION_CATEGORY_STYLES,
  DEFAULT_GRID_COLOR,
  DEFAULT_GRID_OPACITY,
  DEFAULT_HEX_ORIENTATION,
  DEFAULT_TIMELINE_CONFIG,
  EVENT_STATUS_META,
  REGION_COLOR_PALETTE,
} from '../constants';
import { EventFormModal } from './EventFormModal';
import { CoordinatorConsole } from './CoordinatorConsole';
import { CharacterManager } from './CharacterManager';
import { DialogueStudioModal } from './DialogueStudioModal';
import {
  ExportIcon,
  BackIcon,
  DeleteIcon,
  EditIcon,
  AddIcon,
  MinusIcon,
  CrosshairsIcon,
  EyeIcon,
  EyeOffIcon,
  ShapesIcon,
  HandIcon,
  PointerIcon,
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
  CalendarClockIcon,
  GitBranchIcon,
  MessageSquareIcon,
  UsersIcon,
} from './icons';

export interface EditorRemoteUIState {
  turnFilterEnabled: boolean;
  currentTurn: number;
  focusedHexId: string | null;
  focusedEventId: string | null;
  measureHexIds: [string | null, string | null];
  focusedDialogueEventId?: string | null;
  activeDialogueLineIndex?: number | null;
}

interface MapEditorProps {
  mapData: MapData;
  setMapData: React.Dispatch<React.SetStateAction<MapData | null>>;
  remoteUiState?: EditorRemoteUIState;
  onUiStateChange?: (patch: Partial<EditorRemoteUIState>) => void;
  onExport: () => void;
  onBackToSetup: () => void;
}

type RegionEditState = {
  mode: 'inactive' | 'selecting' | 'editing';
  regionId: string | null;
  name: string;
  color: string;
  hexIds: Set<string>;
};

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
          {regionEditState.regionId ? 'Edit Region' : 'New Region'}
        </h4>
        <span className="text-xs font-mono text-sky-400 tabular-nums">
          {regionEditState.hexIds.size} hexes
        </span>
      </div>

      <input
        type="text"
        placeholder="Region name..."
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
              aria-label={`Choose color ${swatch}`}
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
          aria-label="Custom region color"
          value={regionEditState.color}
          onChange={(e) => setRegionEditState((s) => ({ ...s, color: e.target.value }))}
          className="w-7 h-7 p-0 border border-slate-700 rounded bg-transparent cursor-pointer"
        />
      </div>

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
          ? 'Painting on Map (Click / Drag Hexes)'
          : 'Paint Hexes on Map'}
      </button>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="w-full py-2 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={!regionEditState.name.trim() || regionEditState.hexIds.size === 0}
          className="w-full py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg transition-colors"
        >
          Save Region
        </button>
      </div>
    </div>
  );
};

interface HistorySnapshot {
  annotations: Annotation[];
  regions: Region[];
  characters?: ReferenceCharacter[];
  timeline?: TimelineConfig;
}

const MapEditor: React.FC<MapEditorProps> = ({
  mapData,
  setMapData,
  remoteUiState,
  onUiStateChange,
  onExport,
  onBackToSetup,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(new Image());
  const hasInitializedViewRef = useRef<boolean>(false);

  const timeline = mapData.timeline ?? DEFAULT_TIMELINE_CONFIG;
  const turnLabel = timeline.turnLabel || 'Turn';
  const maxTurn = Math.max(1, timeline.maxTurn || 12);

  const [hoveredHex, setHoveredHex] = useState<Hex | null>(null);
  const [activeHex, setActiveHex] = useState<Hex | null>(null);
  const [editingAnnotation, setEditingAnnotation] = useState<Annotation | null>(null);
  const [focusedHexId, setFocusedHexId] = useState<string | null>(
    remoteUiState?.focusedHexId ?? null
  );
  const [focusedEventId, setFocusedEventId] = useState<string | null>(
    remoteUiState?.focusedEventId ?? null
  );
  const [isCoordinatorOpen, setIsCoordinatorOpen] = useState<boolean>(false);
  const [isDialogueStudioOpen, setIsDialogueStudioOpen] = useState<boolean>(
    Boolean(remoteUiState?.focusedDialogueEventId)
  );
  const [dialogueEventId, setDialogueEventId] = useState<string | null>(
    remoteUiState?.focusedDialogueEventId ?? null
  );
  const [dialogueInitialMode, setDialogueInitialMode] = useState<'player' | 'editor'>('player');
  const [activeDialogueLineIndex, setActiveDialogueLineIndex] = useState<number | null>(
    remoteUiState?.activeDialogueLineIndex ?? null
  );
  const [isCharacterModalOpen, setIsCharacterModalOpen] = useState<boolean>(false);
  const prevRemoteDialogueRef = useRef<string | null>(
    remoteUiState?.focusedDialogueEventId ?? null
  );

  const [viewState, setViewState] = useState({ scale: 1, offsetX: 0, offsetY: 0 });
  const [activeTool, setActiveTool] = useState<EditorTool>('inspect');
  const [hoverZoomLevel, setHoverZoomLevel] = useState<number>(1.5);

  // Layer & Visual Config (derived directly from mapData.config so MCP edits reflect immediately)
  const showGrid = mapData.config.showGrid ?? true;
  const showCoordinates = mapData.config.showCoordinates ?? false;
  const [showRegions, setShowRegions] = useState<boolean>(true);
  const showRegionFills = mapData.config.showRegionFills ?? true;
  const [showEventLinks, setShowEventLinks] = useState<boolean>(true);
  const [showDialoguePaths, setShowDialoguePaths] = useState<boolean>(true);
  const gridOpacity = mapData.config.gridOpacity ?? DEFAULT_GRID_OPACITY;
  const gridColor = mapData.config.gridColor ?? DEFAULT_GRID_COLOR;

  const setShowGrid = useCallback(
    (value: boolean) => {
      setMapData((prev) =>
        prev ? { ...prev, config: { ...prev.config, showGrid: value } } : null
      );
    },
    [setMapData]
  );
  const setShowCoordinates = useCallback(
    (value: boolean) => {
      setMapData((prev) =>
        prev ? { ...prev, config: { ...prev.config, showCoordinates: value } } : null
      );
    },
    [setMapData]
  );
  const setShowRegionFills = useCallback(
    (value: boolean) => {
      setMapData((prev) =>
        prev ? { ...prev, config: { ...prev.config, showRegionFills: value } } : null
      );
    },
    [setMapData]
  );
  const setGridOpacity = useCallback(
    (value: number) => {
      setMapData((prev) =>
        prev ? { ...prev, config: { ...prev.config, gridOpacity: value } } : null
      );
    },
    [setMapData]
  );

  // Turn Timeline & Playback
  const [turnFilterEnabled, setTurnFilterEnabled] = useState<boolean>(
    remoteUiState?.turnFilterEnabled ?? true
  );
  const [currentTurn, setCurrentTurn] = useState<number>(remoteUiState?.currentTurn ?? 1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const effectiveTurn = turnFilterEnabled ? currentTurn : null;

  // Category & status visibility
  const [visibleCategories, setVisibleCategories] = useState<Record<AnnotationCategory, boolean>>(
    () =>
      Object.fromEntries(
        Object.values(AnnotationCategory).map((cat) => [cat, true])
      ) as Record<AnnotationCategory, boolean>
  );
  const [visibleStatuses, setVisibleStatuses] = useState<Record<EventStatus, boolean>>({
    scheduled: true,
    active: true,
    resolved: true,
    cancelled: false,
  });

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sidebarTab, setSidebarTab] = useState<'events' | 'cast' | 'layers' | 'regions'>('events');

  // Measurement tool state
  const [measureHexIds, setMeasureHexIds] = useState<[string | null, string | null]>(
    remoteUiState?.measureHexIds ?? [null, null]
  );

  // Apply external UI updates received from MCP server via App
  useEffect(() => {
    if (!remoteUiState) return;
    setTurnFilterEnabled(remoteUiState.turnFilterEnabled);
    setCurrentTurn(remoteUiState.currentTurn);
    setFocusedHexId(remoteUiState.focusedHexId);
    setFocusedEventId(remoteUiState.focusedEventId);
    setMeasureHexIds((prev) =>
      prev[0] === remoteUiState.measureHexIds[0] &&
      prev[1] === remoteUiState.measureHexIds[1]
        ? prev
        : remoteUiState.measureHexIds
    );
    const nextRemoteDialogueId = remoteUiState.focusedDialogueEventId ?? null;
    if (nextRemoteDialogueId !== prevRemoteDialogueRef.current) {
      prevRemoteDialogueRef.current = nextRemoteDialogueId;
      if (nextRemoteDialogueId) {
        setDialogueEventId(nextRemoteDialogueId);
        setDialogueInitialMode('player');
        setActiveDialogueLineIndex(remoteUiState.activeDialogueLineIndex ?? 0);
        setIsDialogueStudioOpen(true);
      } else {
        setIsDialogueStudioOpen(false);
        setDialogueEventId(null);
      }
    } else if (
      remoteUiState.activeDialogueLineIndex !== undefined &&
      remoteUiState.activeDialogueLineIndex !== null
    ) {
      setActiveDialogueLineIndex(remoteUiState.activeDialogueLineIndex);
    }
  }, [remoteUiState]);

  // Propagate local UI focus/turn/measure/dialogue changes up to App -> server workspace
  useEffect(() => {
    onUiStateChange?.({
      turnFilterEnabled,
      currentTurn,
      focusedHexId,
      focusedEventId,
      measureHexIds,
      focusedDialogueEventId: isDialogueStudioOpen ? dialogueEventId : null,
      activeDialogueLineIndex: isDialogueStudioOpen ? activeDialogueLineIndex : null,
    });
  }, [
    turnFilterEnabled,
    currentTurn,
    focusedHexId,
    focusedEventId,
    measureHexIds,
    isDialogueStudioOpen,
    dialogueEventId,
    activeDialogueLineIndex,
    onUiStateChange,
  ]);

  // Region editor state
  const [regionEditState, setRegionEditState] = useState<RegionEditState>({
    mode: 'inactive',
    regionId: null,
    name: '',
    color: REGION_COLOR_PALETTE[0],
    hexIds: new Set(),
  });

  // Undo / Redo Stacks
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);

  // Pointer interaction refs
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastPanPosRef = useRef<{ x: number; y: number } | null>(null);
  const isPanningRef = useRef<boolean>(false);
  const didDragRef = useRef<boolean>(false);
  const isPaintingRegionRef = useRef<boolean>(false);
  const paintActionAddRef = useRef<boolean>(true);
  const spacePressedRef = useRef<boolean>(false);

  // Timeline playback timer
  useEffect(() => {
    if (!isPlaying) return;
    if (!turnFilterEnabled) setTurnFilterEnabled(true);
    const intervalId = window.setInterval(() => {
      setCurrentTurn((prev) => (prev >= maxTurn ? 1 : prev + 1));
    }, Math.max(400, timeline.playbackSpeedMs || 1400));
    return () => window.clearInterval(intervalId);
  }, [isPlaying, maxTurn, timeline.playbackSpeedMs, turnFilterEnabled]);

  const pushHistorySnapshot = useCallback((current: MapData) => {
    setUndoStack((prev) => [
      ...prev.slice(-29),
      {
        annotations: current.annotations,
        regions: current.regions,
        characters: current.characters,
        timeline: current.timeline,
      },
    ]);
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [
      ...prev,
      {
        annotations: mapData.annotations,
        regions: mapData.regions,
        characters: mapData.characters,
        timeline: mapData.timeline,
      },
    ]);
    setMapData((prev) =>
      prev
        ? {
            ...prev,
            annotations: previous.annotations,
            regions: previous.regions,
            characters: previous.characters ?? prev.characters,
            timeline: previous.timeline ?? prev.timeline,
          }
        : null
    );
  }, [undoStack, mapData.annotations, mapData.regions, mapData.characters, mapData.timeline, setMapData]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [
      ...prev,
      {
        annotations: mapData.annotations,
        regions: mapData.regions,
        characters: mapData.characters,
        timeline: mapData.timeline,
      },
    ]);
    setMapData((prev) =>
      prev
        ? {
            ...prev,
            annotations: next.annotations,
            regions: next.regions,
            characters: next.characters ?? prev.characters,
            timeline: next.timeline ?? prev.timeline,
          }
        : null
    );
  }, [redoStack, mapData.annotations, mapData.regions, mapData.characters, mapData.timeline, setMapData]);

  const linearDialogueEvents = useMemo(
    () => getLinearDialogueEvents(mapData),
    [mapData]
  );

  const annotationCounts = useMemo(
    () => getAnnotationCategoryCounts(mapData.annotations, effectiveTurn),
    [mapData.annotations, effectiveTurn]
  );

  const coordinationAlerts = useMemo(() => getCoordinationAlerts(mapData), [mapData]);

  const filteredAnnotations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mapData.annotations.filter((ann) => {
      if (!visibleCategories[ann.category]) return false;
      const st = ann.status ?? 'scheduled';
      if (!visibleStatuses[st]) return false;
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

  const hexMap = useMemo(() => new Map(mapData.hexes.map((h) => [h.id, h])), [mapData.hexes]);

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

  const measuredDistance = useMemo(() => {
    const [startId, endId] = measureHexIds;
    if (!startId) return null;
    const startHex = hexMap.get(startId);
    const endHex = endId ? hexMap.get(endId) : hoveredHex;
    if (!startHex || !endHex) return null;
    return getHexDistance(
      startHex,
      endHex,
      mapData.config.orientation ?? DEFAULT_HEX_ORIENTATION
    );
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
      turnFilterEnabled
        ? timeline.milestones.find(
            (m) => currentTurn >= m.startTurn && currentTurn <= (m.endTurn ?? m.startTurn)
          )
        : undefined,
    [timeline.milestones, currentTurn, turnFilterEnabled]
  );

  const resetView = useCallback(() => {
    const wrapper = wrapperRef.current;
    const image = imageRef.current;
    if (!wrapper || !image.complete || image.naturalWidth === 0 || wrapper.clientWidth === 0) {
      return;
    }

    const { imageWidth, imageHeight } = mapData.config;
    const { clientWidth: canvasWidth, clientHeight: canvasHeight } = wrapper;

    const scaleX = canvasWidth / imageWidth;
    const scaleY = canvasHeight / imageHeight;
    const scale = Math.min(scaleX, scaleY) * 0.94;

    const offsetX = (canvasWidth - imageWidth * scale) / 2;
    const offsetY = (canvasHeight - imageHeight * scale) / 2;

    setViewState({ scale, offsetX, offsetY });
  }, [mapData.config]);

  const centerOnPoint = useCallback(
    (point: Point, minScale?: number) => {
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      const targetScale = minScale ? Math.max(viewState.scale, minScale) : viewState.scale;
      const offsetX = wrapper.clientWidth / 2 - point.x * targetScale;
      const offsetY = wrapper.clientHeight / 2 - point.y * targetScale;
      setViewState({ scale: targetScale, offsetX, offsetY });
    },
    [viewState.scale]
  );

  const jumpToHex = useCallback(
    (hexId: string, eventId?: string) => {
      const hex = hexMap.get(hexId);
      if (!hex) return;
      setFocusedHexId(hexId);
      setFocusedEventId(eventId ?? null);
      centerOnPoint(hex.center, 1.15);
    },
    [hexMap, centerOnPoint]
  );

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    const ctx = canvas?.getContext('2d');
    const image = imageRef.current;
    if (!ctx || !canvas || !wrapper || !image.complete || image.naturalWidth === 0) return;

    const dpr = window.devicePixelRatio || 1;
    const cssWidth = wrapper.clientWidth;
    const cssHeight = wrapper.clientHeight;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    ctx.save();
    ctx.translate(viewState.offsetX, viewState.offsetY);
    ctx.scale(viewState.scale, viewState.scale);

    drawMap(ctx, mapData, image, hoveredHex, hoverZoomLevel, {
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
        activeTool === 'measure' || (measureHexIds[0] && measureHexIds[1])
          ? measureHexIds
          : undefined,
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
    const image = imageRef.current;
    image.crossOrigin = 'anonymous';
    image.src = mapData.image;

    const handleLoad = () => {
      if (wrapperRef.current && wrapperRef.current.clientWidth > 0 && !hasInitializedViewRef.current) {
        hasInitializedViewRef.current = true;
        resetView();
      }
      redrawCanvas();
    };

    image.addEventListener('load', handleLoad);
    if (image.complete && image.naturalWidth > 0) {
      handleLoad();
    }
    return () => image.removeEventListener('load', handleLoad);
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
    const resizeObserver = new ResizeObserver(() => {
      window.requestAnimationFrame(updateCanvasSize);
    });
    resizeObserver.observe(wrapper);
    return () => resizeObserver.disconnect();
  }, [resetView, redrawCanvas]);

  useEffect(() => {
    redrawCanvas();
  }, [redrawCanvas]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (e.code === 'Space' && !isTyping) {
        spacePressedRef.current = true;
      }
      if (isTyping || activeHex || isCoordinatorOpen || isDialogueStudioOpen || isCharacterModalOpen) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if (e.key === '1') setActiveTool('inspect');
      else if (e.key === '2') setActiveTool('pan');
      else if (e.key === '3') setActiveTool('measure');
      else if (e.key === '0') resetView();
      else if (e.key === '=' || e.key === '+') zoomBy(1.2);
      else if (e.key === '-') zoomBy(0.8);
      else if (e.key === '[') {
        setTurnFilterEnabled(true);
        setCurrentTurn((t) => Math.max(1, t - 1));
      } else if (e.key === ']') {
        setTurnFilterEnabled(true);
        setCurrentTurn((t) => Math.min(maxTurn, t + 1));
      } else if (e.key === 'Escape') {
        setMeasureHexIds([null, null]);
        setFocusedHexId(null);
        setFocusedEventId(null);
        if (regionEditState.mode === 'selecting') {
          setRegionEditState((s) => ({ ...s, mode: 'editing' }));
        }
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
    activeHex,
    isCoordinatorOpen,
    isDialogueStudioOpen,
    isCharacterModalOpen,
    handleUndo,
    handleRedo,
    resetView,
    maxTurn,
    regionEditState.mode,
  ]);

  const getTransformedPoint = (clientX: number, clientY: number): Point => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - viewState.offsetX) / viewState.scale,
      y: (clientY - rect.top - viewState.offsetY) / viewState.scale,
    };
  };

  const zoomBy = (factor: number, anchorX?: number, anchorY?: number) => {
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
  };

  const handleMouseDown = (event: React.MouseEvent<HTMLCanvasElement>) => {
    pointerDownPosRef.current = { x: event.clientX, y: event.clientY };
    lastPanPosRef.current = { x: event.clientX, y: event.clientY };
    didDragRef.current = false;

    const shouldPan =
      event.button === 1 ||
      event.shiftKey ||
      spacePressedRef.current ||
      activeTool === 'pan';

    if (shouldPan) {
      isPanningRef.current = true;
      return;
    }

    if (regionEditState.mode === 'selecting' && event.button === 0) {
      const point = getTransformedPoint(event.clientX, event.clientY);
      const hex = findHexAt(point, mapData.hexes, mapData.config.hexSize);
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
        if (
          !isPanningRef.current &&
          !isPaintingRegionRef.current &&
          (activeTool === 'inspect' || activeTool === 'measure')
        ) {
          isPanningRef.current = true;
        }
      }
    }

    if (isPanningRef.current && lastPanPosRef.current) {
      const dx = event.clientX - lastPanPosRef.current.x;
      const dy = event.clientY - lastPanPosRef.current.y;
      lastPanPosRef.current = { x: event.clientX, y: event.clientY };
      setViewState((prev) => ({
        ...prev,
        offsetX: prev.offsetX + dx,
        offsetY: prev.offsetY + dy,
      }));
      return;
    }

    const point = getTransformedPoint(event.clientX, event.clientY);
    const hex = findHexAt(point, mapData.hexes, mapData.config.hexSize);
    setHoveredHex(hex || null);

    if (isPaintingRegionRef.current && regionEditState.mode === 'selecting' && hex) {
      setRegionEditState((prev) => {
        const has = prev.hexIds.has(hex.id);
        if (paintActionAddRef.current && has) return prev;
        if (!paintActionAddRef.current && !has) return prev;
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

    if (wasDrag || wasPainting || event.button !== 0) return;

    const point = getTransformedPoint(event.clientX, event.clientY);
    const hex = findHexAt(point, mapData.hexes, mapData.config.hexSize);
    if (!hex) return;

    if (regionEditState.mode === 'selecting') return;

    if (activeTool === 'measure') {
      setMeasureHexIds(([start, end]) => {
        if (!start || (start && end)) return [hex.id, null];
        if (start === hex.id) return [null, null];
        return [start, hex.id];
      });
      return;
    }

    if (activeTool === 'inspect') {
      setFocusedHexId(hex.id);
      setEditingAnnotation(null);
      setActiveHex(hex);
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mouseX = event.clientX - rect.left;
    const mouseY = event.clientY - rect.top;
    const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomBy(factor, mouseX, mouseY);
  };

  const handleSaveAnnotation = useCallback(
    (annotation: Annotation) => {
      pushHistorySnapshot(mapData);
      setMapData((prev) => {
        if (!prev) return null;
        const otherAnnotations = prev.annotations.filter((a) => a.id !== annotation.id);
        return { ...prev, annotations: [...otherAnnotations, annotation] };
      });
    },
    [mapData, pushHistorySnapshot, setMapData]
  );

  const handleBatchUpdateAnnotations = useCallback(
    (updater: (prev: Annotation[]) => Annotation[]) => {
      pushHistorySnapshot(mapData);
      setMapData((prev) => (prev ? { ...prev, annotations: updater(prev.annotations) } : null));
    },
    [mapData, pushHistorySnapshot, setMapData]
  );

  const handleDeleteAnnotation = useCallback(
    (annotationId: string) => {
      pushHistorySnapshot(mapData);
      setMapData((prev) => {
        if (!prev) return null;
        // Also prune dangling references from linkedEventIds
        const cleaned = prev.annotations
          .filter((a) => a.id !== annotationId)
          .map((a) =>
            a.linkedEventIds?.includes(annotationId)
              ? { ...a, linkedEventIds: a.linkedEventIds.filter((id) => id !== annotationId) }
              : a
          );
        return { ...prev, annotations: cleaned };
      });
    },
    [mapData, pushHistorySnapshot, setMapData]
  );

  const handleUpdateTimeline = useCallback(
    (nextTimeline: TimelineConfig) => {
      pushHistorySnapshot(mapData);
      setMapData((prev) => (prev ? { ...prev, timeline: nextTimeline } : null));
    },
    [mapData, pushHistorySnapshot, setMapData]
  );

  const handleSaveCharacter = useCallback(
    (character: ReferenceCharacter) => {
      pushHistorySnapshot(mapData);
      setMapData((prev) => {
        if (!prev) return null;
        const current = prev.characters || [];
        const exists = current.some((c) => c.id === character.id);
        const nextChars = exists
          ? current.map((c) => (c.id === character.id ? character : c))
          : [...current, character];
        return { ...prev, characters: nextChars };
      });
    },
    [mapData, pushHistorySnapshot, setMapData]
  );

  const handleDeleteCharacter = useCallback(
    (characterId: string) => {
      pushHistorySnapshot(mapData);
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
                      line.characterId === characterId
                        ? { ...line, characterId: undefined }
                        : line
                    ),
                  },
                }
              : ann
          ),
        };
      });
    },
    [mapData, pushHistorySnapshot, setMapData]
  );

  const handleSaveDialogue = useCallback(
    (eventId: string, dialogue: DialogueSequence | undefined) => {
      pushHistorySnapshot(mapData);
      setMapData((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          annotations: prev.annotations.map((ann) =>
            ann.id === eventId ? { ...ann, dialogue } : ann
          ),
        };
      });
    },
    [mapData, pushHistorySnapshot, setMapData]
  );

  const handleReorderLinearDialogues = useCallback(
    (orderedEventIds: string[]) => {
      pushHistorySnapshot(mapData);
      setMapData((prev) => {
        if (!prev) return null;
        const orderIndex = new Map(orderedEventIds.map((id, idx) => [id, idx + 1]));
        return {
          ...prev,
          annotations: prev.annotations.map((ann) => {
            const nextOrder = orderIndex.get(ann.id);
            if (!nextOrder || !ann.dialogue) return ann;
            return {
              ...ann,
              dialogue: {
                ...ann.dialogue,
                linearOrder: nextOrder,
              },
            };
          }),
        };
      });
    },
    [mapData, pushHistorySnapshot, setMapData]
  );

  const openDialogueForEvent = useCallback(
    (eventId: string | null, mode: 'player' | 'editor' = 'player') => {
      setActiveHex(null);
      setIsCoordinatorOpen(false);
      setDialogueEventId(eventId);
      setDialogueInitialMode(mode);
      setActiveDialogueLineIndex(0);
      setIsDialogueStudioOpen(true);
    },
    []
  );

  const handleSaveRegion = () => {
    pushHistorySnapshot(mapData);
    setMapData((prev) => {
      if (!prev) return null;
      const { regionId, name, color, hexIds } = regionEditState;
      const newRegion: Region = {
        id: regionId || `reg-${Date.now()}`,
        name: name.trim(),
        color,
        hexIds: Array.from(hexIds),
      };
      const otherRegions = prev.regions.filter((r) => r.id !== newRegion.id);
      return { ...prev, regions: [...otherRegions, newRegion] };
    });
    setRegionEditState({
      mode: 'inactive',
      regionId: null,
      name: '',
      color: REGION_COLOR_PALETTE[0],
      hexIds: new Set(),
    });
  };

  const handleEditRegion = (region: Region) => {
    setSidebarTab('regions');
    setRegionEditState({
      mode: 'selecting',
      regionId: region.id,
      name: region.name,
      color: region.color,
      hexIds: new Set(region.hexIds),
    });
  };

  const handleDeleteRegion = (regionId: string) => {
    pushHistorySnapshot(mapData);
    setMapData((prev) =>
      prev ? { ...prev, regions: prev.regions.filter((r) => r.id !== regionId) } : null
    );
  };

  const focusRegion = (region: Region) => {
    const regionHexes = region.hexIds.map((id) => hexMap.get(id)).filter(Boolean) as Hex[];
    if (regionHexes.length === 0) return;
    const cx = regionHexes.reduce((s, h) => s + h.center.x, 0) / regionHexes.length;
    const cy = regionHexes.reduce((s, h) => s + h.center.y, 0) / regionHexes.length;
    centerOnPoint({ x: cx, y: cy });
  };

  const activeHexRegions = useMemo(() => {
    if (!activeHex) return [];
    return mapData.regions
      .filter((r) => r.hexIds.includes(activeHex.id))
      .map((r) => r.name);
  }, [activeHex, mapData.regions]);

  const canvasCursor =
    regionEditState.mode === 'selecting'
      ? 'crosshair'
      : activeTool === 'pan'
      ? 'grab'
      : activeTool === 'measure'
      ? 'crosshair'
      : 'pointer';

  const visibleTurns = useMemo(() => {
    return Array.from({ length: maxTurn }, (_, i) => i + 1);
  }, [maxTurn]);

  return (
    <div className="w-full max-w-[1440px] mx-auto px-4 pb-4 h-[calc(100vh-5.25rem)] flex flex-col gap-3">
      {activeHex && (
        <EventFormModal
          hex={activeHex}
          annotations={mapData.annotations.filter((a) => a.hexId === activeHex.id)}
          allAnnotations={mapData.annotations}
          regionNames={activeHexRegions}
          turnLabel={turnLabel}
          initialEditAnnotation={editingAnnotation}
          onSave={handleSaveAnnotation}
          onDelete={handleDeleteAnnotation}
          onOpenDialogue={(ann) => openDialogueForEvent(ann.id, 'editor')}
          onClose={() => {
            setActiveHex(null);
            setEditingAnnotation(null);
          }}
        />
      )}

      {isCoordinatorOpen && (
        <CoordinatorConsole
          mapData={mapData}
          currentTurn={currentTurn}
          turnFilterEnabled={turnFilterEnabled}
          onSelectTurn={(t) => {
            setTurnFilterEnabled(true);
            setCurrentTurn(t);
          }}
          onJumpToHex={jumpToHex}
          onSaveAnnotation={handleSaveAnnotation}
          onBatchUpdateAnnotations={handleBatchUpdateAnnotations}
          onDeleteAnnotation={handleDeleteAnnotation}
          onUpdateTimeline={handleUpdateTimeline}
          onEditEvent={(ann) => {
            const hex = hexMap.get(ann.hexId);
            if (!hex) return;
            setIsCoordinatorOpen(false);
            setFocusedHexId(hex.id);
            setFocusedEventId(ann.id);
            setEditingAnnotation(ann);
            setActiveHex(hex);
          }}
          onOpenDialogue={(ann) => openDialogueForEvent(ann.id, 'editor')}
          onEditRegion={handleEditRegion}
          onDeleteRegion={handleDeleteRegion}
          onClose={() => setIsCoordinatorOpen(false)}
        />
      )}

      {isDialogueStudioOpen && (
        <DialogueStudioModal
          mapData={mapData}
          initialEventId={dialogueEventId}
          initialMode={dialogueInitialMode}
          initialLineIndex={activeDialogueLineIndex}
          onSaveDialogue={handleSaveDialogue}
          onReorderLinearDialogues={handleReorderLinearDialogues}
          onJumpToHex={jumpToHex}
          onOpenCharacters={() => setIsCharacterModalOpen(true)}
          onActiveStateChange={(evId, lineIdx) => {
            setDialogueEventId(evId);
            setActiveDialogueLineIndex(lineIdx);
          }}
          onClose={() => {
            setIsDialogueStudioOpen(false);
            setDialogueEventId(null);
            setActiveDialogueLineIndex(null);
          }}
        />
      )}

      {isCharacterModalOpen && (
        <CharacterManager
          variant="modal"
          characters={mapData.characters || []}
          onSaveCharacter={handleSaveCharacter}
          onDeleteCharacter={handleDeleteCharacter}
          onClose={() => setIsCharacterModalOpen(false)}
        />
      )}

      {/* Main Editor Row */}
      <div className="flex-grow min-h-0 flex flex-col lg:flex-row gap-4">
        {/* Left Inspector Sidebar */}
        <aside className="flex-none w-full lg:w-80 bg-slate-900/85 border border-slate-800 rounded-xl flex flex-col overflow-hidden">
          <div className="p-4 border-b border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-white truncate">
                  {mapData.name || 'Untitled Realm'}
                </h2>
                <p className="text-xs text-slate-400 font-mono tabular-nums">
                  {mapData.hexes.length} tiles · {mapData.annotations.length} events ·{' '}
                  {mapData.regions.length} regions
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={undoStack.length === 0}
                  title="Undo (Ctrl+Z)"
                  aria-label="Undo"
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 rounded-md transition-colors"
                >
                  <UndoIcon />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={redoStack.length === 0}
                  title="Redo (Ctrl+Shift+Z)"
                  aria-label="Redo"
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 rounded-md transition-colors"
                >
                  <RedoIcon />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onBackToSetup}
                className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <BackIcon /> Setup
              </button>
              <button
                type="button"
                onClick={onExport}
                className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap"
              >
                <ExportIcon /> Export Map
              </button>
            </div>
          </div>

          <div className="p-2 border-b border-slate-800">
            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-950/80 rounded-lg">
              {(
                [
                  { id: 'events', label: 'Events' },
                  { id: 'cast', label: 'Cast' },
                  { id: 'layers', label: 'Layers' },
                  { id: 'regions', label: 'Regions' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSidebarTab(tab.id)}
                  className={`py-1.5 px-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    sidebarTab === tab.id
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-grow overflow-y-auto p-4 space-y-5">
            {sidebarTab === 'events' && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setIsCoordinatorOpen(true)}
                  className="w-full py-2 px-3 text-xs font-semibold text-sky-200 bg-sky-950/70 hover:bg-sky-900/70 border border-sky-800/80 rounded-lg transition-colors flex items-center justify-between gap-2"
                >
                  <span className="flex items-center gap-2">
                    <CalendarClockIcon /> Open Timeline &amp; Coordinator
                  </span>
                  {coordinationAlerts.length > 0 && (
                    <span className="font-mono text-amber-300 tabular-nums">
                      {coordinationAlerts.length}
                    </span>
                  )}
                </button>

                <div className="relative">
                  <SearchIcon className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search events, notes, or q,r..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-slate-950/70 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {filteredAnnotations.length > 0 ? (
                  <div className="space-y-1.5">
                    {filteredAnnotations.map((ann) => {
                      const isTrigger = doesAnnotationTriggerOnTurn(ann, effectiveTurn);
                      const status = ann.status ?? 'scheduled';
                      return (
                        <button
                          key={ann.id}
                          type="button"
                          onClick={() => jumpToHex(ann.hexId, ann.id)}
                          className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                            focusedEventId === ann.id || focusedHexId === ann.hexId
                              ? 'bg-slate-800 border-sky-500/70'
                              : 'bg-slate-950/50 border-slate-800/80 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5 truncate">
                              <span>{ANNOTATION_CATEGORY_STYLES[ann.category].icon}</span>
                              <span className="truncate">{getAnnotationLabel(ann)}</span>
                            </span>
                            <span className="text-xs font-mono text-sky-400 tabular-nums shrink-0">
                              ({ann.hexId})
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-1 text-[11px]">
                            <span className="font-mono text-slate-400 truncate">
                              {formatTurnActivation(ann.turnActivation, turnLabel)}
                              {ann.dialogue?.linearOrder ? ` · Story #${ann.dialogue.linearOrder}` : ''}
                              {isTrigger ? ' · Triggers' : ''}
                            </span>
                            <span className={EVENT_STATUS_META[status].textColor}>
                              {EVENT_STATUS_META[status].label}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-8 space-y-1">
                    <p className="text-sm text-slate-300 font-medium">No active events</p>
                    <p className="text-xs text-slate-500">
                      Click any hexagon on the map or open the Coordinator to schedule events.
                    </p>
                  </div>
                )}
              </div>
            )}

            {sidebarTab === 'cast' && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() =>
                    openDialogueForEvent(
                      linearDialogueEvents[0]?.id ?? mapData.annotations[0]?.id ?? null,
                      linearDialogueEvents.length > 0 ? 'player' : 'editor'
                    )
                  }
                  disabled={mapData.annotations.length === 0}
                  className="w-full py-2 px-3 text-xs font-semibold text-violet-200 bg-violet-950/70 hover:bg-violet-900/70 disabled:opacity-40 border border-violet-800/80 rounded-lg transition-colors flex items-center justify-between gap-2"
                >
                  <span className="flex items-center gap-2">
                    <MessageSquareIcon /> Open Dialogue Studio &amp; Story Player
                  </span>
                  <span className="font-mono text-violet-300 tabular-nums">
                    {linearDialogueEvents.length}
                  </span>
                </button>

                <CharacterManager
                  variant="panel"
                  characters={mapData.characters || []}
                  onSaveCharacter={handleSaveCharacter}
                  onDeleteCharacter={handleDeleteCharacter}
                />
              </div>
            )}

            {sidebarTab === 'layers' && (
              <>
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-400">Display &amp; Grid</h3>
                  <div className="space-y-1">
                    <label className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-slate-800/60 cursor-pointer text-xs text-slate-200">
                      <span className="flex items-center gap-2">
                        <GridIcon className="w-4 h-4 text-slate-400" /> Show Hex Grid
                      </span>
                      <input
                        type="checkbox"
                        checked={showGrid}
                        onChange={(e) => setShowGrid(e.target.checked)}
                        className="accent-sky-500 w-4 h-4"
                      />
                    </label>
                    <label className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-slate-800/60 cursor-pointer text-xs text-slate-200">
                      <span className="flex items-center gap-2">
                        <HashIcon className="w-4 h-4 text-slate-400" /> Show Coordinates
                      </span>
                      <input
                        type="checkbox"
                        checked={showCoordinates}
                        onChange={(e) => setShowCoordinates(e.target.checked)}
                        className="accent-sky-500 w-4 h-4"
                      />
                    </label>
                    <label className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-slate-800/60 cursor-pointer text-xs text-slate-200">
                      <span className="flex items-center gap-2">
                        <GitBranchIcon className="w-4 h-4 text-slate-400" /> Show Event Links
                      </span>
                      <input
                        type="checkbox"
                        checked={showEventLinks}
                        onChange={(e) => setShowEventLinks(e.target.checked)}
                        className="accent-sky-500 w-4 h-4"
                      />
                    </label>
                    <label className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-slate-800/60 cursor-pointer text-xs text-slate-200">
                      <span className="flex items-center gap-2">
                        <MessageSquareIcon className="w-4 h-4 text-violet-400" /> Show Linear Story Path
                      </span>
                      <input
                        type="checkbox"
                        checked={showDialoguePaths}
                        onChange={(e) => setShowDialoguePaths(e.target.checked)}
                        className="accent-violet-500 w-4 h-4"
                      />
                    </label>
                    <label className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-slate-800/60 cursor-pointer text-xs text-slate-200">
                      <span className="flex items-center gap-2">
                        <ShapesIcon className="w-4 h-4 text-slate-400" /> Show Regions
                      </span>
                      <input
                        type="checkbox"
                        checked={showRegions}
                        onChange={(e) => setShowRegions(e.target.checked)}
                        className="accent-sky-500 w-4 h-4"
                      />
                    </label>
                    {showRegions && (
                      <label className="flex items-center justify-between py-1 px-2 pl-8 rounded-lg hover:bg-slate-800/60 cursor-pointer text-xs text-slate-300">
                        <span>Tint Region Interiors</span>
                        <input
                          type="checkbox"
                          checked={showRegionFills}
                          onChange={(e) => setShowRegionFills(e.target.checked)}
                          className="accent-sky-500 w-3.5 h-3.5"
                        />
                      </label>
                    )}
                  </div>

                  <div className="pt-2 space-y-3">
                    <div>
                      <div className="flex justify-between text-xs font-medium text-slate-300 mb-1">
                        <span>Grid Opacity</span>
                        <span className="font-mono text-sky-400 tabular-nums">
                          {Math.round(gridOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0.05"
                        max="0.9"
                        step="0.05"
                        value={gridOpacity}
                        onChange={(e) => setGridOpacity(parseFloat(e.target.value))}
                        className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-xs font-medium text-slate-300 mb-1">
                        <label htmlFor="hover-zoom">Hover Magnifier</label>
                        <span className="font-mono text-sky-400 tabular-nums">
                          {hoverZoomLevel <= 1.02 ? 'Off' : `${hoverZoomLevel.toFixed(1)}x`}
                        </span>
                      </div>
                      <input
                        id="hover-zoom"
                        type="range"
                        min="1.0"
                        max="4.0"
                        step="0.1"
                        value={hoverZoomLevel}
                        onChange={(e) => setHoverZoomLevel(parseFloat(e.target.value))}
                        className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Status Visibility */}
                <div className="pt-4 border-t border-slate-800 space-y-2">
                  <h3 className="text-xs font-semibold text-slate-400">Event Status Visibility</h3>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(Object.keys(EVENT_STATUS_META) as EventStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          setVisibleStatuses((prev) => ({ ...prev, [st]: !prev[st] }))
                        }
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md border text-left transition-colors ${
                          visibleStatuses[st]
                            ? 'bg-slate-950/70 border-slate-700 text-slate-100'
                            : 'bg-slate-950/20 border-slate-800/50 text-slate-500 line-through'
                        }`}
                      >
                        {EVENT_STATUS_META[st].label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Category Filters */}
                <div className="pt-4 border-t border-slate-800 space-y-2">
                  <h3 className="text-xs font-semibold text-slate-400">Categories</h3>
                  <div className="space-y-1">
                    {Object.values(AnnotationCategory).map((category) => (
                      <div
                        key={category}
                        className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-slate-800/50 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              setVisibleCategories((prev) => ({
                                ...prev,
                                [category]: !prev[category],
                              }))
                            }
                            className="p-1 text-slate-400 hover:text-white rounded"
                            aria-label={`Toggle ${category} visibility`}
                          >
                            {visibleCategories[category] ? <EyeIcon /> : <EyeOffIcon />}
                          </button>
                          <span
                            className={`w-5 h-5 rounded flex items-center justify-center text-xs shrink-0 ${ANNOTATION_CATEGORY_STYLES[category].color}`}
                          >
                            {ANNOTATION_CATEGORY_STYLES[category].icon}
                          </span>
                          <span
                            className={`truncate ${
                              visibleCategories[category]
                                ? 'text-slate-200'
                                : 'text-slate-500 line-through'
                            }`}
                          >
                            {category}
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-sky-400 tabular-nums pl-2">
                          {annotationCounts[category] || 0}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {sidebarTab === 'regions' && (
              <div className="space-y-3">
                {regionEditState.mode !== 'inactive' ? (
                  <RegionEditor
                    regionEditState={regionEditState}
                    setRegionEditState={setRegionEditState}
                    onSave={handleSaveRegion}
                    onCancel={() =>
                      setRegionEditState({
                        mode: 'inactive',
                        regionId: null,
                        name: '',
                        color: REGION_COLOR_PALETTE[0],
                        hexIds: new Set(),
                      })
                    }
                  />
                ) : (
                  <>
                    {mapData.regions.length > 0 ? (
                      <div className="space-y-1.5">
                        {mapData.regions.map((region) => (
                          <div
                            key={region.id}
                            className="flex items-center justify-between p-2.5 bg-slate-950/60 border border-slate-800 rounded-lg gap-2"
                          >
                            <button
                              type="button"
                              onClick={() => focusRegion(region)}
                              className="flex items-center gap-2.5 min-w-0 text-left flex-grow"
                            >
                              <span
                                className="w-3.5 h-3.5 rounded-sm shrink-0 border border-white/20"
                                style={{ backgroundColor: region.color }}
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-200 truncate">
                                  {region.name}
                                </p>
                                <p className="text-xs text-slate-500 font-mono tabular-nums">
                                  {region.hexIds.length} hexes
                                </p>
                              </div>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleEditRegion(region)}
                                aria-label={`Edit ${region.name}`}
                                className="p-1.5 text-slate-400 hover:text-sky-400 rounded-md hover:bg-slate-800 transition-colors"
                              >
                                <EditIcon />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRegion(region.id)}
                                aria-label={`Delete ${region.name}`}
                                className="p-1.5 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800 transition-colors"
                              >
                                <DeleteIcon />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 text-center py-6">
                        No regions defined yet. Group hexes into territories, biomes, or factions.
                      </p>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setRegionEditState({
                          mode: 'selecting',
                          regionId: null,
                          name: '',
                          color:
                            REGION_COLOR_PALETTE[
                              mapData.regions.length % REGION_COLOR_PALETTE.length
                            ],
                          hexIds: new Set(),
                        })
                      }
                      className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-lg transition-colors flex items-center justify-center gap-2"
                    >
                      <AddIcon /> Create New Region
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Main Interactive Canvas Viewport */}
        <section
          ref={wrapperRef}
          className="flex-grow bg-slate-950/80 rounded-xl border border-slate-800 relative overflow-hidden min-h-[360px]"
        >
          <canvas
            ref={canvasRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={() => {
              setHoveredHex(null);
              endPointerInteraction();
            }}
            onWheel={handleWheel}
            style={{ cursor: canvasCursor }}
            className="block w-full h-full select-none"
          />

          {/* Floating Tool Selector (Top Left) */}
          <div className="absolute top-3 left-3 flex items-center gap-1 p-1 bg-slate-900/90 backdrop-blur-sm border border-slate-800 rounded-lg shadow-lg">
            {[
              { id: 'inspect' as EditorTool, label: 'Inspect', icon: <PointerIcon />, keyHint: '1' },
              { id: 'pan' as EditorTool, label: 'Pan', icon: <HandIcon />, keyHint: '2' },
              { id: 'measure' as EditorTool, label: 'Measure', icon: <RulerIcon />, keyHint: '3' },
            ].map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  setActiveTool(tool.id);
                  if (tool.id !== 'measure') setMeasureHexIds([null, null]);
                }}
                title={`${tool.label} (${tool.keyHint})`}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activeTool === tool.id && regionEditState.mode !== 'selecting'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {tool.icon}
                <span>{tool.label}</span>
              </button>
            ))}
          </div>

          {/* Measure Distance Banner */}
          {activeTool === 'measure' && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 bg-slate-900/90 backdrop-blur-sm border border-slate-700 rounded-lg text-xs text-slate-200 shadow-lg flex items-center gap-3 whitespace-nowrap">
              {!measureHexIds[0] ? (
                <span>Click a starting hexagon to measure distance</span>
              ) : measuredDistance !== null ? (
                <>
                  <span className="font-mono font-semibold text-sky-400 tabular-nums">
                    {measuredDistance} {measuredDistance === 1 ? 'hex' : 'hexes'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMeasureHexIds([null, null])}
                    className="text-slate-400 hover:text-white"
                  >
                    Clear
                  </button>
                </>
              ) : (
                <span>Hover or click destination hexagon</span>
              )}
            </div>
          )}

          {/* Zoom Controls (Top Right) */}
          <div className="absolute top-3 right-3 flex flex-col gap-1 p-1 bg-slate-900/90 backdrop-blur-sm border border-slate-800 rounded-lg shadow-lg">
            <button
              type="button"
              onClick={() => zoomBy(1.25)}
              title="Zoom In (+)"
              aria-label="Zoom In"
              className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
            >
              <AddIcon />
            </button>
            <button
              type="button"
              onClick={() => zoomBy(0.8)}
              title="Zoom Out (-)"
              aria-label="Zoom Out"
              className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
            >
              <MinusIcon />
            </button>
            <button
              type="button"
              onClick={resetView}
              title="Fit Map to Screen (0)"
              aria-label="Reset View"
              className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
            >
              <CrosshairsIcon />
            </button>
          </div>

          {/* Bottom-Left Status Readout */}
          <div className="absolute bottom-3 left-3 px-3 py-1.5 bg-slate-900/85 backdrop-blur-sm border border-slate-800 rounded-lg text-xs text-slate-300 font-mono tabular-nums flex items-center gap-2 pointer-events-none">
            <span>{hoveredHex ? `Hex (${hoveredHex.q}, ${hoveredHex.r})` : 'No hex hovered'}</span>
            <span className="text-slate-600">·</span>
            <span>{Math.round(viewState.scale * 100)}%</span>
          </div>

          {/* Bottom-Right Hovered Hex Event Preview */}
          {hoveredHex && hoveredHexEvents.length > 0 && (
            <div className="absolute bottom-3 right-3 max-w-xs p-3 bg-slate-900/92 backdrop-blur-sm border border-slate-800 rounded-lg shadow-xl pointer-events-none space-y-1.5">
              <div className="flex items-center justify-between gap-3 text-[11px] font-mono text-slate-400">
                <span>Tile ({hoveredHex.q}, {hoveredHex.r})</span>
                <span>{hoveredHexEvents.length} active</span>
              </div>
              {hoveredHexEvents.slice(0, 3).map((ev) => (
                <div key={ev.id} className="flex items-center gap-2 text-xs">
                  <span>{ANNOTATION_CATEGORY_STYLES[ev.category].icon}</span>
                  <span className="text-slate-100 font-medium truncate">
                    {getAnnotationLabel(ev)}
                  </span>
                  <span className="text-[11px] font-mono text-sky-400 ml-auto shrink-0">
                    {formatTurnActivation(ev.turnActivation, turnLabel)}
                  </span>
                </div>
              ))}
              {hoveredHexEvents.length > 3 && (
                <p className="text-[11px] text-slate-400">
                  +{hoveredHexEvents.length - 3} more on this hex
                </p>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Interactive Timeline Scrubber Bar */}
      <div className="flex-none bg-slate-900/90 border border-slate-800 rounded-xl px-4 py-2.5 flex flex-wrap lg:flex-nowrap items-center gap-4">
        {/* Playback & Mode Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setTurnFilterEnabled((v) => !v);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
              turnFilterEnabled
                ? 'bg-sky-600 border-sky-500 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            {turnFilterEnabled ? `${turnLabel} ${currentTurn}` : 'All Turns'}
          </button>

          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            title={isPlaying ? 'Pause Timeline' : 'Play Timeline'}
            aria-label={isPlaying ? 'Pause Timeline' : 'Play Timeline'}
            className={`p-1.5 rounded-lg border transition-colors ${
              isPlaying
                ? 'bg-amber-500 border-amber-400 text-slate-950'
                : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
            }`}
          >
            {isPlaying ? <PauseIcon /> : <PlayIcon />}
          </button>

          <div className="flex items-center border border-slate-800 rounded-lg bg-slate-950 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                setTurnFilterEnabled(true);
                setCurrentTurn((t) => Math.max(1, t - 1));
              }}
              title={`Previous ${turnLabel} ([)`}
              aria-label="Previous turn"
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <ChevronLeftIcon />
            </button>
            <button
              type="button"
              onClick={() => {
                setTurnFilterEnabled(true);
                setCurrentTurn((t) => Math.min(maxTurn, t + 1));
              }}
              title={`Next ${turnLabel} (])`}
              aria-label="Next turn"
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <ChevronRightIcon />
            </button>
          </div>
        </div>

        {/* Turn Scrubber Track */}
        <div className="flex-grow overflow-x-auto py-0.5">
          <div className="flex items-center gap-1 min-w-max">
            {visibleTurns.map((t) => {
              const info = turnTriggerSummary.get(t) ?? { active: 0, triggers: 0 };
              const isSelected = turnFilterEnabled && t === currentTurn;
              const ms = timeline.milestones.find(
                (m) => t >= m.startTurn && t <= (m.endTurn ?? m.startTurn)
              );
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTurnFilterEnabled(true);
                    setCurrentTurn(t);
                  }}
                  title={`${turnLabel} ${t}: ${info.active} active, ${info.triggers} triggering${
                    ms ? ` · ${ms.title}` : ''
                  }`}
                  className={`relative min-w-[34px] h-9 px-1.5 rounded-md border flex flex-col items-center justify-center transition-colors ${
                    isSelected
                      ? 'bg-sky-600/90 border-sky-400 text-white'
                      : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-100 hover:border-slate-700'
                  }`}
                >
                  {ms && (
                    <span
                      className="absolute top-0 left-0 right-0 h-1 rounded-t-md"
                      style={{ backgroundColor: ms.color }}
                    />
                  )}
                  <span className="text-[11px] font-mono font-semibold tabular-nums leading-none">
                    {t}
                  </span>
                  <div className="flex items-center gap-0.5 mt-1 h-1.5">
                    {info.triggers > 0 && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? 'bg-white' : 'bg-sky-400'
                        }`}
                      />
                    )}
                    {info.active > info.triggers && (
                      <span
                        className={`w-2.5 h-1 rounded-full ${
                          isSelected ? 'bg-sky-200' : 'bg-slate-600'
                        }`}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Phase, Story & Coordinator Launchers */}
        <div className="flex items-center gap-2 shrink-0">
          {activeMilestone && (
            <span
              className="hidden xl:inline-block text-xs font-medium max-w-[160px] truncate"
              style={{ color: activeMilestone.color }}
              title={activeMilestone.notes || activeMilestone.title}
            >
              {activeMilestone.title}
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsCharacterModalOpen(true)}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Reference Characters Cast"
          >
            <UsersIcon className="w-3.5 h-3.5 text-sky-400" />
            <span className="tabular-nums">{(mapData.characters || []).length}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              openDialogueForEvent(
                linearDialogueEvents[0]?.id ?? mapData.annotations[0]?.id ?? null,
                linearDialogueEvents.length > 0 ? 'player' : 'editor'
              )
            }
            disabled={mapData.annotations.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-violet-100 bg-violet-900/70 hover:bg-violet-800/80 disabled:opacity-40 border border-violet-700/80 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <MessageSquareIcon className="w-3.5 h-3.5 text-violet-300" />
            <span>Story</span>
            <span className="font-mono text-violet-300 tabular-nums">
              {linearDialogueEvents.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setIsCoordinatorOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <CalendarClockIcon />
            <span>Coordinator</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default MapEditor;