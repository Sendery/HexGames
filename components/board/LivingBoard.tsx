import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BoardEffectCommand, MapData } from '../../types';
import { isStagedOnTurn, stageOf } from '../../services/tiles/stage';
import { BoardEngine, CameraView } from './engine';
import OverlayLayer from './OverlayLayer';

/** Should this map be drawn by the engine instead of as a still picture? */
export const isLiveBoard = (map: MapData): boolean => {
  const stage = stageOf(map);
  return Boolean(map.board) || stage.alive || stage.objects.length > 0 || Boolean(stage.zones?.length);
};

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Props {
  mapData: MapData;
  view: CameraView;
  /** Turn being shown; null shows everything. */
  turn: number | null;
  effect: BoardEffectCommand | null;
  /** false while another screen covers the map: nothing is drawn. */
  active?: boolean;
  /** The board is complete and labels can be shown. */
  onSettled?: (settled: boolean) => void;
}

/** Everything under the grid and the labels: the live board, or the still picture, and the GIF overlays. */
const LivingBoard: React.FC<Props> = ({ mapData, view, turn, effect, active = true, onSettled }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<BoardEngine | null>(null);
  const viewRef = useRef(view);
  const [failed, setFailed] = useState(false);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [summoned, setSummoned] = useState(false);
  const firstEffect = useRef(effect?.nonce ?? null);
  const stage = stageOf(mapData);
  // an effect on a still picture wakes the engine up
  const live = !failed && (isLiveBoard(mapData) || summoned);
  const redraw = useRef(true);
  viewRef.current = view;
  redraw.current = true;

  useEffect(() => { if (effect && effect.nonce !== firstEffect.current) setSummoned(true); }, [effect]);

  useEffect(() => {
    if (mapData.board || !live) return setImage(null);
    let gone = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => { if (!gone) setImage(img); };
    img.src = mapData.image;
    return () => { gone = true; };
  }, [mapData.image, Boolean(mapData.board), live]);

  const objects = useMemo(() => stage.objects.filter((o) => isStagedOnTurn(o, turn)), [stage.objects, turn]);
  const zones = useMemo(() => (stage.zones ?? []).filter((z) => isStagedOnTurn(z, turn)), [stage.zones, turn]);
  const overlays = useMemo(() => stage.overlays.filter((o) => o.visible && isStagedOnTurn(o, turn)), [stage.overlays, turn]);

  // the engine and its loop
  useEffect(() => {
    if (!live || !canvasRef.current) return;
    let engine: BoardEngine;
    try {
      engine = new BoardEngine(canvasRef.current, { reducedMotion: reducedMotion() });
    } catch (error) {
      console.warn('Living board switched off:', error);
      setFailed(true);
      return;
    }
    engineRef.current = engine;
    engine.onPhase = (phase) => onSettled?.(phase === 'here');
    if (import.meta.env?.DEV) (window as unknown as { __board?: BoardEngine }).__board = engine;
    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      if (engine.isLost) return setFailed(true);
      const box = boxRef.current;
      if (!box || !activeRef.current || document.hidden || (!engine.busy && !redraw.current)) return;
      redraw.current = false;
      engine.draw(viewRef.current, box.clientWidth, box.clientHeight, performance.now() / 1000);
      // layers above (GIFs, labels) follow the tremor through these two variables
      const host = box.parentElement ?? box;
      host.style.setProperty('--shake-x', `${engine.shake.x.toFixed(2)}px`);
      host.style.setProperty('--shake-y', `${engine.shake.y.toFixed(2)}px`);
    };
    frame = requestAnimationFrame(loop);
    const resize = new ResizeObserver(() => { redraw.current = true; });
    if (boxRef.current) resize.observe(boxRef.current);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);
  const activeRef = useRef(active);
  activeRef.current = active;

  // data
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || (!mapData.board && !image)) return;
    let gone = false;
    engine.setScene({ map: mapData, stage, objects, zones }, image, performance.now() / 1000).then(
      () => { if (!gone) { redraw.current = true; } },
      (error) => { console.warn('Living board switched off:', error); if (!gone) setFailed(true); },
    );
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapData.board, mapData.hexes, mapData.config, mapData.stage, objects, zones, image, live]);
  useEffect(() => { if (!live) { onSettled?.(true); } }, [live]); // eslint-disable-line react-hooks/exhaustive-deps

  // one-shot effects
  const played = useRef(effect?.nonce ?? null);
  useEffect(() => {
    if (!effect || played.current === effect.nonce) return;
    let tries = 0;
    const go = () => {
      const engine = engineRef.current;
      if (engine && engine.phase !== 'waiting') {
        played.current = effect.nonce;
        engine.play(effect, performance.now() / 1000);
        redraw.current = true;
      } else if (tries++ < 40) timer = window.setTimeout(go, 100);
    };
    let timer = window.setTimeout(go, 0);
    return () => window.clearTimeout(timer);
  }, [effect]);

  return (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden isolate bg-black pointer-events-none">
      {live && <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 w-full h-full" />}
      {!live && <StillPicture mapData={mapData} view={view} />}
      <OverlayLayer map={mapData} overlays={overlays} view={view} />
    </div>
  );
};

const StillPicture: React.FC<{ mapData: MapData; view: CameraView }> = ({ mapData, view }) => (
  <img
    src={mapData.image}
    alt=""
    className="absolute left-0 top-0 max-w-none origin-top-left"
    style={{
      width: mapData.config.imageWidth, height: mapData.config.imageHeight,
      transform: `translate(${view.offsetX}px, ${view.offsetY}px) scale(${view.scale})`,
    }}
  />
);

export default LivingBoard;
