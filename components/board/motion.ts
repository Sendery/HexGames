import type { BoardEffectCommand, BoardEffectKind, BoardStage, EntranceOrder, EntranceStyle } from '../../types';
import { BOARD_EFFECTS } from '../../services/tiles/stage';

/** How tiles move. Pure functions of time; distances in hex radii, heights towards the viewer. */

export interface Pose {
  x: number;
  y: number;
  z: number;
  /** Turn over around a horizontal axis with this direction (radians). */
  tilt: number;
  axis: number;
  spin: number;
  scale: number;
  opacity: number;
  /** 0 whole .. 1 gone, burning along the edge. */
  dissolve: number;
  /** Being made by magic: the dissolving edge is blue. */
  cold?: boolean;
}
export const REST: Readonly<Pose> = { x: 0, y: 0, z: 0, tilt: 0, axis: 0, spin: 0, scale: 1, opacity: 1, dissolve: 0 };

export interface Site { x: number; y: number; /** 0..1, stable per hex */ rnd: number }

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const outCubic = (t: number) => 1 - (1 - t) ** 3;
const inCubic = (t: number) => t ** 3;
const smooth = (t: number) => t * t * (3 - 2 * t);
const outBack = (t: number, s = 1.6) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;

/** Position of each hex in the entrance, 0 first .. 1 last. */
export function entranceOrder(sites: Site[], order: EntranceOrder): number[] {
  const cx = sites.reduce((s, p) => s + p.x, 0) / sites.length;
  const cy = sites.reduce((s, p) => s + p.y, 0) / sites.length;
  const raw = sites.map((p, i) => {
    switch (order) {
      case 'center': return Math.hypot(p.x - cx, p.y - cy) + p.rnd * 1.1;
      case 'edges': return -Math.hypot(p.x - cx, p.y - cy) + p.rnd * 1.1;
      case 'sweep': return p.x + p.y * 0.45 + p.rnd * 0.8;
      case 'random': return p.rnd;
      default: {
        const row = Math.round(p.y / 1.5);
        return row * 1000 + (row % 2 ? -p.x : p.x) + i * 1e-6;
      }
    }
  });
  if (order === 'snake') {
    const rank = raw.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const out: number[] = [];
    rank.forEach(([, i], k) => { out[i] = k / Math.max(1, rank.length - 1); });
    return out;
  }
  const lo = Math.min(...raw), span = Math.max(...raw) - lo || 1;
  return raw.map((v) => (v - lo) / span);
}

/** Seconds one tile takes, inside an entrance of `total` seconds. */
export const tileTime = (style: EntranceStyle, total: number): number =>
  Math.min(total * 0.6, { drop: 0.95, rise: 1.5, flip: 0.85, assemble: 1.5, spiral: 2, materialize: 1.6, none: 0.01 }[style]);
/** Part of the tile's time at which it touches the table. */
export const LANDING = 0.5;

/** Pose of a tile at `p` (0..1) of its own entrance. */
export function entrancePose(style: EntranceStyle, p: number, site: Site, from: { x: number; y: number }, ceiling: number): Pose {
  if (p >= 1 || style === 'none') return { ...REST };
  if (p <= 0) return style === 'flip' ? { ...REST, tilt: Math.PI, axis: 1.1 } : { ...REST, opacity: 0 };
  const dx = site.x - from.x, dy = site.y - from.y;
  const away = Math.atan2(dy, dx);
  switch (style) {
    case 'drop': {
      const fall = clamp(p / LANDING);
      const after = clamp((p - LANDING) / (1 - LANDING));
      const wobble = (1 - fall) ** 0.7;
      return {
        ...REST,
        z: fall < 1 ? ceiling * (1 - fall * fall) : Math.abs(Math.sin(after * Math.PI * 2)) * 0.34 * (1 - after) ** 2,
        tilt: (site.rnd - 0.5) * 1.5 * wobble + (fall === 1 ? Math.sin(after * 14) * 0.07 * (1 - after) ** 2 : 0),
        axis: site.rnd * 20,
        spin: (site.rnd * 7 % 1 - 0.5) * 1.6 * wobble,
        opacity: clamp(p * 9),
      };
    }
    case 'rise': {
      const e = outBack(p, 1.1);
      return { ...REST, z: -6 * (1 - e), opacity: clamp(p * 4), tilt: Math.sin(p * 9 + site.rnd * 6) * 0.12 * (1 - p), axis: site.rnd * 6 };
    }
    case 'flip': {
      const e = smooth(p);
      return { ...REST, tilt: Math.PI * (1 - outBack(p, 0.8)), axis: away + Math.PI / 2, z: Math.sin(Math.PI * e) * 1.5 };
    }
    case 'assemble': {
      const e = outCubic(p);
      const reach = 16 * (1 - e);
      const curl = away + (1 - e) * 1.2;
      return {
        ...REST, x: Math.cos(curl) * reach, y: Math.sin(curl) * reach, z: 1.6 * Math.sin(Math.PI * Math.min(1, p * 1.05)) + 0.02,
        spin: (1 - e) * (site.rnd > 0.5 ? 3 : -3), tilt: (1 - e) * 0.5, axis: away, opacity: clamp(p * 5),
      };
    }
    case 'spiral': {
      const e = smooth(outCubic(p));
      const r = Math.hypot(dx, dy) * (1 + (1 - e) * 0.6) + (1 - e) * 3;
      const a = away + (1 - e) * 4.2;
      return {
        ...REST, x: Math.cos(a) * r - dx, y: Math.sin(a) * r - dy, z: (1 - e) * ceiling * 0.75,
        spin: (1 - e) * 5, tilt: (1 - e) * 0.7, axis: a, opacity: clamp(p * 5),
      };
    }
    default:
      return { ...REST, dissolve: 1 - smooth(p), z: Math.sin(Math.PI * p) * 0.22 };
  }
}

/** Taking the board away is the same journey backwards, accelerating. */
export const exitPose = (style: EntranceStyle, p: number, site: Site, from: { x: number; y: number }, ceiling: number): Pose => {
  if (p <= 0) return { ...REST };
  const use = style === 'none' || style === 'flip' ? 'materialize' : style;
  if (p >= 1) return { ...REST, opacity: 0 };
  if (use === 'drop') {
    return { ...REST, z: ceiling * inCubic(p), tilt: (site.rnd - 0.5) * 1.6 * p, axis: site.rnd * 20, opacity: clamp((1 - p) * 6) };
  }
  return entrancePose(use, 1 - p, site, from, ceiling);
};

export interface ActiveEffect {
  kind: BoardEffectKind;
  x: number;
  y: number;
  radius: number;
  strength: number;
  start: number;
  duration: number;
  fired: boolean;
  /** 0..1, stable for this effect. */
  seed: number;
  /** Direction of the things that cross the board, and half the length of their way. */
  way: { x: number; y: number; reach: number };
}

const DEFAULT_RADIUS: Partial<Record<BoardEffectKind, number>> = { pit: 1, pillar: 0, flip: 1, ghost: 1, dissolve: 1, burst: 0, lightning: 0, meteor: 1,
  firecolumn: 0, blaze: 2, meteors: 3, dragon: 1, fissure: 2, supernova: 2, blackhole: 2, tornado: 2, waterfall: 2, freeze: 2, toxic: 2, summon: 1, ray: 0, dome: 1, chain: 3, starfall: 3,
};
export const effectDuration = (kind: BoardEffectKind): number => (BOARD_EFFECTS.find((e) => e.id === kind)?.durationMs ?? 0) / 1000;
export const effectRadius = (cmd: BoardEffectCommand): number => cmd.radius ?? DEFAULT_RADIUS[cmd.kind] ?? 1;
/** How far an effect with this many rings of hexes reaches, in units. */
export const reachOf = (radius: number) => radius * 1.74 + 0.95;
/** When the supernova blows up, and when the black hole lets go. */
export const NOVA = 1.9;
const RELEASE = 3.1;
/** Seconds until the meteor hits. */
export const METEOR_FALL = 0.95;

const hold = (t: number, d: number, edge: number) => smooth(clamp(Math.min(t / edge, (d - t) / edge)));

/** Add an effect to a tile's pose. */
export function applyEffect(pose: Pose, fx: ActiveEffect, site: Site, now: number): void {
  const t = now - fx.start;
  if (t < 0 || t > fx.duration) return;
  const d = Math.hypot(site.x - fx.x, site.y - fx.y);
  const inside = d < fx.radius * 1.74 + 0.4;
  const k = fx.strength;
  switch (fx.kind) {
    case 'quake': {
      const env = Math.sin(Math.PI * clamp(t / fx.duration)) * (0.4 + k);
      pose.z += Math.max(0, Math.sin(t * 21 + site.rnd * 40)) * 0.2 * env;
      pose.tilt += Math.sin(t * 17 + site.rnd * 90) * 0.09 * env;
      pose.axis = site.rnd * 6.28;
      break;
    }
    case 'shockwave': wave(pose, site, d, t, 9, k, fx); break;
    case 'meteor': if (t > METEOR_FALL) wave(pose, site, d, t - METEOR_FALL, 8, k * 1.1, fx); break;
    case 'lightning': if (t > 0.08) wave(pose, site, d, t - 0.08, 11, k * 0.35, fx); break;
    case 'ripple': pose.z += Math.sin(d * 1.5 - t * 5.5) * 0.34 * (0.3 + k) * Math.exp(-d * 0.09) * hold(t, fx.duration, 0.9) * clamp(t * 7 - d * 0.8); break;
    case 'pit': if (inside) pose.z -= hold(Math.max(0, t - d * 0.1), fx.duration - 0.2, 1) * (1.5 + 3 * k); break;
    case 'pillar': if (inside) pose.z += hold(Math.max(0, t - d * 0.1), fx.duration - 0.2, 0.9) * (1.5 + 2.6 * k); break;
    case 'flip':
      if (inside) {
        const p = clamp((t - d * 0.16) / 1.1);
        pose.tilt += smooth(p) * Math.PI * 2;
        pose.axis = Math.atan2(site.y - fx.y, site.x - fx.x) + Math.PI / 2;
        pose.z += Math.sin(Math.PI * p) * (1 + k);
      }
      break;
    case 'ghost': if (inside) pose.opacity *= 1 - hold(t, fx.duration, 1) * (0.55 + 0.45 * k); break;
    case 'supernova': {
      const pull = clamp(t / NOVA) ** 2 * (t < NOVA ? 1 : 0);
      if (pull) { pose.z += pull * 0.5 * Math.exp(-d * 0.35) * (1 + 0.4 * Math.sin(t * 40 + site.rnd * 60)); pose.tilt += pull * 0.22 * Math.exp(-d * 0.3); pose.axis = Math.atan2(site.y - fx.y, site.x - fx.x) + Math.PI / 2; }
      if (t < NOVA) break;
      wave(pose, site, d, t - NOVA, 11, 1 + k, fx);
      if (inside) { const back = clamp((t - fx.duration + 2 - site.rnd * 0.6) / 1.2); pose.dissolve = Math.max(pose.dissolve, clamp((t - NOVA) * 5 - d * 0.4) * (1 - smooth(back))); pose.cold = back > 0; }
      break;
    }
    case 'blackhole': {
      const R = fx.radius * 1.74 + 0.4, from = 0.9 + d * 0.5 + site.rnd * 0.5;
      const back = t - (fx.duration - RELEASE + 1.4) - site.rnd * 0.6 - d * 0.08;
      if (d < R) {
        if (back > 0) { pose.dissolve = Math.max(pose.dissolve, 1 - smooth(clamp(back / 1.1))); pose.cold = true; break; }
        const p = clamp((t - from) / 1.9), e = p ** 2.1;
        if (!p) { tremble(pose, site, t, clamp(t) * 0.4); break; }
        const a = Math.atan2(site.y - fx.y, site.x - fx.x) + e * 5.2, r = d * (1 - e);
        pose.x += fx.x + Math.cos(a) * r - site.x; pose.y += fx.y + Math.sin(a) * r - site.y;
        pose.z += Math.sin(Math.PI * Math.min(1, p * 1.1)) * 1.3 + e * 0.8; pose.scale *= 1 - 0.95 * e; pose.spin += e * 7; pose.tilt += e * 2.2; pose.axis = a;
        if (p >= 0.97) pose.opacity = 0;
      } else {
        const lean = hold(t, fx.duration - 1.6, 1.6) * Math.exp(-(d - R) * 0.55) * (0.5 + k);
        pose.x -= ((site.x - fx.x) / d) * lean * 0.22; pose.y -= ((site.y - fx.y) / d) * lean * 0.22; pose.z += lean * 0.25;
        pose.tilt -= lean * 0.3; pose.axis = Math.atan2(site.y - fx.y, site.x - fx.x) + Math.PI / 2;
        tremble(pose, site, t, lean * 0.4);
      }
      break;
    }
    case 'tornado': {
      const at = tornadoAt(fx, t), e = Math.exp(-(Math.hypot(site.x - at.x, site.y - at.y) ** 2) * 0.42) * hold(t, fx.duration, 1) * (0.6 + k * 0.7);
      pose.z += e * (1.3 + Math.sin(t * 7 + site.rnd * 9) * 0.3); pose.spin += e * Math.sin(t * 3 + site.rnd * 6) * 0.9; pose.tilt += e * 0.5; pose.axis = t * 4 + site.rnd * 6;
      break;
    }
    case 'tsunami': {
      const f = tsunamiFront(fx, t) - along(fx, site), e = Math.exp(-((f / 1.5) ** 2));
      pose.z += e * (0.5 + k * 0.7); pose.tilt += (f / 1.5) * e * 0.28; pose.axis = Math.atan2(fx.way.y, fx.way.x) + Math.PI / 2;
      break;
    }
    case 'flood': pose.z += Math.sin(t * 1.7 + site.x * 0.7 + site.y * 0.4) * 0.05 * hold(t, fx.duration, 2); break;
    case 'waterfall': if (t > 0.55) pose.z -= Math.exp(-d * 1.1) * 0.3 * hold(t - 0.55, fx.duration - 1.4, 0.35) * (1 + 0.25 * Math.sin(t * 31 + site.rnd * 9)); break;
    case 'firecolumn': tremble(pose, site, t, Math.exp(-d * 0.8) * hold(t, fx.duration, 0.4)); break;
    case 'fissure': {
      const e = Math.exp(-d * 0.35) * hold(t, fx.duration, 0.8);
      tremble(pose, site, t, e * (t < 1.4 ? 1 : 0.15)); pose.tilt += (site.rnd - 0.5) * 0.3 * e; pose.axis = site.rnd * 6.28;
      break;
    }
    case 'summon': if (inside) { const e = hold(t - 0.8, fx.duration - 1, 1.2); pose.z += e * (0.45 + 0.12 * Math.sin(t * 2 + site.rnd * 6)) * (0.5 + k); pose.tilt += e * 0.1 * Math.sin(t * 1.6 + site.rnd * 9); pose.axis = site.rnd * 6.28; } break;
    case 'dissolve': if (inside) pose.dissolve = Math.max(pose.dissolve, hold(Math.max(0, t - d * 0.12), fx.duration - 0.2, 1.3)); break;
  }
}
const tremble = (pose: Pose, site: Site, t: number, k: number) => {
  pose.z += Math.max(0, Math.sin(t * 23 + site.rnd * 40)) * 0.12 * k;
  pose.tilt += Math.sin(t * 19 + site.rnd * 90) * 0.07 * k;
  pose.axis ||= site.rnd * 6.28;
};
const along = (fx: ActiveEffect, p: { x: number; y: number }) => (p.x - fx.x) * fx.way.x + (p.y - fx.y) * fx.way.y;
const tsunamiFront = (fx: ActiveEffect, t: number) => fx.way.reach * (-1.15 + 2.7 * (t / fx.duration));
/** Where the whirlwind is now. */
export const tornadoAt = (fx: ActiveEffect, t: number) => {
  const r = fx.radius * 1.2 * hold(t, fx.duration, 1.6), a = t * 0.9 + fx.seed * 6.28;
  return { x: fx.x + Math.cos(a) * r, y: fx.y + Math.sin(a * 1.6) * r * 0.75 };
};
/** Seconds the dragon needs to cross, and its place on the way. */
const FLIGHT = 4.2;
export const dragonAt = (fx: ActiveEffect, t: number) => (t / FLIGHT) * 2 * fx.way.reach - fx.way.reach;

export type ZoneLevel = [fire: number, water: number, ice: number, poison: number];
/** What an effect leaves on the ground of a hex at this moment. */
export function groundOfEffect(fx: ActiveEffect, site: Site, now: number): ZoneLevel | null {
  const t = now - fx.start, D = fx.duration;
  if (t < 0 || t > D) return null;
  const d = Math.hypot(site.x - fx.x, site.y - fx.y), R = reachOf(fx.radius), near = d < R;
  /** Arrives at `from`, goes away during the last seconds. */
  const stay = (from: number, rise: number, fall: number) => smooth(clamp((t - from) / rise)) * smooth(clamp((D - t - site.rnd * 0.8) / fall));
  switch (fx.kind) {
    case 'blaze': return near ? [stay(d * 0.55 + site.rnd * 0.5, 0.9, 2.6), 0, 0, 0] : null;
    case 'firecolumn': return d < R + 0.9 ? [stay(0.2 + d * 0.25, 0.4, 1.2) * (d < R ? 1 : 0.6), 0, 0, 0] : null;
    case 'meteor': return near && t > METEOR_FALL ? [clamp(1 - (t - METEOR_FALL) / (D - METEOR_FALL)) * (d < 0.5 ? 1 : 0.55), 0, 0, 0] : null;
    case 'supernova': return near && t > NOVA ? [clamp((t - NOVA) * 3) * clamp((D - t) / 3) * 0.75, 0, 0, 0] : null;
    case 'dragon': {
      const a = along(fx, site), off = Math.abs((site.x - fx.x) * -fx.way.y + (site.y - fx.y) * fx.way.x);
      const burnt = t - ((a - 3.6 + fx.way.reach) / (2 * fx.way.reach)) * FLIGHT;   // the breath lands ahead of it
      return off < 0.75 + fx.radius * 0.6 && burnt > 0 ? [smooth(clamp(burnt / 0.5)) * clamp((D - t) / 1.6) * (1 - off * 0.2), 0, 0, 0] : null;
    }
    case 'waterfall': { const e = stay(0.7 + d * 0.42, 1.1, 2.2) * (d < R + 2.2 ? 1 : 0); return e ? [0, e, 0, 0] : null; }
    case 'flood': return [0, stay(d * 0.16, 2.2, 3), 0, 0];
    case 'tsunami': { const f = tsunamiFront(fx, t) - along(fx, site); return f > -1.6 ? [0, clamp((f + 1.6) / 1.2) * clamp((5.2 - f) / 3.4), 0, 0] : null; }
    case 'freeze': return near ? [0, 0, stay(0.1 + d * 0.16, 0.5, 2.2), 0] : null;
    case 'toxic': return near ? [0, 0, 0, stay(d * 0.45, 1.4, 2.4)] : null;
    default: return null;
  }
}
function wave(pose: Pose, site: Site, d: number, t: number, speed: number, k: number, fx: ActiveEffect) {
  const front = t * speed - d;
  if (front <= 0 || front > 5) return;
  const amp = k * 1.1 * Math.exp(-d * 0.13);
  pose.z += Math.sin((front / 5) * Math.PI) * amp * Math.exp(-front * 0.35);
  pose.tilt += Math.sin((front / 5) * Math.PI * 2) * 0.35 * amp;
  pose.axis = Math.atan2(site.y - fx.y, site.x - fx.x) + Math.PI / 2;
}

export const usesReplay = (stage: BoardStage): boolean => stage.entrance.style !== 'none';
