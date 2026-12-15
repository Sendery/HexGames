import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import http from 'node:http';
import { createHexMapMcpServer } from './createMcpServer';
import { WorkspaceSnapshot, workspaceStore } from '../server/workspaceStore';
import { sessionBridge } from '../server/sessionStore';
import { createLiveMcpForward } from './liveMcpBridge';
import { playbackMap } from '../services/encounters';
import { projection } from '../server/projection';

const PORT =
  process.env.NGINX_PORT && process.env.PORT === process.env.NGINX_PORT
    ? Number(process.env.DEFAULT_APP_PORT) || 3000
    : Number(process.env.PORT) || 3000;
const LOCAL_BASE_URL = `http://127.0.0.1:${PORT}`;

let lastRemoteVersion = -1;
let bridgeActive = false;

async function pullInitialWorkspaceFromHttp(): Promise<void> {
  try {
    const res = await fetch(`${LOCAL_BASE_URL}/api/workspace`, {
      signal: AbortSignal.timeout(800),
    });
    if (!res.ok) return;
    const snap = (await res.json()) as WorkspaceSnapshot;
    lastRemoteVersion = snap.version;
    workspaceStore.replaceFromSync(snap.mapData, snap.uiState, 'system');
    bridgeActive = true;
    console.error(`[hex-map-mcp] Bridged to live HTTP workspace at ${LOCAL_BASE_URL} (v${snap.version})`);
  } catch {
    console.error('[hex-map-mcp] Running in standalone stdio mode (no local HTTP server detected).');
  }
}

function attachHttpBridge(): void {
  let isSyncing = false;

  workspaceStore.subscribe((snap) => {
    if (!bridgeActive || isSyncing || snap.source !== 'mcp') return;
    isSyncing = true;
    fetch(`${LOCAL_BASE_URL}/api/workspace`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mapData: snap.mapData,
        uiState: snap.uiState,
        source: 'mcp',
      }),
    })
      .then(async (res) => {
        if (res.ok) {
          const data = (await res.json()) as { version?: number };
          if (typeof data.version === 'number') {
            lastRemoteVersion = data.version;
          }
        }
      })
      .catch(() => {
        // Ignore transient sync failures if HTTP server stops
      })
      .finally(() => {
        isSyncing = false;
      });
  });

  if (!bridgeActive) return;

  // Share one undo/redo history with the browser by delegating to the HTTP server.
  sessionBridge.baseUrl = LOCAL_BASE_URL;
  workspaceStore.historyDelegate = async (action) => {
    const res = await fetch(`${LOCAL_BASE_URL}/api/workspace/${action}?source=mcp`, { method: 'POST' });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      history?: WorkspaceSnapshot['history'];
    };
    if (!res.ok || !body.history) throw new Error(body.error ?? `Failed to ${action}.`);
    // Wait briefly for the SSE broadcast to land in the local store.
    await new Promise((resolve) => setTimeout(resolve, 150));
    return body.history;
  };

  const req = http.get(`${LOCAL_BASE_URL}/api/workspace/stream`, (res) => {
    let buffer = '';
    res.setEncoding('utf8');
    res.on('data', (chunk: string) => {
      buffer += chunk;
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const block of parts) {
        const dataLine = block
          .split('\n')
          .find((line) => line.startsWith('data: '));
        if (!dataLine) continue;
        try {
          const snap = JSON.parse(dataLine.slice(6)) as WorkspaceSnapshot;
          if (snap.version > lastRemoteVersion && snap.source !== 'mcp') {
            lastRemoteVersion = snap.version;
            workspaceStore.replaceFromSync(snap.mapData, snap.uiState, 'system');
          }
        } catch {
          // Ignore malformed SSE chunks
        }
      }
    });
  });
  req.on('socket', (socket) => {
    socket.unref();
  });
  req.on('error', () => {
    // Ignore stream disconnect
  });
}

async function main() {
  await pullInitialWorkspaceFromHttp();
  attachHttpBridge();

  // Only watch our own turns in standalone mode; HTTP owns the live room.
  if (!bridgeActive) {
    const snap=workspaceStore.getSnapshot();
    projection.observeTurn(playbackMap(snap.mapData,snap.uiState), snap.uiState.currentTurn);
    workspaceStore.subscribe(({ mapData, uiState }) => projection.observeTurn(playbackMap(mapData,uiState), uiState.currentTurn));
  }
  const server = createHexMapMcpServer(bridgeActive ? createLiveMcpForward(LOCAL_BASE_URL) : undefined);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[hex-map-mcp] Stdio MCP transport ready.');
}

main().catch((err) => {
  console.error('[hex-map-mcp] Fatal error:', err);
  process.exit(1);
});
