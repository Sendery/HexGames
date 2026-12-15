import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { projection } from '../server/projection';
import { playbackMap } from '../services/encounters';
import { workspaceStore } from '../server/workspaceStore';

export type ProjectionMcpTool = 'get_projection_state' | 'send_projection_effect' | 'set_projection_rules';
export type ProjectionMcpForward = (name: ProjectionMcpTool, args: Record<string, unknown>) => Promise<CallToolResult>;

const hexId = z.string().regex(/^-?\d{1,8},-?\d{1,8}$/).describe('Native map cell ID (q,r).');
const effect = z.enum(['birds', 'burst']);
const command = z.discriminatedUnion('kind', [
  z.strictObject({ kind: effect, hexId }),
  z.strictObject({ kind: z.literal('ambient'), enabled: z.boolean() }),
]);
const rule = z.discriminatedUnion('on', [
  z.strictObject({ on: z.literal('turn'), turn: z.number().int().min(1), kind: effect, hexId }),
  z.strictObject({ on: z.literal('reveal'), annotationId: z.string().min(1).max(200), kind: effect, hexId }),
]);

/** Register master-only reflection of the browser and PyRats projection controls. */
function currentBoard(){ const {mapData,uiState} = workspaceStore.getSnapshot(); return playbackMap(mapData,uiState); }

export function registerProjectionTools(server: McpServer, forward?: ProjectionMcpForward) {
  function local(payload: unknown): CallToolResult {
    const isError = Boolean(payload && typeof payload === 'object' && 'ok' in payload && payload.ok === false);
    return {
      isError,
      content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    };
  }
  async function run(name: ProjectionMcpTool, args: Record<string, unknown>, invoke: () => unknown): Promise<CallToolResult> {
    try {
      return forward ? await forward(name, args) : local(invoke());
    } catch (error) {
      return local({ ok: false, error: error instanceof Error ? error.message : 'Projection operation failed.' });
    }
  }

  server.registerTool('get_projection_state', {
    title: 'Get projection state',
    description: 'Read the projection board, ambient layers, recent effect commands, and automatic rules as Game Master. This administrative view is never exposed to players or to the observer.',
    annotations: { readOnlyHint: true },
    inputSchema: z.strictObject({ after: z.number().int().nonnegative().optional() }),
  }, ({ after }) => run('get_projection_state', after === undefined ? {} : { after }, () =>
    projection.status(currentBoard(), after ?? 0)));

  server.registerTool('send_projection_effect', {
    title: 'Send a projection effect',
    description: 'Enable or disable ambient layers, or trigger Birds or Burst on a native hex, with the same effect as the Game Master control in HexGames or PyRats. It does not reveal unknown cells. Emitted visual effects cannot be undone.',
    annotations: { destructiveHint: false },
    inputSchema: z.strictObject({ command }),
  }, ({ command: cmd }) => run('send_projection_effect', { command: cmd }, () =>
    projection.command(currentBoard(), cmd, 'manual')));

  server.registerTool('set_projection_rules', {
    title: 'Set automatic projection effects',
    description: 'Replace the Game Master’s automatic projection rules: trigger Birds or Burst on a turn, or when an annotation becomes visible. An empty list clears the rules. Read the current rules first to retain the ones you want.',
    annotations: { idempotentHint: true },
    inputSchema: z.strictObject({ rules: z.array(rule).max(40) }),
  }, ({ rules }) => run('set_projection_rules', { rules }, () =>
    projection.setRules(currentBoard(), rules)));
}
