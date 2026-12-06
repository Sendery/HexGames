import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { View } from './types';
import { generateAiCartographicMap } from './server/aiMapGenerator';
import {
  generateAiAnimatedGif,
  generateAiDialogueScript,
  generateAiSpeechAudio,
} from './server/aiDialogueGenerator';
import { workspaceStore } from './server/workspaceStore';
import { createHexMapMcpServer } from './mcp/createMcpServer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT =
  process.env.NGINX_PORT && process.env.PORT === process.env.NGINX_PORT
    ? Number(process.env.DEFAULT_APP_PORT) || 3000
    : Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const WorkspaceSyncBodySchema = z.object({
  mapData: z.unknown().nullable().optional(),
  uiState: z
    .object({
      view: z.enum([View.Setup, View.Editor, View.Export]).optional(),
      turnFilterEnabled: z.boolean().optional(),
      currentTurn: z.number().int().min(1).optional(),
      focusedHexId: z.string().nullable().optional(),
      focusedEventId: z.string().nullable().optional(),
      measureHexIds: z.tuple([z.string().nullable(), z.string().nullable()]).optional(),
      focusedDialogueEventId: z.string().nullable().optional(),
      activeDialogueLineIndex: z.number().int().min(0).nullable().optional(),
    })
    .optional(),
  source: z.enum(['ui', 'mcp']).optional(),
});

function geminiErrorStatus(message: string): number {
  if (message.includes('GEMINI_API_KEY')) return 400;
  if (message.includes('403') || message.includes('PERMISSION_DENIED')) return 403;
  if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) return 429;
  return 500;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '24mb' }));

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
    res.json(workspaceStore.getSnapshot());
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

    const { mapData, uiState, source = 'ui' } = parsed.data;
    let snapshot = workspaceStore.getSnapshot();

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
      source: snapshot.source,
    });
  });

  app.get('/api/workspace/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendSnapshot = (snap: ReturnType<typeof workspaceStore.getSnapshot>) => {
      res.write(`event: workspace\ndata: ${JSON.stringify(snap)}\n\n`);
    };

    sendSnapshot(workspaceStore.getSnapshot());
    const unsubscribe = workspaceStore.subscribe(sendSnapshot);
    const keepAlive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
      res.end();
    });
  });

  // =========================================================================
  // Model Context Protocol (Streamable HTTP Endpoint)
  // =========================================================================
  app.post('/mcp', async (req, res) => {
    const server = createHexMapMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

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
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal MCP server error' },
          id: null,
        });
      }
    }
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
  });
}

startServer();
