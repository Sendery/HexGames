import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_WORKSPACE_UI_STATE } from '../../constants';
import type { MapData, WorkspaceUIState } from '../../types';
import { t } from '../../i18n';
import { playbackMap } from '../../services/encounters';
import { drawMap } from '../../services/mapService';
import { filterMapForPlayers } from '../../services/playerView';
import { gmUrl } from '../../services/sessionClient';
import type { CameraView } from './engine';
import LivingBoard from './LivingBoard';

/**
 * The board alone on black, for a projector or a second screen. It shows exactly what players may see and
 * follows the table (turn, open encounter, effects). The picture can be moved, scaled and turned to match the
 * table; every projector remembers its own setting.
 */
interface Setting { zoom: number; x: number; y: number; turn: number; mirror: boolean; grid: boolean; labels: boolean }
const PLAIN: Setting = { zoom: 1, x: 0, y: 0, turn: 0, mirror: false, grid: false, labels: true };
const STORE = 'hexgames-board-screen';
const load = (): Setting => {
  try { return { ...PLAIN, ...(JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Setting>) }; } catch { return PLAIN; }
};

const BoardScreen: React.FC = () => {
  const [parent, setParent] = useState<MapData | null>(null);
  const [ui, setUi] = useState<WorkspaceUIState>(DEFAULT_WORKSPACE_UI_STATE);
  const [set, setSet] = useState<Setting>(load);
  const [box, setBox] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [settled, setSettled] = useState(true);
  const [help, setHelp] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const seen = useRef('');

  useEffect(() => {
    const es = new EventSource(gmUrl('/api/workspace/stream'));
    es.addEventListener('workspace', (event) => {
      const snap = JSON.parse((event as MessageEvent<string>).data) as { mapData: MapData | null; uiState: WorkspaceUIState };
      setUi((prev) => ({ ...prev, ...snap.uiState }));
      // unchanged maps keep their identity, so a new turn does not reload the board
      const next = JSON.stringify(snap.mapData);
      if (next !== seen.current) { seen.current = next; setParent(snap.mapData); }
    });
    return () => es.close();
  }, []);
  useEffect(() => {
    const resize = () => setBox({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => { localStorage.setItem(STORE, JSON.stringify(set)); }, [set]);
  useEffect(() => {
    const timer = window.setTimeout(() => setHelp(false), 6000);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const step = e.shiftKey ? 40 : 8;
      if (k === 'f') void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
      else if (k === 'r') setSet((s) => ({ ...s, turn: (s.turn + 90) % 360 }));
      else if (k === 'm') setSet((s) => ({ ...s, mirror: !s.mirror }));
      else if (k === 'g') setSet((s) => ({ ...s, grid: !s.grid }));
      else if (k === 'l') setSet((s) => ({ ...s, labels: !s.labels }));
      else if (k === '0') setSet((s) => ({ ...s, zoom: 1, x: 0, y: 0 }));
      else if (k === '+' || k === '=') setSet((s) => ({ ...s, zoom: Math.min(6, s.zoom * 1.05) }));
      else if (k === '-') setSet((s) => ({ ...s, zoom: Math.max(0.2, s.zoom / 1.05) }));
      else if (k.startsWith('arrow')) setSet((s) => ({ ...s, x: s.x + (k === 'arrowright' ? step : k === 'arrowleft' ? -step : 0), y: s.y + (k === 'arrowdown' ? step : k === 'arrowup' ? -step : 0) }));
      else if (k === 'h' || k === '?') setHelp((v) => !v);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const turn = Math.max(1, ui.currentTurn);
  const map = useMemo<MapData | null>(() => {
    const playing = playbackMap(parent, ui);
    return playing ? { ...playing, ...filterMapForPlayers(playing, turn) } : null;
  }, [parent, ui.activeEncounterId, turn]); // eslint-disable-line react-hooks/exhaustive-deps

  const side = set.turn % 180 !== 0;
  const [w, h] = side ? [box.h, box.w] : [box.w, box.h];
  const view = useMemo<CameraView>(() => {
    if (!map) return { scale: 1, offsetX: 0, offsetY: 0 };
    const { imageWidth, imageHeight } = map.config;
    const scale = Math.min(w / imageWidth, h / imageHeight) * 0.96 * set.zoom;
    return { scale, offsetX: (w - imageWidth * scale) / 2 + set.x, offsetY: (h - imageHeight * scale) / 2 + set.y };
  }, [map, w, h, set.zoom, set.x, set.y]);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !map) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.translate(view.offsetX, view.offsetY);
    ctx.scale(view.scale, view.scale);
    drawMap(ctx, map, new Image(), null, 1, {
      pictureBelow: true, visibleCategories: set.labels ? DEFAULT_WORKSPACE_UI_STATE.filters.categories : ({} as WorkspaceUIState['filters']['categories']),
      currentTurn: turn, showGrid: set.grid, showCoordinates: false, showRegions: false, showRegionFills: false, showEventLinks: false, showDialoguePaths: false,
      gridColor: '#ffffff', gridOpacity: 0.35,
    });
  }, [map, w, h, view, set.grid, set.labels, turn]);
  useEffect(paint, [paint]);

  return (
    <main
      className="fixed inset-0 bg-black overflow-hidden cursor-none"
      aria-label={t('Projector screen')}
      style={{ cursor: help ? 'default' : 'none' }}
      onWheel={(e) => setSet((s) => ({ ...s, zoom: Math.min(6, Math.max(0.2, s.zoom * (e.deltaY < 0 ? 1.04 : 1 / 1.04))) }))}
      onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; }}
      onPointerUp={() => { drag.current = null; }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const [dx, dy] = [e.clientX - drag.current.x, e.clientY - drag.current.y];
        drag.current = { x: e.clientX, y: e.clientY };
        const a = (-set.turn * Math.PI) / 180, m = set.mirror ? -1 : 1;
        const [ux, uy] = [dx * m, dy];
        setSet((s) => ({ ...s, x: s.x + ux * Math.cos(a) - uy * Math.sin(a), y: s.y + ux * Math.sin(a) + uy * Math.cos(a) }));
      }}
    >
      <div
        className="absolute left-1/2 top-1/2"
        style={{ width: w, height: h, transform: `translate(-50%, -50%) scaleX(${set.mirror ? -1 : 1}) rotate(${set.turn}deg)` }}
      >
        {map && <LivingBoard mapData={map} view={view} turn={turn} effect={ui.boardEffect ?? null} onSettled={setSettled} />}
        <canvas
          ref={canvasRef} aria-hidden="true" className="absolute inset-0 w-full h-full transition-opacity duration-700 pointer-events-none"
          style={{ opacity: settled ? 1 : 0, transform: 'translate(var(--shake-x, 0), var(--shake-y, 0))' }}
        />
      </div>
      {!map && <p className="absolute inset-0 flex items-center justify-center text-2xl text-slate-400 font-display">{t('Open a map in HexGames and it appears here.')}</p>}
      {help && (
        <p className="absolute bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-md bg-slate-950/90 text-slate-200 text-sm whitespace-nowrap">
          {t('F full screen · drag and wheel to fit the table · R turn · M mirror · G grid · L labels · 0 reset · H help')}
        </p>
      )}
    </main>
  );
};

export default BoardScreen;
