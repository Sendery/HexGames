import express from 'express';
import { createHash } from 'node:crypto';
import { audioProxy, mountAudioProxy } from './server/audioProxy';
import { adventureRuleRevision, mountAdventureRules } from './server/adventureRules';
import { mountCrew } from './server/crew';
import { mountTablePlay, tablePlay } from './server/tablePlay';
import { mountProjection, projection } from './server/projection';
import { readFileSync } from 'node:fs';
import { mountAdventureImports } from './server/adventureImport';
import path from 'path';
import { fileURLToPath } from 'url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { WorkspaceUIStatePatchSchema } from './server/uiStateSchema';
import { generateAiCartographicMap } from './server/aiMapGenerator';
import {
  generateAiAnimatedGif,
  generateAiDialogueScript,
  generateAiSpeechAudio,
} from './server/aiDialogueGenerator';
import { workspaceStore } from './server/workspaceStore';
import { watchBoards } from './server/boardRendering';
import { sessionStore } from './server/sessionStore';
import { EncounterSelection, setEncounterSelection } from './mcp/encounterTools';
import { playbackMap, visibleEncounters } from './services/encounters';
import { buildPlayerTableState, filterMapForPlayers, imageKeyOf } from './services/playerView';
import { createHexMapMcpServer } from './mcp/createMcpServer';
import { createPlayerMcpServer } from './mcp/createPlayerMcpServer';
import type { Request, Response, NextFunction } from 'express';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT =
  process.env.NGINX_PORT && process.env.PORT === process.env.NGINX_PORT
    ? Number(process.env.DEFAULT_APP_PORT) || 3000
    : Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const WorkspaceSyncBodySchema = z.object({
  mapData: z.unknown().nullable().optional(),
  uiState: WorkspaceUIStatePatchSchema.optional(),
  source: z.enum(['ui', 'mcp']).optional(),
  ruleSync: z.union([z.literal('preserve'), z.string().regex(/^[0-9a-f]{64}$/)]).optional(),
});

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** Game Master = this machine, or anyone holding the GM key. */
function isGmRequest(req: Request): boolean {
  if (LOOPBACK.has(req.socket.remoteAddress ?? '')) return true;
  const header = req.headers['x-gm-key'];
  const bearer = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  const query = typeof req.query.gmKey === 'string' ? req.query.gmKey : undefined;
  return [Array.isArray(header) ? header[0] : header, bearer, query].some((k) => sessionStore.isGmKey(k));
}

function requireGm(req: Request, res: Response, next: NextFunction) {
  if (isGmRequest(req)) return next();
  res.status(403).json({ ok: false, error: 'Only the Game Master can do this. Players join with the room code.' });
}

function playerToken(req: Request): string | undefined {
  const header = req.headers['x-player-token'];
  const query = typeof req.query.token === 'string' ? req.query.token : undefined;
  return (Array.isArray(header) ? header[0] : header) ?? query;
}

const workspacePayload = (snap: ReturnType<typeof workspaceStore.getSnapshot>) => ({
  ...snap, rulesRevision: snap.mapData ? adventureRuleRevision(snap.mapData) : null,
});

const playerTableState = () => {
  const snap = workspaceStore.getSnapshot();
  return buildPlayerTableState(snap.mapData, snap.uiState, snap.version, sessionStore.getRoomCode());
};

async function serveMcp(server: McpServer, req: Request, res: Response) {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error('Error handling MCP HTTP request:', error);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal MCP server error' }, id: null });
    }
  }
}

function geminiErrorStatus(message: string): number {
  if (message.includes('GEMINI_API_KEY')) return 400;
  if (message.includes('403') || message.includes('PERMISSION_DENIED')) return 403;
  if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) return 429;
  return 500;
}

async function startServer() {
  workspaceStore.playbackEnabled = true;
  watchBoards(workspaceStore);
  const app = express();

  // Everything that reads the full workspace or changes it is for the Game Master only.

  const rootMap = () => workspaceStore.getSnapshot().mapData;
  const currentMap = () => { const {mapData,uiState} = workspaceStore.getSnapshot(); return playbackMap(mapData,uiState); };
  const room = () => sessionStore.getRoomCode();
  mountAudioProxy(app, (req) => {
    const currentRoom = room();
    tablePlay.updateScope(currentRoom, currentMap(), rootMap());
    const gameKey = req.get('X-Play-Key');
    if (gameKey && tablePlay.canPlay(gameKey)) {
      return {room:currentRoom,access:createHash('sha256').update(gameKey).digest('hex')};
    }
    return sessionStore.isGmKey(req.get('X-GM-Key')) ? {room:currentRoom,access:'gm'} : null;
  });
  sessionStore.subscribe(() => audioProxy.prune(room()));
  app.use(express.json({ limit: '24mb' }));
  app.use(['/api/gemini', '/api/workspace'], requireGm);
  const projectionScope = () => room() + '/' + (rootMap()?.adventureId ?? '');
  mountTablePlay(app, (req) => sessionStore.isGmKey(req.get('X-GM-Key')),
    currentMap, room, rootMap);
  workspaceStore.subscribe((snapshot) => {
    tablePlay.updateScope(room(), playbackMap(snapshot.mapData,snapshot.uiState), snapshot.mapData);
    tablePlay.observeScene(snapshot.uiState.currentTurn);
  });
  const canDirect = (req: express.Request) => {
    tablePlay.updateScope(room(), currentMap(), rootMap());
    return sessionStore.isGmKey(req.get('X-GM-Key')) || tablePlay.canPlay(req.get('X-Play-Key'));
  };
  mountAdventureRules(app, canDirect);
  mountCrew(app, canDirect);
  app.post('/api/play/encounter', (req,res) => {
    res.set('Cache-Control','no-store');
    tablePlay.updateScope(room(), currentMap(), rootMap());
    if (!sessionStore.isGmKey(req.get('X-GM-Key')) && !tablePlay.canPlay(req.get('X-Play-Key'))) {
      res.status(403).json({ok:false,error:'Game Master pairing required.'});
      return;
    }
    const selection=EncounterSelection.safeParse(req.body);
    if (!selection.success || selection.data.mode !== 'play') {
      res.status(400).json({ok:false,error:'Invalid live encounter selection.'});
      return;
    }
    try {
      const snap=setEncounterSelection(selection.data);
      const board=playbackMap(snap.mapData,snap.uiState);
      res.json({ok:true,state:tablePlay.status(board),activeEncounterId:board?.encounterId??null});
    } catch (error) {
      res.status(409).json({ok:false,error:error instanceof Error ? error.message : 'Encounter unavailable.'});
    }
  });
  mountProjection(app, (req) => sessionStore.isGmKey(req.get('X-GM-Key')),
    currentMap, projectionScope, room, rootMap);
  workspaceStore.subscribe((snapshot) => {
    const board=playbackMap(snapshot.mapData,snapshot.uiState);
    projection.updateScope(projectionScope(), board);
    projection.observeTurn(board, snapshot.uiState.currentTurn);
  });
  mountAdventureImports(app, (req) => sessionStore.isGmKey(req.get('X-GM-Key')), (map) => {
    if (map.image !== '/map.png') return map;
    try {
      const data = readFileSync(path.join(path.dirname(__filename), 'public', 'map.png'));
      return { ...map, image: 'data:image/png;base64,' + data.toString('base64') };
    } catch { return map; }
  });

  // =========================================================================
  // Game session: Game Master + players with a room code
  // =========================================================================
  app.get('/api/session/whoami', (req, res) => {
    res.json({ role: isGmRequest(req) ? 'gm' : 'none' });
  });

  /** Become Game Master from another device with the GM key. */
  app.post('/api/session/gm', (req, res) => {
    const key = typeof req.body?.key === 'string' ? req.body.key : '';
    if (!isGmRequest(req) && !sessionStore.isGmKey(key)) {
      res.status(403).json({ ok: false, error: 'Wrong Game Master key.' });
      return;
    }
    res.json({ ok: true, role: 'gm', session: sessionStore.getInfo() });
  });

  app.get('/api/session', requireGm, (_req, res) => {
    res.json({ ...sessionStore.getInfo(), gmKey: sessionStore.gmKey });
  });

  app.post('/api/session/rotate', requireGm, (_req, res) => {
    res.json(sessionStore.rotateRoomCode());
  });

  app.delete('/api/session/players/:playerId', requireGm, (req, res) => {
    const ok = sessionStore.removePlayer(String(req.params.playerId));
    res.status(ok ? 200 : 404).json({ ok, session: sessionStore.getInfo() });
  });

  app.post('/api/table/join', (req, res) => {
    const parsed = z
      .object({ code: z.string().min(4).max(12), name: z.string().max(40).optional() })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Enter the room code you got from the Game Master.' });
      return;
    }
    try {
      const { token, player } = sessionStore.join(parsed.data.code, parsed.data.name ?? '');
      res.json({ ok: true, token, player, roomCode: sessionStore.getRoomCode() });
    } catch (error) {
      res.status(404).json({ ok: false, error: error instanceof Error ? error.message : 'Unknown room code.' });
    }
  });

  app.get('/api/table/state', (req, res) => {
    if (!sessionStore.getPlayer(playerToken(req))) {
      res.status(401).json({ ok: false, error: 'Join the room again.' });
      return;
    }
    res.json(playerTableState());
  });

  app.get('/api/table/encounter/:id', (req,res) => {
    if (!sessionStore.getPlayer(playerToken(req))) { res.status(401).end(); return; }
    const {mapData,uiState} = workspaceStore.getSnapshot();
    const entry=visibleEncounters(mapData,uiState.currentTurn).find(e=>e.id===req.params.id);
    if (!entry || !mapData) { res.status(404).end(); return; }
    const board={...entry.map,rules:mapData.rules,ruleCategories:mapData.ruleCategories};
    res.set('Cache-Control','no-store');
    res.json({map:filterMapForPlayers(board,uiState.currentTurn),imageKey:imageKeyOf(board.image)});
  });

  app.get('/api/table/image', (req, res) => {
    if (!sessionStore.getPlayer(playerToken(req))) {
      res.status(401).end();
      return;
    }
    const {mapData,uiState} = workspaceStore.getSnapshot();
    const id = typeof req.query.encounter === 'string' ? req.query.encounter : undefined;
    const board = id ? visibleEncounters(mapData,uiState.currentTurn).find(e=>e.id===id)?.map
      : playbackMap(mapData,uiState);
    const image = board?.image;
    if (image && typeof req.query.k === 'string' && req.query.k !== imageKeyOf(image)) { res.status(404).end(); return; }
    if (!image) {
      res.status(404).end();
      return;
    }
    const match = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(image);
    if (!match) {
      res.redirect(image);
      return;
    }
    const [, mime, isBase64, payload] = match;
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8'));
  });

  app.get('/api/table/stream', (req, res) => {
    const token = playerToken(req);
    if (!token || !sessionStore.getPlayer(token)) {
      res.status(401).json({ ok: false, error: 'Join the room again.' });
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let lastSent = '';
    const send = () => {
      const state = playerTableState();
      const { version: _v, ...comparable } = state;
      const key = JSON.stringify(comparable);
      if (key === lastSent) return;
      lastSent = key;
      res.write(`event: table\ndata: ${JSON.stringify(state)}\n\n`);
    };
    send();
    sessionStore.markStream(token, 1);
    const unsubscribeWorkspace = workspaceStore.subscribe(send);
    const unsubscribeSession = sessionStore.subscribe((_info, event) => {
      if (event.kicked?.includes(token)) {
        res.write(`event: kicked\ndata: {}\n\n`);
        res.end();
      }
    });
    const keepAlive = setInterval(() => res.write(': keepalive\n\n'), 20000);
    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribeWorkspace();
      unsubscribeSession();
      sessionStore.markStream(token, -1);
    });
  });

  /** Read-only MCP endpoint for an agent sitting at the table as a player. */
  app.post('/mcp/player', async (req, res) => {
    const token = playerToken(req);
    if (!sessionStore.getPlayer(token)) {
      res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Join the room first (POST /api/table/join) and pass ?token=.' }, id: null });
      return;
    }
    await serveMcp(createPlayerMcpServer(token!), req, res);
  });

  // =========================================================================
  // Gemini AI Generation Endpoints (Map, Dialogue, Animated GIF, Audio)
  // =========================================================================
  app.post('/api/gemini/generate-map', async (req, res) => {
    try {
      const { prompt, aspectRatio = '4:3', style = 'fantasy' } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Please provide a map description prompt.' });
        return;
      }

      const result = await generateAiCartographicMap({ prompt, aspectRatio, style });
      res.json({
        svg: result.svg,
        title: result.title,
        width: result.width,
        height: result.height,
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Failed to generate map with Gemini.';
      console.error('Error in /api/gemini/generate-map:', error);
      res.status(geminiErrorStatus(message)).json({ error: message });
    }
  });

  app.post('/api/gemini/generate-dialogue', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.eventTitle || typeof body.eventTitle !== 'string') {
        res.status(400).json({ error: 'Please provide eventTitle for dialogue generation.' });
        return;
      }
      const result = await generateAiDialogueScript({
        eventTitle: body.eventTitle,
        eventNotes: typeof body.eventNotes === 'string' ? body.eventNotes : undefined,
        eventCategory: typeof body.eventCategory === 'string' ? body.eventCategory : undefined,
        hexId: typeof body.hexId === 'string' ? body.hexId : '0,0',
        regionNames: Array.isArray(body.regionNames) ? body.regionNames : undefined,
        characters: Array.isArray(body.characters) ? body.characters : [],
        prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
        lineCount: typeof body.lineCount === 'number' ? body.lineCount : undefined,
        tone: typeof body.tone === 'string' ? body.tone : undefined,
        language: typeof body.language === 'string' ? body.language : undefined,
      });
      res.json(result);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Failed to generate dialogue with Gemini.';
      console.error('Error in /api/gemini/generate-dialogue:', error);
      res.status(geminiErrorStatus(message)).json({ error: message });
    }
  });

  app.post('/api/gemini/generate-gif', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.prompt || typeof body.prompt !== 'string' || !body.prompt.trim()) {
        res.status(400).json({ error: 'Please provide a prompt to generate an animated GIF.' });
        return;
      }
      const result = await generateAiAnimatedGif({
        prompt: body.prompt,
        target: body.target === 'scene' || body.target === 'line' ? body.target : 'character',
        character: body.character,
        frameCount: typeof body.frameCount === 'number' ? body.frameCount : undefined,
        frameDelayMs: typeof body.frameDelayMs === 'number' ? body.frameDelayMs : undefined,
      });
      res.json(result);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Failed to generate animated GIF.';
      console.error('Error in /api/gemini/generate-gif:', error);
      res.status(geminiErrorStatus(message)).json({ error: message });
    }
  });

  app.post('/api/gemini/generate-audio', async (req, res) => {
    try {
      const body = req.body ?? {};
      const result = await generateAiSpeechAudio({
        text: typeof body.text === 'string' ? body.text : undefined,
        lines: Array.isArray(body.lines) ? body.lines : undefined,
        characters: Array.isArray(body.characters) ? body.characters : undefined,
        voiceName: body.voiceName,
        style: typeof body.style === 'string' ? body.style : undefined,
      });
      res.json(result);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Failed to generate dialogue audio track.';
      console.error('Error in /api/gemini/generate-audio:', error);
      res.status(geminiErrorStatus(message)).json({ error: message });
    }
  });

  // =========================================================================
  // Live Workspace Sync API (UI <-> MCP Server)
  // =========================================================================
  app.get('/api/workspace', (_req, res) => {
    res.json(workspacePayload(workspaceStore.getSnapshot()));
  });

  app.post('/api/workspace', (req, res) => {
    const parsed = WorkspaceSyncBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid workspace sync payload.',
        details: parsed.error.issues,
      });
      return;
    }

    const { uiState, source = 'ui', ruleSync } = parsed.data;
    let mapData = parsed.data.mapData as ReturnType<typeof workspaceStore.getSnapshot>['mapData'] | undefined;
    let snapshot = workspaceStore.getSnapshot();

    if (mapData && snapshot.mapData && mapData.adventureId === snapshot.mapData.adventureId && ruleSync) {
      const current = snapshot.mapData;
      const revision = adventureRuleRevision(current);
      if (ruleSync === 'preserve') {
        mapData = { ...mapData, rules: current.rules, ruleCategories: current.ruleCategories };
      } else if (ruleSync !== revision) {
        res.status(409).json({ adventureId: current.adventureId, rulesRevision: revision,
          rules: current.rules, ruleCategories: current.ruleCategories });
        return;
      }
    }
    if (mapData !== undefined) {
      snapshot = workspaceStore.replaceFromSync(
        mapData as typeof snapshot.mapData,
        uiState,
        source
      );
    } else if (uiState) {
      snapshot = workspaceStore.updateUIState(uiState, source);
    }

    res.json({
      ok: true,
      version: snapshot.version,
      updatedAt: snapshot.updatedAt,
      rulesRevision: snapshot.mapData ? adventureRuleRevision(snapshot.mapData) : null,
      source: snapshot.source,
    });
  });

  // Unified undo/redo history shared by the browser and MCP agents
  for (const action of ['undo', 'redo'] as const) {
    app.post(`/api/workspace/${action}`, (req, res) => {
      try {
        const source = req.query.source === 'mcp' ? 'mcp' : 'ui';
        const snapshot = action === 'undo' ? workspaceStore.undo(source) : workspaceStore.redo(source);
        res.json({ ok: true, version: snapshot.version, history: snapshot.history });
      } catch (error: unknown) {
        res.status(409).json({
          ok: false,
          error: error instanceof Error ? error.message : 'History action failed.',
          history: workspaceStore.getHistoryInfo(),
        });
      }
    });
  }

  app.get('/api/workspace/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendSnapshot = (snap: ReturnType<typeof workspaceStore.getSnapshot>) => {
      res.write(`event: workspace\ndata: ${JSON.stringify(workspacePayload(snap))}\n\n`);
    };

    const sendSession = () => {
      res.write(`event: session\ndata: ${JSON.stringify(sessionStore.getInfo())}\n\n`);
    };

    sendSnapshot(workspaceStore.getSnapshot());
    sendSession();
    const unsubscribe = workspaceStore.subscribe(sendSnapshot);
    const unsubscribeSession = sessionStore.subscribe(sendSession);
    const keepAlive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
      unsubscribeSession();
      res.end();
    });
  });

  // =========================================================================
  // Model Context Protocol (Streamable HTTP Endpoint)
  // =========================================================================
  app.post('/mcp', requireGm, async (req, res) => {
    await serveMcp(createHexMapMcpServer(), req, res);
  });

  app.get('/mcp', (req, res) => {
    if (req.headers.accept?.includes('text/event-stream')) {
      res.status(405).json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Method not allowed: stateless Streamable HTTP MCP handles POST requests.',
        },
        id: null,
      });
      return;
    }

    res.json({
      name: 'hex-map-creator',
      version: '2.0.0',
      protocol: 'Model Context Protocol (Streamable HTTP)',
      endpoint: '/mcp',
      gameMasterAuth: 'Loopback, or X-GM-Key / Authorization: Bearer <GM key>',
      playerEndpoint: '/mcp/player?token=<player token from POST /api/table/join>',
      stdioCommand: 'npm run mcp',
    });
  });

  app.delete('/mcp', (_req, res) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed: stateless Streamable HTTP MCP sessions do not require DELETE.',
      },
      id: null,
    });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hex Map Creator server running on http://0.0.0.0:${PORT}`);
    console.log(`MCP Streamable HTTP endpoint ready at http://0.0.0.0:${PORT}/mcp`);
    console.log(`Room code for players: ${sessionStore.getRoomCode()}  (join at http://<this-machine>:${PORT}/?room=${sessionStore.getRoomCode()})`);
    console.log(`Game Master key (to be GM from another device): ${sessionStore.gmKey}`);
  });
}

startServer();
