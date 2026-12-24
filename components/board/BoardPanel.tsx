import React, { useMemo, useRef, useState } from 'react';
import {
  BoardEffectCommand, BoardEffectKind, BoardObject, BoardOverlay, BoardStage, BoardZone, BoardZoneKind, MapData, OverlayBlend, TurnActivationType,
} from '../../types';
import { t } from '../../i18n';
import { EDGE_FEATURE_IDS, EDGE_FEATURES, EdgeFeature, TERRAIN_IDS, TERRAINS, BOARD_OBJECTS, OBJECT_BY_ID, TILE_BY_ID, TerrainId } from '../../services/tiles/catalog';
import { BOARD_THEMES, BoardThemeId } from '../../services/tiles/generator';
import {
  BOARD_EFFECTS, BOARD_LIGHTS, BOARD_WEATHERS, BOARD_ZONES, EFFECT_GROUPS, ENTRANCE_ORDERS, ENTRANCE_STYLES, OVERLAY_BLENDS, OVERLAY_BY_ID, OVERLAY_LIBRARY, overlayUrl,
  patchStage, removeObject, removeOverlay, removeZone, saveObject, saveOverlay, saveZone, stageOf,
} from '../../services/tiles/stage';
import { boardProblems, fillHexes, placeTile, rebuildBoard, tilesThatFit } from '../../services/tiles/boardOps';
import { isSafeMediaUrl } from '../../services/hexCore';
import { readImageFile } from '../ImageField';
import { DeleteIcon, EyeIcon, EyeOffIcon, UploadIcon } from '../icons';
import { ObjectThumb, TileThumb } from './thumbs';

/** What a click on the map does while the Board tab is open. */
export type BoardBrush =
  | { kind: 'terrain'; terrain: TerrainId }
  /** A path, river, city wall, tunnel or hall drawn from hex to hex; null erases them. */
  | { kind: 'line'; feature: EdgeFeature | null }
  /** Hexes on fire, flooded... that stay; null cleans them. */
  | { kind: 'zone'; zone: BoardZoneKind | null }
  | { kind: 'object'; object: string }
  | { kind: 'overlay'; source: string }
  | { kind: 'erase' };

interface Props {
  mapData: MapData;
  setMapData: (action: React.SetStateAction<MapData | null>) => void;
  focusedHexId: string | null;
  currentTurn: number;
  turnLabel: string;
  brush: BoardBrush | null;
  onBrush: (brush: BoardBrush | null) => void;
  onEffect: (effect: BoardEffectCommand) => void;
  onError: (message: string) => void;
}

const field = 'w-full px-2 py-1.5 text-sm bg-slate-950 border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500';
const iconButton = 'p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-slate-800';

const Section: React.FC<{ title: string; hint?: string; open?: boolean; children: React.ReactNode }> = ({ title, hint, open, children }) => (
  <details open={open} className="group border-b border-slate-700 pb-3">
    <summary className="cursor-pointer list-none flex items-center justify-between py-1 font-display text-xl text-slate-50">
      {title}
      <span aria-hidden="true" className="text-sky-300 transition-transform group-open:rotate-90">›</span>
    </summary>
    {hint && <p className="text-xs text-slate-400 mb-2">{hint}</p>}
    <div className="space-y-2.5">{children}</div>
  </details>
);

const Pick = <T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string; hint?: string }[]; onChange: (v: T) => void }) => (
  <label className="block text-xs text-slate-400">
    {label}
    <select value={value} onChange={(e) => onChange(e.target.value as T)} title={t(options.find((o) => o.id === value)?.hint ?? '')} className={`${field} mt-1`}>
      {options.map((o) => <option key={o.id} value={o.id}>{t(o.label)}</option>)}
    </select>
  </label>
);

/** Slider that only saves when released, so that dragging is one undo step. */
const Slide: React.FC<{ label: string; value: number; min?: number; max?: number; step?: number; show?: (v: number) => string; onChange: (v: number) => void }> = ({
  label, value, min = 0, max = 1, step = 0.05, show = (v) => `${Math.round(v * 100)}%`, onChange,
}) => {
  const [draft, setDraft] = useState<number | null>(null);
  const now = draft ?? value;
  const commit = () => { if (draft !== null && draft !== value) onChange(draft); setDraft(null); };
  return (
    <label className="block text-xs text-slate-400">
      <span className="flex justify-between"><span>{label}</span><span className="tabular-nums">{show(now)}</span></span>
      <input
        type="range" min={min} max={max} step={step} value={now} className="w-full accent-sky-500"
        onChange={(e) => setDraft(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit}
      />
    </label>
  );
};

const Toggle: React.FC<{ label: string; value: boolean; onChange: (v: boolean) => void }> = ({ label, value, onChange }) => (
  <label className="flex items-center gap-2 text-sm text-slate-200">
    <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4 accent-sky-500" /> {label}
  </label>
);

export const BoardPanel: React.FC<Props> = ({ mapData, setMapData, focusedHexId, currentTurn, turnLabel, brush, onBrush, onEffect, onError }) => {
  const stage = stageOf(mapData);
  const fileRef = useRef<HTMLInputElement>(null);
  const [radius, setRadius] = useState(1);
  const [url, setUrl] = useState('');
  const [where, setWhere] = useState<string>('hex');
  const [theme, setTheme] = useState<BoardThemeId>((BOARD_THEMES.find((x) => x.id === mapData.board?.theme)?.id ?? 'overworld'));

  /** Apply a pure operation; its error message is shown instead of breaking the map. */
  const run = (op: (map: MapData) => MapData) => {
    try {
      const next = op(mapData);
      setMapData(next);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };
  const setStage = (patch: Partial<Omit<BoardStage, 'entrance'>> & { entrance?: Partial<BoardStage['entrance']> }) => run((m) => patchStage(m, patch));
  const play = (kind: BoardEffectKind) => onEffect({ kind, ...(focusedHexId ? { hexId: focusedHexId } : {}), radius, nonce: Date.now() });

  const fits = useMemo(() => (mapData.board && focusedHexId ? tilesThatFit(mapData, focusedHexId) : []), [mapData, focusedHexId]);
  const problems = useMemo(() => (mapData.board ? boardProblems(mapData) : []), [mapData]);
  const holes = mapData.board ? mapData.hexes.filter((h) => !mapData.board!.tiles[h.id]).length : 0;

  const target = (): BoardOverlay['target'] | null => {
    if (where === 'board') return { kind: 'board' };
    if (where !== 'hex') return { kind: 'region', regionId: where };
    return focusedHexId ? { kind: 'hex', hexId: focusedHexId } : null;
  };
  const addOverlay = (source: string, name?: string) => {
    const at = target();
    if (!at) return onBrush({ kind: 'overlay', source });
    run((m) => saveOverlay(m, { source, target: at, ...(name ? { name } : {}), ...(at.kind === 'hex' ? {} : { scale: 1 }) }).map);
  };
  const turnOnly = (x: BoardObject | BoardOverlay | BoardZone) => (x.turnActivation?.type === TurnActivationType.Start ? x.turnActivation.startTurn ?? 1 : 0);
  const fromTurn = (turn: number) => (turn > 0 ? { type: TurnActivationType.Start, startTurn: turn } : undefined);
  const isBrush = (b: BoardBrush) => JSON.stringify(b) === JSON.stringify(brush);
  const toggleBrush = (b: BoardBrush) => onBrush(isBrush(b) ? null : b);

  return (
    <div className="space-y-3">
      <Section title={t('Effects')} open hint={focusedHexId ? t('They happen on the selected hex, for everyone at the table.') : t('They happen in the middle of the board. Select a hex to aim.')}>
        <div className="flex gap-2">
          <button type="button" className="btn btn-primary flex-1" onClick={() => play('entrance')}>{t('Build the board')}</button>
          <button type="button" className="btn btn-quiet" onClick={() => play('exit')}>{t('Take it away')}</button>
        </div>
        {EFFECT_GROUPS.map((g) => (
          <div key={g.id} role="group" aria-label={t(g.label)}>
            <p className="text-xs text-slate-400 mb-1">{t(g.label)}</p>
            <div className="grid grid-cols-3 gap-1.5">
              {BOARD_EFFECTS.filter((e) => e.group === g.id).map((e) => (
                <button key={e.id} type="button" title={t(e.hint)} onClick={() => play(e.id)} className="px-1.5 py-2 text-xs font-bold leading-tight text-slate-100 bg-slate-800 hover:bg-slate-700 rounded-md">
                  {t(e.label)}
                </button>
              ))}
            </div>
          </div>
        ))}
        <Slide label={t('Hexes around the target')} value={radius} min={0} max={5} step={1} show={String} onChange={setRadius} />
        <a href="/?screen=board" target="_blank" rel="noreferrer" className="btn btn-quiet w-full text-center block">{t('Open the projector screen')}</a>
      </Section>

      <Section title={t('Zones')} open hint={t('Choose what happens there and paint hexes on the map. It stays until you clean it.')}>
        <div className="grid grid-cols-5 gap-1.5">
          {[...BOARD_ZONES.map((z) => ({ zone: z.id as BoardZoneKind | null, label: z.label, hint: z.hint, tint: z.tint as number[] | null })), { zone: null, label: 'Clean', hint: 'Take the zones off the hexes you paint.', tint: null }].map(({ zone, label, hint, tint }) => (
            <button
              key={label} type="button" title={t(hint)} aria-pressed={isBrush({ kind: 'zone', zone })} onClick={() => toggleBrush({ kind: 'zone', zone })}
              className={`flex flex-col items-center gap-1 p-1 rounded-md text-[11px] leading-tight text-center ${isBrush({ kind: 'zone', zone }) ? 'bg-sky-950 ring-2 ring-sky-500 text-white font-bold' : 'text-slate-300 hover:bg-slate-800'}`}
            >
              {tint ? <span aria-hidden="true" className="w-7 h-7 rounded-full" style={{ background: `radial-gradient(circle at 35% 30%, rgb(255 255 255 / .55), rgb(${tint.join(' ')}) 55%)` }} /> : <DeleteIcon className="w-7 h-7" />}
              {t(label)}
            </button>
          ))}
        </div>
        {(stage.zones ?? []).length > 0 && (
          <ul className="space-y-1.5">
            {stage.zones!.map((z) => (
              <li key={z.id} className="px-2 py-1.5 bg-slate-950/45 rounded-sm text-sm">
                <div className="flex items-center gap-1.5">
                  <span className="flex-1 min-w-0 truncate">{z.name || t(BOARD_ZONES.find((k) => k.id === z.kind)!.label)} <span className="text-xs text-slate-400">{t('{count} hexes', { count: z.hexIds.length })}</span></span>
                  <TurnButton turn={turnOnly(z)} currentTurn={currentTurn} turnLabel={turnLabel} onChange={(turn) => run((m) => patchStage(m, { zones: (stageOf(m).zones ?? []).map((x) => (x.id === z.id ? { ...x, turnActivation: fromTurn(turn) } : x)) }))} />
                  <HideButton hidden={Boolean(z.hiddenFromPlayers)} onChange={(hiddenFromPlayers) => run((m) => saveZone(m, { id: z.id, hiddenFromPlayers }).map)} />
                  <button type="button" className={iconButton} aria-label={t('Delete')} title={t('Delete')} onClick={() => run((m) => removeZone(m, z.id))}><DeleteIcon className="w-4 h-4" /></button>
                </div>
                <Slide label={t('Strength')} value={z.intensity} min={0.1} onChange={(intensity) => run((m) => saveZone(m, { id: z.id, intensity }).map)} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('How the board appears')}>
        <Pick label={t('Style')} value={stage.entrance.style} options={ENTRANCE_STYLES} onChange={(style) => setStage({ entrance: { style } })} />
        <Pick label={t('Order')} value={stage.entrance.order} options={ENTRANCE_ORDERS} onChange={(order) => setStage({ entrance: { order } })} />
        <Slide label={t('Duration')} value={stage.entrance.durationMs / 1000} min={1} max={15} step={0.5} show={(v) => `${v} s`} onChange={(v) => setStage({ entrance: { durationMs: v * 1000 } })} />
        <Slide label={t('Table tremor')} value={stage.entrance.tremor} onChange={(tremor) => setStage({ entrance: { tremor } })} />
      </Section>

      <Section title={t('Light and weather')} open>
        <Toggle label={t('Living board (wind, waves, weather)')} value={stage.alive} onChange={(alive) => setStage({ alive })} />
        <div className="grid grid-cols-2 gap-2">
          <Pick label={t('Light')} value={stage.light} options={BOARD_LIGHTS} onChange={(light) => setStage({ light })} />
          <Pick label={t('Weather')} value={stage.weather} options={BOARD_WEATHERS} onChange={(weather) => setStage({ weather, ...(weather !== 'none' ? { alive: true } : {}) })} />
        </div>
        {stage.weather !== 'none' && <Slide label={t('Amount of weather')} value={stage.weatherAmount} onChange={(weatherAmount) => setStage({ weatherAmount })} />}
        <Slide label={t('Wind')} value={stage.wind} onChange={(wind) => setStage({ wind })} />
        <Slide label={t('Depth sway (for projection)')} value={stage.parallax} onChange={(parallax) => setStage({ parallax })} />
        <Slide label={t('Joints between tiles')} value={stage.joints} onChange={(joints) => setStage({ joints })} />
        <Toggle label={t('Cloud shadows')} value={stage.cloudShadows} onChange={(cloudShadows) => setStage({ cloudShadows })} />
      </Section>

      {mapData.board ? (
        <Section title={t('Tiles')} open hint={t('Choose a terrain and paint on the map. The tiles around it change so that everything still fits.')}>
          <div className="grid grid-cols-5 gap-1">
            {TERRAIN_IDS.map((id) => (
              <button
                key={id} type="button" aria-pressed={isBrush({ kind: 'terrain', terrain: id })} onClick={() => toggleBrush({ kind: 'terrain', terrain: id })}
                className={`flex flex-col items-center gap-0.5 p-1 rounded-md text-[11px] leading-tight text-center ${isBrush({ kind: 'terrain', terrain: id }) ? 'bg-sky-950 ring-2 ring-sky-500 text-white font-bold' : 'text-slate-300 hover:bg-slate-800'}`}
              >
                <TileThumb tile={id} className="w-11 h-11" /> {t(TERRAINS[id].label)}
              </button>
            ))}
            <button
              type="button" aria-pressed={brush?.kind === 'erase'} onClick={() => toggleBrush({ kind: 'erase' })}
              className={`flex flex-col items-center justify-end gap-1 p-1 rounded-md text-[11px] leading-tight ${brush?.kind === 'erase' ? 'bg-sky-950 ring-2 ring-sky-500 text-white font-bold' : 'text-slate-300 hover:bg-slate-800'}`}
            >
              <DeleteIcon className="w-7 h-7" /> {t('Remove tile')}
            </button>
          </div>
          <div>
            <p className="text-xs text-slate-400 mb-1">{t('Draw from hex to hex: drag over the map. Tunnels dig through rock and open into the caves they reach.')}</p>
            <div className="grid grid-cols-3 gap-1.5">
              {[...EDGE_FEATURE_IDS, null].map((feature) => (
                <button
                  key={feature ?? 'none'} type="button" title={feature ? t(EDGE_FEATURES[feature].hint) : t('Erase what joins the hexes you drag over.')} aria-pressed={isBrush({ kind: 'line', feature })} onClick={() => toggleBrush({ kind: 'line', feature })}
                  className={`px-1.5 py-2 text-xs font-bold leading-tight rounded-md ${isBrush({ kind: 'line', feature }) ? 'bg-sky-950 ring-2 ring-sky-500 text-white' : 'text-slate-100 bg-slate-800 hover:bg-slate-700'}`}
                >
                  {feature ? t(EDGE_FEATURES[feature].label) : t('Erase line')}
                </button>
              ))}
            </div>
          </div>
          {holes > 0 && <button type="button" className="btn btn-quiet w-full" onClick={() => run((m) => fillHexes(m, null).map)}>{t('Fill {count} empty hexes', { count: holes })}</button>}
          {problems.length > 0 && <p className="text-xs text-rose-300">{t('{count} edges do not match.', { count: problems.length })}</p>}
          {focusedHexId && fits.length > 0 && (
            <div>
              <p className="text-xs text-slate-400 mb-1">{t('Tiles that fit on the selected hex')}</p>
              <div className="grid grid-cols-5 gap-1 max-h-52 overflow-y-auto">
                {fits.map((f) => {
                  const now = mapData.board!.tiles[focusedHexId];
                  const on = now?.tile === f.tile && now.rot === f.rot;
                  return (
                    <button key={`${f.tile}/${f.rot}`} type="button" aria-pressed={on} title={TILE_BY_ID.get(f.tile)!.label.split(' / ').map((x) => t(x)).join(' / ')} onClick={() => run((m) => placeTile(m, focusedHexId, f))} className={`p-0.5 rounded-md ${on ? 'ring-2 ring-sky-500 bg-sky-950' : 'hover:bg-slate-800'}`}>
                      <TileThumb tile={f.tile} rot={f.rot} flat={mapData.config.orientation === 'flat'} className="w-full aspect-square" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="flex gap-2 items-end">
            <div className="flex-1"><Pick label={t('Theme')} value={theme} options={BOARD_THEMES} onChange={setTheme} /></div>
            <button type="button" className="btn btn-quiet" title={t('New tiles on the same hexes. Events and regions stay.')} onClick={() => run((m) => rebuildBoard(m, { theme, seed: 1 + Math.floor(Math.random() * 99999) }))}>{t('Shuffle')}</button>
          </div>
        </Section>
      ) : (
        <p className="text-xs text-slate-400 border-b border-slate-700 pb-3">{t('This map is an image. Light, weather, objects and overlays work on it; tiles are only for boards made of tiles.')}</p>
      )}

      <Section title={t('Objects')} hint={t('Choose an object and click on the map: it appears by magic.')}>
        <div className="grid grid-cols-5 gap-1">
          {BOARD_OBJECTS.map((o) => (
            <button
              key={o.id} type="button" title={t(o.label)} aria-label={t(o.label)} aria-pressed={isBrush({ kind: 'object', object: o.id })} onClick={() => toggleBrush({ kind: 'object', object: o.id })}
              className={`p-1 rounded-md ${isBrush({ kind: 'object', object: o.id }) ? 'bg-sky-950 ring-2 ring-sky-500' : 'hover:bg-slate-800'}`}
            >
              <ObjectThumb object={o.id} className="w-full aspect-square" />
            </button>
          ))}
        </div>
        {stage.objects.length > 0 && (
          <ul className="space-y-1">
            {stage.objects.map((o) => (
              <li key={o.id} className="flex items-center gap-1.5 px-2 py-1 bg-slate-950/45 rounded-sm text-sm">
                <ObjectThumb object={o.object} className="w-7 h-7 shrink-0" />
                <span className="flex-1 min-w-0 truncate">{o.name || t(OBJECT_BY_ID.get(o.object)!.label)} <span className="text-xs text-slate-400">{o.hexId}</span></span>
                <TurnButton turn={turnOnly(o)} currentTurn={currentTurn} turnLabel={turnLabel} onChange={(turn) => run((m) => saveObject(m, { id: o.id, turnActivation: fromTurn(turn) }).map)} />
                <HideButton hidden={Boolean(o.hiddenFromPlayers)} onChange={(hiddenFromPlayers) => run((m) => saveObject(m, { id: o.id, hiddenFromPlayers }).map)} />
                <button type="button" className={iconButton} aria-label={t('Delete')} title={t('Delete')} onClick={() => run((m) => removeObject(m, o.id))}><DeleteIcon className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('Animated overlays')} hint={t('Animated GIFs on a hex, a region or the whole board.')}>
        <label className="block text-xs text-slate-400">
          {t('Where')}
          <select value={where} onChange={(e) => setWhere(e.target.value)} className={`${field} mt-1`}>
            <option value="hex">{t('Selected hex')}</option>
            <option value="board">{t('Whole board')}</option>
            {mapData.regions.map((r) => <option key={r.id} value={r.id}>{t('Region')}: {r.name}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-4 gap-1.5">
          {OVERLAY_LIBRARY.map((o) => (
            <button
              key={o.id} type="button" title={t(o.hint)} onClick={() => addOverlay(o.id)}
              className={`rounded-md overflow-hidden bg-black text-[11px] leading-tight text-slate-200 hover:ring-2 hover:ring-sky-500 ${isBrush({ kind: 'overlay', source: o.id }) ? 'ring-2 ring-sky-500' : ''}`}
            >
              <img src={o.file} alt="" loading="lazy" className="w-full aspect-square object-contain" />
              <span className="block px-0.5 pb-1">{t(o.label)}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-1.5">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://….gif" aria-label={t('Address of a GIF')} className={field} />
          <button
            type="button" className="btn btn-quiet" disabled={!url.trim()}
            onClick={() => { if (!isSafeMediaUrl(url.trim())) return onError(t('Image must be an https://, http:// or / URL.')); addOverlay(url.trim(), 'GIF'); setUrl(''); }}
          >{t('Add')}</button>
          <button type="button" className="btn btn-quiet" aria-label={t('Upload a GIF')} title={t('Upload a GIF')} onClick={() => fileRef.current?.click()}><UploadIcon className="w-4 h-4" /></button>
          <input
            ref={fileRef} type="file" accept="image/gif,image/webp,image/apng,image/png" className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try { addOverlay(await readImageFile(file), file.name.replace(/\.[^.]+$/, '')); } catch (error) { onError(error instanceof Error ? error.message : String(error)); }
            }}
          />
        </div>
        {stage.overlays.length > 0 && (
          <ul className="space-y-1.5">
            {stage.overlays.map((o) => (
              <OverlayRow
                key={o.id} overlay={o} turn={turnOnly(o)} currentTurn={currentTurn} turnLabel={turnLabel}
                place={o.target.kind === 'hex' ? o.target.hexId : o.target.kind === 'board' ? t('Whole board') : mapData.regions.find((r) => o.target.kind === 'region' && r.id === o.target.regionId)?.name ?? '?'}
                onChange={(patch) => run((m) => saveOverlay(m, { id: o.id, ...patch }).map)}
                onTurn={(turn) => run((m) => patchStage(m, { overlays: stageOf(m).overlays.map((x) => (x.id === o.id ? { ...x, turnActivation: fromTurn(turn) } : x)) }))}
                onDelete={() => run((m) => removeOverlay(m, o.id))}
              />
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
};

const HideButton: React.FC<{ hidden: boolean; onChange: (hidden: boolean) => void }> = ({ hidden, onChange }) => (
  <button type="button" className={iconButton} aria-pressed={hidden} title={hidden ? t('Hidden from players') : t('Players can see it')} aria-label={hidden ? t('Hidden from players') : t('Players can see it')} onClick={() => onChange(!hidden)}>
    {hidden ? <EyeOffIcon className="w-4 h-4 text-rose-300" /> : <EyeIcon className="w-4 h-4" />}
  </button>
);

/** Always there, or from the turn being shown. */
const TurnButton: React.FC<{ turn: number; currentTurn: number; turnLabel: string; onChange: (turn: number) => void }> = ({ turn, currentTurn, turnLabel, onChange }) => (
  <button
    type="button" className={`px-1.5 py-1 text-xs rounded-md whitespace-nowrap ${turn ? 'bg-sky-950 text-sky-200' : 'text-slate-400 hover:bg-slate-800'}`}
    title={turn ? t('Click to show it on every turn') : t('Click to make it appear on the current turn')} onClick={() => onChange(turn ? 0 : currentTurn)}
  >
    {turn ? `${turnLabel} ${turn}+` : t('Always')}
  </button>
);

const OverlayRow: React.FC<{
  overlay: BoardOverlay; place: string; turn: number; currentTurn: number; turnLabel: string;
  onChange: (patch: Partial<BoardOverlay>) => void; onTurn: (turn: number) => void; onDelete: () => void;
}> = ({ overlay: o, place, turn, currentTurn, turnLabel, onChange, onTurn, onDelete }) => (
  <li className="px-2 py-1.5 bg-slate-950/45 rounded-sm text-sm">
    <div className="flex items-center gap-1.5">
      <img src={overlayUrl(o) ?? ''} alt="" className="w-8 h-8 object-contain bg-black rounded-sm shrink-0" />
      <span className="flex-1 min-w-0 truncate">{OVERLAY_BY_ID.has(o.source) ? t(o.name) : o.name} <span className="text-xs text-slate-400">{place}</span></span>
      <input type="checkbox" checked={o.visible} aria-label={t('Visible')} title={t('Visible')} onChange={(e) => onChange({ visible: e.target.checked })} className="w-4 h-4 accent-sky-500" />
      <TurnButton turn={turn} currentTurn={currentTurn} turnLabel={turnLabel} onChange={onTurn} />
      <HideButton hidden={Boolean(o.hiddenFromPlayers)} onChange={(hiddenFromPlayers) => onChange({ hiddenFromPlayers })} />
      <button type="button" className={iconButton} aria-label={t('Delete')} title={t('Delete')} onClick={onDelete}><DeleteIcon className="w-4 h-4" /></button>
    </div>
    <div className="grid grid-cols-3 gap-2 mt-1">
      <Slide label={t('Opacity')} value={o.opacity} onChange={(opacity) => onChange({ opacity })} />
      <Slide label={t('Size')} value={o.scale} min={0.2} max={5} step={0.1} show={(v) => `${v}×`} onChange={(scale) => onChange({ scale })} />
      <Pick<OverlayBlend> label={t('Blend')} value={o.blend} options={OVERLAY_BLENDS} onChange={(blend) => onChange({ blend })} />
    </div>
  </li>
);

export default BoardPanel;
