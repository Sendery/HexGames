import { ProceduralTheme } from '../types';
import { createRng, synthesizeTerrain } from './proceduralCore';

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

  data.set(synthesizeTerrain(theme, seed, rw, rh));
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
