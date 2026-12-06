import { ProceduralTheme } from '../types';

function createRng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1000000) / 1000000;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = ix * 374761393 + iy * 668265263 + seed * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number, octaves = 5): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let maxAmp = 0;
  for (let i = 0; i < octaves; i++) {
    value += amplitude * smoothNoise(x * frequency, y * frequency, seed + i * 97);
    maxAmp += amplitude;
    amplitude *= 0.5;
    frequency *= 2.02;
  }
  return value / maxAmp;
}

function lerpColor(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * clamped),
    Math.round(a[1] + (b[1] - a[1]) * clamped),
    Math.round(a[2] + (b[2] - a[2]) * clamped),
  ];
}

function samplePalette(
  elevation: number,
  moisture: number,
  theme: ProceduralTheme
): [number, number, number] {
  if (theme === 'sector') {
    if (elevation < 0.38) return lerpColor([6, 10, 24], [14, 22, 52], elevation / 0.38);
    if (elevation < 0.62) return lerpColor([18, 28, 68], [55, 48, 122], (elevation - 0.38) / 0.24);
    if (elevation < 0.78) return lerpColor([67, 56, 202], [14, 116, 144], (elevation - 0.62) / 0.16);
    return lerpColor([56, 189, 248], [224, 242, 254], (elevation - 0.78) / 0.22);
  }

  if (theme === 'dunes') {
    if (elevation < 0.28) return lerpColor([28, 86, 102], [58, 145, 148], elevation / 0.28); // oasis
    if (elevation < 0.48) return lerpColor([217, 170, 106], [234, 195, 132], (elevation - 0.28) / 0.2);
    if (elevation < 0.68) return lerpColor([194, 134, 78], [166, 98, 52], (elevation - 0.48) / 0.2);
    if (elevation < 0.84) return lerpColor([135, 76, 48], [104, 58, 42], (elevation - 0.68) / 0.16);
    return lerpColor([150, 110, 88], [214, 192, 174], (elevation - 0.84) / 0.16);
  }

  if (theme === 'frost') {
    if (elevation < 0.42) return lerpColor([14, 38, 66], [26, 78, 118], elevation / 0.42);
    if (elevation < 0.48) return lerpColor([125, 196, 224], [186, 230, 253], (elevation - 0.42) / 0.06);
    if (elevation < 0.68) return lerpColor([176, 204, 222], [216, 234, 246], (elevation - 0.48) / 0.2);
    if (elevation < 0.82) return lerpColor([100, 122, 144], [148, 163, 184], (elevation - 0.68) / 0.14);
    return lerpColor([226, 238, 248], [248, 250, 252], (elevation - 0.82) / 0.18);
  }

  // Water thresholds for realm, archipelago, highlands
  const seaLevel = theme === 'archipelago' ? 0.56 : theme === 'highlands' ? 0.32 : 0.45;

  if (elevation < seaLevel - 0.08) {
    return lerpColor([14, 42, 74], [24, 78, 119], elevation / (seaLevel - 0.08));
  }
  if (elevation < seaLevel) {
    return lerpColor([28, 92, 132], [56, 148, 168], (elevation - (seaLevel - 0.08)) / 0.08);
  }
  if (elevation < seaLevel + 0.03) {
    return [214, 198, 148]; // sandy shore
  }

  const landT = (elevation - seaLevel) / (1 - seaLevel);
  if (landT < 0.42) {
    // Lowland plains vs lush forest based on moisture
    return moisture > 0.52
      ? lerpColor([42, 108, 68], [29, 84, 54], landT / 0.42)
      : lerpColor([96, 148, 78], [72, 124, 68], landT / 0.42);
  }
  if (landT < 0.68) {
    return lerpColor([88, 114, 72], [116, 112, 94], (landT - 0.42) / 0.26);
  }
  if (landT < 0.84) {
    return lerpColor([108, 104, 100], [142, 138, 134], (landT - 0.68) / 0.16);
  }
  return lerpColor([204, 212, 222], [244, 248, 252], (landT - 0.84) / 0.16);
}

export function generateProceduralMap(
  theme: ProceduralTheme,
  seed: number,
  width = 1200,
  height = 900
): string {
  // Render terrain at half-resolution for fast pixel synthesis, then upscale smoothly + crisp vector overlays
  const rw = Math.round(width / 2);
  const rh = Math.round(height / 2);

  const lowCanvas = document.createElement('canvas');
  lowCanvas.width = rw;
  lowCanvas.height = rh;
  const lowCtx = lowCanvas.getContext('2d')!;
  const imgData = lowCtx.createImageData(rw, rh);
  const data = imgData.data;

  const scale = theme === 'archipelago' ? 5.2 : theme === 'highlands' ? 4.4 : 3.8;

  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const nx = (x / rw) * scale;
      const ny = (y / rh) * scale * (rh / rw);

      let elev = fbm(nx, ny, seed, 5);
      const moist = fbm(nx + 13.7, ny + 7.3, seed + 503, 4);

      if (theme === 'realm' || theme === 'highlands') {
        // Gentle radial continent falloff so edges tend toward sea
        const dx = (x / rw - 0.5) * 2;
        const dy = (y / rh - 0.5) * 2;
        const dist = Math.sqrt(dx * dx + dy * dy);
        elev = elev * 0.92 + 0.12 - Math.pow(dist, 2.2) * 0.26;
      }

      // Subtle hillshade derivative
      const elevR = fbm(nx + 0.025, ny, seed, 4);
      const elevD = fbm(nx, ny + 0.025, seed, 4);
      const shade = (elev - elevR) * 2.2 + (elev - elevD) * 2.2;

      const [r, g, b] = samplePalette(Math.max(0, Math.min(1, elev)), moist, theme);
      const factor = Math.max(0.78, Math.min(1.22, 1 + shade * 0.85));

      const idx = (y * rw + x) * 4;
      data[idx] = Math.min(255, Math.max(0, Math.round(r * factor)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round(g * factor)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round(b * factor)));
      data[idx + 3] = 255;
    }
  }
  lowCtx.putImageData(imgData, 0, 0);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(lowCanvas, 0, 0, width, height);

  const rng = createRng(seed);

  // Add subtle orbital sector starfield & navigation rings
  if (theme === 'sector') {
    ctx.save();
    for (let i = 0; i < 260; i++) {
      const sx = rng() * width;
      const sy = rng() * height;
      const sr = rng() * 1.6 + 0.4;
      ctx.fillStyle = `rgba(241, 245, 249, ${0.3 + rng() * 0.7})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    for (let r = 140; r < width; r += 160) {
      ctx.beginPath();
      ctx.arc(width * 0.5, height * 0.5, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  } else {
    // Subtle cartographic lat/long lines & vignette
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let x = width / 6; x < width; x += width / 6) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = height / 5; y < height; y += height / 5) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Subtle compass rose in bottom-right corner
  ctx.save();
  const cx = width - 58;
  const cy = height - 58;
  const rOuter = 26;
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.45)';
  ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
  ctx.beginPath();
  ctx.moveTo(0, -rOuter + 4);
  ctx.lineTo(5, -4);
  ctx.lineTo(0, 0);
  ctx.lineTo(-5, -4);
  ctx.closePath();
  ctx.fill();

  ctx.font = '700 10px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -rOuter - 8);
  ctx.restore();

  return canvas.toDataURL('image/png');
}
