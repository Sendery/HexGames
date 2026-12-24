import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  Annotation,
  AnnotationCategory,
  CharacterVoiceName,
  DialogueLine,
  DialogueSequence,
  EventPriority,
  EventStatus,
  MapData,
  ReferenceCharacter,
  Region,
  TimelineMilestone,
  TurnActivation,
  TurnActivationType,
  View,
} from '../types';
import {
  DEFAULT_GRID_COLOR,
  DEFAULT_GRID_OPACITY,
  DEFAULT_HEX_ORIENTATION,
  DEFAULT_HEX_SIZE,
  DEFAULT_TIMELINE_CONFIG,
  REGION_COLOR_PALETTE,
  MAP_ASPECT_OPTIONS,
  PROCEDURAL_THEMES,
  resetSessionUiState,
} from '../constants';
import {
  doesAnnotationTriggerOnTurn,
  formatTurnActivation,
  generateCsvSchedule,
  generateDialoguesMarkdown,
  generateHexGrid,
  generateMarkdownLegend,
  getAnnotationLabel,
  getCoordinationAlerts,
  linkFollowUp,
  getHexDistance,
  getHexNeighbors,
  getHexesInRadius,
  getLinearDialogueEvents,
  getNextLinearOrder,
  hasEventDialogue,
  isAnnotationActiveOnTurn,
  isSafeMediaUrl,
  shiftTurnActivation,
  syncDialogueFullText,
} from '../services/hexCore';
import { generateAiCartographicMap } from '../server/aiMapGenerator';
import {
  generateAiAnimatedGif,
  generateAiDialogueScript,
  generateAiSpeechAudio,
} from '../server/aiDialogueGenerator';
import { WorkspaceSnapshot, workspaceStore } from '../server/workspaceStore';
import {
  CanvasToolSchema,
  CompendiumTabSchema,
  CategorySchema,
  EventEditorModeSchema,
  EventStatusSchema,
  SidebarTabSchema,
  StoryModeSchema,
  TimelineTabSchema,
  ViewSchema,
} from '../server/uiStateSchema';
import { renderMapPng, renderProceduralMapDataUrl } from '../server/imageRendering';
import { sessionBridge, sessionStore } from '../server/sessionStore';
import { buildPlayerTableState } from '../services/playerView';
import { buildStoryFlow, storyFlowToMermaid } from '../services/storyFlow';
import {
  generateCompendiumMarkdown,
  getInventoryDetails,
  normalizeStats,
  setInventory,
} from '../services/compendium';
import { generateStoryMarkdown } from '../services/storyChapters';
import { registerEncounterTools } from './encounterTools';
import { registerAdventureRuleTools } from './adventureRuleTools';
import { registerCrewTools } from './crewTools';
import { ConditionSchema } from '../server/crew';
import { cleanEquipment, conditionOf, normalizeCondition, sheetValues } from '../services/characterSheet';
import { registerCompendiumAndChapterTools } from './compendiumTools';
import { registerProjectionTools } from './projectionTools';
import { registerTablePlayTools } from './tablePlayTools';
import { registerAudioTools } from './audioTools';
import { groundOf } from '../services/tiles/boardOps';
import { registerBoardTools } from './boardTools';
import { withBoardImage } from '../server/boardRendering';
import { boardSummary } from '../services/tiles/stage';
import type { LiveMcpForward } from './liveMcpBridge';
import { LOCALES } from '../i18n/index';
import type { SessionInfo } from '../types';

const categoryValues = Object.values(AnnotationCategory) as [
  AnnotationCategory,
  ...AnnotationCategory[],
];

const turnActivationTypeValues = Object.values(TurnActivationType) as [
  TurnActivationType,
  ...TurnActivationType[],
];

const TurnActivationSchema = z.object({
  type: z.enum(turnActivationTypeValues),
  startTurn: z.number().int().min(1).optional(),
  endTurn: z.number().int().min(1).optional(),
  interval: z.number().int().min(1).optional(),
});

const StatusSchema = z.enum(['scheduled', 'active', 'resolved', 'cancelled']);
const PrioritySchema = z.enum(['low', 'normal', 'high', 'critical']);
const OrientationSchema = z.enum(['pointy', 'flat']);
type ProceduralThemeId = (typeof PROCEDURAL_THEMES)[number]['id'];
const VoiceNameSchema = z.enum(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);

const OptionalMediaUrlSchema = z
  .string()
  .max(12_000_000)
  .refine((val) => val.trim() === '' || isSafeMediaUrl(val), {
    message: 'Media URL must use https://, http://, /, or a safe image/audio base64 data URI.',
  });

const MediaUrlSchema = z
  .string()
  .max(12_000_000)
  .refine((val) => isSafeMediaUrl(val), {
    message: 'Media URL must use https://, http://, /, or a safe image/audio base64 data URI.',
  });

const CharacterStatsSchema = z.object({
  level: z.number().int().min(0).max(999),
  health: z.number().int().min(0).max(99_999),
  strength: z.number().int().min(0).max(999),
  dexterity: z.number().int().min(0).max(999),
  cunning: z.number().int().min(0).max(999),
  baseDie: z.string().regex(/^\d{0,2}d\d{1,3}([+-]\d{1,3})?$/i, 'Dice notation like d6, 2d8 or d20+1'),
});

const InventoryEntrySchema = z.object({ itemId: z.string(), quantity: z.number().int().min(1).max(99_999) });

const DialogueLineInputSchema = z.object({
  id: z.string().optional(),
  order: z.number().int().min(1).optional(),
  characterId: z.string().optional(),
  speakerName: z.string().min(1).max(120),
  text: z.string().min(1).max(2000),
  emotion: z.string().max(48).optional(),
  gifUrl: OptionalMediaUrlSchema.optional(),
  audioUrl: OptionalMediaUrlSchema.optional(),
  durationSec: z.number().min(1).max(60).optional(),
});

/** Session actions run on the HTTP server's session when the stdio process is bridged to it. */
async function sessionCall(path: string, method: 'GET' | 'POST' | 'DELETE' = 'GET'): Promise<SessionInfo> {
  if (!sessionBridge.baseUrl) {
    if (path === '/api/session/rotate') return sessionStore.rotateRoomCode();
    if (path.startsWith('/api/session/players/')) {
      if (!sessionStore.removePlayer(path.split('/').pop()!)) throw new Error('Player not found.');
      return sessionStore.getInfo();
    }
    return sessionStore.getInfo();
  }
  const res = await fetch(`${sessionBridge.baseUrl}${path}`, { method });
  const body = (await res.json()) as SessionInfo & { session?: SessionInfo; error?: string; gmKey?: string };
  if (!res.ok) throw new Error(body.error ?? 'Session request failed.');
  const info = body.session ?? body;
  // Never hand the Game Master key to an agent.
  return { roomCode: info.roomCode, players: info.players };
}

function okJson(payload: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function normalizeTurnActivation(input?: TurnActivation): TurnActivation {
  if (!input) {
    return { type: TurnActivationType.Permanent };
  }
  const startTurn = input.startTurn ?? 1;
  if (input.type === TurnActivationType.Range) {
    const endTurn = Math.max(startTurn, input.endTurn ?? startTurn);
    return { type: TurnActivationType.Range, startTurn, endTurn };
  }
  if (input.type === TurnActivationType.Interval) {
    const interval = Math.max(1, input.interval ?? 2);
    const endTurn = input.endTurn !== undefined ? Math.max(startTurn, input.endTurn) : undefined;
    return { type: TurnActivationType.Interval, startTurn, endTurn, interval };
  }
  if (
    input.type === TurnActivationType.Exact ||
    input.type === TurnActivationType.Start
  ) {
    return { type: input.type, startTurn };
  }
  return { type: TurnActivationType.Permanent };
}

function summarizeWorkspace(snapshot: WorkspaceSnapshot, includeImageDataUrl = false) {
  const { mapData, uiState, version, updatedAt, source, history } = snapshot;
  if (!mapData) {
    return {
      version,
      updatedAt,
      source,
      hasMap: false,
      uiState,
      history,
      map: null,
    };
  }

  const activeTurn = uiState.turnFilterEnabled ? uiState.currentTurn : null;
  const alerts = getCoordinationAlerts(mapData);
  const dialogueEvents = getLinearDialogueEvents(mapData);

  return {
    version,
    updatedAt,
    source,
    hasMap: true,
    uiState,
    history,
    map: {
      name: mapData.name ?? 'Untitled Realm',
      ...(includeImageDataUrl ? { image: mapData.image } : {}),
      imageLength: mapData.image.length,
      config: mapData.config,
      board: boardSummary(mapData),
      timeline: mapData.timeline ?? DEFAULT_TIMELINE_CONFIG,
      counts: {
        hexes: mapData.hexes.length,
        events: mapData.annotations.length,
        activeEventsAtCurrentTurn: mapData.annotations.filter((a) =>
          isAnnotationActiveOnTurn(a, activeTurn)
        ).length,
        regions: mapData.regions.length,
        characters: (mapData.characters || []).length,
        dialogues: dialogueEvents.length,
        alerts: alerts.length,
      },
      characters: (mapData.characters || []).map((c) => ({
        id: c.id,
        name: c.name,
        role: c.role,
        color: c.color,
        voiceName: c.voiceName ?? 'Kore',
        hasGif: Boolean(c.defaultGifUrl),
      })),
      regions: mapData.regions.map((r) => ({
        id: r.id,
        name: r.name,
        color: r.color,
        hexCount: r.hexIds.length,
      })),
    },
  };
}

export function createHexMapMcpServer(forward?: LiveMcpForward): McpServer {
  const server = new McpServer({
    name: 'hex-map-creator',
    version: '2.1.0',
  });

  // Every tool call marks the agent as active so the browser can show "Agent active".
  const registerTool = server.registerTool.bind(server);
  server.registerTool = ((name: string, config: unknown, handler: (...args: unknown[]) => unknown) =>
    registerTool(name, config as never, (async (...args: unknown[]) => {
      workspaceStore.noteAgentActivity();
      return handler(...args);
    }) as never)) as typeof server.registerTool;

  // =========================================================================
  // 1. WORKSPACE & MAP SETUP TOOLS
  // =========================================================================

  server.registerTool(
    'get_workspace_state',
    {
      title: 'Get Workspace State',
      description:
        'Inspect the current active Hex Map Creator workspace, UI navigation state, timeline settings, hex count, regions, and event summary.',
      inputSchema: {
        includeImageDataUrl: z
          .boolean()
          .optional()
          .describe('Include the raw base64/SVG map image URL (large). Defaults to false.'),
      },
    },
    async ({ includeImageDataUrl }) => {
      return okJson(summarizeWorkspace(workspaceStore.getSnapshot(), includeImageDataUrl));
    }
  );

  server.registerTool(
    'create_map',
    {
      title: 'Create New Hex Map',
      description:
        'Create a new interactive hex map project in the workspace and open the Map Editor UI.',
      inputSchema: {
        name: z.string().min(1).max(120).optional().describe('Map title'),
        width: z.number().int().min(200).max(4096).optional().describe('Map width in px (default 1200)'),
        height: z.number().int().min(200).max(4096).optional().describe('Map height in px (default 900)'),
        hexSize: z.number().min(12).max(200).optional().describe('Hex radius in px (default 40)'),
        orientation: OrientationSchema.optional().describe('pointy or flat hex orientation'),
        gridColor: z.string().optional().describe('Hex grid stroke CSS hex color'),
        gridOpacity: z.number().min(0.05).max(1).optional().describe('Hex grid stroke opacity'),
        maxTurn: z.number().int().min(1).max(500).optional().describe('Timeline horizon max turn'),
        turnLabel: z.string().min(1).max(32).optional().describe('Turn label unit (e.g. Turn, Day, Week)'),
        imageDataUrl: z
          .string()
          .optional()
          .describe('Optional image data URL or /asset path for the map background'),
      },
    },
    async (args) => {
      const snap = workspaceStore.createNewMap(args);
      return okJson(summarizeWorkspace(snap));
    }
  );

  server.registerTool(
    'generate_ai_map',
    {
      title: 'Generate AI SVG Map',
      description:
        'Generate top-down cartographic SVG artwork using Gemini and optionally load it directly as the active hex map.',
      inputSchema: {
        prompt: z.string().min(3).max(800).describe('Cartographic description of the world/map to generate'),
        aspectRatio: z.enum(['4:3', '16:9', '1:1', '3:4']).optional().describe('Canvas aspect ratio'),
        style: z.string().min(1).max(80).optional().describe('Visual style (fantasy, parchment, sci-fi, tactical, archipelago)'),
        applyToWorkspace: z
          .boolean()
          .optional()
          .describe('Whether to immediately load the generated map into the active workspace (default true)'),
        hexSize: z.number().min(12).max(200).optional().describe('Hex radius when applied to workspace'),
        orientation: OrientationSchema.optional().describe('pointy or flat when applied to workspace'),
      },
    },
    async ({ prompt, aspectRatio, style, applyToWorkspace = true, hexSize, orientation }) => {
      const generated = await generateAiCartographicMap({ prompt, aspectRatio, style });
      if (applyToWorkspace) {
        const snap = workspaceStore.createNewMap({
          name: generated.title,
          width: generated.width,
          height: generated.height,
          hexSize: hexSize ?? DEFAULT_HEX_SIZE,
          orientation: orientation ?? DEFAULT_HEX_ORIENTATION,
          imageDataUrl: generated.imageDataUrl,
        });
        return okJson({
          generated: {
            title: generated.title,
            width: generated.width,
            height: generated.height,
            appliedToWorkspace: true,
          },
          workspace: summarizeWorkspace(snap),
        });
      }
      return okJson({
        title: generated.title,
        width: generated.width,
        height: generated.height,
        imageDataUrl: generated.imageDataUrl,
        appliedToWorkspace: false,
      });
    }
  );

  server.registerTool(
    'create_procedural_map',
    {
      title: 'Create Procedural Map',
      description:
        'Generate terrain artwork from a theme and seed (Setup > Procedural, no API key needed) and open it as the active map. The same theme + seed + aspect ratio always gives the same image.',
      inputSchema: {
        theme: z
          .enum(PROCEDURAL_THEMES.map((t) => t.id) as [ProceduralThemeId, ...ProceduralThemeId[]])
          .describe(PROCEDURAL_THEMES.map((t) => `${t.id}: ${t.label}`).join('; ')),
        seed: z.number().int().min(0).max(2_147_483_647).optional().describe('Random if omitted'),
        aspectRatio: z.enum(['4:3', '16:9', '1:1', '3:4']).optional(),
        name: z.string().min(1).max(120).optional(),
        hexSize: z.number().min(12).max(200).optional(),
        orientation: OrientationSchema.optional(),
        gridColor: z.string().optional(),
        gridOpacity: z.number().min(0.05).max(1).optional(),
      },
    },
    async ({ theme, seed, aspectRatio = '4:3', name, hexSize, orientation, gridColor, gridOpacity }) => {
      const resolvedSeed = seed ?? Math.floor(Math.random() * 90000) + 10000;
      const aspect = MAP_ASPECT_OPTIONS.find((a) => a.id === aspectRatio) ?? MAP_ASPECT_OPTIONS[0];
      const imageDataUrl = renderProceduralMapDataUrl(theme, resolvedSeed, aspect.width, aspect.height);
      const themeMeta = PROCEDURAL_THEMES.find((t) => t.id === theme);
      const snap = workspaceStore.createNewMap({
        name: name ?? `${themeMeta?.label ?? theme} #${resolvedSeed % 1000}`,
        width: aspect.width,
        height: aspect.height,
        hexSize,
        orientation,
        gridColor,
        gridOpacity,
        imageDataUrl,
      });
      return okJson({ theme, seed: resolvedSeed, aspectRatio, workspace: summarizeWorkspace(snap) });
    }
  );

  server.registerTool(
    'import_map_json',
    {
      title: 'Import Map JSON',
      description: 'Load a full Hex Map Creator JSON export into the live workspace.',
      inputSchema: {
        mapDataJson: z
          .union([z.string(), z.record(z.string(), z.unknown())])
          .describe('Parsed MapData object or raw JSON string exported by Hex Map Creator'),
      },
    },
    async ({ mapDataJson }) => {
      const raw =
        typeof mapDataJson === 'string'
          ? (JSON.parse(mapDataJson) as MapData)
          : (mapDataJson as unknown as MapData);
      if (!raw || typeof raw.image !== 'string' || !Array.isArray(raw.hexes) || !raw.config) {
        throw new Error('Invalid map JSON: missing required image, hexes, or config properties.');
      }
      const snap = workspaceStore.replaceFromSync(
        raw,
        resetSessionUiState(workspaceStore.getSnapshot().uiState, View.Editor),
        'mcp'
      );
      return okJson(summarizeWorkspace(snap));
    }
  );

  server.registerTool(
    'reset_workspace',
    {
      title: 'Reset Workspace',
      description:
        'Close the current map and return the UI to the Setup screen ("New map" in the header). Reversible with `undo`.',
    },
    async () => {
      const snap = workspaceStore.replaceFromSync(
        null,
        resetSessionUiState(workspaceStore.getSnapshot().uiState, View.Setup),
        'mcp'
      );
      return okJson(summarizeWorkspace(snap));
    }
  );

  server.registerTool(
    'update_map_config',
    {
      title: 'Update Map & Grid Config',
      description:
        'Update map title, hex size, grid orientation, grid color/opacity, or visibility toggles. Automatically regenerates the hex grid if hexSize or orientation changes (image maps only; the grid of a tile board is fixed).',
      inputSchema: {
        name: z.string().min(1).max(120).optional(),
        hexSize: z.number().min(12).max(200).optional(),
        orientation: OrientationSchema.optional(),
        gridColor: z.string().optional(),
        gridOpacity: z.number().min(0.05).max(1).optional(),
        showGrid: z.boolean().optional(),
        showCoordinates: z.boolean().optional(),
        showRegionFills: z.boolean().optional(),
      },
    },
    async (args) => {
      const snap = workspaceStore.mutateMap((current) => {
        const nextHexSize = args.hexSize ?? current.config.hexSize;
        const nextOrientation =
          args.orientation ?? current.config.orientation ?? DEFAULT_HEX_ORIENTATION;
        const geometryChanged =
          nextHexSize !== current.config.hexSize ||
          nextOrientation !== (current.config.orientation ?? DEFAULT_HEX_ORIENTATION);
        if (geometryChanged && current.board) {
          throw new Error('The hexes of a tile board are its tiles: hex size and orientation are chosen when the board is created (create_tile_board).');
        }

        const nextHexes = geometryChanged
          ? generateHexGrid(
              current.config.imageWidth,
              current.config.imageHeight,
              nextHexSize,
              nextOrientation
            )
          : current.hexes;

        return {
          ...current,
          name: args.name?.trim() || current.name,
          hexes: nextHexes,
          config: {
            ...current.config,
            hexSize: nextHexSize,
            orientation: nextOrientation,
            gridColor: args.gridColor ?? current.config.gridColor ?? DEFAULT_GRID_COLOR,
            gridOpacity: args.gridOpacity ?? current.config.gridOpacity ?? DEFAULT_GRID_OPACITY,
            showGrid: args.showGrid ?? current.config.showGrid ?? true,
            showCoordinates: args.showCoordinates ?? current.config.showCoordinates ?? false,
            showRegionFills: args.showRegionFills ?? current.config.showRegionFills ?? true,
          },
        };
      });
      return okJson(summarizeWorkspace(snap));
    }
  );

  server.registerTool(
    'set_workspace_view',
    {
      title: 'Set Workspace View & Focus',
      description:
        'Low-level UI state setter: switch workspace (setup/editor=Map/timeline/story/export), focus a hex or event, set measurement markers, turn filter, or focused story beat. Prefer `navigate`, `select_hex` and `control_playback` for common tasks.',
      inputSchema: {
        view: ViewSchema.optional(),
        focusedHexId: z.string().nullable().optional(),
        focusedEventId: z.string().nullable().optional(),
        measureHexIds: z.tuple([z.string().nullable(), z.string().nullable()]).optional(),
        turnFilterEnabled: z.boolean().optional(),
        currentTurn: z.number().int().min(1).optional(),
        focusedDialogueEventId: z.string().nullable().optional(),
        activeDialogueLineIndex: z.number().int().min(0).nullable().optional(),
      },
    },
    async (args) => {
      const snap = workspaceStore.getSnapshot();
      if (args.view && args.view !== View.Setup && !snap.mapData) {
        throw new Error(`Cannot open the ${args.view} workspace without an active map.`);
      }
      const next = workspaceStore.updateUIState(args, 'mcp');
      return okJson({ uiState: next.uiState, version: next.version });
    }
  );


  // =========================================================================
  // 1b. UI CONTROL TOOLS (everything a person can click in the browser)
  // =========================================================================

  const requireMapForView = (view?: View) => {
    if (view && view !== View.Setup && !workspaceStore.getSnapshot().mapData) {
      throw new Error(`Cannot open the ${view} workspace without an active map.`);
    }
  };

  server.registerTool(
    'navigate',
    {
      title: 'Navigate Workspaces',
      description:
        'Switch the header workspace (setup, editor = Map, timeline, story, compendium, table = Game table, export) and optionally the sub-tab inside it: Map sidebar tab (events/regions), Timeline tab (matrix = Schedule, flow = Story flow, manage = Events, milestones = Phases, alerts), Story mode (player = Play, editor = Edit, cast = Cast, chapters = Chapters) or Compendium tab (items = Items, rules = Rules).',
      inputSchema: {
        view: ViewSchema.optional(),
        sidebarTab: SidebarTabSchema.optional().describe('Map workspace sidebar tab'),
        timelineTab: TimelineTabSchema.optional().describe('Timeline workspace tab'),
        storyMode: StoryModeSchema.optional().describe('Story workspace mode'),
        storyEventId: z
          .string()
          .optional()
          .describe('Story beat / event to open when navigating to the story workspace'),
        compendiumTab: CompendiumTabSchema.optional().describe('Compendium workspace tab'),
        chapterId: z
          .string()
          .nullable()
          .optional()
          .describe('Story › Chapters: chapter to open (null = story summary). Opens the Chapters mode.'),
      },
    },
    async ({ view, sidebarTab, timelineTab, storyMode, storyEventId, compendiumTab, chapterId }) => {
      requireMapForView(view);
      if (storyEventId && !workspaceStore.requireMap().annotations.some((a) => a.id === storyEventId)) {
        throw new Error(`Event "${storyEventId}" not found.`);
      }
      if (chapterId && !(workspaceStore.requireMap().chapters || []).some((c) => c.id === chapterId)) {
        throw new Error(`Chapter "${chapterId}" not found.`);
      }
      const next = workspaceStore.updateUIState(
        {
          ...(view ? { view } : {}),
          ...(sidebarTab ? { sidebarTab } : {}),
          ...(timelineTab ? { timelineTab } : {}),
          ...(storyMode ? { storyMode } : {}),
          ...(storyEventId
            ? { focusedDialogueEventId: storyEventId, activeDialogueLineIndex: 0 }
            : {}),
          ...(compendiumTab ? { compendiumTab } : {}),
          ...(chapterId !== undefined ? { focusedChapterId: chapterId, storyMode: 'chapters' as const } : {}),
        },
        'mcp'
      );
      return okJson({ uiState: next.uiState, version: next.version });
    }
  );

  server.registerTool(
    'set_active_tool',
    {
      title: 'Select Map Tool',
      description:
        'Pick the Map workspace canvas tool, like the toolbar buttons / keys 1-3: inspect (click selects hexes), pan (drag moves the view) or measure (click two hexes to measure distance).',
      inputSchema: { tool: CanvasToolSchema },
    },
    async ({ tool }) => {
      const next = workspaceStore.updateUIState(
        { activeTool: tool, ...(tool !== 'measure' ? { measureHexIds: [null, null] } : {}) },
        'mcp'
      );
      return okJson({ activeTool: next.uiState.activeTool, version: next.version });
    }
  );

  server.registerTool(
    'set_layer_visibility',
    {
      title: 'Set Map Layers',
      description:
        'Change the Map "Layers" menu: hex grid, coordinates, region outlines and tint, event dependency links, story path, grid color/opacity, hover magnifier and "Preview as player". Grid/coordinate/tint settings are saved with the map; the rest are view preferences.',
      inputSchema: {
        showGrid: z.boolean().optional(),
        showCoordinates: z.boolean().optional(),
        showRegions: z.boolean().optional(),
        showRegionFills: z.boolean().optional().describe('Tint region interiors'),
        showEventLinks: z.boolean().optional(),
        showStoryPath: z.boolean().optional().describe('Show the linear story path between dialogue beats'),
        gridOpacity: z.number().min(0.05).max(1).optional(),
        gridColor: z.string().optional(),
        hoverZoom: z.number().min(1).max(4).optional().describe('Hover magnifier strength, 1 = off'),
        previewPlayerView: z
          .boolean()
          .optional()
          .describe('"Preview as player": show the Map exactly as players see it on the current turn'),
      },
    },
    async (args) => {
      const mapKeys = ['showGrid', 'showCoordinates', 'showRegionFills', 'gridOpacity', 'gridColor'] as const;
      const configPatch = Object.fromEntries(
        mapKeys.filter((k) => args[k] !== undefined).map((k) => [k, args[k]])
      );
      if (Object.keys(configPatch).length > 0) {
        workspaceStore.mutateMap((current) => ({
          ...current,
          config: { ...current.config, ...configPatch },
        }));
      } else {
        workspaceStore.requireMap();
      }
      const layers = Object.fromEntries(
        (['showRegions', 'showEventLinks', 'showStoryPath', 'hoverZoom', 'previewPlayerView'] as const)
          .filter((k) => args[k] !== undefined)
          .map((k) => [k, args[k]])
      );
      const next = workspaceStore.updateUIState({ layers }, 'mcp');
      return okJson({
        mapConfig: next.mapData?.config,
        layers: next.uiState.layers,
        version: next.version,
      });
    }
  );

  server.registerTool(
    'set_event_filters',
    {
      title: 'Filter Events',
      description:
        'Set the Map event filters (search box, category and status toggles). Hidden categories/statuses disappear from the event list and the canvas. Use reset to show everything again.',
      inputSchema: {
        search: z.string().max(200).optional(),
        categories: z
          .partialRecord(CategorySchema, z.boolean())
          .optional()
          .describe('e.g. {"Enemy": false} hides enemy events'),
        statuses: z.partialRecord(EventStatusSchema, z.boolean()).optional(),
        reset: z.boolean().optional().describe('Show all categories/statuses and clear search first'),
      },
    },
    async ({ search, categories, statuses, reset }) => {
      workspaceStore.requireMap();
      const base = reset
        ? {
            search: '',
            categories: Object.fromEntries(categoryValues.map((c) => [c, true])),
            statuses: { scheduled: true, active: true, resolved: true, cancelled: true },
          }
        : {};
      const next = workspaceStore.updateUIState(
        {
          filters: {
            ...base,
            ...(search !== undefined ? { search } : {}),
            categories: { ...(base.categories ?? {}), ...(categories ?? {}) },
            statuses: { ...(base.statuses ?? {}), ...(statuses ?? {}) },
          },
        },
        'mcp'
      );
      return okJson({ filters: next.uiState.filters, version: next.version });
    }
  );

  server.registerTool(
    'set_timeline_filters',
    {
      title: 'Filter Timeline Workspace',
      description:
        'Set the filter bar of the Timeline workspace (Schedule and Events tabs): search text, status, priority, category and grouping. Use list_events to read the filtered data itself.',
      inputSchema: {
        search: z.string().max(200).optional(),
        status: z.union([EventStatusSchema, z.literal('all')]).optional(),
        priority: z.enum(['low', 'normal', 'high', 'critical', 'all']).optional(),
        category: z.union([CategorySchema, z.literal('all')]).optional(),
        groupBy: z.enum(['none', 'category', 'status', 'region']).optional(),
        open: z.boolean().optional().describe('Also switch to the Timeline workspace (default true)'),
      },
    },
    async ({ open = true, ...patch }) => {
      workspaceStore.requireMap();
      const next = workspaceStore.updateUIState(
        { timelineFilters: patch, ...(open ? { view: View.Timeline } : {}) },
        'mcp'
      );
      return okJson({ timelineFilters: next.uiState.timelineFilters, version: next.version });
    }
  );

  server.registerTool(
    'control_viewport',
    {
      title: 'Control Map Camera',
      description:
        'Move the Map camera in every connected browser: fit the whole map, zoom in/out, set an exact zoom (1 = 100%), center on a hex, or center on a region (like clicking a region in the Regions tab).',
      inputSchema: {
        action: z.enum(['fit', 'zoom_in', 'zoom_out', 'set_zoom', 'center_hex', 'center_region']),
        zoom: z.number().min(0.15).max(10).optional().describe('Required for set_zoom; optional minimum zoom for center_hex'),
        hexId: z.string().optional().describe('Required for center_hex'),
        regionId: z.string().optional().describe('Required for center_region'),
      },
    },
    async ({ action, zoom, hexId, regionId }) => {
      const mapData = workspaceStore.requireMap();
      if (action === 'center_region') {
        if (!regionId) throw new Error('regionId is required for center_region.');
        if (!mapData.regions.some((r) => r.id === regionId)) throw new Error(`Region "${regionId}" not found.`);
      }
      if (action === 'set_zoom' && zoom === undefined) throw new Error('zoom is required for set_zoom.');
      if (action === 'center_hex') {
        if (!hexId) throw new Error('hexId is required for center_hex.');
        if (!mapData.hexes.some((h) => h.id === hexId)) throw new Error(`Hex "${hexId}" not found.`);
      }
      const next = workspaceStore.updateUIState(
        {
          view: View.Editor,
          viewportCommand: { action, zoom, hexId, regionId, nonce: Date.now() + Math.random() },
          ...(action === 'center_hex' ? { focusedHexId: hexId } : {}),
        },
        'mcp'
      );
      return okJson({ viewportCommand: next.uiState.viewportCommand, version: next.version });
    }
  );

  server.registerTool(
    'select_hex',
    {
      title: 'Select Hex',
      description:
        'Select a hex like clicking it with the Inspect tool: it is highlighted and its details (regions, events) appear in the "Selected hex" panel. Pass null to clear the selection.',
      inputSchema: {
        hexId: z.string().nullable(),
        center: z.boolean().optional().describe('Also center the camera on it (default true)'),
      },
    },
    async ({ hexId, center = true }) => {
      const mapData = workspaceStore.requireMap();
      if (hexId && !mapData.hexes.some((h) => h.id === hexId)) {
        throw new Error(`Hex "${hexId}" not found.`);
      }
      const next = workspaceStore.updateUIState(
        {
          view: View.Editor,
          focusedHexId: hexId,
          focusedEventId: null,
          ...(hexId && center
            ? { viewportCommand: { action: 'center_hex' as const, hexId, nonce: Date.now() + Math.random() } }
            : {}),
        },
        'mcp'
      );
      const hexEvents = hexId ? mapData.annotations.filter((a) => a.hexId === hexId) : [];
      return okJson({
        focusedHexId: next.uiState.focusedHexId,
        regions: hexId ? mapData.regions.filter((r) => r.hexIds.includes(hexId)).map((r) => r.name) : [],
        events: hexEvents.map((a) => ({ id: a.id, title: getAnnotationLabel(a), category: a.category })),
      });
    }
  );

  server.registerTool(
    'open_event_editor',
    {
      title: 'Open Event Editor Dialog',
      description:
        'Open the event dialog for a hex in the browser, as a person would from the Selected hex panel: list its events, start a new event (add), or edit an existing one (edit + eventId). To change data directly use create_event / update_event instead.',
      inputSchema: {
        hexId: z.string(),
        mode: EventEditorModeSchema.optional().describe('Default: list (or edit when eventId is given)'),
        eventId: z.string().optional(),
      },
    },
    async ({ hexId, mode, eventId }) => {
      const mapData = workspaceStore.requireMap();
      if (!mapData.hexes.some((h) => h.id === hexId)) throw new Error(`Hex "${hexId}" not found.`);
      if (eventId && !mapData.annotations.some((a) => a.id === eventId && a.hexId === hexId)) {
        throw new Error(`Event "${eventId}" not found on hex ${hexId}.`);
      }
      const resolvedMode = mode ?? (eventId ? 'edit' : 'list');
      if (resolvedMode === 'edit' && !eventId) throw new Error('eventId is required for edit mode.');
      const next = workspaceStore.updateUIState(
        {
          view: View.Editor,
          focusedHexId: hexId,
          eventEditor: { hexId, eventId: eventId ?? null, mode: resolvedMode },
        },
        'mcp'
      );
      return okJson({ eventEditor: next.uiState.eventEditor, version: next.version });
    }
  );

  server.registerTool(
    'close_event_editor',
    {
      title: 'Close Event Editor Dialog',
      description: 'Close the event dialog in the browser (unsaved form input is discarded).',
    },
    async () => {
      const next = workspaceStore.updateUIState({ eventEditor: null }, 'mcp');
      return okJson({ eventEditor: null, version: next.version });
    }
  );

  server.registerTool(
    'control_playback',
    {
      title: 'Timeline Playback',
      description:
        'Drive the bottom timeline bar: play/pause automatic turn advance (runs in connected browsers), step to the next/previous turn, jump to the first/last turn, or show all turns at once.',
      inputSchema: {
        action: z.enum(['play', 'pause', 'toggle', 'next', 'previous', 'first', 'last', 'all_turns']),
      },
    },
    async ({ action }) => {
      const mapData = workspaceStore.requireMap();
      const maxTurn = mapData.timeline?.maxTurn ?? DEFAULT_TIMELINE_CONFIG.maxTurn;
      const ui = workspaceStore.getSnapshot().uiState;
      const patch: Partial<typeof ui> = {};
      if (action === 'play') Object.assign(patch, { isPlaying: true, turnFilterEnabled: true });
      if (action === 'pause') patch.isPlaying = false;
      if (action === 'toggle') Object.assign(patch, { isPlaying: !ui.isPlaying, turnFilterEnabled: true });
      if (action === 'next')
        Object.assign(patch, { turnFilterEnabled: true, currentTurn: Math.min(maxTurn, ui.currentTurn + 1) });
      if (action === 'previous')
        Object.assign(patch, { turnFilterEnabled: true, currentTurn: Math.max(1, ui.currentTurn - 1) });
      if (action === 'first') Object.assign(patch, { turnFilterEnabled: true, currentTurn: 1 });
      if (action === 'last') Object.assign(patch, { turnFilterEnabled: true, currentTurn: maxTurn });
      if (action === 'all_turns') Object.assign(patch, { turnFilterEnabled: false, isPlaying: false });
      const next = workspaceStore.updateUIState(patch, 'mcp');
      return okJson({
        isPlaying: next.uiState.isPlaying,
        turnFilterEnabled: next.uiState.turnFilterEnabled,
        currentTurn: next.uiState.currentTurn,
      });
    }
  );

  for (const action of ['undo', 'redo'] as const) {
    server.registerTool(
      action,
      {
        title: action === 'undo' ? 'Undo Last Change' : 'Redo Change',
        description:
          action === 'undo'
            ? 'Undo the most recent map change, whether made in the browser or by an agent (same history as the Undo button / Ctrl+Z). Also reverts "New map".'
            : 'Redo the most recently undone change (same as the Redo button / Ctrl+Shift+Z).',
      },
      async () => {
        let history;
        if (workspaceStore.historyDelegate) {
          history = await workspaceStore.historyDelegate(action);
        } else {
          history = (action === 'undo' ? workspaceStore.undo('mcp') : workspaceStore.redo('mcp')).history;
        }
        const snap = workspaceStore.getSnapshot();
        return okJson({ history, hasMap: Boolean(snap.mapData) });
      }
    );
  }

  // =========================================================================
  // 2. HEX GRID & SPATIAL TOOLS
  // =========================================================================

  server.registerTool(
    'list_hexes',
    {
      title: 'List Hexes',
      description: 'Query hex tiles on the active map, optionally filtered by region, bounding coordinates, or annotated status.',
      inputSchema: {
        regionId: z.string().optional(),
        qMin: z.number().int().optional(),
        qMax: z.number().int().optional(),
        rMin: z.number().int().optional(),
        rMax: z.number().int().optional(),
        onlyAnnotated: z.boolean().optional(),
        limit: z.number().int().min(1).max(500).optional(),
        offset: z.number().int().min(0).optional(),
      },
    },
    async ({ regionId, qMin, qMax, rMin, rMax, onlyAnnotated, limit = 100, offset = 0 }) => {
      const mapData = workspaceStore.requireMap();
      const regionHexSet = regionId
        ? new Set(mapData.regions.find((r) => r.id === regionId)?.hexIds ?? [])
        : null;
      if (regionId && !mapData.regions.some((r) => r.id === regionId)) {
        throw new Error(`Region "${regionId}" not found.`);
      }

      const eventCounts = new Map<string, number>();
      for (const ann of mapData.annotations) {
        eventCounts.set(ann.hexId, (eventCounts.get(ann.hexId) ?? 0) + 1);
      }

      const filtered = mapData.hexes.filter((h) => {
        if (regionHexSet && !regionHexSet.has(h.id)) return false;
        if (qMin !== undefined && h.q < qMin) return false;
        if (qMax !== undefined && h.q > qMax) return false;
        if (rMin !== undefined && h.r < rMin) return false;
        if (rMax !== undefined && h.r > rMax) return false;
        if (onlyAnnotated && (eventCounts.get(h.id) ?? 0) === 0) return false;
        return true;
      });

      const page = filtered.slice(offset, offset + limit).map((h) => ({
        id: h.id,
        q: h.q,
        r: h.r,
        center: { x: Math.round(h.center.x), y: Math.round(h.center.y) },
        eventCount: eventCounts.get(h.id) ?? 0,
      }));

      return okJson({
        totalMatching: filtered.length,
        offset,
        limit,
        hexes: page,
      });
    }
  );

  server.registerTool(
    'inspect_hex',
    {
      title: 'Inspect Hex',
      description:
        'Inspect full details for a single hex ("q,r"), including its regions, neighboring hex IDs, scheduled/active events and, on tile boards, the ground (tile, movement cost, sight, objects).',
      inputSchema: {
        hexId: z.string().describe('Hex coordinate ID such as "4,3"'),
        focusOnMap: z.boolean().optional().describe('Highlight this hex in the browser UI'),
      },
    },
    async ({ hexId, focusOnMap }) => {
      const snap = workspaceStore.getSnapshot();
      const mapData = workspaceStore.requireMap();
      const hexMap = new Map(mapData.hexes.map((h) => [h.id, h]));
      const hex = hexMap.get(hexId);
      if (!hex) {
        throw new Error(`Hex "${hexId}" does not exist on the current map.`);
      }

      if (focusOnMap) {
        workspaceStore.updateUIState({ view: View.Editor, focusedHexId: hexId }, 'mcp');
      }

      const orientation = mapData.config.orientation ?? DEFAULT_HEX_ORIENTATION;
      const activeTurn = snap.uiState.turnFilterEnabled ? snap.uiState.currentTurn : null;
      const regions = mapData.regions
        .filter((r) => r.hexIds.includes(hexId))
        .map((r) => ({ id: r.id, name: r.name, color: r.color }));
      const events = mapData.annotations
        .filter((a) => a.hexId === hexId)
        .map((a) => ({
          ...a,
          activeOnCurrentTurn: isAnnotationActiveOnTurn(a, activeTurn),
        }));
      const neighbors = getHexNeighbors(hex, hexMap, orientation).map((n) => n.id);

      return okJson({
        hex: { id: hex.id, q: hex.q, r: hex.r, center: hex.center },
        ground: groundOf(mapData, hexId),
        regions,
        neighbors,
        events,
      });
    }
  );

  server.registerTool(
    'measure_hex_distance',
    {
      title: 'Measure Hex Distance',
      description:
        'Measure the shortest grid distance in hexes (and pixel distance) between two hex IDs, optionally displaying the measurement line on the live map.',
      inputSchema: {
        fromHexId: z.string().describe('Origin hex ID e.g. "2,2"'),
        toHexId: z.string().describe('Destination hex ID e.g. "7,4"'),
        showOnMap: z.boolean().optional().describe('Draw the measurement overlay in the live browser UI (default true)'),
      },
    },
    async ({ fromHexId, toHexId, showOnMap = true }) => {
      const mapData = workspaceStore.requireMap();
      const hexMap = new Map(mapData.hexes.map((h) => [h.id, h]));
      const a = hexMap.get(fromHexId);
      const b = hexMap.get(toHexId);
      if (!a) throw new Error(`Origin hex "${fromHexId}" not found.`);
      if (!b) throw new Error(`Destination hex "${toHexId}" not found.`);

      const orientation = mapData.config.orientation ?? DEFAULT_HEX_ORIENTATION;
      const hexDistance = getHexDistance(a, b, orientation);
      const pixelDistance = Math.round(
        Math.hypot(b.center.x - a.center.x, b.center.y - a.center.y)
      );

      if (showOnMap) {
        workspaceStore.updateUIState(
          { view: View.Editor, measureHexIds: [fromHexId, toHexId] },
          'mcp'
        );
      }

      return okJson({ fromHexId, toHexId, hexDistance, pixelDistance, shownOnMap: showOnMap });
    }
  );

  server.registerTool(
    'get_hexes_in_radius',
    {
      title: 'Get Hexes Within Radius',
      description: 'Return all hex tiles within N hex steps of a center hex.',
      inputSchema: {
        centerHexId: z.string(),
        radius: z.number().int().min(0).max(20),
        includeEvents: z.boolean().optional(),
      },
    },
    async ({ centerHexId, radius, includeEvents = false }) => {
      const mapData = workspaceStore.requireMap();
      const center = mapData.hexes.find((h) => h.id === centerHexId);
      if (!center) throw new Error(`Center hex "${centerHexId}" not found.`);

      const orientation = mapData.config.orientation ?? DEFAULT_HEX_ORIENTATION;
      const within = getHexesInRadius(center, radius, mapData.hexes, orientation);
      const eventsByHex = new Map<string, Annotation[]>();
      if (includeEvents) {
        for (const ann of mapData.annotations) {
          const list = eventsByHex.get(ann.hexId) ?? [];
          list.push(ann);
          eventsByHex.set(ann.hexId, list);
        }
      }

      return okJson({
        centerHexId,
        radius,
        count: within.length,
        hexes: within.map((h) => ({
          id: h.id,
          q: h.q,
          r: h.r,
          distance: getHexDistance(center, h, orientation),
          ...(includeEvents ? { events: eventsByHex.get(h.id) ?? [] } : {}),
        })),
      });
    }
  );

  // =========================================================================
  // 3. EVENTS, ANNOTATIONS & COORDINATION TOOLS
  // =========================================================================

  server.registerTool(
    'list_events',
    {
      title: 'List Events & Annotations',
      description:
        'List map events/annotations with optional filters for text query, category, status, priority, region, hex, or timeline turn.',
      inputSchema: {
        query: z.string().optional(),
        category: z.enum(categoryValues).optional(),
        status: StatusSchema.optional(),
        priority: PrioritySchema.optional(),
        regionId: z.string().optional(),
        hexId: z.string().optional(),
        turn: z.number().int().min(1).optional().describe('Only return events active on this turn'),
        onlyTriggeringOnTurn: z
          .boolean()
          .optional()
          .describe('When true alongside `turn`, only return events that specifically trigger/start on that turn'),
      },
    },
    async ({ query, category, status, priority, regionId, hexId, turn, onlyTriggeringOnTurn }) => {
      const mapData = workspaceStore.requireMap();
      const turnLabel = mapData.timeline?.turnLabel || 'Turn';
      const regionHexSet = regionId
        ? new Set(mapData.regions.find((r) => r.id === regionId)?.hexIds ?? [])
        : null;
      if (regionId && !mapData.regions.some((r) => r.id === regionId)) {
        throw new Error(`Region "${regionId}" not found.`);
      }

      const q = query?.trim().toLowerCase();
      const items = mapData.annotations.filter((ann) => {
        if (category && ann.category !== category) return false;
        if (status && (ann.status ?? 'scheduled') !== status) return false;
        if (priority && (ann.priority ?? 'normal') !== priority) return false;
        if (hexId && ann.hexId !== hexId) return false;
        if (regionHexSet && !regionHexSet.has(ann.hexId)) return false;
        if (turn !== undefined) {
          if (onlyTriggeringOnTurn) {
            if (!doesAnnotationTriggerOnTurn(ann, turn)) return false;
          } else if (!isAnnotationActiveOnTurn(ann, turn)) {
            return false;
          }
        }
        if (q) {
          const hay = `${getAnnotationLabel(ann)} ${ann.text} ${ann.category} ${ann.hexId}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      return okJson({
        count: items.length,
        events: items.map((ann) => ({
          ...ann,
          label: getAnnotationLabel(ann),
          scheduleText: formatTurnActivation(ann.turnActivation, turnLabel),
        })),
      });
    }
  );

  server.registerTool(
    'create_event',
    {
      title: 'Create Event / Annotation',
      description:
        'Add a new coordinated event or map note to a hex, with category, status, priority, turn schedule, and optional linked follow-up event IDs.',
      inputSchema: {
        hexId: z.string().describe('Target hex coordinate ID e.g. "4,3"'),
        category: z.enum(categoryValues),
        title: z.string().max(120).optional(),
        text: z.string().max(2000).optional(),
        status: StatusSchema.optional(),
        priority: PrioritySchema.optional(),
        turnActivation: TurnActivationSchema.optional(),
        linkedEventIds: z.array(z.string()).optional(),
        linkLabels: z.record(z.string(), z.string().max(120)).optional().describe('Decision shown on each link, keyed by follow-up event id'),
        thread: z.string().max(60).optional().describe('Story thread (lane in Timeline › Story flow)'),
        hiddenFromPlayers: z.boolean().optional().describe('Story-critical: only the Game Master sees it'),
        tags: z.array(z.string()).optional(),
        focusOnMap: z.boolean().optional().describe('Focus this new event in the UI'),
        followUpOf: z
          .string()
          .optional()
          .describe('Create it as a follow-up of this event (event dialog › "Create and link follow-up"): links cause → new event in the same undo step'),
        decision: z.string().max(120).optional().describe('With followUpOf: the decision written on the new link'),
      },
    },
    async (args) => {
      const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const newEvent: Annotation = {
        id,
        hexId: args.hexId,
        category: args.category,
        title: args.title?.trim() || undefined,
        text: args.text?.trim() ?? '',
        status: args.status ?? 'scheduled',
        priority: args.priority ?? 'normal',
        turnActivation: normalizeTurnActivation(args.turnActivation),
        linkedEventIds: args.linkedEventIds ?? [],
        ...(args.linkLabels ? { linkLabels: args.linkLabels } : {}),
        ...(args.thread?.trim() ? { thread: args.thread.trim() } : {}),
        ...(args.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
        tags: args.tags,
      };

      const snap = workspaceStore.mutateMap(
        (current) => {
          if (!current.hexes.some((h) => h.id === args.hexId)) {
            throw new Error(`Hex "${args.hexId}" does not exist on the map.`);
          }
          const validIds = new Set(current.annotations.map((a) => a.id));
          for (const targetId of newEvent.linkedEventIds ?? []) {
            if (!validIds.has(targetId)) {
              throw new Error(`Linked event "${targetId}" does not exist.`);
            }
          }
          const next = { ...current, annotations: [...current.annotations, newEvent] };
          return args.followUpOf ? linkFollowUp(next, args.followUpOf, id, args.decision) : next;
        },
        'mcp',
        args.focusOnMap
          ? { view: View.Editor, focusedHexId: args.hexId, focusedEventId: id }
          : undefined
      );

      return okJson({ created: newEvent, version: snap.version });
    }
  );

  server.registerTool(
    'update_event',
    {
      title: 'Update Event / Annotation',
      description: 'Update any fields of an existing event by its eventId.',
      inputSchema: {
        eventId: z.string(),
        hexId: z.string().optional(),
        category: z.enum(categoryValues).optional(),
        title: z.string().max(120).optional(),
        text: z.string().max(2000).optional(),
        status: StatusSchema.optional(),
        priority: PrioritySchema.optional(),
        turnActivation: TurnActivationSchema.optional(),
        linkedEventIds: z.array(z.string()).optional(),
        linkLabels: z.record(z.string(), z.string().max(120)).optional().describe('Decision shown on each link, keyed by follow-up event id (replaces all labels)'),
        thread: z.string().max(60).optional().describe('Story thread; empty string removes it'),
        hiddenFromPlayers: z.boolean().optional().describe('Story-critical: only the Game Master sees it'),
        tags: z.array(z.string()).optional(),
      },
    },
    async (args) => {
      let updatedEvent: Annotation | null = null;
      const snap = workspaceStore.mutateMap((current) => {
        const idx = current.annotations.findIndex((a) => a.id === args.eventId);
        if (idx === -1) {
          throw new Error(`Event "${args.eventId}" not found.`);
        }
        if (args.hexId && !current.hexes.some((h) => h.id === args.hexId)) {
          throw new Error(`Target hex "${args.hexId}" does not exist on the map.`);
        }
        if (args.linkedEventIds) {
          const validIds = new Set(current.annotations.map((a) => a.id));
          for (const lid of args.linkedEventIds) {
            if (lid === args.eventId) throw new Error('An event cannot link to itself.');
            if (!validIds.has(lid)) throw new Error(`Linked event "${lid}" does not exist.`);
          }
        }

        const existing = current.annotations[idx];
        updatedEvent = {
          ...existing,
          hexId: args.hexId ?? existing.hexId,
          category: args.category ?? existing.category,
          title: args.title !== undefined ? args.title.trim() || undefined : existing.title,
          text: args.text !== undefined ? args.text.trim() : existing.text,
          status: args.status ?? existing.status,
          priority: args.priority ?? existing.priority,
          turnActivation: args.turnActivation
            ? normalizeTurnActivation(args.turnActivation)
            : existing.turnActivation,
          linkedEventIds: args.linkedEventIds ?? existing.linkedEventIds,
          linkLabels: args.linkLabels ?? existing.linkLabels,
          thread: args.thread !== undefined ? args.thread.trim() || undefined : existing.thread,
          hiddenFromPlayers:
            args.hiddenFromPlayers !== undefined ? args.hiddenFromPlayers || undefined : existing.hiddenFromPlayers,
          tags: args.tags ?? existing.tags,
        };

        const nextAnnotations = [...current.annotations];
        nextAnnotations[idx] = updatedEvent;
        return { ...current, annotations: nextAnnotations };
      });

      return okJson({ updated: updatedEvent, version: snap.version });
    }
  );

  server.registerTool(
    'delete_event',
    {
      title: 'Delete Event',
      description: 'Delete an event by ID and remove any dangling dependency links referencing it.',
      inputSchema: {
        eventId: z.string(),
      },
    },
    async ({ eventId }) => {
      const snap = workspaceStore.mutateMap((current) => {
        if (!current.annotations.some((a) => a.id === eventId)) {
          throw new Error(`Event "${eventId}" not found.`);
        }
        return {
          ...current,
          annotations: current.annotations
            .filter((a) => a.id !== eventId)
            .map((a) => ({
              ...a,
              linkedEventIds: (a.linkedEventIds ?? []).filter((id) => id !== eventId),
            })),
        };
      });
      return okJson({ deletedEventId: eventId, version: snap.version });
    }
  );

  server.registerTool(
    'link_events',
    {
      title: 'Link / Unlink Follow-Up Events',
      description:
        'Connect or disconnect directional dependency arrows from a source event to follow-up events.',
      inputSchema: {
        sourceEventId: z.string(),
        targetEventIds: z.array(z.string()).min(1),
        mode: z.enum(['add', 'remove', 'replace']).optional().describe('Default: add'),
        decision: z
          .string()
          .max(120)
          .optional()
          .describe('Decision / condition shown on these links in the Story flow, e.g. "If the party spares the scouts"'),
      },
    },
    async ({ sourceEventId, targetEventIds, mode = 'add', decision }) => {
      let resultLinks: string[] = [];
      const snap = workspaceStore.mutateMap((current) => {
        const validIds = new Set(current.annotations.map((a) => a.id));
        if (!validIds.has(sourceEventId)) {
          throw new Error(`Source event "${sourceEventId}" not found.`);
        }
        for (const tid of targetEventIds) {
          if (tid === sourceEventId) throw new Error('Cannot link an event to itself.');
          if (!validIds.has(tid)) throw new Error(`Target event "${tid}" not found.`);
        }

        return {
          ...current,
          annotations: current.annotations.map((ann) => {
            if (ann.id !== sourceEventId) return ann;
            const prev = ann.linkedEventIds ?? [];
            if (mode === 'replace') {
              resultLinks = Array.from(new Set(targetEventIds));
            } else if (mode === 'remove') {
              const rem = new Set(targetEventIds);
              resultLinks = prev.filter((id) => !rem.has(id));
            } else {
              resultLinks = Array.from(new Set([...prev, ...targetEventIds]));
            }
            const labels = { ...(ann.linkLabels ?? {}) };
            for (const id of Object.keys(labels)) if (!resultLinks.includes(id)) delete labels[id];
            if (decision !== undefined && mode !== 'remove') {
              for (const id of targetEventIds) {
                if (decision.trim()) labels[id] = decision.trim();
                else delete labels[id];
              }
            }
            return {
              ...ann,
              linkedEventIds: resultLinks,
              linkLabels: Object.keys(labels).length ? labels : undefined,
            };
          }),
        };
      });
      return okJson({ sourceEventId, linkedEventIds: resultLinks, version: snap.version });
    }
  );

  server.registerTool(
    'batch_update_events',
    {
      title: 'Batch Update Events',
      description:
        'Perform batch operations across multiple event IDs: change status, change priority, shift scheduled turns by delta, or delete.',
      inputSchema: {
        eventIds: z.array(z.string()).min(1),
        status: StatusSchema.optional(),
        priority: PrioritySchema.optional(),
        shiftTurns: z.number().int().min(-100).max(100).optional(),
        hiddenFromPlayers: z.boolean().optional().describe('Hide from / show to players'),
        thread: z.string().max(60).optional().describe('Move to this story thread ("" removes it)'),
        delete: z.boolean().optional(),
      },
    },
    async ({ eventIds, status, priority, shiftTurns, hiddenFromPlayers, thread, delete: shouldDelete }) => {
      const idSet = new Set(eventIds);
      let affectedCount = 0;

      const snap = workspaceStore.mutateMap((current) => {
        if (shouldDelete) {
          const remaining = current.annotations.filter((a) => {
            if (idSet.has(a.id)) {
              affectedCount++;
              return false;
            }
            return true;
          });
          return {
            ...current,
            annotations: remaining.map((a) => ({
              ...a,
              linkedEventIds: (a.linkedEventIds ?? []).filter((id) => !idSet.has(id)),
            })),
          };
        }

        return {
          ...current,
          annotations: current.annotations.map((ann) => {
            if (!idSet.has(ann.id)) return ann;
            affectedCount++;
            return {
              ...ann,
              status: status ?? ann.status,
              priority: priority ?? ann.priority,
              hiddenFromPlayers:
                hiddenFromPlayers !== undefined ? hiddenFromPlayers || undefined : ann.hiddenFromPlayers,
              thread: thread !== undefined ? thread.trim() || undefined : ann.thread,
              turnActivation:
                shiftTurns !== undefined && shiftTurns !== 0
                  ? shiftTurnActivation(ann.turnActivation, shiftTurns)
                  : ann.turnActivation,
            };
          }),
        };
      });

      return okJson({ affectedCount, deleted: Boolean(shouldDelete), version: snap.version });
    }
  );

  // =========================================================================
  // 4. TIMELINE, MILESTONES & COORDINATION DIAGNOSTICS
  // =========================================================================

  server.registerTool(
    'update_timeline_config',
    {
      title: 'Update Timeline Config',
      description: 'Update the campaign timeline turn label, horizon (maxTurn), or playback speed.',
      inputSchema: {
        maxTurn: z.number().int().min(1).max(500).optional(),
        turnLabel: z.string().min(1).max(32).optional(),
        playbackSpeedMs: z.number().int().min(400).max(10000).optional(),
      },
    },
    async ({ maxTurn, turnLabel, playbackSpeedMs }) => {
      const snap = workspaceStore.mutateMap((current) => {
        const prev = current.timeline ?? DEFAULT_TIMELINE_CONFIG;
        return {
          ...current,
          timeline: {
            ...prev,
            maxTurn: maxTurn ?? prev.maxTurn,
            turnLabel: turnLabel?.trim() || prev.turnLabel,
            playbackSpeedMs: playbackSpeedMs ?? prev.playbackSpeedMs,
          },
        };
      });
      return okJson({ timeline: snap.mapData?.timeline, version: snap.version });
    }
  );

  server.registerTool(
    'set_active_turn',
    {
      title: 'Set Active Timeline Turn',
      description:
        'Scrub to a specific turn or toggle timeline filtering (All Turns vs specific turn) in the live workspace.',
      inputSchema: {
        turnFilterEnabled: z.boolean().optional(),
        currentTurn: z.number().int().min(1).optional(),
      },
    },
    async ({ turnFilterEnabled, currentTurn }) => {
      const mapData = workspaceStore.requireMap();
      const maxTurn = mapData.timeline?.maxTurn ?? DEFAULT_TIMELINE_CONFIG.maxTurn;
      const clampedTurn =
        currentTurn !== undefined ? Math.min(Math.max(1, currentTurn), maxTurn) : undefined;

      const next = workspaceStore.updateUIState(
        {
          ...(turnFilterEnabled !== undefined ? { turnFilterEnabled } : {}),
          ...(clampedTurn !== undefined ? { currentTurn: clampedTurn } : {}),
        },
        'mcp'
      );

      const effectiveTurn = next.uiState.turnFilterEnabled ? next.uiState.currentTurn : null;
      return okJson({
        uiState: next.uiState,
        activeEventsCount: mapData.annotations.filter((a) =>
          isAnnotationActiveOnTurn(a, effectiveTurn)
        ).length,
      });
    }
  );

  server.registerTool(
    'create_milestone',
    {
      title: 'Create Timeline Milestone / Phase',
      description: 'Add a named phase or milestone span to the campaign timeline.',
      inputSchema: {
        title: z.string().min(1).max(120),
        startTurn: z.number().int().min(1),
        endTurn: z.number().int().min(1).optional(),
        color: z.string().optional(),
        notes: z.string().max(1000).optional(),
      },
    },
    async ({ title, startTurn, endTurn, color, notes }) => {
      const milestone: TimelineMilestone = {
        id: `ms-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title.trim(),
        startTurn,
        endTurn: endTurn !== undefined ? Math.max(startTurn, endTurn) : undefined,
        color: color || REGION_COLOR_PALETTE[0],
        notes: notes?.trim() || undefined,
      };
      const snap = workspaceStore.mutateMap((current) => {
        const prev = current.timeline ?? DEFAULT_TIMELINE_CONFIG;
        return {
          ...current,
          timeline: {
            ...prev,
            milestones: [...prev.milestones, milestone],
          },
        };
      });
      return okJson({ created: milestone, version: snap.version });
    }
  );

  server.registerTool(
    'update_milestone',
    {
      title: 'Update Timeline Phase',
      description: 'Rename, recolor, re-span or annotate an existing timeline phase (milestone).',
      inputSchema: {
        milestoneId: z.string(),
        title: z.string().min(1).max(120).optional(),
        startTurn: z.number().int().min(1).optional(),
        endTurn: z.number().int().min(1).nullable().optional().describe('null makes it a single-turn phase'),
        color: z.string().optional(),
        notes: z.string().max(1000).optional(),
      },
    },
    async ({ milestoneId, title, startTurn, endTurn, color, notes }) => {
      let updated: TimelineMilestone | undefined;
      const snap = workspaceStore.mutateMap((current) => {
        const prev = current.timeline ?? DEFAULT_TIMELINE_CONFIG;
        const existing = prev.milestones.find((m) => m.id === milestoneId);
        if (!existing) throw new Error(`Milestone "${milestoneId}" not found.`);
        const nextStart = startTurn ?? existing.startTurn;
        const rawEnd = endTurn === null ? undefined : endTurn ?? existing.endTurn;
        updated = {
          ...existing,
          title: title?.trim() || existing.title,
          startTurn: nextStart,
          endTurn: rawEnd !== undefined ? Math.max(nextStart, rawEnd) : undefined,
          color: color ?? existing.color,
          notes: notes ?? existing.notes,
        };
        return {
          ...current,
          timeline: {
            ...prev,
            milestones: prev.milestones
              .map((m) => (m.id === milestoneId ? updated! : m))
              .sort((a, b) => a.startTurn - b.startTurn),
          },
        };
      });
      return okJson({ updated, version: snap.version });
    }
  );

  server.registerTool(
    'delete_milestone',
    {
      title: 'Delete Timeline Milestone',
      description: 'Remove a milestone or phase from the campaign timeline.',
      inputSchema: {
        milestoneId: z.string(),
      },
    },
    async ({ milestoneId }) => {
      const snap = workspaceStore.mutateMap((current) => {
        const prev = current.timeline ?? DEFAULT_TIMELINE_CONFIG;
        if (!prev.milestones.some((m) => m.id === milestoneId)) {
          throw new Error(`Milestone "${milestoneId}" not found.`);
        }
        return {
          ...current,
          timeline: {
            ...prev,
            milestones: prev.milestones.filter((m) => m.id !== milestoneId),
          },
        };
      });
      return okJson({ deletedMilestoneId: milestoneId, version: snap.version });
    }
  );

  server.registerTool(
    'get_coordination_alerts',
    {
      title: 'Run Coordination Diagnostics',
      description:
        'Analyze the campaign schedule for turn overload spikes, concurrent hex stacking, and events scheduled past the timeline horizon.',
    },
    async () => {
      const mapData = workspaceStore.requireMap();
      const alerts = getCoordinationAlerts(mapData);
      return okJson({ count: alerts.length, alerts });
    }
  );

  // =========================================================================
  // 5. REGIONS TOOLS
  // =========================================================================

  server.registerTool(
    'list_regions',
    {
      title: 'List Map Regions',
      description: 'List all painted regions with their hex IDs and event counts.',
    },
    async () => {
      const snap = workspaceStore.getSnapshot();
      const mapData = workspaceStore.requireMap();
      const activeTurn = snap.uiState.turnFilterEnabled ? snap.uiState.currentTurn : null;

      return okJson({
        count: mapData.regions.length,
        regions: mapData.regions.map((r) => {
          const hexSet = new Set(r.hexIds);
          const events = mapData.annotations.filter((a) => hexSet.has(a.hexId));
          return {
            ...r,
            hexCount: r.hexIds.length,
            totalEvents: events.length,
            activeEventsAtCurrentTurn: events.filter((e) =>
              isAnnotationActiveOnTurn(e, activeTurn)
            ).length,
          };
        }),
      });
    }
  );

  server.registerTool(
    'create_region',
    {
      title: 'Create Region',
      description: 'Create a named, colored territory region from a list of hex IDs.',
      inputSchema: {
        name: z.string().min(1).max(120),
        color: z.string().optional(),
        hexIds: z.array(z.string()).min(1),
        hiddenFromPlayers: z.boolean().optional().describe('Only the Game Master sees this region'),
      },
    },
    async ({ name, color, hexIds, hiddenFromPlayers }) => {
      const uniqueHexes = Array.from(new Set(hexIds));
      const newRegion: Region = {
        id: `reg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim(),
        color: color || REGION_COLOR_PALETTE[0],
        hexIds: uniqueHexes,
        ...(hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
      };

      const snap = workspaceStore.mutateMap((current) => {
        const validHexes = new Set(current.hexes.map((h) => h.id));
        for (const hid of uniqueHexes) {
          if (!validHexes.has(hid)) {
            throw new Error(`Hex "${hid}" does not exist on the current map.`);
          }
        }
        return {
          ...current,
          regions: [...current.regions, newRegion],
        };
      });

      return okJson({ created: newRegion, version: snap.version });
    }
  );

  server.registerTool(
    'update_region',
    {
      title: 'Update Region',
      description: 'Rename, recolor, replace hexIds, or add/remove hexes in an existing region.',
      inputSchema: {
        regionId: z.string(),
        name: z.string().min(1).max(120).optional(),
        color: z.string().optional(),
        hexIds: z.array(z.string()).optional(),
        addHexIds: z.array(z.string()).optional(),
        removeHexIds: z.array(z.string()).optional(),
        hiddenFromPlayers: z.boolean().optional().describe('Only the Game Master sees this region'),
      },
    },
    async ({ regionId, name, color, hexIds, addHexIds, removeHexIds, hiddenFromPlayers }) => {
      let updatedRegion: Region | null = null;
      const snap = workspaceStore.mutateMap((current) => {
        const idx = current.regions.findIndex((r) => r.id === regionId);
        if (idx === -1) throw new Error(`Region "${regionId}" not found.`);
        const existing = current.regions[idx];
        const validHexes = new Set(current.hexes.map((h) => h.id));

        let nextSet = new Set(hexIds ?? existing.hexIds);
        for (const hid of nextSet) {
          if (!validHexes.has(hid)) throw new Error(`Hex "${hid}" does not exist.`);
        }
        for (const hid of addHexIds ?? []) {
          if (!validHexes.has(hid)) throw new Error(`Hex "${hid}" does not exist.`);
          nextSet.add(hid);
        }
        for (const hid of removeHexIds ?? []) {
          nextSet.delete(hid);
        }

        updatedRegion = {
          ...existing,
          name: name?.trim() || existing.name,
          color: color ?? existing.color,
          hexIds: Array.from(nextSet),
          hiddenFromPlayers:
            hiddenFromPlayers !== undefined ? hiddenFromPlayers || undefined : existing.hiddenFromPlayers,
        };
        const nextRegions = [...current.regions];
        nextRegions[idx] = updatedRegion;
        return { ...current, regions: nextRegions };
      });

      return okJson({ updated: updatedRegion, version: snap.version });
    }
  );

  server.registerTool(
    'delete_region',
    {
      title: 'Delete Region',
      description: 'Delete a painted region by its regionId.',
      inputSchema: {
        regionId: z.string(),
      },
    },
    async ({ regionId }) => {
      const snap = workspaceStore.mutateMap((current) => {
        if (!current.regions.some((r) => r.id === regionId)) {
          throw new Error(`Region "${regionId}" not found.`);
        }
        return {
          ...current,
          regions: current.regions.filter((r) => r.id !== regionId),
        };
      });
      return okJson({ deletedRegionId: regionId, version: snap.version });
    }
  );

  // =========================================================================
  // 5B. REFERENCE CHARACTERS & DIALOGUE STUDIO TOOLS
  // =========================================================================

  server.registerTool(
    'list_characters',
    {
      title: 'List Reference Characters',
      description:
        'List all reference characters (cast) defined for the map, including roles, descriptions, voice presets, and GIF attachment status.',
      inputSchema: {
        includeGifUrls: z
          .boolean()
          .optional()
          .describe('Include full defaultGifUrl strings (may be base64 data URIs). Defaults to false.'),
      },
    },
    async ({ includeGifUrls = false }) => {
      const mapData = workspaceStore.requireMap();
      const chars = mapData.characters || [];
      return okJson({
        count: chars.length,
        characters: chars.map((c) => ({
          id: c.id,
          name: c.name,
          role: c.role,
          description: c.description,
          color: c.color,
          voiceName: c.voiceName ?? 'Kore',
          voiceStyle: c.voiceStyle,
          player: c.player,
          opponent: c.opponent ?? false,
          stats: c.stats,
          ...(c.stats
            ? {
                equipment: cleanEquipment(c, mapData.items || []) ?? {},
                condition: conditionOf(c),
                values: sheetValues({ ...c, stats: c.stats }, mapData.items || []),
              }
            : {}),
          inventory: getInventoryDetails(mapData, c).map(({ item, quantity }) => ({ itemId: item.id, name: item.name, quantity })),
          galleryCount: c.gallery?.length ?? 0,
          hasDefaultGif: Boolean(c.defaultGifUrl),
          ...(includeGifUrls ? { defaultGifUrl: c.defaultGifUrl } : {}),
        })),
      });
    }
  );

  server.registerTool(
    'create_character',
    {
      title: 'Create Reference Character',
      description:
        'Create a reference character with name, role, description, voice preset, and optional portrait/animated GIF URL.',
      inputSchema: {
        name: z.string().min(1).max(120),
        role: z.string().max(120).optional(),
        description: z.string().max(2000).optional(),
        color: z.string().max(32).optional(),
        defaultGifUrl: OptionalMediaUrlSchema.optional(),
        voiceName: VoiceNameSchema.optional(),
        voiceStyle: z.string().max(200).optional(),
        player: z.string().max(120).optional().describe('Person who plays this character'),
        opponent: z.boolean().optional().describe('Rival played by the Game Master'),
        condition: ConditionSchema.partial().optional().describe('Wounds, courage spent, xp, coins, training, states and notes; only the fields given change'),
        stats: CharacterStatsSchema.optional().describe('Character sheet stats (level, health, strength, dexterity, cunning, baseDie)'),
        gallery: z.array(MediaUrlSchema).max(24).optional().describe('Extra reference images'),
        inventory: z.array(InventoryEntrySchema).max(200).optional().describe('Items carried (Compendium item ids)'),
      },
    },
    async (args) => {
      const newChar: ReferenceCharacter = {
        id: `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: args.name.trim(),
        role: args.role?.trim() || undefined,
        description: args.description?.trim() || undefined,
        color: args.color?.trim() || REGION_COLOR_PALETTE[0],
        defaultGifUrl: args.defaultGifUrl?.trim() || undefined,
        voiceName: args.voiceName ?? 'Kore',
        voiceStyle: args.voiceStyle?.trim() || undefined,
        stats: args.stats ? normalizeStats(args.stats) : undefined,
        player: args.player?.trim() || undefined,
        opponent: args.opponent || undefined,
        condition: args.condition ? normalizeCondition(args.condition) : undefined,
        gallery: args.gallery ?? [],
        inventory: [],
      };
      const snap = workspaceStore.mutateMap((current) => {
        const next = { ...current, characters: [...(current.characters || []), newChar] };
        return args.inventory ? setInventory(next, newChar.id, args.inventory) : next;
      });
      return okJson({ created: { ...newChar, defaultGifUrl: undefined, hasDefaultGif: Boolean(newChar.defaultGifUrl) }, version: snap.version });
    }
  );

  server.registerTool(
    'update_character',
    {
      title: 'Update Reference Character',
      description: 'Update an existing reference character by characterId.',
      inputSchema: {
        characterId: z.string(),
        name: z.string().min(1).max(120).optional(),
        role: z.string().max(120).optional(),
        description: z.string().max(2000).optional(),
        color: z.string().max(32).optional(),
        defaultGifUrl: OptionalMediaUrlSchema.optional(),
        voiceName: VoiceNameSchema.optional(),
        voiceStyle: z.string().max(200).optional(),
        player: z.string().max(120).optional().describe('Person who plays this character'),
        opponent: z.boolean().optional().describe('Rival played by the Game Master'),
        condition: ConditionSchema.partial().optional().describe('Wounds, courage spent, xp, coins, training, states and notes; only the fields given change'),
        stats: CharacterStatsSchema.nullable().optional().describe('Replace the stats; null removes the character sheet'),
        gallery: z.array(MediaUrlSchema).max(24).optional().describe('Replace the gallery'),
        inventory: z
          .array(InventoryEntrySchema)
          .max(200)
          .optional()
          .describe('Replace the whole inventory (use change_inventory to add or take single items)'),
      },
    },
    async (args) => {
      const holder: { updated?: ReferenceCharacter } = {};
      const snap = workspaceStore.mutateMap((current) => {
        const list = current.characters || [];
        const idx = list.findIndex((c) => c.id === args.characterId);
        if (idx === -1) {
          throw new Error(`Character "${args.characterId}" not found.`);
        }
        const existing = list[idx];
        const nextChar: ReferenceCharacter = {
          ...existing,
          name: args.name !== undefined ? args.name.trim() : existing.name,
          role: args.role !== undefined ? args.role.trim() || undefined : existing.role,
          description:
            args.description !== undefined
              ? args.description.trim() || undefined
              : existing.description,
          color: args.color !== undefined ? args.color.trim() : existing.color,
          defaultGifUrl:
            args.defaultGifUrl !== undefined
              ? args.defaultGifUrl.trim() || undefined
              : existing.defaultGifUrl,
          voiceName: args.voiceName ?? existing.voiceName,
          voiceStyle:
            args.voiceStyle !== undefined
              ? args.voiceStyle.trim() || undefined
              : existing.voiceStyle,
          stats: args.stats === null ? undefined : args.stats ? normalizeStats(args.stats) : existing.stats,
          gallery: args.gallery ?? existing.gallery,
          player: args.player !== undefined ? args.player.trim() || undefined : existing.player,
          opponent: args.opponent ?? existing.opponent,
          condition: args.condition ? normalizeCondition({ ...existing.condition, ...args.condition }) : existing.condition,
        };
        const nextChars = [...list];
        nextChars[idx] = nextChar;
        const next = { ...current, characters: nextChars };
        const withInventory = args.inventory ? setInventory(next, nextChar.id, args.inventory) : next;
        holder.updated = withInventory.characters!.find((c) => c.id === nextChar.id);
        return withInventory;
      });
      const updated = holder.updated!;
      return okJson({
        updated: {
          ...updated,
          defaultGifUrl: undefined,
          hasDefaultGif: Boolean(updated.defaultGifUrl),
        },
        version: snap.version,
      });
    }
  );

  server.registerTool(
    'delete_character',
    {
      title: 'Delete Reference Character',
      description: 'Delete a reference character and unlink its characterId from dialogue lines.',
      inputSchema: {
        characterId: z.string(),
      },
    },
    async ({ characterId }) => {
      const snap = workspaceStore.mutateMap((current) => {
        if (!(current.characters || []).some((c) => c.id === characterId)) {
          throw new Error(`Character "${characterId}" not found.`);
        }
        return {
          ...current,
          characters: (current.characters || []).filter((c) => c.id !== characterId),
          annotations: current.annotations.map((ann) =>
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
      return okJson({ deletedCharacterId: characterId, version: snap.version });
    }
  );

  server.registerTool(
    'list_dialogues',
    {
      title: 'List Linear Story & Event Dialogues',
      description:
        'List all map events that have attached dialogues, ordered by their linear story sequence (#1, #2, #3...).',
      inputSchema: {
        includeMediaUrls: z
          .boolean()
          .optional()
          .describe('Include full GIF/audio URLs or data URIs in the output (default false).'),
      },
    },
    async ({ includeMediaUrls = false }) => {
      const mapData = workspaceStore.requireMap();
      const ordered = getLinearDialogueEvents(mapData);
      return okJson({
        count: ordered.length,
        dialogues: ordered.map((ann, idx) => {
          const d = ann.dialogue!;
          return {
            eventId: ann.id,
            hexId: ann.hexId,
            eventLabel: getAnnotationLabel(ann),
            linearOrder: d.linearOrder ?? idx + 1,
            title: d.title || getAnnotationLabel(ann),
            lineCount: d.lines.length,
            hasSceneGif: Boolean(d.sceneGifUrl),
            hasAudioTrack: Boolean(d.audioTrackUrl),
            audioTrackName: d.audioTrackName,
            fullScriptText: d.fullScriptText,
            lines: d.lines.map((l) => ({
              id: l.id,
              order: l.order,
              characterId: l.characterId,
              speakerName: l.speakerName,
              text: l.text,
              emotion: l.emotion,
              hasGif: Boolean(l.gifUrl),
              hasAudio: Boolean(l.audioUrl),
              durationSec: l.durationSec,
              ...(includeMediaUrls ? { gifUrl: l.gifUrl, audioUrl: l.audioUrl } : {}),
            })),
            ...(includeMediaUrls
              ? { sceneGifUrl: d.sceneGifUrl, audioTrackUrl: d.audioTrackUrl }
              : {}),
          };
        }),
      });
    }
  );

  server.registerTool(
    'set_event_dialogue',
    {
      title: 'Set / Replace Event Dialogue Sequence',
      description:
        'Create or update the dialogue sequence on a map event, including its linear story order, scene GIF, separate audio track, stored text transcript, and dialogue lines.',
      inputSchema: {
        eventId: z.string(),
        title: z.string().max(160).optional(),
        linearOrder: z.number().int().min(1).optional(),
        sceneGifUrl: OptionalMediaUrlSchema.optional(),
        audioTrackUrl: OptionalMediaUrlSchema.optional(),
        audioTrackName: z.string().max(120).optional(),
        fullScriptText: z.string().max(20000).optional(),
        lines: z.array(DialogueLineInputSchema).optional(),
        focusOnMap: z.boolean().optional().describe('Open this dialogue in the Story workspace (Play mode)'),
      },
    },
    async (args) => {
      let savedDialogue: DialogueSequence | undefined;
      let targetHexId = '';

      const snap = workspaceStore.mutateMap((current) => {
        const idx = current.annotations.findIndex((a) => a.id === args.eventId);
        if (idx === -1) {
          throw new Error(`Event "${args.eventId}" not found.`);
        }
        const existingAnn = current.annotations[idx];
        targetHexId = existingAnn.hexId;
        const prev = existingAnn.dialogue;
        const validChars = new Map((current.characters || []).map((c) => [c.id, c]));

        const nextLines: DialogueLine[] = args.lines
          ? args.lines.map((item, i) => {
              if (item.characterId && !validChars.has(item.characterId)) {
                throw new Error(`Character "${item.characterId}" does not exist.`);
              }
              return {
                id: item.id || `dl-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
                order: item.order ?? i + 1,
                characterId: item.characterId,
                speakerName: item.speakerName.trim(),
                text: item.text.trim(),
                emotion: item.emotion?.trim() || 'neutral',
                gifUrl: item.gifUrl?.trim() || undefined,
                audioUrl: item.audioUrl?.trim() || undefined,
                durationSec: item.durationSec ?? 4,
              };
            })
          : prev?.lines ?? [];

        const rawSeq: DialogueSequence = {
          title:
            args.title !== undefined
              ? args.title.trim() || getAnnotationLabel(existingAnn)
              : prev?.title || getAnnotationLabel(existingAnn),
          linearOrder:
            args.linearOrder ?? prev?.linearOrder ?? getNextLinearOrder(current),
          sceneGifUrl:
            args.sceneGifUrl !== undefined
              ? args.sceneGifUrl.trim() || undefined
              : prev?.sceneGifUrl,
          audioTrackUrl:
            args.audioTrackUrl !== undefined
              ? args.audioTrackUrl.trim() || undefined
              : prev?.audioTrackUrl,
          audioTrackName:
            args.audioTrackName !== undefined
              ? args.audioTrackName.trim() || undefined
              : prev?.audioTrackName,
          fullScriptText:
            args.fullScriptText !== undefined
              ? args.fullScriptText
              : nextLines.length > 0
              ? nextLines.map((l) => `${l.speakerName}: ${l.text}`).join('\n')
              : prev?.fullScriptText || '',
          lines: nextLines,
        };

        savedDialogue =
          args.fullScriptText !== undefined
            ? rawSeq
            : { ...rawSeq, fullScriptText: syncDialogueFullText(rawSeq) };

        const nextAnnotations = [...current.annotations];
        nextAnnotations[idx] = { ...existingAnn, dialogue: savedDialogue };
        return { ...current, annotations: nextAnnotations };
      });

      if (args.focusOnMap && targetHexId) {
        workspaceStore.updateUIState(
          {
            view: View.Story,
            storyMode: 'player',
            focusedHexId: targetHexId,
            focusedEventId: args.eventId,
            focusedDialogueEventId: args.eventId,
            activeDialogueLineIndex: 0,
          },
          'mcp'
        );
      }

      return okJson({
        eventId: args.eventId,
        linearOrder: savedDialogue?.linearOrder,
        title: savedDialogue?.title,
        lineCount: savedDialogue?.lines.length ?? 0,
        version: snap.version,
      });
    }
  );

  server.registerTool(
    'add_dialogue_line',
    {
      title: 'Add Dialogue Line to Event',
      description:
        'Append or insert a single character dialogue line (with optional character reference, emotion, GIF override, and line audio) into an event.',
      inputSchema: {
        eventId: z.string(),
        characterId: z.string().optional(),
        speakerName: z.string().max(120).optional(),
        text: z.string().min(1).max(2000),
        emotion: z.string().max(48).optional(),
        gifUrl: OptionalMediaUrlSchema.optional(),
        audioUrl: OptionalMediaUrlSchema.optional(),
        durationSec: z.number().min(1).max(60).optional(),
        insertAtOrder: z.number().int().min(1).optional(),
      },
    },
    async (args) => {
      let createdLine: DialogueLine | null = null;
      const snap = workspaceStore.mutateMap((current) => {
        const idx = current.annotations.findIndex((a) => a.id === args.eventId);
        if (idx === -1) throw new Error(`Event "${args.eventId}" not found.`);
        const ann = current.annotations[idx];
        const char = args.characterId
          ? (current.characters || []).find((c) => c.id === args.characterId)
          : undefined;
        if (args.characterId && !char) {
          throw new Error(`Character "${args.characterId}" not found.`);
        }

        const speaker = args.speakerName?.trim() || char?.name || 'Narrator';
        const existingSeq: DialogueSequence = ann.dialogue ?? {
          title: getAnnotationLabel(ann),
          linearOrder: getNextLinearOrder(current),
          lines: [],
        };

        const newLine: DialogueLine = {
          id: `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          order: existingSeq.lines.length + 1,
          characterId: char?.id,
          speakerName: speaker,
          text: args.text.trim(),
          emotion: args.emotion?.trim() || 'neutral',
          gifUrl: args.gifUrl?.trim() || undefined,
          audioUrl: args.audioUrl?.trim() || undefined,
          durationSec: args.durationSec ?? 4,
        };
        createdLine = newLine;

        const nextLines = [...existingSeq.lines];
        if (args.insertAtOrder !== undefined) {
          const insertPos = Math.max(0, Math.min(nextLines.length, args.insertAtOrder - 1));
          nextLines.splice(insertPos, 0, newLine);
        } else {
          nextLines.push(newLine);
        }

        const reindexed = nextLines.map((l, i) => ({ ...l, order: i + 1 }));
        const draftSeq: DialogueSequence = { ...existingSeq, lines: reindexed };
        const nextDialogue: DialogueSequence = {
          ...draftSeq,
          fullScriptText: syncDialogueFullText(draftSeq),
        };

        const nextAnnotations = [...current.annotations];
        nextAnnotations[idx] = { ...ann, dialogue: nextDialogue };
        return { ...current, annotations: nextAnnotations };
      });

      return okJson({ eventId: args.eventId, addedLine: createdLine, version: snap.version });
    }
  );

  server.registerTool(
    'update_dialogue_line',
    {
      title: 'Update Dialogue Line',
      description: 'Edit a specific line inside an event dialogue sequence.',
      inputSchema: {
        eventId: z.string(),
        lineId: z.string(),
        characterId: z.string().nullable().optional(),
        speakerName: z.string().min(1).max(120).optional(),
        text: z.string().min(1).max(2000).optional(),
        emotion: z.string().max(48).optional(),
        gifUrl: OptionalMediaUrlSchema.optional(),
        audioUrl: OptionalMediaUrlSchema.optional(),
        durationSec: z.number().min(1).max(60).optional(),
      },
    },
    async (args) => {
      let updatedLine: DialogueLine | null = null;
      const snap = workspaceStore.mutateMap((current) => {
        const idx = current.annotations.findIndex((a) => a.id === args.eventId);
        if (idx === -1) throw new Error(`Event "${args.eventId}" not found.`);
        const ann = current.annotations[idx];
        if (!ann.dialogue) throw new Error(`Event "${args.eventId}" has no dialogue yet.`);
        const lineIdx = ann.dialogue.lines.findIndex((l) => l.id === args.lineId);
        if (lineIdx === -1) throw new Error(`Dialogue line "${args.lineId}" not found.`);

        const char =
          args.characterId && args.characterId !== null
            ? (current.characters || []).find((c) => c.id === args.characterId)
            : undefined;
        if (args.characterId && !char) {
          throw new Error(`Character "${args.characterId}" not found.`);
        }

        const existingLine = ann.dialogue.lines[lineIdx];
        updatedLine = {
          ...existingLine,
          characterId:
            args.characterId === null
              ? undefined
              : args.characterId !== undefined
              ? args.characterId
              : existingLine.characterId,
          speakerName:
            args.speakerName !== undefined
              ? args.speakerName.trim()
              : char
              ? char.name
              : existingLine.speakerName,
          text: args.text !== undefined ? args.text.trim() : existingLine.text,
          emotion: args.emotion !== undefined ? args.emotion.trim() : existingLine.emotion,
          gifUrl:
            args.gifUrl !== undefined ? args.gifUrl.trim() || undefined : existingLine.gifUrl,
          audioUrl:
            args.audioUrl !== undefined ? args.audioUrl.trim() || undefined : existingLine.audioUrl,
          durationSec: args.durationSec ?? existingLine.durationSec,
        };

        const nextLines = [...ann.dialogue.lines];
        nextLines[lineIdx] = updatedLine;
        const draftSeq: DialogueSequence = { ...ann.dialogue, lines: nextLines };
        const nextDialogue: DialogueSequence = {
          ...draftSeq,
          fullScriptText: syncDialogueFullText(draftSeq),
        };

        const nextAnnotations = [...current.annotations];
        nextAnnotations[idx] = { ...ann, dialogue: nextDialogue };
        return { ...current, annotations: nextAnnotations };
      });

      return okJson({ eventId: args.eventId, updatedLine, version: snap.version });
    }
  );

  server.registerTool(
    'delete_dialogue_line',
    {
      title: 'Delete Dialogue Line',
      description: 'Remove a single line from an event dialogue and reindex line numbers.',
      inputSchema: {
        eventId: z.string(),
        lineId: z.string(),
      },
    },
    async ({ eventId, lineId }) => {
      const snap = workspaceStore.mutateMap((current) => {
        const idx = current.annotations.findIndex((a) => a.id === eventId);
        if (idx === -1) throw new Error(`Event "${eventId}" not found.`);
        const ann = current.annotations[idx];
        if (!ann.dialogue) throw new Error(`Event "${eventId}" has no dialogue.`);
        if (!ann.dialogue.lines.some((l) => l.id === lineId)) {
          throw new Error(`Dialogue line "${lineId}" not found.`);
        }

        const remaining = ann.dialogue.lines
          .filter((l) => l.id !== lineId)
          .map((l, i) => ({ ...l, order: i + 1 }));
        const draftSeq: DialogueSequence = { ...ann.dialogue, lines: remaining };
        const nextDialogue: DialogueSequence = {
          ...draftSeq,
          fullScriptText: syncDialogueFullText(draftSeq),
        };
        const nextAnnotations = [...current.annotations];
        nextAnnotations[idx] = { ...ann, dialogue: nextDialogue };
        return { ...current, annotations: nextAnnotations };
      });
      return okJson({ eventId, deletedLineId: lineId, version: snap.version });
    }
  );

  server.registerTool(
    'delete_event_dialogue',
    {
      title: 'Delete Event Dialogue',
      description: 'Remove the entire dialogue sequence attached to an event.',
      inputSchema: {
        eventId: z.string(),
      },
    },
    async ({ eventId }) => {
      const prevUi = workspaceStore.getSnapshot().uiState;
      const snap = workspaceStore.mutateMap(
        (current) => {
          const idx = current.annotations.findIndex((a) => a.id === eventId);
          if (idx === -1) throw new Error(`Event "${eventId}" not found.`);
          const nextAnnotations = [...current.annotations];
          nextAnnotations[idx] = { ...current.annotations[idx], dialogue: undefined };
          return { ...current, annotations: nextAnnotations };
        },
        'mcp',
        prevUi.focusedDialogueEventId === eventId
          ? { focusedDialogueEventId: null, activeDialogueLineIndex: null }
          : undefined
      );
      return okJson({ clearedDialogueEventId: eventId, version: snap.version });
    }
  );

  server.registerTool(
    'reorder_linear_dialogues',
    {
      title: 'Reorder Linear Story Dialogues',
      description:
        'Set the canonical linear story order (#1, #2, #3...) across events that have dialogues.',
      inputSchema: {
        orderedEventIds: z.array(z.string()).min(1),
      },
    },
    async ({ orderedEventIds }) => {
      let resultingOrder: Array<{ eventId: string; linearOrder: number; title: string }> = [];
      const snap = workspaceStore.mutateMap((current) => {
        const annMap = new Map(current.annotations.map((a) => [a.id, a]));
        for (const eid of orderedEventIds) {
          const ann = annMap.get(eid);
          if (!ann) throw new Error(`Event "${eid}" not found.`);
          if (!hasEventDialogue(ann)) {
            throw new Error(`Event "${eid}" has no dialogue to include in linear story order.`);
          }
        }

        const currentLinear = getLinearDialogueEvents(current).map((a) => a.id);
        const explicitSet = new Set(orderedEventIds);
        const finalOrderIds = [
          ...orderedEventIds,
          ...currentLinear.filter((id) => !explicitSet.has(id)),
        ];
        const orderIndex = new Map(finalOrderIds.map((id, i) => [id, i + 1]));

        const nextAnnotations = current.annotations.map((ann) => {
          const nextOrder = orderIndex.get(ann.id);
          if (!nextOrder || !ann.dialogue) return ann;
          return {
            ...ann,
            dialogue: {
              ...ann.dialogue,
              linearOrder: nextOrder,
            },
          };
        });

        const nextMap = { ...current, annotations: nextAnnotations };
        resultingOrder = getLinearDialogueEvents(nextMap).map((a) => ({
          eventId: a.id,
          linearOrder: a.dialogue?.linearOrder ?? 1,
          title: a.dialogue?.title || getAnnotationLabel(a),
        }));
        return nextMap;
      });

      return okJson({ orderedDialogues: resultingOrder, version: snap.version });
    }
  );

  server.registerTool(
    'focus_dialogue',
    {
      title: 'Focus Story Beat / Line',
      description:
        'Open the Story workspace (Play mode) on an event dialogue and optional line index, optionally starting auto-play; pass eventId: null to stop and return to the Map.',
      inputSchema: {
        eventId: z.string().nullable(),
        lineIndex: z.number().int().min(0).nullable().optional(),
        mode: StoryModeSchema.optional().describe('Story mode to open (default player)'),
        autoPlay: z.boolean().optional().describe('Start/stop automatic line-by-line playback'),
      },
    },
    async ({ eventId, lineIndex = 0, mode = 'player', autoPlay }) => {
      if (eventId === null) {
        const next = workspaceStore.updateUIState(
          {
            view: View.Editor,
            focusedDialogueEventId: null,
            activeDialogueLineIndex: null,
            storyAutoPlay: false,
          },
          'mcp'
        );
        return okJson({ uiState: next.uiState, version: next.version });
      }
      const mapData = workspaceStore.requireMap();
      const ann = mapData.annotations.find((a) => a.id === eventId);
      if (!ann) throw new Error(`Event "${eventId}" not found.`);

      const next = workspaceStore.updateUIState(
        {
          view: View.Story,
          storyMode: mode,
          focusedHexId: ann.hexId,
          focusedEventId: ann.id,
          focusedDialogueEventId: ann.id,
          activeDialogueLineIndex: lineIndex ?? 0,
          ...(autoPlay !== undefined ? { storyAutoPlay: autoPlay } : {}),
        },
        'mcp'
      );
      return okJson({ uiState: next.uiState, version: next.version });
    }
  );

  server.registerTool(
    'generate_ai_dialogue',
    {
      title: 'Generate AI Dialogue Script from Reference Characters',
      description:
        'Use Gemini to write a structured event dialogue grounded in reference characters and map location, optionally applying it directly to the event.',
      inputSchema: {
        eventId: z.string(),
        prompt: z.string().max(1000).optional(),
        lineCount: z.number().int().min(1).max(12).optional(),
        tone: z.string().max(120).optional(),
        language: z.string().max(64).optional(),
        characterIds: z.array(z.string()).optional(),
        applyToEvent: z.boolean().optional().describe('Attach the generated dialogue to the event (default true)'),
      },
    },
    async ({
      eventId,
      prompt,
      lineCount,
      tone,
      language,
      characterIds,
      applyToEvent = true,
    }) => {
      const mapData = workspaceStore.requireMap();
      const ann = mapData.annotations.find((a) => a.id === eventId);
      if (!ann) throw new Error(`Event "${eventId}" not found.`);

      const allChars = mapData.characters || [];
      const selectedChars = characterIds?.length
        ? allChars.filter((c) => characterIds.includes(c.id))
        : allChars;
      const regionNames = mapData.regions
        .filter((r) => r.hexIds.includes(ann.hexId))
        .map((r) => r.name);

      const generated = await generateAiDialogueScript({
        eventTitle: getAnnotationLabel(ann),
        eventNotes: ann.text,
        eventCategory: ann.category,
        hexId: ann.hexId,
        regionNames,
        characters: selectedChars,
        prompt,
        lineCount,
        tone,
        language,
      });

      if (!applyToEvent) {
        return okJson({ eventId, applied: false, ...generated });
      }

      let linearOrder = 1;
      const snap = workspaceStore.mutateMap((current) => {
        const idx = current.annotations.findIndex((a) => a.id === eventId);
        if (idx === -1) throw new Error(`Event "${eventId}" not found.`);
        const existing = current.annotations[idx];
        linearOrder = existing.dialogue?.linearOrder ?? getNextLinearOrder(current);
        const nextDialogue: DialogueSequence = {
          ...existing.dialogue,
          title: generated.title,
          linearOrder,
          lines: generated.lines,
          fullScriptText: generated.fullScriptText,
        };
        const nextAnnotations = [...current.annotations];
        nextAnnotations[idx] = { ...existing, dialogue: nextDialogue };
        return { ...current, annotations: nextAnnotations };
      });

      return okJson({
        eventId,
        applied: true,
        linearOrder,
        title: generated.title,
        lines: generated.lines,
        fullScriptText: generated.fullScriptText,
        version: snap.version,
      });
    }
  );

  server.registerTool(
    'generate_ai_gif',
    {
      title: 'Generate AI Animated GIF',
      description:
        'Generate a real looping animated GIF (rasterized server-side via Gemini multi-frame SVG -> Resvg -> gifenc) for a reference character, event scene, or dialogue line.',
      inputSchema: {
        prompt: z.string().min(3).max(800),
        target: z.enum(['character', 'scene', 'line']).optional(),
        characterId: z.string().optional(),
        eventId: z.string().optional(),
        lineId: z.string().optional(),
        frameCount: z.number().int().min(3).max(6).optional(),
        frameDelayMs: z.number().int().min(100).max(800).optional(),
        applyToTarget: z
          .boolean()
          .optional()
          .describe('Automatically attach the generated GIF to characterId or eventId/lineId (default true)'),
      },
    },
    async ({
      prompt,
      target = 'character',
      characterId,
      eventId,
      lineId,
      frameCount,
      frameDelayMs,
      applyToTarget = true,
    }) => {
      const mapData = workspaceStore.requireMap();
      const char = characterId
        ? (mapData.characters || []).find((c) => c.id === characterId)
        : undefined;
      if (characterId && !char) {
        throw new Error(`Character "${characterId}" not found.`);
      }

      const generated = await generateAiAnimatedGif({
        prompt,
        target,
        character: char,
        frameCount,
        frameDelayMs,
      });

      let appliedTo: string | null = null;
      let version = workspaceStore.getSnapshot().version;

      if (applyToTarget) {
        if (characterId && target === 'character') {
          const snap = workspaceStore.mutateMap((current) => ({
            ...current,
            characters: (current.characters || []).map((c) =>
              c.id === characterId ? { ...c, defaultGifUrl: generated.gifDataUrl } : c
            ),
          }));
          version = snap.version;
          appliedTo = `character:${characterId}`;
        } else if (eventId) {
          const snap = workspaceStore.mutateMap((current) => {
            const idx = current.annotations.findIndex((a) => a.id === eventId);
            if (idx === -1) throw new Error(`Event "${eventId}" not found.`);
            const ann = current.annotations[idx];
            const seq: DialogueSequence = ann.dialogue ?? {
              title: getAnnotationLabel(ann),
              linearOrder: getNextLinearOrder(current),
              lines: [],
            };
            const updatedSeq: DialogueSequence =
              lineId && seq.lines.some((l) => l.id === lineId)
                ? {
                    ...seq,
                    lines: seq.lines.map((l) =>
                      l.id === lineId ? { ...l, gifUrl: generated.gifDataUrl } : l
                    ),
                  }
                : { ...seq, sceneGifUrl: generated.gifDataUrl };

            const nextAnnotations = [...current.annotations];
            nextAnnotations[idx] = { ...ann, dialogue: updatedSeq };
            return { ...current, annotations: nextAnnotations };
          });
          version = snap.version;
          appliedTo = lineId ? `line:${lineId}` : `event:${eventId}:scene`;
        }
      }

      return okJson({
        appliedTo,
        width: generated.width,
        height: generated.height,
        frameCount: generated.frameCount,
        gifByteLength: generated.gifDataUrl.length,
        ...(appliedTo ? {} : { gifDataUrl: generated.gifDataUrl }),
        version,
      });
    }
  );

  server.registerTool(
    'generate_ai_dialogue_audio',
    {
      title: 'Generate AI Speech Audio Track',
      description:
        'Synthesize a WAV voice track for an event dialogue, individual line, or custom text using Gemini TTS and character voice presets.',
      inputSchema: {
        eventId: z.string().optional(),
        lineId: z.string().optional(),
        text: z.string().max(10000).optional(),
        voiceName: VoiceNameSchema.optional(),
        style: z.string().max(200).optional(),
        audioTrackName: z.string().max(120).optional(),
        applyToEvent: z
          .boolean()
          .optional()
          .describe('Attach the synthesized WAV audio to the event or line (default true when eventId is supplied)'),
      },
    },
    async ({
      eventId,
      lineId,
      text,
      voiceName,
      style,
      audioTrackName,
      applyToEvent = true,
    }) => {
      const mapData = workspaceStore.requireMap();
      const ann = eventId ? mapData.annotations.find((a) => a.id === eventId) : undefined;
      if (eventId && !ann) throw new Error(`Event "${eventId}" not found.`);

      let linesToSpeak = ann?.dialogue?.lines;
      if (lineId && linesToSpeak) {
        const single = linesToSpeak.find((l) => l.id === lineId);
        if (!single) throw new Error(`Dialogue line "${lineId}" not found.`);
        linesToSpeak = [single];
      }

      const scriptFallback = text?.trim() || ann?.dialogue?.fullScriptText;
      const generated = await generateAiSpeechAudio({
        text: scriptFallback,
        lines: linesToSpeak,
        characters: mapData.characters || [],
        voiceName,
        style,
      });

      let appliedTo: string | null = null;
      let version = workspaceStore.getSnapshot().version;

      if (applyToEvent && eventId) {
        const snap = workspaceStore.mutateMap((current) => {
          const idx = current.annotations.findIndex((a) => a.id === eventId);
          if (idx === -1) throw new Error(`Event "${eventId}" not found.`);
          const target = current.annotations[idx];
          const seq: DialogueSequence = target.dialogue ?? {
            title: getAnnotationLabel(target),
            linearOrder: getNextLinearOrder(current),
            lines: [],
            fullScriptText: scriptFallback || '',
          };

          const updatedSeq: DialogueSequence =
            lineId && seq.lines.some((l) => l.id === lineId)
              ? {
                  ...seq,
                  lines: seq.lines.map((l) =>
                    l.id === lineId ? { ...l, audioUrl: generated.audioDataUrl } : l
                  ),
                }
              : {
                  ...seq,
                  audioTrackUrl: generated.audioDataUrl,
                  audioTrackName: audioTrackName?.trim() || 'AI Voice Track.wav',
                };

          const nextAnnotations = [...current.annotations];
          nextAnnotations[idx] = { ...target, dialogue: updatedSeq };
          return { ...current, annotations: nextAnnotations };
        });
        version = snap.version;
        appliedTo = lineId ? `line:${lineId}` : `event:${eventId}:track`;
      }

      return okJson({
        appliedTo,
        mimeType: generated.mimeType,
        audioByteLength: generated.audioDataUrl.length,
        ...(appliedTo ? {} : { audioDataUrl: generated.audioDataUrl }),
        version,
      });
    }
  );

  // =========================================================================
  // 6. EXPORT TOOLS
  // =========================================================================

  // =========================================================================
  // STORY FLOW, GAME SESSION (players) & LANGUAGE
  // =========================================================================

  server.registerTool(
    'get_story_flow',
    {
      title: 'Read Story Flow',
      description:
        'The Timeline › Story flow diagram: story threads (lanes), events by turn (nodes) and follow-up links with their decisions (edges). Merge nodes = several threads/events lead into it; branch nodes = decision points where the story diverges. Optionally returns Mermaid source.',
      inputSchema: {
        includeHidden: z.boolean().optional().describe('Include events hidden from players (default true)'),
        format: z.enum(['json', 'mermaid']).optional().describe('Default json'),
        open: z.boolean().optional().describe('Also show the Story flow tab in the browser'),
      },
    },
    async ({ includeHidden = true, format = 'json', open }) => {
      const mapData = workspaceStore.requireMap();
      const flow = buildStoryFlow(mapData, { includeHidden });
      if (open) workspaceStore.updateUIState({ view: View.Timeline, timelineTab: 'flow' }, 'mcp');
      if (format === 'mermaid') return { content: [{ type: 'text' as const, text: storyFlowToMermaid(flow) }] };
      return okJson({
        ...flow,
        merges: flow.nodes.filter((n) => n.isMerge).map((n) => n.eventId),
        branches: flow.nodes.filter((n) => n.isBranch).map((n) => n.eventId),
      });
    }
  );

  server.registerTool(
    'get_session',
    {
      title: 'Read Game Session',
      description:
        'Room code players use to join, the join link path, and the players at the table (name, connected). Same as the "Room" button in the header.',
      inputSchema: {},
    },
    async () => {
      const info = await sessionCall('/api/session');
      return okJson({ ...info, joinPath: `/?room=${info.roomCode}` });
    }
  );

  server.registerTool(
    'rotate_room_code',
    {
      title: 'New Room Code',
      description:
        'Generate a new room code. Every player currently at the table is disconnected and must join again with the new code. Not undoable.',
      inputSchema: {},
    },
    async () => okJson(await sessionCall('/api/session/rotate', 'POST'))
  );

  server.registerTool(
    'remove_player',
    {
      title: 'Remove Player',
      description: 'Disconnect one player from the table (they can join again while the room code is the same).',
      inputSchema: { playerId: z.string() },
    },
    async ({ playerId }) => okJson(await sessionCall(`/api/session/players/${encodeURIComponent(playerId)}`, 'DELETE'))
  );

  server.registerTool(
    'get_player_view',
    {
      title: 'Preview Player View',
      description:
        'Exactly what players receive right now (or on another turn): the Game Master\'s turn, active phase, visible regions and the events that are active on that turn and not hidden from players. Use it to check visibility before advancing the turn.',
      inputSchema: {
        turn: z.number().int().min(1).optional().describe('Preview another turn (default: current turn)'),
      },
    },
    async ({ turn }) => {
      const snap = workspaceStore.getSnapshot();
      const state = buildPlayerTableState(
        snap.mapData,
        { ...snap.uiState, currentTurn: turn ?? snap.uiState.currentTurn },
        snap.version,
        sessionStore.getRoomCode()
      );
      const map = state.map;
      const hiddenCount = (snap.mapData?.annotations.length ?? 0) - (map?.annotations.length ?? 0);
      return okJson({
        currentTurn: state.currentTurn,
        activePhase: state.activePhase,
        mapName: map?.name ?? null,
        visibleRegions: map?.regions.map((r) => ({ id: r.id, name: r.name })) ?? [],
        visibleEvents:
          map?.annotations.map((a) => ({ id: a.id, hexId: a.hexId, title: getAnnotationLabel(a), category: a.category })) ?? [],
        notVisibleCount: hiddenCount,
      });
    }
  );

  server.registerTool(
    'set_language',
    {
      title: 'Set Interface Language',
      description: `Interface language of the Game Master's browsers: ${LOCALES.map((l) => `${l.code} (${l.label})`).join(', ')}, or "auto" to follow each browser. Players choose their own language.`,
      inputSchema: {
        locale: z.enum(['auto', ...LOCALES.map((l) => l.code)] as [string, ...string[]]),
      },
    },
    async ({ locale }) => {
      const next = workspaceStore.updateUIState({ locale: locale === 'auto' ? '' : locale }, 'mcp');
      return okJson({ locale: next.uiState.locale || 'auto', available: LOCALES.map((l) => l.code) });
    }
  );

  server.registerTool(
    'export_map',
    {
      title: 'Export Map Data',
      description:
        'Export the active hex map like the Export workspace: full project JSON, rendered PNG image (with layer options), Markdown campaign legend, CSV event schedule, Markdown cast & dialogues script, the Story flow as a Mermaid diagram, the written story (chapters) as Markdown, or the Compendium (items, character sheets, rules) as Markdown.',
      inputSchema: {
        format: z.enum([
          'json',
          'png',
          'markdown',
          'csv',
          'dialogues_markdown',
          'story_flow_mermaid',
          'story_markdown',
          'compendium_markdown',
        ]),
        includeImageInJson: z
          .boolean()
          .optional()
          .describe('Include the base64/SVG image string when format is json (default true)'),
        png: z
          .object({
            includeGrid: z.boolean().optional(),
            includeCoordinates: z.boolean().optional(),
            includeRegions: z.boolean().optional(),
            includeRegionFills: z.boolean().optional(),
            includeEvents: z.boolean().optional(),
            includeEventLinks: z.boolean().optional(),
            includeStoryPath: z.boolean().optional(),
            turn: z.number().int().min(1).nullable().optional().describe('Only events active on this turn'),
            width: z.number().int().min(200).max(4096).optional().describe('Output width in px'),
          })
          .optional()
          .describe('PNG render layers (Export > PNG render layers)'),
      },
    },
    async ({ format, includeImageInJson = true, png }) => {
      const open = workspaceStore.requireMap();
      const mapData = format === 'png' || (format === 'json' && includeImageInJson) ? withBoardImage(open) : open;
      if (format === 'png') {
        const buffer = renderMapPng(mapData, png ?? {});
        return {
          content: [
            { type: 'image' as const, data: buffer.toString('base64'), mimeType: 'image/png' },
            {
              type: 'text' as const,
              text: `Rendered ${mapData.name ?? 'map'} as PNG (${buffer.length} bytes).`,
            },
          ],
        };
      }
      if (format === 'markdown') {
        return {
          content: [{ type: 'text' as const, text: generateMarkdownLegend(mapData) }],
        };
      }
      if (format === 'dialogues_markdown') {
        return {
          content: [{ type: 'text' as const, text: generateDialoguesMarkdown(mapData) }],
        };
      }
      if (format === 'story_flow_mermaid') {
        return {
          content: [{ type: 'text' as const, text: storyFlowToMermaid(buildStoryFlow(mapData)) }],
        };
      }
      if (format === 'story_markdown') {
        return { content: [{ type: 'text' as const, text: generateStoryMarkdown(mapData) }] };
      }
      if (format === 'compendium_markdown') {
        return { content: [{ type: 'text' as const, text: generateCompendiumMarkdown(mapData) }] };
      }
      if (format === 'csv') {
        return {
          content: [{ type: 'text' as const, text: generateCsvSchedule(mapData) }],
        };
      }
      const payload = includeImageInJson ? mapData : { ...mapData, image: '[omitted]' };
      return okJson(payload);
    }
  );

  registerCompendiumAndChapterTools(server, okJson, forward);
  registerEncounterTools(server, forward);
  registerAdventureRuleTools(server, forward);
  registerCrewTools(server, forward);
  registerProjectionTools(server, forward);
  registerTablePlayTools(server, forward);
  registerAudioTools(server, forward);
  registerBoardTools(server, forward);

  // =========================================================================
  // 7. MCP RESOURCES & PROMPTS
  // =========================================================================

  server.registerResource(
    'workspace-current',
    'hexmap://workspace/current',
    {
      title: 'Current Hex Map Workspace',
      description: 'Live summary JSON of the active Hex Map Creator workspace.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(summarizeWorkspace(workspaceStore.getSnapshot()), null, 2),
        },
      ],
    })
  );

  server.registerResource(
    'workspace-legend',
    'hexmap://workspace/legend.md',
    {
      title: 'Markdown Campaign Legend',
      description: 'Formatted Markdown legend covering timeline milestones, regions, and coordinated events.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      const mapData = workspaceStore.getSnapshot().mapData;
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text: mapData
              ? generateMarkdownLegend(mapData)
              : '# No active map\n\nCall `create_map` or load a map in the UI first.',
          },
        ],
      };
    }
  );

  server.registerResource(
    'workspace-schedule-csv',
    'hexmap://workspace/schedule.csv',
    {
      title: 'CSV Event Schedule',
      description: 'Tabular CSV schedule of all events, regions, statuses, and turns.',
      mimeType: 'text/csv',
    },
    async (uri) => {
      const mapData = workspaceStore.getSnapshot().mapData;
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/csv',
            text: mapData ? generateCsvSchedule(mapData) : 'Hex,Title,Category\n',
          },
        ],
      };
    }
  );

  server.registerResource(
    'workspace-alerts',
    'hexmap://workspace/alerts',
    {
      title: 'Coordination Diagnostics',
      description: 'Detected turn spikes, hex event stacking, and out-of-horizon alerts.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const mapData = workspaceStore.getSnapshot().mapData;
      const alerts = mapData ? getCoordinationAlerts(mapData) : [];
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify({ count: alerts.length, alerts }, null, 2),
          },
        ],
      };
    }
  );

  server.registerResource(
    'workspace-characters',
    'hexmap://workspace/characters',
    {
      title: 'Reference Characters Cast',
      description: 'Live JSON list of reference characters, voices, descriptions, and GIF attachment status.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const mapData = workspaceStore.getSnapshot().mapData;
      const chars = mapData?.characters || [];
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                count: chars.length,
                characters: chars.map((c) => ({
                  id: c.id,
                  name: c.name,
                  role: c.role,
                  description: c.description,
                  color: c.color,
                  voiceName: c.voiceName ?? 'Kore',
                  voiceStyle: c.voiceStyle,
                  hasDefaultGif: Boolean(c.defaultGifUrl),
                })),
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerResource(
    'workspace-dialogues',
    'hexmap://workspace/dialogues.md',
    {
      title: 'Markdown Cast & Linear Dialogues',
      description: 'Formatted Markdown script covering reference characters and linear ordered event dialogues.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      const mapData = workspaceStore.getSnapshot().mapData;
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text: mapData
              ? generateDialoguesMarkdown(mapData)
              : '# No active map\n\nCall `create_map` or load a map in the UI first.',
          },
        ],
      };
    }
  );

  server.registerPrompt(
    'coordinate_campaign_arc',
    {
      title: 'Coordinate Campaign Arc',
      description:
        'Plan and populate a balanced multi-turn campaign arc with regions, milestones, linked events, and zero overload spikes.',
      argsSchema: {
        theme: z.string().describe('Campaign arc theme or scenario premise'),
        totalTurns: z.string().optional().describe('Target number of turns (default 8)'),
      },
    },
    async ({ theme, totalTurns = '8' }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Design a balanced ${totalTurns}-turn campaign arc on the active Hex Map Creator workspace around the theme: "${theme}".`,
              'Steps:',
              '1. Inspect `get_workspace_state` (or `create_map` if empty) and list key hexes with `list_hexes`.',
              '2. Update timeline horizon with `update_timeline_config` and define 2-3 phases using `create_milestone`.',
              '3. Create 2-4 distinct regions via `create_region`.',
              '4. Place sequenced objectives, enemies, hazards, and resources across different turns via `create_event`, and chain causal triggers using `link_events`.',
              '5. Run `get_coordination_alerts` and rebalance any turn overload or out-of-horizon events.',
            ].join('\n'),
          },
        },
      ],
    })
  );

  return server;
}
