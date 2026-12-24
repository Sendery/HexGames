import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { HexOrientation, MapData } from '../../types';
import { t } from '../../i18n';
import { TERRAIN_IDS, TERRAINS } from '../../services/tiles/catalog';
import { BOARD_LIMITS, createBoardMap, createSketchMap } from '../../services/tiles/boardOps';
import { BOARD_THEMES, BoardThemeId } from '../../services/tiles/generator';
import { BOARD_SHAPES, BoardShape } from '../../services/tiles/layout';
import LivingBoard from './LivingBoard';
import { TileThumb } from './thumbs';

const SHAPE_LABELS: Record<BoardShape, string> = { rectangle: 'Rectangle', hexagon: 'Hexagon', round: 'Circle', ragged: 'Ragged edge' };
const THEME_TILES: Record<BoardThemeId, string> = {
  overworld: 'castle', greenwood: 'great-tree', islands: 'palms', temple: 'altar', caverns: 'crystals', dungeon: 'dungeon-library', swamp: 'witch-hut', frost: 'mountain', inferno: 'volcano',
};
const field = 'w-full px-2.5 py-1.5 text-sm bg-slate-950 border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500';

/** Options of a tile board. Reports the finished map every time something changes. */
export const TileBoardSetup: React.FC<{ onChange: (map: MapData | null) => void }> = ({ onChange }) => {
  const [theme, setTheme] = useState<BoardThemeId>('overworld');
  const [seed, setSeed] = useState(() => 1 + Math.floor(Math.random() * 9999));
  const [cols, setCols] = useState(12);
  const [rows, setRows] = useState(9);
  const [shape, setShape] = useState<BoardShape>('rectangle');
  const [orientation, setOrientation] = useState<HexOrientation>('pointy');
  const [landmarks, setLandmarks] = useState(0.5);
  const [roads, setRoads] = useState(true);
  const [sketch, setSketch] = useState('');
  const [drawing, setDrawing] = useState(false);

  const result = useMemo<{ map: MapData | null; notes: string[] }>(() => {
    try {
      if (drawing) return sketch.trim() ? createSketchMap({ rows: sketch.split('\n'), orientation, seed }) : { map: null, notes: [] };
      return { map: createBoardMap({ theme, seed, cols, rows, shape, orientation, landmarks, roads }), notes: [] };
    } catch (error) {
      return { map: null, notes: [error instanceof Error ? error.message : String(error)] };
    }
  }, [drawing, sketch, theme, seed, cols, rows, shape, orientation, landmarks, roads]);
  useEffect(() => onChange(result.map), [result.map, onChange]);

  return (
    <div className="space-y-4">
      {!drawing && (
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('Theme')}>
          {BOARD_THEMES.map((x) => (
            <button
              key={x.id} type="button" role="radio" aria-checked={theme === x.id} title={t(x.description)} onClick={() => setTheme(x.id)}
              className={`flex flex-col items-center gap-1 p-2 rounded-md text-sm leading-tight ${theme === x.id ? 'bg-sky-950 ring-2 ring-sky-500 text-white font-bold' : 'text-slate-300 hover:bg-slate-800'}`}
            >
              <TileThumb tile={THEME_TILES[x.id]} className="w-16 h-16" />
              {t(x.label)}
            </button>
          ))}
        </div>
      )}

      {drawing && (
        <div className="space-y-2">
          <label className="block text-xs text-slate-400">
            {t('One letter per hex, one line per row. A dot leaves a hole.')}
            <textarea value={sketch} onChange={(e) => setSketch(e.target.value)} rows={8} spellCheck={false} placeholder={'wwwwwwww\nwssggsww\nwsgffgsw\nwwsggsww'} className={`${field} mt-1 font-mono tracking-[0.35em]`} />
          </label>
          <p className="text-xs text-slate-400 leading-5">{TERRAIN_IDS.map((id) => `${TERRAINS[id].letter} ${t(TERRAINS[id].label)}`).join(' · ')}</p>
        </div>
      )}

      {!drawing && (
        <>
          <div className="grid grid-cols-2 gap-3">
            {([['Columns', cols, setCols], ['Rows', rows, setRows]] as const).map(([label, value, set]) => (
              <label key={label} className="block text-xs text-slate-400">
                <span className="flex justify-between"><span>{t(label)}</span><span className="tabular-nums">{value}</span></span>
                <input type="range" min={BOARD_LIMITS.minSide} max={24} value={value} onChange={(e) => set(Number(e.target.value))} className="w-full accent-sky-500" />
              </label>
            ))}
            <label className="block text-xs text-slate-400">
              {t('Shape')}
              <select value={shape} onChange={(e) => setShape(e.target.value as BoardShape)} className={`${field} mt-1`}>
                {BOARD_SHAPES.map((s) => <option key={s} value={s}>{t(SHAPE_LABELS[s])}</option>)}
              </select>
            </label>
            <label className="block text-xs text-slate-400">
              <span className="flex justify-between"><span>{t('Special places')}</span><span className="tabular-nums">{Math.round(landmarks * 100)}%</span></span>
              <input type="range" min={0} max={1} step={0.1} value={landmarks} onChange={(e) => setLandmarks(Number(e.target.value))} className="w-full accent-sky-500 mt-2" />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input type="checkbox" checked={roads} onChange={(e) => setRoads(e.target.checked)} className="w-4 h-4 accent-sky-500" /> {t('Roads and rivers')}
          </label>
        </>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-xs text-slate-400 w-28">
          {t('Hex orientation')}
          <select value={orientation} onChange={(e) => setOrientation(e.target.value as HexOrientation)} className={`${field} mt-1`}>
            <option value="pointy">{t('Pointy')}</option>
            <option value="flat">{t('Flat')}</option>
          </select>
        </label>
        <label className="block text-xs text-slate-400 w-24">
          {t('Seed')}
          <input type="number" min={1} value={seed} onChange={(e) => setSeed(Math.max(1, Math.floor(Number(e.target.value)) || 1))} className={`${field} mt-1`} />
        </label>
        <button type="button" className="btn btn-quiet" onClick={() => setSeed(1 + Math.floor(Math.random() * 9999))}>{t('Another one')}</button>
        <button type="button" className="btn btn-quiet" aria-pressed={drawing} onClick={() => setDrawing((v) => !v)}>{drawing ? t('Use a theme') : t('Draw it with letters')}</button>
      </div>
      {result.notes.map((n) => <p key={n} className="text-xs text-rose-300">{n}</p>)}
    </div>
  );
};

/** The live board, fitted to the space available. */
export const TileBoardPreview: React.FC<{ map: MapData }> = ({ map }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: 420 });
  useEffect(() => {
    if (!ref.current) return;
    const watch = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, []);
  const view = useMemo(() => {
    const { imageWidth, imageHeight } = map.config;
    const scale = Math.min(size.w / imageWidth, size.h / imageHeight) * 0.95;
    return { scale, offsetX: (size.w - imageWidth * scale) / 2, offsetY: (size.h - imageHeight * scale) / 2 };
  }, [map.config, size]);
  return <div ref={ref} className="relative w-full" style={{ aspectRatio: `${map.config.imageWidth} / ${map.config.imageHeight}`, maxHeight: 'calc(100vh - 160px)' }}><LivingBoard mapData={map} view={view} turn={1} effect={null} /></div>;
};
