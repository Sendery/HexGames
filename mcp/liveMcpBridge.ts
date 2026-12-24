import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
export type LiveMcpForward = (name: string, args: Record<string, unknown>) => Promise<CallToolResult>;

/** In bridged stdio, keep shared game and projection actions on the live HTTP server. */
export function createLiveMcpForward(baseUrl: string): LiveMcpForward {
  const endpoint = new URL('/mcp', baseUrl);
  return async (name, args): Promise<CallToolResult> => {
    const client = new Client({ name: 'hex-map-stdio-bridge', version: '1.0.0' });
    // The local HTTP MCP is stateless. A failed operation is never replayed to a
    // separate standalone instance or automatically retried.
    const transport = new StreamableHTTPClientTransport(endpoint);
    const timeout = { timeout: 20_000 }; // drawing a tile board can take a few seconds
    try {
      await client.connect(transport, timeout);
      const result = await client.callTool({ name, arguments: args }, undefined, timeout);
      if (!Array.isArray(result.content)) throw new Error('The live HexGames MCP returned an invalid result.');
      return result as CallToolResult;
    } catch {
      throw new Error('The live HexGames MCP could not confirm the operation. Check current state before retrying.');
    } finally {
      await client.close().catch(() => undefined);
    }
  };
}
