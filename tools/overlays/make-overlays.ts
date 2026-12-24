/**
 * Draws the built-in animated GIF overlays (public/overlays). Every loop is seamless and sits on black,
 * so the "Light" blend shows only the light. Run: npx tsx tools/overlays/make-overlays.ts [id ...]
 */
import fs from 'node:fs';
import path from 'node:path';
import gifenc from 'gifenc';

const { GIFEncoder, quantize, applyPalette } = gifenc as unknown as typeof import('gifenc');
const OUT = path.resolve(import.meta.dirname, '../../public/overlays');
const TAU = Math.PI * 2;
type RGB = [number, number, number];

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ss = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const fract = (v: number) => v - Math.floor(v);
const hash = (x: number, y: number, z: number) => {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = Math.imul(n ^ (n >>> 15), 1911520717);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
const mod = (a: number, b: number) => ((a % b) + b) % b;
/** 3D noise whose third axis repeats every `pz` (and x, y every `pxy`, when given): the reason why loops have no seam. */
function noise(x: number, y: number, z: number, pz: number, pxy = 0): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const f = (v: number) => v * v * (3 - 2 * v);
  const [u, v, w] = [f(x - ix), f(y - iy), f(z - iz)];
  const g = (a: number, b: number, c: number) => hash(pxy ? mod(ix + a, pxy) : ix + a, pxy ? mod(iy + b, pxy) : iy + b, mod(iz + c, pz));
  const m = (a: number, b: number, t: number) => a + (b - a) * t;
  return m(
    m(m(g(0, 0, 0), g(1, 0, 0), u), m(g(0, 1, 0), g(1, 1, 0), u), v),
    m(m(g(0, 0, 1), g(1, 0, 1), u), m(g(0, 1, 1), g(1, 1, 1), u), v), w);
}
const fbm = (x: number, y: number, t: number, pz = 3, pxy = 0) =>
  noise(x, y, t * pz, pz, pxy) * 0.55 + noise(x * 2 + 5, y * 2 + 9, t * pz * 2 + 1, pz * 2, pxy * 2) * 0.29 + noise(x * 4 + 3, y * 4 + 1, t * pz * 2, pz * 2, pxy * 4) * 0.16;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const add = (a: RGB, b: RGB): RGB => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const ramp = (stops: [number, RGB][], v: number): RGB => {
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) return mix(stops[i - 1][1], stops[i][1], clamp((v - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0])));
  return stops[stops.length - 1][1];
};
const line = (d: number, w: number) => ss(w, w * 0.35, Math.abs(d)) + 0.35 * Math.exp((-Math.abs(d) / w) * 0.55);
const seg = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1));
  return Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t);
};

/** Colour of a point (x, y in -1..1, y down) at time t (0..1). */
type Painter = (x: number, y: number, t: number) => RGB;
interface Overlay { size: number; frames: number; delay: number; colors: number; paint: Painter }
const O = (paint: Painter, size = 220, frames = 24, delay = 70, colors = 64): Overlay => ({ size, frames, delay, colors, paint });

const flames = (stops: [number, RGB][]): Painter => (x, y, t) => {
  const r = Math.hypot(x, y), a = Math.atan2(y, x);
  const lick = noise(Math.cos(a) * 1.9 + 8, Math.sin(a) * 1.9 + 8, t * 4, 4);
  // flames seen from above: tongues that run outwards from the centre
  const flow = noise(Math.cos(a) * 2.6 + 20, Math.sin(a) * 2.6 + 20 + r * 0.8, fract(t) * 6 - r * 3.2, 6) * 0.62 + noise(x * 6 + 40, y * 6, t * 6 - r * 4, 6) * 0.38;
  const heat = (1 - r / (0.5 + lick * 0.52)) * 0.95 + (flow - 0.5) * 0.95;
  return ramp(stops, clamp(heat * ss(1, 0.8, r)));
};
const hexDist = (x: number, y: number) => Math.max(Math.abs(x), Math.abs(x) * 0.5 + Math.abs(y) * 0.8660254);
const RUNES = [[[-1, -1, -1, 1], [-1, -1, 1, 0], [1, 0, -1, 0.4]], [[0, -1, 0, 1], [0, -1, 1, -0.3], [0, 0, -1, 0.7]], [[-1, 1, 0, -1], [0, -1, 1, 1], [-0.5, 0.2, 0.5, 0.2]],
  [[-1, -1, 1, 1], [1, -1, -1, 1], [0, -1, 0, 1]], [[-0.6, -1, -0.6, 1], [0.6, -1, 0.6, 1], [-0.6, 0.3, 0.6, -0.3]], [[0, -1, 0, 1], [-0.9, -0.2, 0, -1], [0.9, -0.2, 0, -1]]];

const OVERLAYS: Record<string, Overlay> = {
  fire: O(flames([[0, [0, 0, 0]], [0.12, [90, 12, 0]], [0.34, [228, 62, 6]], [0.6, [255, 158, 30]], [0.85, [255, 232, 140]], [1, [255, 252, 225]]]), 220, 24, 60),
  'blue-fire': O(flames([[0, [0, 0, 0]], [0.12, [8, 18, 100]], [0.34, [20, 88, 232]], [0.6, [64, 190, 255]], [0.85, [190, 244, 255]], [1, [245, 255, 255]]]), 220, 24, 60),
  'magic-circle': O((x, y, t) => {
    const r = Math.hypot(x, y), a = Math.atan2(y, x);
    const pulse = 0.85 + 0.15 * Math.sin(t * TAU);
    let v = line(r - 0.93, 0.02) + line(r - 0.7, 0.013) + line(r - 0.36, 0.013);
    const turn = (t * TAU) / 12, slot = 12;
    const k = Math.floor(((a + turn) / TAU) * slot + 0.5), c = (k / slot) * TAU - turn;
    const px = x * Math.cos(c) + y * Math.sin(c) - 0.815, py = -x * Math.sin(c) + y * Math.cos(c);
    // the ring has 12 equal places and turns by one of them, so the glyphs repeat every place
    for (const s of RUNES[3]) v += line(seg(py / 0.055, px / 0.075, s[0], s[1], s[2], s[3]), 0.22) * ss(0.11, 0.09, Math.abs(px));
    for (let i = 0; i < 6; i++) {
      const p = (i / 6) * TAU + (t * TAU) / 6, q = p + (TAU * 2) / 6;
      v += line(seg(x, y, Math.cos(p) * 0.69, Math.sin(p) * 0.69, Math.cos(q) * 0.69, Math.sin(q) * 0.69), 0.012);
    }
    const inner = ((a - (t * TAU) / 8) / TAU) * 8;
    v += ss(0.08, 0.03, Math.abs(fract(inner) - 0.5)) * ss(0.05, 0.03, Math.abs(r - 0.29)) * 0.9;
    const mist = fbm(x * 2.5 + 9, y * 2.5 + 9, t) * ss(0.93, 0.2, r) * 0.42;
    return add(mul([120, 190, 255], v * pulse), mul([60, 60, 190], mist));
  }, 260, 24, 80, 48),
  portal: O((x, y, t) => {
    const r = Math.hypot(x, y), a = Math.atan2(y, x);
    const rim = 0.8 + (noise(Math.cos(a) * 3 + 9, Math.sin(a) * 3 + 9, t * 4, 4) - 0.5) * 0.12;
    const spin = a + 2.4 / (r + 0.25) + t * TAU;
    const arms = 0.5 + 0.5 * Math.cos(spin * 3);
    const n = noise(Math.cos(spin) * 2.2 + 5, Math.sin(spin) * 2.2 + 5, r * 5, 99);
    const body = ss(rim, rim - 0.18, r) * (0.18 + arms * 0.55 + n * 0.4) * (0.35 + r);
    const core = Math.exp(-r * r * 26);
    const edge = Math.exp(-(((r - rim) / 0.055) ** 2));
    return add(add(mul([128, 40, 235], body), mul([190, 225, 255], core * 1.1)), mul([110, 200, 255], edge));
  }, 240, 24, 60),
  smoke: O((x, y, t) => {
    const r = Math.hypot(x, y), a = Math.atan2(y, x);
    const n = noise(x * 2.4 + 9, y * 2.4 + 9, t * 4 - r * 2.2, 4) * 0.55 + noise(x * 5 + 2, y * 5 + 4, t * 8 - r * 3, 8) * 0.3 + noise(Math.cos(a) * 2 + 30, Math.sin(a) * 2 + 30, t * 2, 2) * 0.15;
    return mul([205, 205, 212], clamp((n - 0.36) * 2.4) * ss(0.98, 0.25, r));
  }, 200, 24, 90, 32),
  poison: O((x, y, t) => {
    const r = Math.hypot(x, y);
    const n = fbm(x * 2.3 + 12, y * 2.3 + 7, t);
    let v = clamp((n - 0.33) * 2) * ss(0.98, 0.35, r), shine = 0;
    for (let i = 0; i < 16; i++) {
      const life = fract(t + hash(i, 1, 5)), ang = hash(i, 2, 5) * TAU, rad = Math.sqrt(hash(i, 3, 5)) * 0.78, size = (0.05 + hash(i, 4, 5) * 0.08) * Math.sqrt(life);
      const d = Math.hypot(x - Math.cos(ang) * rad, y - Math.sin(ang) * rad);
      if (life < 0.86) { v += ss(size, size * 0.8, d) * 0.22; shine += ss(0.014, 0, Math.abs(d - size)) * 0.75; }
      else shine += ss(0.02, 0, Math.abs(d - size * (1 + (life - 0.86) * 5))) * (1 - (life - 0.86) / 0.14) * 0.7;
    }
    return add(mul([80, 190, 40], v), mul([200, 255, 120], shine));
  }, 220, 24, 90),
  lightning: O((x, y, t) => {
    const frame = Math.round(t * 20) % 20;
    let v = 0;
    for (let b = 0; b < 3; b++) {
      const key = frame - (frame % (2 + (b % 2)));
      const on = hash(key, b, 77) > 0.25 ? 1 - (frame % (2 + (b % 2))) * 0.45 : 0;
      if (!on) continue;
      const a = hash(key, b, 3) * TAU, z = a + Math.PI + (hash(key, b, 4) - 0.5) * 2.2;
      let px = Math.cos(a) * 0.86, py = Math.sin(a) * 0.86;
      const ex = Math.cos(z) * 0.86, ey = Math.sin(z) * 0.86;
      let d = 9;
      for (let s = 1; s <= 9; s++) {
        const k = s / 9, w = s === 9 ? 0 : 0.3;
        const nx = Math.cos(a) * 0.86 * (1 - k) + ex * k + (hash(key, s, b + 20) - 0.5) * w, ny = Math.sin(a) * 0.86 * (1 - k) + ey * k + (hash(key, s, b + 40) - 0.5) * w;
        d = Math.min(d, seg(x, y, px, py, nx, ny));
        if (hash(key, s, b + 60) > 0.6) d = Math.min(d, seg(x, y, nx, ny, nx + (hash(key, s, b + 70) - 0.5) * 0.5, ny + (hash(key, s, b + 80) - 0.5) * 0.5) * 1.8);
        [px, py] = [nx, ny];
      }
      v += (ss(0.018, 0.006, d) * 1.2 + Math.exp(-d * 17) * 0.62) * on;
    }
    return ramp([[0, [0, 0, 0]], [0.45, [50, 80, 235]], [0.8, [150, 200, 255]], [1.1, [255, 255, 255]]], v);
  }, 220, 20, 60),
  sparkles: O((x, y, t) => {
    let v = 0;
    for (let i = 0; i < 26; i++) {
      const life = fract(t * (1 + (i % 2)) + hash(i, 1, 9)), a = hash(i, 2, 9) * TAU, r = Math.sqrt(hash(i, 3, 9)) * 0.82;
      const k = Math.sin(life * Math.PI) ** 2 * (0.5 + hash(i, 4, 9) * 0.5);
      const dx = Math.abs(x - Math.cos(a) * r), dy = Math.abs(y - Math.sin(a) * r + 0.07 * life);
      if (dx > 0.3 || dy > 0.3) continue;
      v += k * (Math.exp(-dx * 60 - dy * 11) + Math.exp(-dy * 60 - dx * 11) + Math.exp(-(dx * dx + dy * dy) * 900));
    }
    return ramp([[0, [0, 0, 0]], [0.4, [190, 110, 20]], [0.8, [255, 210, 90]], [1.3, [255, 255, 235]]], v);
  }, 220, 24, 70, 40),
  heal: O((x, y, t) => {
    const r = Math.hypot(x, y);
    let v = Math.exp(-(((r - 0.82) / 0.03) ** 2)) * 0.7 + ss(0.84, 0, r) * 0.16 * (0.7 + 0.3 * Math.sin(t * TAU));
    for (let i = 0; i < 13; i++) {
      const life = fract(t + hash(i, 1, 31)), px = (hash(i, 2, 31) - 0.5) * 1.25, py = 0.55 - life * 1.2 + (hash(i, 3, 31) - 0.5) * 0.3;
      const size = 0.05 + hash(i, 4, 31) * 0.05, dx = Math.abs(x - px), dy = Math.abs(y - py), k = Math.sin(life * Math.PI);
      const cross = Math.min(Math.max(dx - size * 0.32, dy - size), Math.max(dy - size * 0.32, dx - size));
      v += (ss(0.012, -0.008, cross) + Math.exp(-Math.max(0, cross) * 32) * 0.4) * k * ss(0.95, 0.75, Math.hypot(px, py));
    }
    return ramp([[0, [0, 0, 0]], [0.4, [20, 140, 70]], [0.8, [90, 240, 140]], [1.3, [235, 255, 235]]], v);
  }, 220, 24, 80, 48),
  shield: O((x, y, t) => {
    const d = hexDist(x, y) / 0.8660254, s = 7.5;
    const qx = x * s, qy = (y * s) / 0.8660254, row = Math.floor(qy + 0.5), col = Math.floor(qx - (row & 1) * 0.5 + 0.5);
    let best = 9, cell = 0;
    for (let r = row - 1; r <= row + 1; r++) for (let c = col - 1; c <= col + 1; c++) {
      const cx = c + (mod(r, 2)) * 0.5, cy = r * 0.8660254, e = hexDist(qx - cx, y * s - cy);
      if (e < best) { best = e; cell = hash(c, r, 4); }
    }
    const wave = Math.exp(-((mod(d - t * 1.3 + 0.35, 1.3) - 0.35) ** 2) * 60);
    const inside = ss(1.0, 0.985, d);
    const v = inside * (ss(0.41, 0.5, best) * (0.24 + wave * 0.9) + cell * 0.12 * (0.6 + wave) + ss(0.4, 1, d) * 0.22) + Math.exp(-(((d - 0.975) / 0.018) ** 2)) * 0.95;
    return ramp([[0, [0, 0, 0]], [0.4, [16, 92, 190]], [0.85, [90, 210, 255]], [1.4, [240, 255, 255]]], v);
  }, 240, 24, 70, 48),
  ripples: O((x, y, t) => {
    const r = Math.hypot(x, y);
    const k = fract(r * 2.6 - t), v = Math.exp(-(((k - 0.5) / 0.09) ** 2)) * ss(0.98, 0.15, r) * (0.65 + 0.5 * noise(x * 4 + 9, y * 4 + 9, t * 3, 3));
    return mul([190, 228, 255], v * 0.95);
  }, 220, 20, 80, 32),
  fog: O((x, y, t) => {
    // repeats in every direction, so it can cover a whole board
    const u = (x + 1) / 2, w = (y + 1) / 2;
    const n = noise((u + t) * 3, w * 3, t * 2, 2, 3) * 0.55 + noise((u * 1 - t) * 6 + 0.5, w * 6, t * 4, 4, 6) * 0.29 + noise(u * 12, (w + t) * 12, t * 4, 4, 12) * 0.16;
    return mul([214, 222, 232], ss(0.3, 0.85, n));
  }, 256, 36, 120, 24),
  target: O((x, y, t) => {
    const r = Math.hypot(x, y), a = Math.atan2(y, x), beat = 0.5 + 0.5 * Math.cos(t * TAU);
    let v = line(r - 0.62 - beat * 0.05, 0.022) + line(r - 0.05, 0.02) * 0.8;
    const quarter = Math.abs(fract((a / TAU) * 4 + 0.5 + t * 0) - 0.5), rad = 0.75 + beat * 0.07;
    v += ss(0.05, 0.035, quarter * (1.2 + (r - rad) * 5)) * ss(rad, rad + 0.02, r) * ss(rad + 0.17, rad + 0.15, r) * 1.1;
    const dash = fract((a / TAU) * 24 + t * 2);
    v += line(r - 0.44, 0.014) * ss(0.2, 0.25, Math.abs(dash - 0.5));
    return ramp([[0, [0, 0, 0]], [0.45, [175, 20, 12]], [0.9, [255, 80, 40]], [1.4, [255, 225, 170]]], v);
  }, 240, 20, 60, 40),
  frost: O((x, y, t) => {
    const r = Math.hypot(x, y), grow = 0.62 + 0.3 * (0.5 - 0.5 * Math.cos(t * TAU));
    let v = 0;
    const a = Math.atan2(y, x), k = Math.round((a / TAU) * 12), c = (k / 12) * TAU, long = k % 2 ? 0.68 : 1;
    const px = x * Math.cos(c) + y * Math.sin(c), py = Math.abs(-x * Math.sin(c) + y * Math.cos(c)), end = grow * long;
    v += ss(0.02, 0.006, py) * ss(end, end - 0.05, px) * (px > 0 ? 1 : 0);
    for (let i = 1; i < 6; i++) {
      const at = i * 0.155 * long, len = clamp((end - at) * 0.55, 0, 0.2);
      if (len > 0.01) v += ss(0.018, 0.005, seg(px, py, at, 0, at + len * 0.8, len * 0.62)) * 0.9;
    }
    v += Math.exp(-r * r * 5) * 0.2 + ss(grow, 0, r) * noise(x * 9 + 3, y * 9 + 3, t * 3, 3) * 0.26;
    return ramp([[0, [0, 0, 0]], [0.35, [40, 110, 180]], [0.8, [150, 220, 255]], [1.2, [250, 255, 255]]], v);
  }, 240, 24, 90, 48),
  shadow: O((x, y, t) => {
    const r = Math.hypot(x, y), a = Math.atan2(y, x);
    const curl = a + Math.sin(r * 5 - t * TAU) * 0.45;
    const arm = noise(Math.cos(curl) * 3.4 + 9, Math.sin(curl) * 3.4 + 9, t * 3 - r * 1.5, 3);
    const v = ss(0.42, 0.7, arm) * ss(0.98, 0.3, r) * ss(0.05, 0.35, r) + Math.exp(-(((r - 0.34) / 0.07) ** 2)) * (0.35 + arm * 0.6);
    return ramp([[0, [0, 0, 0]], [0.4, [62, 8, 120]], [0.8, [168, 50, 235]], [1.3, [245, 190, 255]]], v);
  }, 220, 24, 80, 48),
  butterflies: O((x, y, t) => {
    let out: RGB = [0, 0, 0];
    const tints: RGB[] = [[255, 170, 60], [120, 200, 255], [255, 240, 150], [255, 140, 190], [170, 255, 190]];
    for (let i = 0; i < 5; i++) {
      const p = (u: number) => [Math.sin(u * TAU + i * 1.9) * 0.42 + Math.cos(u * TAU * 2 + i) * 0.2 + Math.cos(i * 2.4) * 0.22, Math.cos(u * TAU + i * 2.7) * 0.42 + Math.sin(u * TAU * 2 + i * 3) * 0.18 + Math.sin(i * 2.4) * 0.2];
      const [cx, cy] = p(t), [nx, ny] = p(t + 0.01), head = Math.atan2(ny - cy, nx - cx);
      if (Math.hypot(x - cx, y - cy) > 0.16) continue;
      const lx = (x - cx) * Math.cos(head) + (y - cy) * Math.sin(head), ly = Math.abs(-(x - cx) * Math.sin(head) + (y - cy) * Math.cos(head));
      const flap = 0.3 + 0.7 * Math.abs(Math.sin(t * TAU * 6 + i)), w = ly / flap;
      const wing = Math.max(ss(0.062, 0.05, Math.hypot(lx - 0.028, (w - 0.055) * 0.9)), ss(0.046, 0.036, Math.hypot(lx + 0.038, w - 0.042)));
      const spot = ss(0.02, 0.012, Math.hypot(lx - 0.035, w - 0.07));
      out = add(out, mul(tints[i], wing * (0.95 - spot * 0.6) * (0.7 + 0.3 * flap)));
      out = add(out, mul([90, 70, 50], ss(0.012, 0.004, ly) * ss(0.075, 0.06, Math.abs(lx))));
    }
    return out;
  }, 260, 60, 60, 48),
};

const wanted = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
for (const [id, o] of Object.entries(OVERLAYS)) {
  if (wanted.length && !wanted.includes(id)) continue;
  const frames = Array.from({ length: o.frames }, (_, f) => {
    const px = new Uint8Array(o.size * o.size * 4);
    for (let j = 0; j < o.size; j++) for (let i = 0; i < o.size; i++) {
      const c = o.paint(((i + 0.5) / o.size) * 2 - 1, ((j + 0.5) / o.size) * 2 - 1, f / o.frames);
      const at = (j * o.size + i) * 4;
      px[at] = clamp(c[0], 0, 255); px[at + 1] = clamp(c[1], 0, 255); px[at + 2] = clamp(c[2], 0, 255); px[at + 3] = 255;
    }
    return px;
  });
  // one palette for the whole loop, taken from a few frames
  const sample = new Uint8Array(o.size * o.size * 4 * 4);
  [0, 1, 2, 3].forEach((k) => sample.set(frames[Math.floor((k * o.frames) / 4)], k * o.size * o.size * 4));
  const palette = quantize(sample, o.colors - 1);
  palette.unshift([0, 0, 0]);
  const gif = GIFEncoder();
  frames.forEach((px, i) => gif.writeFrame(applyPalette(px, palette), o.size, o.size, { palette: i ? undefined : palette, delay: o.delay, repeat: 0 }));
  gif.finish();
  fs.writeFileSync(path.join(OUT, `${id}.gif`), gif.bytes());
  console.log(id, `${(gif.bytes().length / 1024).toFixed(0)} KB`);
}
