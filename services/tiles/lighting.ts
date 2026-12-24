import type { BoardLight } from '../../types';

type RGB = [number, number, number];
export interface LightPreset {
  /** Direction towards the sun on screen: x right, y down, z towards the viewer. */
  sun: RGB;
  sunColor: RGB;
  ambient: RGB;
  /** How strongly fires, windows, crystals and lava shine and light their surroundings. */
  glow: number;
  /** Colour of the sky mirrored on water. */
  sky: RGB;
}

/** Shared by the live board (WebGL) and the still picture made by the server. */
export const LIGHT_PRESETS: Record<BoardLight, LightPreset> = {
  day: { sun: [-0.52, -0.55, 0.65], sunColor: [1.12, 1.0, 0.74], ambient: [0.54, 0.58, 0.66], glow: 0.7, sky: [0.75, 0.88, 1] },
  dawn: { sun: [0.72, -0.5, 0.48], sunColor: [1.35, 0.82, 0.66], ambient: [0.45, 0.42, 0.58], glow: 0.9, sky: [1, 0.78, 0.78] },
  dusk: { sun: [-0.8, 0.22, 0.42], sunColor: [1.7, 0.84, 0.36], ambient: [0.38, 0.33, 0.48], glow: 1.2, sky: [1, 0.66, 0.42] },
  night: { sun: [0.45, -0.6, 0.66], sunColor: [0.2, 0.28, 0.46], ambient: [0.13, 0.17, 0.3], glow: 1.9, sky: [0.4, 0.55, 0.95] },
  cavern: { sun: [-0.4, -0.5, 0.77], sunColor: [0.3, 0.27, 0.26], ambient: [0.27, 0.28, 0.35], glow: 1.8, sky: [0.45, 0.6, 0.8] },
  infernal: { sun: [0.6, 0.55, 0.55], sunColor: [0.95, 0.42, 0.22], ambient: [0.4, 0.27, 0.27], glow: 1.5, sky: [1, 0.45, 0.25] },
};

export const FLUID_INDEX = { none: 0, water: 1, lava: 2, swamp: 3, mist: 4, ice: 5 } as const;
