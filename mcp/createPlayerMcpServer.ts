import { groundOf } from '../services/tiles/boardOps';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { workspaceStore } from '../server/workspaceStore';
import { sessionStore } from '../server/sessionStore';
import { visibleEncounters } from '../services/encounters';
import { buildPlayerTableState, filterMapForPlayers } from '../services/playerView';
import { formatTurnActivation, getAnnotationLabel } from '../services/hexCore';
import { filterRules } from '../services/compendium';

/**
 * Read-only MCP server for an agent that sits at the table as a player
 * (`POST /mcp/player?token=<player token>`). It exposes exactly what a player sees
 * in the browser: the Game Master's current turn and the non-critical events and regions.
 */
export function createPlayerMcpServer(token: string): McpServer {
  const server = new McpServer({ name: 'hex-map-creator-player', version: '1.0.0' });

  const table = () => {
    if (!sessionStore.getPlayer(token)) throw new Error('You are no longer in this room. Join again with the room code.');
    const snap = workspaceStore.getSnapshot();
    const state = buildPlayerTableState(snap.mapData, snap.uiState, snap.version, sessionStore.getRoomCode());
    if (!state.map) throw new Error('The Game Master has not opened a map yet.');
    return { state, map: state.map };
  };
  const ok = (payload: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }] });

  server.registerTool(
    'get_table_state',
    {
      title: 'Read the table (player view)',
      description:
        'What players see right now: map name, the turn set by the Game Master, the active phase, visible regions and events. Story-critical events and future turns are never included.',
      inputSchema: {},
    },
    async () => {
      const { state, map } = table();
      const turnLabel = map.timeline?.turnLabel ?? 'Turn';
      return ok({
        roomCode: state.roomCode,
        mapName: map.name,
        activeEncounterId: state.activeEncounterId,
        encounters: state.encounters,
        currentTurn: state.currentTurn,
        turnLabel,
        isPlaying: state.isPlaying,
        activePhase: state.activePhase,
        hexCount: map.hexes.length,
        regions: map.regions.map((r) => ({ id: r.id, name: r.name, hexCount: r.hexIds.length })),
        events: map.annotations.map((a) => ({
          id: a.id,
          hexId: a.hexId,
          title: getAnnotationLabel(a),
          category: a.category,
          status: a.status,
          when: formatTurnActivation(a.turnActivation, turnLabel),
        })),
      });
    }
  );

  server.registerTool('inspect_encounter', {
    description: 'Read the native grid and revealed events of a visible encounter without switching the table. Hidden or future encounters are not available.',
    inputSchema: z.strictObject({encounterId:z.string().min(1).max(48)}),
    annotations:{readOnlyHint:true},
  }, ({encounterId}) => {
    const {state} = table();
    const snap = workspaceStore.getSnapshot();
    const shown = visibleEncounters(snap.mapData, state.currentTurn).find(e => e.id === encounterId);
    if (!shown) throw new Error('No visible encounter with that ID.');
    return ok({id:shown.id,map:filterMapForPlayers(shown.map,state.currentTurn)});
  });
  server.registerTool(
    'list_visible_events',
    {
      title: 'List visible events (player view)',
      description: 'Events visible to players on the current turn, optionally filtered by text or category.',
      inputSchema: { search: z.string().max(200).optional(), category: z.string().optional() },
    },
    async ({ search, category }) => {
      const { map } = table();
      const q = search?.trim().toLowerCase();
      const events = map.annotations.filter(
        (a) =>
          (!category || a.category === category) &&
          (!q || `${a.title ?? ''} ${a.text} ${a.hexId}`.toLowerCase().includes(q))
      );
      return ok({ count: events.length, events });
    }
  );

  server.registerTool(
    'inspect_hex',
    {
      title: 'Inspect a hex (player view)',
      description: 'Regions and visible events of one hex, like clicking it in the player map.',
      inputSchema: { hexId: z.string().describe('"q,r", e.g. "4,3"') },
    },
    async ({ hexId }) => {
      const { map } = table();
      const hex = map.hexes.find((h) => h.id === hexId);
      if (!hex) throw new Error(`Hex "${hexId}" does not exist.`);
      return ok({
        hexId,
        q: hex.q,
        r: hex.r,
        ground: groundOf(map, hexId),
        regions: map.regions.filter((r) => r.hexIds.includes(hexId)).map((r) => r.name),
        events: map.annotations.filter((a) => a.hexId === hexId),
      });
    }
  );

  server.registerTool(
    'list_rules',
    {
      title: 'Read the rules in play (player view)',
      description:
        'The rules the Game Master has active for this game (Compendium › Rules), with categories and examples. Optional search and category filters.',
      inputSchema: {
        search: z.string().max(200).optional(),
        categoryId: z.string().optional(),
      },
    },
    async ({ search = '', categoryId = '' }) => {
      const { map } = table();
      const rules = filterRules(map.rules || [], { search, ruleCategoryId: categoryId, ruleStatus: 'active' });
      return ok({
        count: rules.length,
        categories: map.ruleCategories || [],
        rules: rules.map(({ images, ...r }) => ({ ...r, imageCount: images.length })),
      });
    }
  );

  return server;
}
