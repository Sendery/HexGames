import type { BoardLight, Hex, HexOrientation, TileBoard } from '../../types';
import { TILE_BY_ID } from './catalog';
import { LIGHT_PRESETS } from './lighting';
import { fbm } from './noise';

/**
 * Still picture of a tile board, drawn on the processor. It repeats the lighting of the live board
 * (components/board/shaders.ts) without the movement, so that exports, players without WebGL and PyRats
 * get the same place. DOM-free.
 */

/** Pictures of one tile: `color` is RGB, `data` the 3x2 sheet described in tools/tileforge/render.py. */
export interface TilePicture { size: number; color: Uint8Array; cell: number; data: Uint8Array }

export interface SoftRenderInput {
  hexes: Hex[];
  orientation: HexOrientation;
  hexSize: number;
  width: number;
  height: number;
  board: TileBoard;
  light: BoardLight;
  joints: number;
  /** Colour (0-255) and strength laid over some hexes: zones on fire, flooded... */
  tints?: Map<string, { color: [number, number, number]; amount: number }>;
  picture: (tileId: string) => TilePicture;
}

const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const ss = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);

/** Average pixels until a tile is about as big as it will be drawn (what mipmaps do on a graphics card). */
function shrink(src: Uint8Array, size: number, channels: number, target: number): { px: Uint8Array; size: number } {
  let px = src;
  while (size / 2 >= target && size % 2 === 0) {
    const half = size / 2, out = new Uint8Array(half * half * channels);
    for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) for (let c = 0; c < channels; c++) {
      const i = (y * 2 * size + x * 2) * channels + c;
      out[(y * half + x) * channels + c] = (px[i] + px[i + channels] + px[i + size * channels] + px[i + size * channels + channels] + 2) >> 2;
    }
    px = out;
    size = half;
  }
  return { px, size };
}

interface Ready { color: Uint8Array; size: number; cells: Uint8Array[]; cell: number }
function prepare(p: TilePicture, target: number): Ready {
  const color = shrink(p.color, p.size, 3, target);
  const cells: Uint8Array[] = [];
  let cell = p.cell;
  for (let k = 0; k < 6; k++) {
    const one = new Uint8Array(p.cell * p.cell);
    const ox = (k % 3) * p.cell, oy = Math.floor(k / 3) * p.cell;
    for (let y = 0; y < p.cell; y++) for (let x = 0; x < p.cell; x++) one[y * p.cell + x] = p.data[(oy + y) * p.cell * 3 + ox + x];
    const small = shrink(one, p.cell, 1, target);
    cells.push(small.px);
    cell = small.size;
  }
  return { color: color.px, size: color.size, cells, cell };
}
function sample(px: Uint8Array, size: number, u: number, v: number, channels = 1, c = 0): number {
  const x = clamp(u * size - 0.5, 0, size - 1.001), y = clamp(v * size - 0.5, 0, size - 1.001);
  const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy;
  const i = (iy * size + ix) * channels + c, j = i + size * channels;
  return (px[i] * (1 - fx) + px[i + channels] * fx) * (1 - fy) + (px[j] * (1 - fx) + px[j + channels] * fx) * fy;
}

/** RGB pixels, width x height. Places without a tile stay black. */
export function softRender(input: SoftRenderInput): Uint8Array {
  const steps = softRenderSteps(input);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** The same in small steps (a few milliseconds each), so that a server can keep answering meanwhile. */
export function* softRenderSteps(input: SoftRenderInput): Generator<void, Uint8Array> {
  const { width: W, height: H, hexSize, board, joints } = input;
  const light = LIGHT_PRESETS[input.light];
  const n = W * H;
  const col = new Float32Array(n * 3), height = new Float32Array(n).fill(-1), normal = new Float32Array(n * 2), emit = new Float32Array(n * 3);
  const glow = new Float32Array(n), spec = new Float32Array(n), edgeK = new Float32Array(n).fill(1), covered = new Uint8Array(n);
  const ready = new Map<string, Ready>();
  const base = input.orientation === 'flat' ? -Math.PI / 6 : 0;

  for (const hex of input.hexes) {
    yield;
    const placed = board.tiles[hex.id];
    const def = placed && TILE_BY_ID.get(placed.tile);
    if (!def) continue;
    let pic = ready.get(def.id);
    if (!pic) ready.set(def.id, (pic = prepare(input.picture(def.id), hexSize * 2)));
    const rot = base + (placed.rot * Math.PI) / 3, ca = Math.cos(rot), sa = Math.sin(rot), lift = placed.lift ?? 0, alpha = placed.opacity ?? 1;
    const { x: cx, y: cy } = hex.center;
    const tint = input.tints?.get(hex.id);
    for (let y = Math.max(0, Math.floor(cy - hexSize)); y < Math.min(H, cy + hexSize); y++) {
      for (let x = Math.max(0, Math.floor(cx - hexSize)); x < Math.min(W, cx + hexSize); x++) {
        const dx = (x + 0.5 - cx) / hexSize, dy = (y + 0.5 - cy) / hexSize;
        const lx = dx * ca + dy * sa, ly = -dx * sa + dy * ca;
        const edge = 0.8660254 - Math.max(Math.abs(lx), Math.abs(lx * 0.5 + ly * 0.8660254), Math.abs(lx * 0.5 - ly * 0.8660254));
        const i = y * W + x;
        if (edge < -0.006 || (covered[i] && edge < 0)) continue;
        covered[i] = 1;
        const u = lx * 0.5 + 0.5, v = ly * 0.5 + 0.5, wx = (x + 0.5) / hexSize, wy = (y + 0.5) / hexSize;
        const cell = (k: number) => sample(pic.cells[k], pic.cell, u, v) / 255;
        let nx = cell(0) * 2 - 1, ny = cell(1) * 2 - 1;
        const h = cell(2) * 2.6 - 1, fluid = cell(3);
        let g = cell(5);
        const tone = fluid > 0.03 ? 0 : fbm(wx * 0.33 + 40, wy * 0.33, 1, 4) - 0.5;
        let r = LINEAR[sample(pic.color, pic.size, u, v, 3, 0) | 0] * (1 + tone * 0.42);
        let gr = LINEAR[sample(pic.color, pic.size, u, v, 3, 1) | 0] * (1 + tone * 0.3);
        let b = LINEAR[sample(pic.color, pic.size, u, v, 3, 2) | 0] * (1 + tone * 0.12);
        if (fluid > 0.02 && def.fluid !== 'none') {
          if (def.fluid === 'water') {
            const e = 0.05, w = (p: number, q: number) => fbm(p / 0.5, q / 0.5, 5, 4) + fbm((p * 1.7) / 0.5, (q * 1.7) / 0.5, 9, 4);
            const h0 = w(wx, wy);
            nx = (h0 - w(wx + e, wy)) * 1.5; ny = (h0 - w(wx, wy + e)) * 1.5;
            const deep = ss(0, 0.75, fluid), m = 1 + (fbm(wx * 0.5 + 3, wy * 0.5, 2, 3) - 0.5) * 0.5 * deep;
            r *= m * (1 - 0.14 * deep); gr *= m * (1 - 0.05 * deep); b *= m * (1 + 0.06 * deep);
            const foam = ss(0.085, 0.03, fluid) * 0.7 * ss(0.3, 0.6, fbm(wx * 6.5, wy * 6.5, 3, 3));
            r += (0.8 - r) * foam; gr += (0.88 - gr) * foam; b += (0.9 - b) * foam;
            spec[i] = Math.pow(clamp(nx * light.sun[0] * 0.5 + ny * light.sun[1] * 0.5 + 0.8), 24) * 0.12 + ss(0.62, 0.82, h0 * 0.5) * 0.08 * deep;
          } else if (def.fluid === 'lava') {
            const qx = wx + fbm(wx * 1.1, wy * 1.1, 11, 4) * 1.1, qy = wy + fbm(wx * 1.1 + 9, wy * 1.1 + 9, 12, 4) * 1.1;
            const crack = ss(0.075, 0, Math.abs(fbm(qx * 1.35, qy * 1.35, 13, 4) - 0.5)) + ss(0.05, 0, Math.abs(fbm(qx * 3.1, qy * 3.1, 14, 4) - 0.5)) * 0.55;
            const heat = Math.max(crack * 0.85, ss(0.55, 0.74, fbm(qx * 0.8, qy * 0.8, 15, 4))), k = ss(0.02, 0.3, fluid), hot = ss(0.03, 0.5, heat), t = ss(0.45, 1.1, heat);
            const crust = 0.02 + 0.03 * fbm(wx * 7, wy * 7, 16, 2);
            const L = [crust * 1.5 + (1 - crust) * hot, crust + (0.13 + 0.61 * t) * hot, crust * 0.8 + (0.01 + 0.19 * t) * hot];
            r += (L[0] * 0.5 - r) * k; gr += (L[1] * 0.5 - gr) * k; b += (L[2] * 0.5 - b) * k;
            const s = k * ss(0.05, 0.5, heat) * 0.95;
            emit[i * 3] = L[0] * s; emit[i * 3 + 1] = L[1] * s; emit[i * 3 + 2] = L[2] * s;
            g = s * 0.75;
          } else if (def.fluid === 'mist') {
            const m = ss(0.4, 0.75, fbm(wx * 0.8, wy * 0.8, 17, 4) * 0.6 + fbm(wx * 1.9, wy * 1.9, 18, 4) * 0.4), d = ss(0.5, 0.8, fbm(wx * 0.45, wy * 0.45, 21, 4)), k = ss(0.05, 0.9, fluid);
            const s = (k * 1.3) / Math.max(light.glow, 0.5);
            r *= 1 - k * k; gr *= 1 - k * k; b *= 1 - k * k;
            emit[i * 3] = (0.004 + 0.046 * m + 0.16 * d) * s; emit[i * 3 + 1] = (0.004 + 0.086 * m + 0.05 * d) * s; emit[i * 3 + 2] = (0.016 + 0.284 * m + 0.26 * d) * s;
          } else {
            const k = def.fluid === 'swamp' ? ss(0.02, 0.3, fluid) * 0.8 : 0.5;
            nx *= 1 - k; ny *= 1 - k;
            spec[i] = def.fluid === 'ice' ? Math.pow(clamp(1 - Math.abs(fbm(wx * 2.2, wy * 2.2, 19, 4) - 0.5) * 6), 6) * 0.2 * fluid : ss(0.6, 0.8, fbm(wx * 1.2, wy * 1.2, 20, 4)) * 0.08 * k;
          }
        }
        if (tint) {
          const k = tint.amount * (0.25 + 0.6 * ss(0.3, 0.7, fbm(wx * 2.1 + 5, wy * 2.1, 23, 4)));
          r += (LINEAR[tint.color[0]] - r) * k; gr += (LINEAR[tint.color[1]] - gr) * k; b += (LINEAR[tint.color[2]] - b) * k;
        }
        col[i * 3] = r * alpha; col[i * 3 + 1] = gr * alpha; col[i * 3 + 2] = b * alpha;
        height[i] = h + lift;
        normal[i * 2] = nx * ca - ny * sa; normal[i * 2 + 1] = nx * sa + ny * ca;
        glow[i] = g;
        if (joints > 0) {
          const w = 0.01 + 0.03 * joints;
          edgeK[i] = 1 - Math.min(1, joints * 1.4) * 0.5 * (1 - ss(-0.004, w, edge));
        }
      }
    }
  }

  // light of fires and lava, blurred over the surroundings
  const q = Math.max(2, Math.round(hexSize / 10)), gw = Math.ceil(W / q), gh = Math.ceil(H / q);
  let soft = new Float32Array(gw * gh * 3);
  yield;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, j = ((y / q) | 0) * gw + ((x / q) | 0), k = (ss(0.05, 0.6, glow[i]) * 1.6) / (q * q);
    if (k <= 0) continue;
    const top = Math.max(0.01, ...[0, 1, 2].map((c) => col[i * 3 + c] + emit[i * 3 + c]));
    for (let c = 0; c < 3; c++) soft[j * 3 + c] += ((col[i * 3 + c] + emit[i * 3 + c]) / top) * k;
  }
  const radius = Math.max(1, Math.round((hexSize * 0.4) / q));
  for (let pass = 0; pass < 6; pass++) {
    yield;
    const out = new Float32Array(soft.length), sx = pass % 2 ? 0 : 1, sy = 1 - sx;
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) {
        const px = x + k * sx, py = y + k * sy;
        if (px >= 0 && py >= 0 && px < gw && py < gh) s += soft[(py * gw + px) * 3 + c];
      }
      out[(y * gw + x) * 3 + c] = s / (radius * 2 + 1);
    }
    soft = out;
  }
  const softAt = (x: number, y: number, c: number) => {
    const u = clamp(x / q - 0.5, 0, gw - 1.001), v = clamp(y / q - 0.5, 0, gh - 1.001), ix = u | 0, iy = v | 0, fx = u - ix, fy = v - iy, i = (iy * gw + ix) * 3 + c, j = i + (iy + 1 < gh ? gw * 3 : 0), d = ix + 1 < gw ? 3 : 0;
    return (soft[i] * (1 - fx) + soft[i + d] * fx) * (1 - fy) + (soft[j] * (1 - fx) + soft[j + d] * fx) * fy;
  };

  const halo = (v: number) => (v * 7) / (1 + v * 1.6);
  const out = new Uint8Array(n * 3);
  const flat = Math.hypot(light.sun[0], light.sun[1]), step = 0.078, dir = [light.sun[0] / flat, light.sun[1] / flat, light.sun[2] / flat];
  for (let y = 0; y < H; y++) { if (y % 16 === 0) yield; for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!covered[i]) continue;
    let lit = 1;
    const jitter = (((x * 7 + y * 13) % 16) + 0.5) / 16;
    for (let k = 0; k < 14 && lit > 0; k++) {
      const t = 0.035 + (k + jitter) * step;
      const sx = (x + dir[0] * t * hexSize) | 0, sy = (y + dir[1] * t * hexSize) | 0;
      if (sx < 0 || sy < 0 || sx >= W || sy >= H) break;
      lit = Math.min(lit, 1 - clamp((height[sy * W + sx] - height[i] - dir[2] * t - 0.012) * (9 - t * 3)));
    }
    const nx = normal[i * 2], ny = normal[i * 2 + 1], nz = Math.sqrt(Math.max(0.02, 1 - nx * nx - ny * ny));
    const ndl = Math.max(0, nx * light.sun[0] + ny * light.sun[1] + nz * light.sun[2]) * lit;
    for (let c = 0; c < 3; c++) {
      const a = col[i * 3 + c], L = light.ambient[c] * (0.72 + 0.28 * nz) + light.sunColor[c] * ndl + halo(softAt(x, y, c)) * light.glow;
      let v = a * L + emit[i * 3 + c] * light.glow * 0.75 + spec[i] * light.sky[c] * (lit * 0.6 + 0.4) * (light.ambient[2] + light.sunColor[1]) * 0.75;
      v += a * glow[i] * light.glow * 1.5 + Math.pow(a, 1.5) * glow[i] * glow[i] * light.glow;
      v *= edgeK[i];
      v /= 1 + Math.max(0, v - 0.75) * 0.55;
      out[i * 3 + c] = clamp(Math.pow(v, 1 / 2.2)) * 255 + 0.5;
    }
  } }
  return out;
}
