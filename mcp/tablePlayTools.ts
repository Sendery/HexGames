import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { PlayActionSchema, tablePlay } from '../server/tablePlay';
import { playbackMap } from '../services/encounters';
import { workspaceStore } from '../server/workspaceStore';
import type { LiveMcpForward } from './liveMcpBridge';

type Name = 'get_pyrats_game' | 'act_pyrats_game';

/** The Game Master controls the same short session as the HexGames UI and PyRats. */
function currentBoard(){ const {mapData,uiState} = workspaceStore.getSnapshot(); return playbackMap(mapData,uiState); }

export function registerTablePlayTools(server: McpServer, forward?: LiveMcpForward) {
  function response(payload: unknown): CallToolResult {
    const isError = Boolean(payload && typeof payload === 'object' && 'ok' in payload && payload.ok === false);
    return { isError, content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] };
  }
  async function run(name: Name, args: Record<string, unknown>, invoke: () => unknown): Promise<CallToolResult> {
    try {
      return forward ? await forward(name, args) : response(invoke());
    } catch (error) {
      return response({ ok: false, error: error instanceof Error ? error.message : 'The game operation failed.' });
    }
  }

  server.registerTool('get_pyrats_game', {
    title: 'Read the PyRats game',
    description: 'Read the current PyRats session for the active board: round, active piece, turn actions already used, piece positions and health, discovered hexes, scene elements, inventories, narrative phase, log, and outcome. This is the Game Master view; it never starts or changes the game.',
    annotations: { readOnlyHint: true },
    inputSchema: z.strictObject({}),
  }, () => run('get_pyrats_game', {}, () => tablePlay.status(currentBoard())));

  server.registerTool('act_pyrats_game', {
    title: 'Run a Game Master action in PyRats',
    description: 'Run a single explicit game action on the active board: set up the short session, move a piece, resolve an attack with its die, let an enemy retreat, advance initiative, select a narrative phase, discover a hex, place a door/chest/cache, force/open/search/take, grant loot, add a note, or finish with a summary. Read the current game first. Use native HexGames hex IDs, not projection-grid coordinates. No move or attack is made automatically.',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    inputSchema: z.strictObject({ action: PlayActionSchema }),
  }, ({ action }) => run('act_pyrats_game', { action }, () => tablePlay.apply(currentBoard(), action)));
}
