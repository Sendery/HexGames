import type { BoardEffectCommand, BoardStage, BoardZone, MapData } from '../../types';
import { OBJECT_BY_ID, objectAssetPaths, TILE_BY_ID, tileAssetPaths } from '../../services/tiles/catalog';
import { FLUID_INDEX, LIGHT_PRESETS } from '../../services/tiles/lighting';
import {
  ActiveEffect, applyEffect, clamp, dragonAt, effectDuration, effectRadius, entranceOrder, entrancePose, exitPose, groundOfEffect, LANDING, METEOR_FALL, NOVA, Pose,
  reachOf, REST, Site, tileTime, tornadoAt,
} from './motion';
import { BLOB_FS, BLOB_VS, BLUR_FS, HAZE_FS, LINE_FS, LINE_VS, MAP_FS, PART_FS, PART_VS, QUAD_VS, TILE_FS, TILE_VS } from './shaders';
import { FX_FS, GROUND_FS, WARP_FS, ZONE_FS, ZONE_VS } from './magic';

/** WebGL2 renderer of a living board. Framework-free: LivingBoard.tsx owns the canvas and the data. */

export interface CameraView { scale: number; offsetX: number; offsetY: number }

const TILE_PX = 448, OBJECT_PX = 320, DATA_PX = 224, OBJECT_DATA_PX = 160;
const FLOATS = 24;
const BURSTS = 2600;
/** Effects drawn by FX_FS, and how high they reach. */
const FX_KIND: Partial<Record<BoardEffectCommand['kind'], number>> = {
  firecolumn: 1, tornado: 2, ray: 3, waterfall: 4, blackhole: 5, supernova: 6, summon: 7, fissure: 8, dragon: 9, dome: 10, freeze: 11,
};
const ZONE_CHANNEL: Record<BoardZone['kind'], number> = { fire: 0, water: 1, ice: 2, poison: 3 };
const ZONE_MARGIN = 2.6;
const MAX_PIXELS = 2.4e6;

type Uniforms = (name: string) => WebGLUniformLocation | null;
interface Program { p: WebGLProgram; u: Uniforms }

/** Pictures of tiles (or objects) kept in two texture arrays: colour, and normals + height + masks. */
class Atlas {
  color: WebGLTexture | null = null;
  data: WebGLTexture | null = null;
  layers = new Map<string, number>();
  private capacity = 0;
  private cache = new Map<string, { bitmap: ImageBitmap; data: Uint8Array<ArrayBuffer> }>();
  constructor(private gl: WebGL2RenderingContext, private px: number, private cell: number, private paths: (id: string) => { color: string; data: string }) {}

  /** Load whatever is missing; resolves once every id has a layer. */
  async ensure(ids: string[]): Promise<void> {
    const missing = [...new Set(ids)].filter((id) => !this.layers.has(id));
    if (!missing.length) return;
    await Promise.all(missing.map(async (id) => { if (!this.cache.has(id)) this.cache.set(id, await this.load(id)); }));
    if (this.gl.isContextLost()) return;
    const { gl } = this;
    const all = [...this.layers.keys(), ...missing.filter((id) => !this.layers.has(id))];
    const start = this.layers.size;
    let upload = all.slice(start);
    if (all.length > this.capacity) {
      this.capacity = Math.min(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) / 2, Math.ceil(all.length / 12) * 12 + 12);
      gl.deleteTexture(this.color);
      gl.deleteTexture(this.data);
      this.color = this.create(this.px, this.capacity);
      this.data = this.create(this.cell, this.capacity * 2);
      upload = all;
    }
    all.forEach((id, i) => this.layers.set(id, i));
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const id of upload) {
      const { bitmap, data } = this.cache.get(id)!;
      const layer = this.layers.get(id)!;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.color);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, this.px, this.px, 1, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.data);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer * 2, this.cell, this.cell, 2, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
    for (const tex of [this.color, this.data]) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    }
  }
  private create(px: number, layers: number) {
    const { gl } = this;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.floor(Math.log2(px)) + 1, gl.RGBA8, px, px, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }
  private async load(id: string) {
    const { color, data } = this.paths(id);
    const get = async (url: string) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Missing board picture ${url}`);
      return createImageBitmap(await res.blob());
    };
    const [bitmap, sheet] = await Promise.all([get(color), get(data)]);
    const n = this.cell;
    const canvas = document.createElement('canvas');
    canvas.width = n * 3;
    canvas.height = n * 2;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(sheet, 0, 0, n * 3, n * 2);
    sheet.close();
    const src = ctx.getImageData(0, 0, n * 3, n * 2).data;
    const out = new Uint8Array(n * n * 8);
    const at = (cx: number, cy: number, x: number, y: number) => src[((cy * n + y) * n * 3 + cx * n + x) * 4];
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = (y * n + x) * 4, j = n * n * 4 + i;
        out[i] = at(0, 0, x, y); out[i + 1] = at(1, 0, x, y); out[i + 2] = at(2, 0, x, y); out[i + 3] = at(0, 1, x, y);
        out[j] = at(1, 1, x, y); out[j + 1] = at(2, 1, x, y); out[j + 3] = 255;
      }
    }
    return { bitmap, data: out };
  }
  dispose() {
    this.gl.deleteTexture(this.color);
    this.gl.deleteTexture(this.data);
    this.cache.forEach((c) => c.bitmap.close());
  }
}

/** Hexagonal prism: a fine top face, sides and a back. */
function prism(n: number): Float32Array {
  const v: number[] = [];
  const corner = (k: number) => [Math.cos((30 + 60 * k) * (Math.PI / 180)), Math.sin((30 + 60 * k) * (Math.PI / 180))];
  for (let s = 0; s < 6; s++) {
    const [ax, ay] = corner(s), [bx, by] = corner(s + 1);
    const at = (i: number, j: number) => [(ax * i + bx * j) / n, (ay * i + by * j) / n];
    const put = (part: number, ...ps: number[][]) => ps.forEach(([x, y]) => v.push(x, y, part));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n - i; j++) {
        put(0, at(i, j), at(i + 1, j), at(i, j + 1));
        if (i + j < n - 1) put(0, at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
      }
      const p = at(n - i, i), q = at(n - i - 1, i + 1);
      v.push(...p, 1, ...q, 1, ...p, 2, ...q, 1, ...q, 2, ...p, 2);
    }
    v.push(0, 0, 3, ax, ay, 3, bx, by, 3);
  }
  return new Float32Array(v);
}
/** Flat square with enough points to give an object volume. */
function sheet(n: number): Float32Array {
  const v: number[] = [];
  const at = (i: number) => (i / n) * 2 - 1;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) v.push(at(i), at(j), 0, at(i + 1), at(j), 0, at(i), at(j + 1), 0, at(i + 1), at(j), 0, at(i + 1), at(j + 1), 0, at(i), at(j + 1), 0);
  return new Float32Array(v);
}

const seedOf = (id: string) => {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

interface Cell { id: string; site: Site; rot: number; layer: number; fluid: number; lift: number; opacity: number; landed: number }
interface Thing { id: string; object: string; x: number; y: number; angle: number; scale: number; opacity: number; born: number; gone: number; sparked: boolean }
type Phase = 'waiting' | 'entering' | 'here' | 'leaving' | 'away';

export interface BoardScene { map: MapData; stage: BoardStage; /** Objects already filtered for this turn and viewer. */ objects: BoardStage['objects']; zones?: BoardZone[] }

export class BoardEngine {
  phase: Phase = 'waiting';
  /** Fires when the board starts or stops being complete (labels hide while it is being built). */
  onPhase: (phase: Phase) => void = () => {};
  /** Extra displacement in CSS px, so that layers above shake with the board. */
  shake = { x: 0, y: 0 };

  private gl: WebGL2RenderingContext;
  private programs: Record<'tile' | 'map' | 'blur' | 'blob' | 'part' | 'haze' | 'line' | 'zone' | 'ground' | 'fx' | 'warp', Program>;
  private tiles: Atlas;
  private things: Atlas;
  private vao: Record<string, WebGLVertexArrayObject> = {};
  private buffers: WebGLBuffer[] = [];
  private tileBuf!: WebGLBuffer; private thingBuf!: WebGLBuffer; private blobBuf!: WebGLBuffer; private weatherBuf!: WebGLBuffer; private burstBuf!: WebGLBuffer; private lineBuf!: WebGLBuffer; private zoneBuf!: WebGLBuffer;
  private counts = { prism: 0, sheet: 0 };
  private heightMap: { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number };
  private glowMap: { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }[];
  private zoneMap: { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number };
  private picture: { tex: WebGLTexture; w: number; h: number } | null = null;
  private image: WebGLTexture;
  private imageKey = '';
  private imageRect = [0, 0, 1, 1];

  private scene: BoardScene | null = null;
  private size = 1;
  private bounds = [0, 0, 1, 1];
  private centre = { x: 0, y: 0 };
  private cells: Cell[] = [];
  private order: number[] = [];
  private objects: Thing[] = [];
  private effects: ActiveEffect[] = [];
  private bursts = new Float32Array(BURSTS * 12);
  private burstHead = 0;
  private burstsUntil = 0;
  private bolts: { x: number; y: number; start: number; seed: number; from?: { x: number; y: number } }[] = [];
  private stars: { x: number; y: number; start: number }[] = [];
  /** Fire, water, ice and poison of each hex: what its zones want, and what is shown while it changes. */
  private zoneGoal = new Float32Array(0);
  private zoneNow = new Float32Array(0);
  private anyZone = false;
  private nextStrike = 0;
  private phaseStart = 0;
  private settled = false;
  private tremor = 0;
  private mapsDirty = true;
  private weatherKey = '';
  private weatherCount = 0;
  private quality = 1;
  private slow = 0;
  private lastFrame = 0;
  private lost = false;

  constructor(private canvas: HTMLCanvasElement, private options: { reducedMotion?: boolean } = {}) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.programs = {
      tile: this.program(TILE_VS, TILE_FS), map: this.program(TILE_VS, MAP_FS), blur: this.program(QUAD_VS, BLUR_FS), blob: this.program(BLOB_VS, BLOB_FS),
      part: this.program(PART_VS, PART_FS), haze: this.program(QUAD_VS, HAZE_FS), line: this.program(LINE_VS, LINE_FS),
      zone: this.program(ZONE_VS, ZONE_FS), ground: this.program(QUAD_VS, GROUND_FS), fx: this.program(QUAD_VS, FX_FS), warp: this.program(QUAD_VS, WARP_FS),
    };
    this.tiles = new Atlas(gl, TILE_PX, DATA_PX, tileAssetPaths);
    this.things = new Atlas(gl, OBJECT_PX, OBJECT_DATA_PX, objectAssetPaths);
    this.geometry();
    this.heightMap = this.target(1024, 1024);
    this.glowMap = [this.target(384, 384, true), this.target(384, 384, true)];
    this.zoneMap = this.target(512, 512, false, true);
    this.image = gl.createTexture();
    canvas.addEventListener('webglcontextlost', this.contextLost);
  }
  private contextLost = (e: Event) => { e.preventDefault(); this.lost = true; };
  get isLost() { return this.lost; }

  // --- data -----------------------------------------------------------------------------------

  /** New data. Tiles that changed pop into place; the board enters the first time it is shown. */
  async setScene(scene: BoardScene, image: HTMLImageElement | null, now: number): Promise<void> {
    const { map } = scene;
    const tileIds = map.board ? Object.values(map.board.tiles).map((p) => p.tile).filter((id) => TILE_BY_ID.has(id)) : [];
    await Promise.all([this.tiles.ensure(tileIds), this.things.ensure(scene.objects.map((o) => o.object))]);
    if (this.lost) return;
    const first = !this.scene;
    const key = `${map.config.hexSize}/${map.config.orientation}/${map.hexes.length}/${map.board?.theme}/${map.board?.seed}/${map.board ? '' : map.image.length + map.image.slice(-60)}`;
    const newBoard = key !== this.imageKey;
    const old = new Map(this.cells.map((c) => [c.id, c]));
    this.scene = scene;
    this.size = map.config.hexSize || 1;
    const base = map.config.orientation === 'flat' ? -Math.PI / 6 : 0;
    this.cells = [];
    for (const hex of map.hexes) {
      const p = map.board?.tiles[hex.id];
      if (map.board && !p) continue;
      const def = p && TILE_BY_ID.get(p.tile);
      const before = newBoard ? undefined : old.get(hex.id);
      const layer = def ? this.tiles.layers.get(p.tile) ?? -1 : -1;
      const rot = base + ((p?.rot ?? 0) * Math.PI) / 3;
      const changed = before && (before.layer !== layer || Math.abs(before.rot - rot) > 1e-3);
      this.cells.push({
        id: hex.id, site: { x: hex.center.x / this.size, y: hex.center.y / this.size, rnd: seedOf(hex.id) },
        rot, layer, fluid: def?.id === 'dungeon-portal' ? 10 : def ? FLUID_INDEX[def.fluid] : 0, lift: p?.lift ?? 0, opacity: p?.opacity ?? 1,
        landed: changed || (!before && !newBoard && !first) ? now : before?.landed ?? -1e3,
      });
    }
    if (!this.cells.length) return;
    const xs = this.cells.map((c) => c.site.x), ys = this.cells.map((c) => c.site.y);
    const [x0, y0] = [Math.min(...xs) - 1.1, Math.min(...ys) - 1.1];
    this.bounds = [x0, y0, Math.max(...xs) + 1.1 - x0, Math.max(...ys) + 1.1 - y0];
    this.centre = { x: x0 + this.bounds[2] / 2, y: y0 + this.bounds[3] / 2 };
    this.order = entranceOrder(this.cells.map((c) => c.site), scene.stage.entrance.order);
    if (newBoard) {
      this.imageKey = key;
      if (!map.board && image) this.uploadImage(image, map);
      this.effects = [];
      this.stars = [];
      this.objects = [];
      this.enter(now);
    }
    this.syncObjects(now, newBoard);
    this.syncZones(old, newBoard);
    this.mapsDirty = true;
  }

  private syncZones(old: Map<string, Cell>, newBoard: boolean) {
    const before = this.zoneNow, places = new Map([...old.keys()].map((id, i) => [id, i]));
    this.zoneNow = new Float32Array(this.cells.length * 4);
    this.zoneGoal = new Float32Array(this.cells.length * 4);
    const index = new Map(this.cells.map((c, i) => [c.id, i]));
    if (!newBoard) this.cells.forEach((c, i) => { const j = places.get(c.id); if (j !== undefined && before.length >= j * 4 + 4) this.zoneNow.set(before.subarray(j * 4, j * 4 + 4), i * 4); });
    for (const z of this.scene!.zones ?? []) {
      for (const id of z.hexIds) {
        const i = index.get(id);
        if (i !== undefined) this.zoneGoal[i * 4 + ZONE_CHANNEL[z.kind]] = Math.max(this.zoneGoal[i * 4 + ZONE_CHANNEL[z.kind]], 0.35 + z.intensity * 0.65);
      }
    }
  }

  private syncObjects(now: number, instantly: boolean) {
    const { map, objects } = this.scene!;
    const hexes = new Map(map.hexes.map((h) => [h.id, h]));
    const wanted = new Map(objects.map((o) => [o.id, o]));
    for (const thing of this.objects) if (!wanted.has(thing.id) && thing.gone < 0) thing.gone = now;
    for (const o of objects) {
      const hex = hexes.get(o.hexId);
      if (!hex) continue;
      const next = {
        id: o.id, object: o.object, x: hex.center.x / this.size, y: hex.center.y / this.size, angle: ((o.angle ?? 0) * Math.PI) / 180,
        scale: (o.scale ?? 1) * (OBJECT_BY_ID.get(o.object)?.scale ?? 0.6), opacity: o.opacity ?? 1, gone: -1,
      };
      const known = this.objects.find((x) => x.id === o.id && x.gone < 0);
      if (known && known.object === o.object && known.x === next.x && known.y === next.y) Object.assign(known, next);
      else {
        if (known) known.gone = now;                      // moved: vanish here, appear there
        const wait = instantly ? 0.25 + this.objects.length * 0.22 : known ? 0.5 : 0;
        this.objects.push({ ...next, born: this.phase === 'entering' ? Infinity : now + wait, sparked: false });
      }
    }
  }

  private uploadImage(image: HTMLImageElement, map: MapData) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.image);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.imageRect = [0, 0, map.config.imageWidth / this.size, map.config.imageHeight / this.size];
  }

  private setPhase(phase: Phase, now: number) {
    this.phase = phase;
    this.phaseStart = now;
    this.onPhase(phase);
  }
  enter(now: number) {
    this.cells.forEach((c) => { c.landed = -1e3; });
    const style = this.options.reducedMotion ? 'none' : this.scene!.stage.entrance.style;
    this.objects.forEach((o) => { o.born = Infinity; o.sparked = false; });
    this.setPhase(style === 'none' ? 'here' : 'entering', now);
    this.settled = false;
    if (style === 'none') this.objects.forEach((o) => { o.born = now; });
  }

  play(cmd: BoardEffectCommand, now: number) {
    if (!this.scene) return;
    if (cmd.kind === 'entrance') return this.enter(now);
    if (cmd.kind === 'exit') { if (this.phase !== 'away') this.setPhase('leaving', now); return; }
    const at = this.cells.find((c) => c.id === cmd.hexId)?.site ?? this.centre;
    const strength = cmd.strength ?? 0.6;
    const half = Math.hypot(this.bounds[2], this.bounds[3]) / 2, course = (Math.random() < 0.5 ? 0 : Math.PI) + (Math.random() - 0.5) * 0.9;
    const way = { x: Math.cos(course), y: Math.sin(course), reach: cmd.kind === 'dragon' ? half + 5 : half };
    const whole = cmd.kind === 'tsunami';
    this.effects.push({ kind: cmd.kind, x: whole ? this.centre.x : at.x, y: whole ? this.centre.y : at.y, radius: effectRadius(cmd), strength, start: now, duration: effectDuration(cmd.kind), fired: false, seed: Math.random(), way });
    const radius = effectRadius(cmd);
    const near = this.cells.filter((c) => Math.hypot(c.site.x - at.x, c.site.y - at.y) < reachOf(radius));
    const some = () => near[Math.floor(Math.random() * near.length)]?.site ?? at;
    if (cmd.kind === 'meteors') {
      const count = 7 + Math.round(strength * 7);
      for (let i = 0; i < count; i++) {
        const p = some();
        this.effects.push({ kind: 'meteor', x: p.x, y: p.y, radius: 0, strength: 0.15 + strength * 0.4 * Math.random(), start: now + (i / count) * 4.4 + Math.random() * 0.3, duration: 3, fired: false, seed: Math.random(), way });
      }
    }
    if (cmd.kind === 'starfall') for (let i = 0; i < 26 + strength * 30; i++) { const p = some(); this.stars.push({ x: p.x + (Math.random() - 0.5) * 1.3, y: p.y + (Math.random() - 0.5) * 1.3, start: now + Math.random() * 4.6 }); }
    if (cmd.kind === 'chain') {
      const left = new Set(near.map((c) => c.site));
      let here = at, from: { x: number; y: number } | undefined;
      for (let i = 0; i < 5 + Math.round(strength * 5); i++) {
        this.bolts.push({ x: here.x, y: here.y, start: now + i * 0.17, seed: Math.random() * 99, from });
        left.forEach((s) => { if (Math.hypot(s.x - here.x, s.y - here.y) < 0.4) left.delete(s); });
        const next = [...left].filter((s) => Math.hypot(s.x - here.x, s.y - here.y) < 4.2);
        if (!next.length) break;
        from = here;
        here = next[Math.floor(Math.random() * next.length)];
      }
    }
    if (cmd.kind === 'birds') {
      const dir = Math.random() * 6.28, reach = Math.max(this.bounds[2], this.bounds[3]) + 6;
      const cx = this.centre.x - (Math.cos(dir) * reach) / 2, cy = this.centre.y - (Math.sin(dir) * reach) / 2;
      const flock = 9 + Math.round(strength * 12);
      for (let i = 0; i < flock; i++) {
        const row = Math.ceil(i / 2) * (i % 2 ? 1 : -1), back = -Math.abs(row) * 0.6 - Math.random() * 0.3;
        const x = cx + Math.cos(dir) * back - Math.sin(dir) * row * 0.62, y = cy + Math.sin(dir) * back + Math.cos(dir) * row * 0.62;
        const seed = Math.random();
        for (const kind of [21, 20]) this.emit(x, y, 2.6 + (i % 3) * 0.2, now, Math.cos(dir) * reach, Math.sin(dir) * reach, 0, 7.5, kind, 0.27, seed);
      }
    }
    if (cmd.kind === 'burst') { this.sparks(at.x, at.y, now, 12, 70, 2.6, 0.11); }
  }

  /** Does anything move right now? */
  get busy() {
    return Boolean(this.scene?.stage.alive) || this.phase === 'entering' || this.phase === 'leaving' || this.effects.length > 0 || !this.settled || this.mapsDirty
      || this.objects.some((o) => o.gone >= 0 || !o.sparked) || this.scene?.stage.weather !== 'none' || this.burstsUntil > this.lastFrame
      || this.anyZone || this.bolts.length > 0 || this.stars.length > 0;
  }

  // --- frame ----------------------------------------------------------------------------------

  draw(view: CameraView, cssW: number, cssH: number, now: number) {
    const { gl, scene } = this;
    if (!scene || this.lost || !this.cells.length || cssW < 2 || cssH < 2) return;
    const wanted = Math.min(window.devicePixelRatio || 1, 2);
    const cap = Math.sqrt(MAX_PIXELS / (cssW * cssH));
    const dpr = Math.min(wanted, cap) * this.quality;
    const W = Math.round(cssW * dpr), H = Math.round(cssH * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    this.watchSpeed(now);

    const { stage } = scene;
    const light = LIGHT_PRESETS[stage.light];
    const calm = this.options.reducedMotion;
    const poses = this.poses(now);
    this.ground = poses;
    const unit = view.scale * this.size * dpr;
    const shake = calm ? 0 : this.tremor * 0.16;
    const sx = Math.sin(now * 61) * shake + Math.sin(now * 37 + 1) * shake * 0.6, sy = Math.cos(now * 53) * shake + Math.sin(now * 41) * shake * 0.6;
    this.shake = { x: (sx * unit) / dpr, y: (sy * unit) / dpr };
    const camera = Math.max(9, Math.min(H, W) / unit) * 1.15;
    const ox = view.offsetX * dpr + sx * unit, oy = view.offsetY * dpr + sy * unit;
    const vanish = [(W / 2 - ox) / unit, (H / 2 - oy) / unit];
    const sway = stage.alive && !calm ? stage.parallax * 0.11 : 0;

    // 1. maps of height and light, seen from above
    const moving = this.phase !== 'here' || this.effects.length > 0 || this.objects.some((o) => o.gone >= 0 || now - o.born < 2);
    this.uploadTiles(poses, now);
    if (moving || this.mapsDirty) this.drawMaps();
    this.drawZones(now);
    this.mapsDirty = moving;

    // 2. the board
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const common = (pr: Program) => {
      gl.useProgram(pr.p);
      gl.uniform1f(pr.u('u_time'), now % 3600);
      gl.uniform4f(pr.u('u_bounds'), this.bounds[0], this.bounds[1], this.bounds[2], this.bounds[3]);
      gl.uniform4f(pr.u('u_view'), unit, ox, oy, camera);
      gl.uniform2f(pr.u('u_canvas'), W, H);
      gl.uniform2f(pr.u('u_vanish'), vanish[0], vanish[1]);
      gl.uniform2f(pr.u('u_sway'), Math.sin(now * 0.23) * sway, Math.cos(now * 0.31) * sway);
      gl.uniform3fv(pr.u('u_ambient'), light.ambient);
      gl.uniform3fv(pr.u('u_sunColor'), light.sunColor);
      gl.uniform1f(pr.u('u_wind'), stage.wind);
    };
    const { tile } = this.programs;
    common(tile);
    const wet = { rain: 0.5, storm: 1 }[stage.weather as string] ?? 0;
    gl.uniform1i(tile.u('u_pass'), 0);
    gl.uniform1f(tile.u('u_relief'), 0.55);
    gl.uniform3fv(tile.u('u_sun'), light.sun);
    gl.uniform3fv(tile.u('u_sky'), light.sky);
    gl.uniform1f(tile.u('u_glowGain'), light.glow);
    gl.uniform1f(tile.u('u_alive'), stage.alive && !calm ? 1 : 0);
    gl.uniform1f(tile.u('u_clouds'), stage.alive && stage.cloudShadows ? 1 : 0);
    gl.uniform1f(tile.u('u_joints'), stage.joints);
    gl.uniform1f(tile.u('u_wet'), wet * stage.weatherAmount);
    gl.uniform1f(tile.u('u_rain'), stage.alive ? wet * stage.weatherAmount : 0);
    gl.uniform1f(tile.u('u_snow'), stage.weather === 'snow' ? stage.weatherAmount * 0.5 : 0);
    gl.uniform4fv(tile.u('u_imageRect'), this.imageRect);
    gl.uniform1f(tile.u('u_dim'), this.dim(now));
    this.zoneUniforms(tile);
    this.lights(tile, now);
    this.bind(2, gl.TEXTURE_2D, this.heightMap.tex, tile.u('u_height'));
    this.bind(3, gl.TEXTURE_2D, this.glowMap[0].tex, tile.u('u_glow'));
    this.bind(4, gl.TEXTURE_2D, this.image, tile.u('u_image'));

    const flying = poses.map((p, i) => ({ p, i })).filter(({ p }) => p.z > 0.12 && p.opacity > 0.05);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawTiles(tile, 1.004 - Math.max(0, stage.joints - 0.25) * 0.045);
    if (flying.length) {
      // shadows on the table first, then the flying tiles again on top of them
      this.drawBlobs(flying.map(({ p, i }) => {
        const c = this.cells[i].site;
        const high = clamp(p.z / 9);
        return [c.x + p.x - (light.sun[0] * p.z) / 3.4, c.y + p.y - (light.sun[1] * p.z) / 3.4, 1.05 + high * 1.7, (0.62 - high * 0.42) * p.opacity];
      }), common);
      gl.useProgram(tile.p);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      this.uploadTiles(poses, now, new Set(flying.map((f) => f.i)));
      this.drawTiles(tile, 1);
    }

    // 3. objects, weather, sparks and bolts
    this.drawObjects(tile, now);
    gl.disable(gl.DEPTH_TEST);
    this.drawWarp(common, W, H, now);
    this.drawMagic(common, now);
    this.drawParticles(common, now);
    this.drawHaze(common);
    this.drawBolts(W, H, now, unit, ox, oy, vanish);
    this.settled = this.phase === 'here' && !this.effects.length && !this.anyZone;
    this.effects = this.effects.filter((e) => now < e.start + e.duration + 0.1);
    this.objects = this.objects.filter((o) => o.gone < 0 || now - o.gone < 1);
    this.lastFrame = now;
  }

  /** Lower the resolution when the device cannot keep up. */
  private watchSpeed(now: number) {
    const dt = now - this.lastFrame;
    if (dt <= 0 || dt > 0.5) return;
    this.slow = this.slow * 0.96 + (dt > 0.03 ? 1 : 0) * 0.04;
    if (this.slow > 0.8 && this.quality > 0.5) { this.quality = Math.max(0.5, this.quality - 0.2); this.slow = 0; }
  }

  private poses(now: number): Pose[] {
    const { stage } = this.scene!;
    const { entrance } = stage;
    const ceiling = 11;
    const total = entrance.durationMs / 1000;
    const each = tileTime(entrance.style, total);
    this.tremor *= Math.exp(-Math.max(0, Math.min(0.1, now - this.lastFrame)) * 5.5);
    let done = true;
    const t = now - this.phaseStart;
    const jolts: { x: number; y: number; age: number }[] = [];
    const out = this.cells.map((c, i): Pose => {
      if (this.phase === 'away') return { ...REST, opacity: 0 };
      if (this.phase === 'leaving') {
        const p = (t - this.order[i] * total * 0.5) / 0.9;
        if (p < 1) done = false;
        return exitPose(entrance.style, p, c.site, this.centre, ceiling);
      }
      if (this.phase !== 'entering') {
        // a tile that was just painted or placed pops up
        const age = now - c.landed;
        if (age < 0.6) return { ...REST, z: Math.sin((age / 0.6) * Math.PI) * 0.35 * (1 - age / 0.6), scale: 0.86 + 0.14 * clamp(age * 5) };
        return { ...REST };
      }
      const p = (t - this.order[i] * (total - each)) / each;
      if (p < 1) done = false;
      const landing = entrance.style === 'drop' ? LANDING : 0.96;
      if (p >= landing && c.landed < this.phaseStart) {
        c.landed = this.phaseStart + this.order[i] * (total - each) + landing * each;
        if (now - c.landed > 0.3) return { ...REST };           // a screen that was asleep does not replay every thud
        if (entrance.style === 'drop' || entrance.style === 'assemble') {
          this.tremor = Math.min(1, this.tremor + entrance.tremor * (entrance.style === 'drop' ? 0.34 : 0.08));
          this.dust(c.site.x, c.site.y, now, entrance.style === 'drop' ? 9 : 3);
        } else if (entrance.style === 'materialize') this.sparks(c.site.x, c.site.y, now, 12, 7, 1, 0.08);
      }
      const age = now - c.landed;
      if (age >= 0 && age < 0.5 && entrance.style === 'drop') jolts.push({ x: c.site.x, y: c.site.y, age });
      return entrancePose(entrance.style, p, c.site, this.centre, ceiling);
    });
    // every impact makes its neighbours jump
    if (jolts.length) {
      out.forEach((p, i) => {
        if (p.z > 0.4 || p.opacity < 1) return;
        const { x, y } = this.cells[i].site;
        for (const j of jolts) {
          const d = Math.hypot(j.x - x, j.y - y);
          if (d > 0.5 && d < 4) p.z += Math.max(0, Math.sin((j.age - d * 0.03) * 14)) * 0.2 * entrance.tremor * Math.exp(-j.age * 6) * (1 - d / 4);
        }
      });
    }
    for (const fx of this.effects) {
      out.forEach((p, i) => applyEffect(p, fx, this.cells[i].site, now));
      const age = now - fx.start;
      if (age < 0) continue;
      this.conjure(fx, age, now);
      if (fx.kind === 'quake') this.tremor = Math.max(this.tremor, Math.sin(Math.PI * clamp(age / fx.duration)) * (0.35 + fx.strength * 0.7));
      if (!fx.fired && (fx.kind !== 'meteor' || age > METEOR_FALL)) {
        fx.fired = true;
        if (fx.kind === 'meteor') { this.tremor = 0.6 + fx.strength; this.dust(fx.x, fx.y, now, 30, 2.4); this.sparks(fx.x, fx.y, now, 13, 46, 3, 0.4); this.sparks(fx.x, fx.y, now, 14, 26, 4.5, 0.09); }
        if (fx.kind === 'lightning') { this.bolts.push({ x: fx.x, y: fx.y, start: now, seed: Math.random() * 99 }); this.tremor = Math.max(this.tremor, 0.25 + fx.strength * 0.4); this.sparks(fx.x, fx.y, now, 11, 34, 3.4, 0.09); }
        if (fx.kind === 'shockwave') { this.tremor = Math.max(this.tremor, fx.strength * 0.6); this.dust(fx.x, fx.y, now, 22, 3); }
        if (fx.kind === 'pit') this.dust(fx.x, fx.y, now, 20, 1.5);
      }
      if (fx.kind === 'meteor' && age < METEOR_FALL) {
        const k = age / METEOR_FALL;
        for (let i = 0; i < 3; i++) this.emit(fx.x + (1 - k) * 5 + (Math.random() - 0.5) * 0.2, fx.y - (1 - k) * 4 + (Math.random() - 0.5) * 0.2, (1 - k) * 8, now, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, 0.6, 0.55, 13, 0.62 + Math.random() * 0.25, Math.random());
      }
    }
    if (done && this.phase === 'entering') {
      this.setPhase('here', now);
      let k = 0;
      this.objects.forEach((o) => { o.born = now + 0.15 + k++ * 0.25; });
    }
    if (done && this.phase === 'leaving') this.setPhase('away', now);
    if (this.scene!.stage.weather === 'storm' && stage.alive && !this.options.reducedMotion && this.phase === 'here') {
      if (!this.nextStrike) this.nextStrike = now + 3 + Math.random() * 5;
      if (now > this.nextStrike) {
        const c = this.cells[Math.floor(Math.random() * this.cells.length)].site;
        this.bolts.push({ x: c.x, y: c.y, start: now, seed: Math.random() * 99 });
        this.nextStrike = now + (4 + Math.random() * 12) / (0.4 + stage.weatherAmount);
      }
    }
    return out;
  }

  private tileData = new Float32Array(0);
  private uploadTiles(poses: Pose[], now: number, only?: Set<number>) {
    const n = this.cells.length;
    if (this.tileData.length < n * FLOATS) this.tileData = new Float32Array(n * FLOATS);
    let k = 0;
    this.skirt = this.phase === 'here' && this.cells.some((c, i) => poses[i].z + c.lift < -0.3) ? 5 : 0;
    this.cells.forEach((c, i) => {
      if (only && !only.has(i)) return;
      const p = poses[i];
      const at = k++ * FLOATS;
      this.tileData.set([
        c.site.x, c.site.y, c.rot, c.layer, c.fluid, c.site.rnd, c.lift, c.opacity, p.x, p.y, p.z, p.spin,
        p.tilt, p.axis, p.scale, p.opacity, p.dissolve, p.cold ? -1 : now - c.landed, 1, p.z, 0, 0, 0, 0,
      ], at);
    });
    this.shown = k;
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.tileBuf);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, this.tileData.subarray(0, k * FLOATS), this.gl.DYNAMIC_DRAW);
  }
  private shown = 0;
  private skirt = 0;
  private ground: Pose[] = [];

  private bind(unit: number, kind: number, tex: WebGLTexture | null, at: WebGLUniformLocation | null) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(kind, tex);
    this.gl.uniform1i(at, unit);
  }
  private useAtlas(pr: Program, atlas: Atlas, object: boolean) {
    this.bind(0, this.gl.TEXTURE_2D_ARRAY, atlas.color, pr.u('u_color'));
    this.bind(1, this.gl.TEXTURE_2D_ARRAY, atlas.data, pr.u('u_data'));
    this.gl.uniform1f(pr.u('u_object'), object ? 1 : 0);
  }
  private drawTiles(pr: Program, gap: number) {
    const { gl } = this;
    this.useAtlas(pr, this.tiles.color ? this.tiles : this.things, false);
    gl.uniform1f(pr.u('u_gap'), gap);
    gl.uniform1f(pr.u('u_skirt'), this.skirt);
    gl.bindVertexArray(this.vao.tiles);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, this.counts.prism, this.shown);
  }
  private drawObjects(pr: Program, now: number, maps = false) {
    const { gl } = this;
    const data: number[] = [];
    for (const o of this.objects) {
      const age = now - o.born;
      const layer = this.things.layers.get(o.object);
      if (age < 0 || layer === undefined || this.phase === 'away' || this.phase === 'leaving') continue;
      if (!o.sparked && !maps) {
        o.sparked = true;
        if (!this.options.reducedMotion) this.sparks(o.x, o.y, now, 12, 34, 1.5, 0.12);
      }
      const inK = this.options.reducedMotion ? 1 : clamp(age / 1.1), outK = o.gone < 0 ? 0 : clamp((now - o.gone) / 0.8);
      if (outK > 0 && outK < 0.1 && !maps) this.sparks(o.x, o.y, now, 12, 5, 1.2, 0.1);
      // it goes wherever its tile goes
      const i = this.cells.findIndex((c) => Math.abs(c.site.x - o.x) + Math.abs(c.site.y - o.y) < 0.01);
      const g = this.ground[i], own = i >= 0 ? this.cells[i] : undefined;
      const seen = g ? g.opacity * own!.opacity * (Math.cos(g.tilt) > 0 ? 1 : 0) : 1;
      const pop = 1 + Math.sin(inK * Math.PI) * 0.22 * (1 - inK) - outK * 0.25;
      data.push(
        o.x, o.y, o.angle, layer, o.object === 'portal' ? 9 : 0, o.x % 1, 0.02 + (own?.lift ?? 0), o.opacity, g?.x ?? 0, g?.y ?? 0, Math.sin(inK * Math.PI) * 0.35 * (1 - inK) + (g?.z ?? 0), (1 - inK) ** 2 * 1.2,
        g?.tilt ?? 0, g?.axis ?? 0, pop, seen, Math.max(1 - inK * 1.25, outK, g?.dissolve ?? 0), age, o.scale * 1.15, 0, 0, 0, 0, 0,
      );
    }
    if (!data.length) return;
    gl.useProgram(pr.p);
    this.useAtlas(pr, this.things, true);
    gl.uniform1f(pr.u('u_gap'), 1);
    gl.uniform1f(pr.u('u_skirt'), 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.thingBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.bindVertexArray(this.vao.things);
    if (!maps) gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, this.counts.sheet, data.length / FLOATS);
  }

  private drawMaps() {
    const { gl } = this;
    const { map, blur } = this.programs;
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(map.p);
    gl.uniform4f(map.u('u_bounds'), this.bounds[0], this.bounds[1], this.bounds[2], this.bounds[3]);
    gl.uniform1i(map.u('u_pass'), 1);
    gl.uniform1f(map.u('u_relief'), 0.55);
    [this.heightMap, this.glowMap[0]].forEach((t, what) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(0, 0, t.w, t.h);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(map.p);
      gl.uniform1i(map.u('u_what'), what);
      this.drawTiles(map, 1.01);
      this.drawObjects(map, this.lastFrame, true);
    });
    gl.useProgram(blur.p);
    gl.bindVertexArray(this.vao.quad);
    const reach = [0.06, 0.13];
    reach.forEach((step) => {
      for (const axis of [0, 1]) {
        const [from, to] = [this.glowMap[axis], this.glowMap[1 - axis]];
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
        this.bind(0, gl.TEXTURE_2D, from.tex, blur.u('u_src'));
        gl.uniform2f(blur.u('u_step'), axis ? 0 : (step * 1.6) / this.bounds[2], axis ? (step * 1.6) / this.bounds[3] : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    });
  }

  /** Sparks, drops and thuds of the big effects while they last. */
  private conjure(fx: ActiveEffect, age: number, now: number) {
    if (this.options.reducedMotion) return;
    const first = !fx.fired, dt = clamp(now - this.lastFrame, 0, 0.1), end = fx.duration - age, rnd = () => Math.random() - 0.5;
    const shake = (k: number) => { this.tremor = Math.max(this.tremor, k); };
    /** About `rate` times per second. */
    const often = (rate: number, make: () => void) => { for (let n = rate * dt; n > 0; n--) if (n >= 1 || Math.random() < n) make(); };
    const past = (when: number) => age >= when && age - dt < when;
    switch (fx.kind) {
      case 'firecolumn':
        if (first) { this.sparks(fx.x, fx.y, now, 13, 26, 2.6, 0.5); this.dust(fx.x, fx.y, now, 18, 2.4); shake(0.7); }
        if (end > 1) { shake(0.16); often(70, () => this.emit(fx.x + rnd() * 0.8, fx.y + rnd() * 0.8, Math.random() * 3, now, rnd() * 2.6, rnd() * 2.6, 3 + Math.random() * 5, 0.7 + Math.random() * 0.8, 11, 0.07 + Math.random() * 0.07, Math.random())); }
        break;
      case 'ray': if (end > 1) often(26, () => { const a = Math.random() * 6.28, r = Math.random() * 0.8; this.emit(fx.x + Math.cos(a) * r, fx.y + Math.sin(a) * r, Math.random() * 2, now, rnd() * 0.4, rnd() * 0.4, 1 + Math.random(), 1.2, 12, 0.07 + Math.random() * 0.06, 0.07 + Math.random() * 0.02); }); break;
      case 'waterfall':
        if (past(0.6)) { shake(0.6); this.splash(fx.x, fx.y, now, 60, 3.6); }
        if (age > 0.6 && end > 1.2) { shake(0.13); often(110, () => this.splash(fx.x, fx.y, now, 1, 2.4)); }
        break;
      case 'tsunami': {
        shake(0.22 * Math.sin(Math.PI * clamp(age / fx.duration)));
        const at = fx.way.reach * (-1.15 + 2.7 * (age / fx.duration)), across = Math.min(this.bounds[2], this.bounds[3]);
        if (Math.abs(at) < fx.way.reach) often(170, () => { const s = rnd() * across * 1.3; this.emit(fx.x + fx.way.x * at - fx.way.y * s, fx.y + fx.way.y * at + fx.way.x * s, 1, now, fx.way.x * 3 + rnd() * 2, fx.way.y * 3 + rnd() * 2, 1.5 + Math.random() * 2.2, 0.9, 15, 0.05 + Math.random() * 0.08, Math.random()); });
        break;
      }
      case 'tornado': {
        const p = tornadoAt(fx, age);
        if (end > 1) often(60, () => { const a = Math.random() * 6.28, r = 0.5 + Math.random() * 1.2; this.emit(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, 0.2 + Math.random() * 3, now, -Math.sin(a) * 4, Math.cos(a) * 4, 4 + Math.random() * 3, 1, Math.random() < 0.45 ? 14 : 10, 0.06 + Math.random() * 0.16, Math.random()); });
        shake(0.1);
        break;
      }
      case 'fissure': if (first) this.dust(fx.x, fx.y, now, 40, 2.6); if (age < 1.6) shake(0.8 - age * 0.4); if (end > 1.4) often(24, () => this.emit(fx.x + rnd() * fx.radius * 2, fx.y + rnd() * fx.radius * 2, 0.1, now, rnd(), rnd(), 2 + Math.random() * 2, 1, 11, 0.09, Math.random())); break;
      case 'supernova':
        if (age < NOVA) { shake(0.3 * (age / NOVA) ** 2); often(80, () => { const a = Math.random() * 6.28, r = 3 + Math.random() * 3; this.emit(fx.x + Math.cos(a) * r, fx.y + Math.sin(a) * r, 0.4, now, -Math.cos(a) * r * 2.8, -Math.sin(a) * r * 2.8, 2.6, 0.8, 12, 0.1, 0.02 + Math.random() * 0.04); }); }
        if (past(NOVA)) { shake(1.4); this.sparks(fx.x, fx.y, now, 12, 150, 7, 0.17); this.sparks(fx.x, fx.y, now, 11, 90, 6, 0.12); this.sparks(fx.x, fx.y, now, 14, 40, 6, 0.1); }
        break;
      case 'blackhole':
        if (end > 2.2) { shake(0.12); often(70, () => { const a = Math.random() * 6.28, r = 2 + Math.random() * 3.6; this.emit(fx.x + Math.cos(a) * r, fx.y + Math.sin(a) * r, 0.4, now, (-Math.cos(a) - Math.sin(a) * 0.9) * r * 2, (-Math.sin(a) + Math.cos(a) * 0.9) * r * 2, 0.6, 1.1, Math.random() < 0.5 ? 11 : 12, 0.09, 0.02 + Math.random() * 0.05); }); }
        if (past(fx.duration - 1.75)) { shake(0.9); this.sparks(fx.x, fx.y, now, 12, 90, 5, 0.15); }
        break;
      case 'dragon': {
        const a = dragonAt(fx, age) + 5.4;
        if (Math.abs(a) < fx.way.reach) { often(60, () => this.emit(fx.x + fx.way.x * a + rnd() * 1.4, fx.y + fx.way.y * a + rnd() * 1.4, 0.2, now, fx.way.x * 3 + rnd() * 2, fx.way.y * 3 + rnd() * 2, 1.5 + Math.random() * 2, 0.9, 11, 0.09, Math.random())); shake(0.1); }
        break;
      }
      case 'summon': if (end > 1) often(30, () => { const a = Math.random() * 6.28, r = reachOf(fx.radius) * 0.95; this.emit(fx.x + Math.cos(a) * r, fx.y + Math.sin(a) * r, 0.1, now, 0, 0, 1.6 + Math.random(), 1.4, 12, 0.1, 0.02 + Math.random() * 0.04); }); if (past(fx.duration - 1.1)) { shake(0.4); this.sparks(fx.x, fx.y, now, 12, 80, 3.4, 0.13); } break;
      case 'freeze': if (first) { shake(0.35); this.sparks(fx.x, fx.y, now, 12, 70, 4, 0.12); } break;
      case 'dome': if (first) this.sparks(fx.x, fx.y, now, 12, 30, 2.4, 0.1); break;
      default: return;
    }
    fx.fired = true;
  }
  private splash(x: number, y: number, now: number, count: number, speed: number) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.28, v = speed * (0.4 + Math.random() * 0.8);
      this.emit(x + Math.cos(a) * 0.6, y + Math.sin(a) * 0.6, 0.2, now, Math.cos(a) * v, Math.sin(a) * v, 1.4 + Math.random() * 2.4, 0.6 + Math.random() * 0.5, 15, 0.04 + Math.random() * 0.08, Math.random());
    }
  }
  /** Light left on the board while something bigger happens. */
  private dim(now: number) {
    let dim = 1;
    for (const e of this.effects) {
      const t = now - e.start, end = e.duration - t;
      if (t < 0) continue;
      const k = e.kind === 'supernova' ? (t < NOVA ? t / NOVA : clamp(1 - (t - NOVA) / 2.5) * 0.9) * 0.72 : e.kind === 'blackhole' ? clamp(t) * clamp((end - 1.6) * 2) * 0.55
        : e.kind === 'summon' || e.kind === 'ray' ? clamp(t * 1.4) * clamp(end) * 0.42 : e.kind === 'dragon' || e.kind === 'firecolumn' ? clamp(t * 2) * clamp(end) * 0.28 : 0;
      dim = Math.min(dim, 1 - k);
    }
    return dim;
  }

  /** Fire, water, ice and poison of every hex: the zones that stay, and what the effects add for a while. */
  private drawZones(now: number) {
    const { gl, cells, zoneGoal: goal, zoneNow } = this;
    const step = clamp(now - this.lastFrame, 0, 0.1) * 0.9, on = this.phase === 'here', had = this.anyZone;
    const data: number[] = [];
    cells.forEach((c, i) => {
      const level = [0, 0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const want = on ? goal[i * 4 + k] : 0, is = zoneNow[i * 4 + k];
        zoneNow[i * 4 + k] = is + Math.max(-step, Math.min(step, want - is));
        level[k] = zoneNow[i * 4 + k];
      }
      if (on) for (const fx of this.effects) { const g = groundOfEffect(fx, c.site, now); if (g) for (let k = 0; k < 4; k++) level[k] = Math.max(level[k], g[k]); }
      const top = Math.max(...level);
      if (top > 0.01) data.push(c.site.x, c.site.y, level[1] > 0.01 ? 2.35 : 1.6, 0, ...level);
    });
    this.anyZone = data.length > 0;
    if (!this.anyZone && !had) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.zoneMap.fbo);
    gl.viewport(0, 0, this.zoneMap.w, this.zoneMap.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (data.length) {
      const pr = this.programs.zone;
      gl.useProgram(pr.p);
      gl.uniform4fv(pr.u('u_zoneRect'), this.zoneRect());
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.zoneBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
      gl.bindVertexArray(this.vao.zones);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, data.length / 8);
      gl.blendEquation(gl.FUNC_ADD);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.zoneMap.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  private zoneRect() {
    const [x, y, w, h] = this.bounds;
    return [x - ZONE_MARGIN, y - ZONE_MARGIN, w + ZONE_MARGIN * 2, h + ZONE_MARGIN * 2];
  }
  private zoneUniforms(pr: Program) {
    this.bind(5, this.gl.TEXTURE_2D, this.zoneMap.tex, pr.u('u_zone'));
    this.gl.uniform4fv(pr.u('u_zoneRect'), this.zoneRect());
  }

  /** Bend the picture drawn so far around black holes, blast waves and fires. */
  private drawWarp(common: (pr: Program) => void, W: number, H: number, now: number) {
    const { gl } = this;
    const warp = new Float32Array(16), kind = new Float32Array(4);
    let n = 0;
    const add = (k: number, e: ActiveEffect, size: number, power: number) => { if (n < 4 && Math.abs(power) > 0.004) { warp.set([e.x, e.y, size, power], n * 4); kind[n++] = k; } };
    for (const e of this.effects) {
      const t = now - e.start;
      if (t < 0) continue;
      if (e.kind === 'blackhole') { if (t < e.duration - 1.75) add(1, e, 0.5 + e.radius * 0.13, clamp(t / 1.4) * clamp((e.duration - 1.75 - t) * 3) * 1.5); else add(2, e, (t - e.duration + 1.75) * 9, 0.5 * Math.exp(-(t - e.duration + 1.75) * 1.6)); }
      if (e.kind === 'supernova') { if (t < NOVA) add(1, e, 0.5, 0.35 * (t / NOVA) ** 2); else add(2, e, (t - NOVA) * 11, 0.75 * Math.exp(-(t - NOVA) * 1.2)); }
      if (e.kind === 'meteor' && t > METEOR_FALL) add(2, e, (t - METEOR_FALL) * 8, 0.3 * (0.4 + e.strength) * Math.exp(-(t - METEOR_FALL) * 2));
      if (e.kind === 'shockwave') add(2, e, t * 9, 0.4 * Math.exp(-t * 1.5));
      if (e.kind === 'tornado') { const p = tornadoAt(e, t); add(1, { ...e, ...p }, 0.5, 0.3 * clamp(t) * clamp(e.duration - t)); }
    }
    const hot = this.anyZone && (this.zoneNow.some((v, i) => i % 4 === 0 && v > 0.05) || this.effects.some((e) => ['blaze', 'dragon', 'firecolumn', 'meteors'].includes(e.kind)));
    if (!n && !hot) return;
    if (!this.picture || this.picture.w !== W || this.picture.h !== H) {
      if (this.picture) gl.deleteTexture(this.picture.tex);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      this.picture = { tex, w: W, h: H };
    }
    const pr = this.programs.warp;
    common(pr);
    this.bind(0, gl.TEXTURE_2D, this.picture.tex, pr.u('u_scene'));
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H);
    this.zoneUniforms(pr);
    gl.uniform4fv(pr.u('u_warp'), warp);
    gl.uniform1fv(pr.u('u_warpKind'), kind);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.enable(gl.BLEND);
  }

  /** Flames, fumes and spilling water on the zones; then the big effects, each on its own quad. */
  private drawMagic(common: (pr: Program) => void, now: number) {
    const { gl } = this;
    gl.bindVertexArray(this.vao.quad);
    if (this.anyZone) {
      const pr = this.programs.ground;
      common(pr);
      this.zoneUniforms(pr);
      this.bind(2, gl.TEXTURE_2D, this.heightMap.tex, pr.u('u_height'));
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    const pr = this.programs.fx;
    let ready = false;
    for (const e of this.effects) {
      const kind = FX_KIND[e.kind], t = now - e.start;
      if (!kind || t < 0 || t > e.duration) continue;
      if (!ready) { common(pr); this.zoneUniforms(pr); ready = true; }
      const at = e.kind === 'tornado' ? tornadoAt(e, t) : e;
      gl.uniform1i(pr.u('u_kind'), kind);
      gl.uniform4f(pr.u('u_fx'), at.x, at.y, reachOf(e.radius), e.strength);
      gl.uniform4f(pr.u('u_life'), t, e.duration, e.seed, 0);
      gl.uniform4f(pr.u('u_way'), e.way.x, e.way.y, dragonAt(e, t), e.way.reach);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }

  private lights(pr: Program, now: number) {
    const { gl } = this;
    const flash = new Float32Array(24), flashColor = new Float32Array(18), ring = new Float32Array(16), ringColor = new Float32Array(12);
    let f = 0, r = 0;
    const addFlash = (x: number, y: number, reach: number, power: number, c: number[]) => { if (f < 6 && power > 0.003) { flash.set([x, y, reach, power], f * 4); flashColor.set(c, f++ * 3); } };
    const addRing = (x: number, y: number, radius: number, power: number, c: number[]) => { if (r < 4 && power > 0.003) { ring.set([x, y, radius, power], r * 4); ringColor.set(c, r++ * 3); } };
    for (const b of this.bolts) {
      const t = now - b.start;
      if (t < 0) continue;
      const k = Math.exp(-t * 7) + (t > 0.12 && t < 0.2 ? 0.7 : 0);
      addFlash(b.x, b.y, b.from ? 4 : 14, k * (b.from ? 2.6 : 4.5), [0.75, 0.85, 1.2]);
    }
    for (const e of this.effects) {
      const t = now - e.start;
      if (t < 0) continue;
      const on = clamp(t * 2) * clamp((e.duration - t) / 1.1), flicker = 0.8 + 0.2 * Math.sin(now * 23 + e.seed * 9) * Math.sin(now * 11);
      if (e.kind === 'firecolumn') addFlash(e.x, e.y, 5.5, 3.4 * on * flicker, [1.4, 0.6, 0.18]);
      if (e.kind === 'ray') addFlash(e.x, e.y, 4.2, 2.6 * on, [1.3, 1, 0.5]);
      if (e.kind === 'summon') addFlash(e.x, e.y, 4.5, 1.5 * on, [0.6, 0.45, 1.4]);
      if (e.kind === 'dome') addFlash(e.x, e.y, 4, 0.9 * on, [0.3, 0.7, 1.4]);
      if (e.kind === 'fissure') addFlash(e.x, e.y, 3.6, 1.3 * on * flicker, [1.4, 0.5, 0.12]);
      if (e.kind === 'freeze') { addFlash(e.x, e.y, 5, Math.exp(-t * 2) * 3, [0.5, 0.85, 1.4]); addRing(e.x, e.y, t * 6, Math.exp(-t * 1.8) * 0.5, [0.5, 0.8, 1.3]); }
      if (e.kind === 'dragon') { const a = dragonAt(e, t) + 5.5; addFlash(e.x + e.way.x * a, e.y + e.way.y * a, 4.5, 2.8 * flicker * clamp(e.way.reach * 1.6 - Math.abs(a)), [1.4, 0.6, 0.18]); }
      if (e.kind === 'blackhole') addFlash(e.x, e.y, 4, (t > e.duration - 1.75 ? Math.exp(-(t - e.duration + 1.75) * 3) * 6 : 0.8 * on), t > e.duration - 1.75 ? [0.7, 0.7, 1.4] : [1.3, 0.6, 0.25]);
      if (e.kind === 'supernova') {
        const u = t - NOVA;
        addFlash(e.x, e.y, u < 0 ? 5 : 16, u < 0 ? (t / NOVA) ** 2 * 2.6 : Math.exp(-u * 1.5) * 7, u < 0 ? [0.55, 0.7, 1.4] : [1.3, 1, 1.25]);
        if (u > 0) addRing(e.x, e.y, u * 11, Math.exp(-u * 1.6) * 1.1, [1, 0.75, 1.4]);
      }
      if (e.kind === 'shockwave') addRing(e.x, e.y, t * 9, Math.exp(-t * 1.9) * (0.3 + e.strength * 0.6), [1, 0.85, 0.55]);
      if (e.kind === 'burst') { addRing(e.x, e.y, 0.2 + t * 2.4, Math.exp(-t * 2.4) * 0.8, [0.4, 0.65, 1.3]); addFlash(e.x, e.y, 3.5, Math.exp(-t * 2.6) * 2.4, [0.5, 0.7, 1.3]); }
      if (e.kind === 'meteor') {
        if (t < METEOR_FALL) addFlash(e.x + (1 - t / METEOR_FALL) * 5, e.y - (1 - t / METEOR_FALL) * 4, 4, 1.8, [1.4, 0.6, 0.2]);
        else { const u = t - METEOR_FALL; addFlash(e.x, e.y, 6, Math.exp(-u * 2.4) * 5, [1.4, 0.65, 0.25]); addRing(e.x, e.y, u * 8, Math.exp(-u * 2.6) * 0.8, [1.3, 0.6, 0.2]); }
      }
    }
    for (const o of this.objects) {
      const t = now - o.born;
      if (t > 0 && t < 1.6) addFlash(o.x, o.y, 2.2, Math.sin(clamp(t / 1.6) * Math.PI) * 1.4, [0.55, 0.75, 1.4]);
    }
    gl.uniform4fv(pr.u('u_flash'), flash);
    gl.uniform3fv(pr.u('u_flashColor'), flashColor);
    gl.uniform4fv(pr.u('u_ring'), ring);
    gl.uniform3fv(pr.u('u_ringColor'), ringColor);
  }

  private drawBlobs(blobs: number[][], common: (pr: Program) => void) {
    const { gl } = this;
    common(this.programs.blob);
    gl.disable(gl.DEPTH_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.blobBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(blobs.flat()), gl.DYNAMIC_DRAW);
    gl.bindVertexArray(this.vao.blobs);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, blobs.length);
    gl.enable(gl.DEPTH_TEST);
  }

  // --- particles ------------------------------------------------------------------------------

  private emit(x: number, y: number, z: number, birth: number, vx: number, vy: number, vz: number, life: number, kind: number, size: number, seed: number) {
    this.bursts.set([x, y, z, birth % 3600, vx, vy, vz, life, kind, size, seed, 0], this.burstHead * 12);
    this.burstHead = (this.burstHead + 1) % BURSTS;
    this.burstsUntil = Math.max(this.burstsUntil, birth + life);
  }
  private dust(x: number, y: number, now: number, count: number, spread = 1) {
    if (this.options.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.28, v = (0.8 + Math.random() * 1.6) * spread;
      this.emit(x + Math.cos(a) * 0.85, y + Math.sin(a) * 0.85, 0.1, now, Math.cos(a) * v, Math.sin(a) * v, 0.5, 0.6 + Math.random() * 0.7, 10, 0.16 + Math.random() * 0.2, Math.random());
    }
  }
  private sparks(x: number, y: number, now: number, kind: number, count: number, speed: number, size: number) {
    if (this.options.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.28, v = speed * (0.3 + Math.random());
      const r = Math.random() * 0.5;
      this.emit(x + Math.cos(a) * r, y + Math.sin(a) * r, 0.15, now + (kind === 12 ? Math.random() * 0.35 : 0), Math.cos(a) * v, Math.sin(a) * v, (0.6 + Math.random() * 1.6) * speed * 0.7, 0.6 + Math.random() * 0.9, kind, size * (0.6 + Math.random() * 0.8), Math.random());
    }
  }
  private drawParticles(common: (pr: Program) => void, now: number) {
    const { gl } = this;
    const { stage } = this.scene!;
    this.stars = this.stars.filter((s) => {
      const age = now - s.start, fall = 0.55;
      if (age < 0) return true;
      const k = 1 - clamp(age / fall);
      if (k > 0) for (let i = 0; i < 3; i++) this.emit(s.x + (k + i * 0.03) * 3.4, s.y - (k + i * 0.03) * 2.8, k * 7, now, 0, 0, 0, 0.42, 12, 0.42, 0.02 + Math.random() * 0.05);
      else this.sparks(s.x, s.y, now, 12, 12, 2, 0.24);
      return k > 0;
    });
    const kind = { rain: 1, storm: 1, snow: 2, embers: 3, fireflies: 4, leaves: 5, sandstorm: 6 }[stage.weather as string] ?? 0;
    const area = this.bounds[2] * this.bounds[3];
    const density = [0, stage.weather === 'storm' ? 5 : 3, 3, 1.4, 0.45, 0.32, 1.8][kind] * (0.25 + stage.weatherAmount * 1.5);
    const count = stage.alive && !this.options.reducedMotion && kind ? Math.min(2400, Math.round(area * density)) : 0;
    const key = `${kind}/${count}`;
    if (key !== this.weatherKey) {
      this.weatherKey = key;
      this.weatherCount = count;
      const size = [0, 1, 0.06, 0.09, 0.2, 0.13, 0.03][kind];
      const data = new Float32Array(count * 12);
      for (let i = 0; i < count; i++) data.set([0, 0, 0, 0, 0, 0, 0, 0, kind, size * (0.7 + ((i * 7919) % 97) / 160), ((i * 16807) % 65521) / 65521, 0], i * 12);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.weatherBuf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    }
    const bursts = this.burstsUntil > now;
    if (!this.weatherCount && !bursts) return;
    common(this.programs.part);
    if (bursts) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.burstBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.bursts, gl.DYNAMIC_DRAW);
      gl.bindVertexArray(this.vao.bursts);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, BURSTS);
    }
    if (this.weatherCount && this.phase === 'here') {
      gl.bindVertexArray(this.vao.weather);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.weatherCount);
    }
  }
  private drawHaze(common: (pr: Program) => void) {
    const { gl } = this;
    const { stage } = this.scene!;
    const haze = { fog: [0.72, 0.77, 0.82, 0.85], sandstorm: [0.72, 0.55, 0.33, 0.6], storm: [0.2, 0.24, 0.32, 0.4], snow: [0.8, 0.86, 0.95, 0.22] }[stage.weather as string];
    if (!haze || !stage.alive || this.phase !== 'here') return;
    const pr = this.programs.haze;
    common(pr);
    const amb = LIGHT_PRESETS[stage.light];
    const lum = (i: number) => Math.min(1, amb.ambient[i] * 0.8 + amb.sunColor[i] * 0.45);
    gl.uniform4f(pr.u('u_haze'), haze[0] * lum(0), haze[1] * lum(1), haze[2] * lum(2), haze[3] * stage.weatherAmount * clamp((this.lastFrame - this.phaseStart) / 2));
    gl.uniform1f(pr.u('u_speed'), stage.weather === 'sandstorm' ? 6 : 0.5 + stage.wind);
    this.bind(2, gl.TEXTURE_2D, this.heightMap.tex, pr.u('u_height'));
    gl.bindVertexArray(this.vao.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  private drawBolts(W: number, H: number, now: number, unit: number, ox: number, oy: number, vanish: number[]) {
    this.bolts = this.bolts.filter((b) => now - b.start < (b.from ? 0.9 : 0.45));
    if (!this.bolts.length) return;
    const { gl } = this;
    const seg: number[] = [];
    for (const b of this.bolts) {
      const age = now - b.start;
      if (age < 0) continue;
      const power = (age < 0.06 ? 1 : age > 0.12 && age < 0.18 ? 0.9 : Math.exp(-age * (b.from ? 3.5 : 9))) * 1.3;
      let s = b.seed + Math.floor(age / 0.05) * 3.7;
      const rnd = () => { s = (s * 16.807 + 0.317) % 97; return (s * 7.13) % 1; };
      const end = [b.x * unit + ox, b.y * unit + oy];
      const from = b.from ? [b.from.x * unit + ox, b.from.y * unit + oy] : [vanish[0] * unit + ox + (rnd() - 0.5) * W * 0.5, -H * 0.1];
      const branch = (x: number, y: number, tx: number, ty: number, width: number, depth: number) => {
        const steps = 13;
        let [px, py] = [x, y];
        const len = Math.hypot(tx - x, ty - y);
        for (let i = 1; i <= steps; i++) {
          const k = i / steps, off = i === steps ? 0 : (rnd() - 0.5) * len * 0.12;
          const nx = x + (tx - x) * k + (-(ty - y) / len) * off, ny = y + (ty - y) * k + ((tx - x) / len) * off;
          seg.push(px, py, nx, ny, width * (1 - k * 0.35), power);
          if (depth < 2 && rnd() > 0.72) branch(nx, ny, nx + (rnd() - 0.5) * len * 0.5 + (tx - x) * 0.18, ny + rnd() * len * 0.32, width * 0.5, depth + 1);
          [px, py] = [nx, ny];
        }
      };
      branch(from[0], from[1], end[0], end[1], unit * 0.24, 0);
      for (let i = 0; i < 6; i++) { const a = rnd() * 6.28, l = unit * (0.5 + rnd()); branch(end[0], end[1], end[0] + Math.cos(a) * l, end[1] + Math.sin(a) * l, unit * 0.09, 2); }
    }
    const pr = this.programs.line;
    gl.useProgram(pr.p);
    gl.uniform2f(pr.u('u_canvas'), W, H);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(seg), gl.DYNAMIC_DRAW);
    gl.bindVertexArray(this.vao.lines);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, seg.length / 6);
  }

  // --- set-up ---------------------------------------------------------------------------------

  private program(vs: string, fs: string): Program {
    const { gl } = this;
    const p = gl.createProgram();
    for (const [kind, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as [number, string][]) {
      const s = gl.createShader(kind)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Board shader: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Board shader: ${gl.getProgramInfoLog(p)}`);
    const found = new Map<string, WebGLUniformLocation | null>();
    return { p, u: (name) => { if (!found.has(name)) found.set(name, gl.getUniformLocation(p, name)); return found.get(name)!; } };
  }
  private target(w: number, h: number, wide = false, mips = false) {
    const { gl } = this;
    const deep = wide && gl.getExtension('EXT_color_buffer_float');
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(w)) + 1 : 1, deep ? gl.RGBA16F : gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, w, h };
  }
  private geometry() {
    const { gl } = this;
    const buffer = (data?: Float32Array<ArrayBufferLike>) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      this.buffers.push(b);
      return b;
    };
    const make = (name: string, mesh: WebGLBuffer, meshSize: number, inst: WebGLBuffer | null, sizes: number[]) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, meshSize, gl.FLOAT, false, 0, 0);
      if (inst) {
        gl.bindBuffer(gl.ARRAY_BUFFER, inst);
        const stride = sizes.reduce((a, b) => a + b, 0) * 4;
        let at = 0;
        sizes.forEach((s, i) => {
          gl.enableVertexAttribArray(i + 1);
          gl.vertexAttribPointer(i + 1, s, gl.FLOAT, false, stride, at);
          gl.vertexAttribDivisor(i + 1, 1);
          at += s * 4;
        });
      }
      this.vao[name] = vao;
    };
    const hex = prism(12), flat = sheet(14);
    this.counts = { prism: hex.length / 3, sheet: flat.length / 3 };
    const quad = buffer(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]));
    [this.tileBuf, this.thingBuf, this.blobBuf, this.weatherBuf, this.burstBuf, this.lineBuf, this.zoneBuf] = Array.from({ length: 7 }, () => buffer());
    const pose = [4, 4, 4, 4, 4, 4];
    make('tiles', buffer(hex), 3, this.tileBuf, pose);
    make('things', buffer(flat), 3, this.thingBuf, pose);
    make('quad', quad, 2, null, []);
    make('blobs', quad, 2, this.blobBuf, [4]);
    make('weather', quad, 2, this.weatherBuf, [4, 4, 4]);
    make('bursts', quad, 2, this.burstBuf, [4, 4, 4]);
    make('zones', quad, 2, this.zoneBuf, [4, 4]);
    make('lines', quad, 2, this.lineBuf, [4, 2]);
    gl.bindVertexArray(null);
  }
  dispose() {
    const { gl } = this;
    this.canvas.removeEventListener('webglcontextlost', this.contextLost);
    this.tiles.dispose();
    this.things.dispose();
    this.buffers.forEach((b) => gl.deleteBuffer(b));
    Object.values(this.vao).forEach((v) => gl.deleteVertexArray(v));
    Object.values(this.programs).forEach((p) => gl.deleteProgram(p.p));
    [this.heightMap, this.zoneMap, ...this.glowMap].forEach((t) => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); });
    gl.deleteTexture(this.image);
    if (this.picture) gl.deleteTexture(this.picture.tex);
  }
}
