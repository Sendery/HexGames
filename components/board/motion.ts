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
}

const DEFAULT_RADIUS: Partial<Record<BoardEffectKind, number>> = { pit: 1, pillar: 0, flip: 1, ghost: 1, dissolve: 1, burst: 0, lightning: 0, meteor: 1 };
export const effectDuration = (kind: BoardEffectKind): number => (BOARD_EFFECTS.find((e) => e.id === kind)?.durationMs ?? 0) / 1000;
export const effectRadius = (cmd: BoardEffectCommand): number => cmd.radius ?? DEFAULT_RADIUS[cmd.kind] ?? 1;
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
    case 'dissolve': if (inside) pose.dissolve = Math.max(pose.dissolve, hold(Math.max(0, t - d * 0.12), fx.duration - 0.2, 1.3)); break;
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
