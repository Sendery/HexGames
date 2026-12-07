import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { Resvg } from '@resvg/resvg-js';
import { AnnotationCategory, MapData, ProceduralTheme } from '../types';
import {
  ANNOTATION_CATEGORY_STYLES,
  DEFAULT_GRID_COLOR,
  DEFAULT_GRID_OPACITY,
  EVENT_STATUS_META,
} from '../constants';
import { buildProceduralOverlaySvg, synthesizeTerrain } from '../services/proceduralCore';
import { getLinearDialogueEvents, isAnnotationActiveOnTurn } from '../services/hexCore';

/**
 * Server-side image rendering used by MCP tools so agents get the same results a
 * person gets from the browser: procedural map generation (Setup screen) and
 * PNG map export (Export screen).
 */

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------------------
// Minimal PNG encoder (RGBA, no filtering) using node's zlib
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([len, typeAndData, crc]);
}

export function encodePngRgba(width: number, height: number, rgba: Uint8ClampedArray): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, rowStart + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderSvgToPng(svg: string, width: number): Buffer {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: { loadSystemFonts: true, defaultFontFamily: 'Arial' },
  });
  return Buffer.from(resvg.render().asPng());
}

// ---------------------------------------------------------------------------
// Procedural maps
// ---------------------------------------------------------------------------

export function renderProceduralMapDataUrl(
  theme: ProceduralTheme,
  seed: number,
  width: number,
  height: number
): string {
  const rw = Math.round(width / 2);
  const rh = Math.round(height / 2);
  const terrain = encodePngRgba(rw, rh, synthesizeTerrain(theme, seed, rw, rh));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<image x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none" xlink:href="data:image/png;base64,${terrain.toString('base64')}"/>` +
    buildProceduralOverlaySvg(theme, seed, width, height) +
    `</svg>`;
  return `data:image/png;base64,${renderSvgToPng(svg, width).toString('base64')}`;
}

// ---------------------------------------------------------------------------
// Map PNG export
// ---------------------------------------------------------------------------

export interface PngExportOptions {
  includeGrid?: boolean;
  includeCoordinates?: boolean;
  includeRegions?: boolean;
  includeRegionFills?: boolean;
  includeEvents?: boolean;
  includeEventLinks?: boolean;
  includeStoryPath?: boolean;
  /** Only show events active on this turn; null/undefined = all turns. */
  turn?: number | null;
  /** Output width in px (defaults to the map's native width). */
  width?: number;
}

const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Turn any map image reference into something resvg can embed. */
function resolveImageHref(image: string): string {
  if (image.startsWith('data:image/svg+xml;utf8,') || image.startsWith('data:image/svg+xml,')) {
    const svg = decodeURIComponent(image.slice(image.indexOf(',') + 1));
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  }
  if (image.startsWith('data:')) return image;
  if (image.startsWith('/')) {
    const file = path.join(rootDir, 'public', path.normalize(image).replace(/^([/\\])+/, ''));
    if (file.startsWith(path.join(rootDir, 'public')) && fs.existsSync(file)) {
      const ext = path.extname(file).slice(1).toLowerCase();
      const mime = ext === 'jpg' ? 'jpeg' : ext;
      return `data:image/${mime};base64,${fs.readFileSync(file).toString('base64')}`;
    }
  }
  return image;
}

export function renderMapPng(mapData: MapData, opts: PngExportOptions = {}): Buffer {
  const {
    includeGrid = mapData.config.showGrid ?? true,
    includeCoordinates = mapData.config.showCoordinates ?? false,
    includeRegions = true,
    includeRegionFills = mapData.config.showRegionFills ?? true,
    includeEvents = true,
    includeEventLinks = true,
    includeStoryPath = true,
    turn = null,
  } = opts;
  const { imageWidth: W, imageHeight: H, hexSize } = mapData.config;
  const gridColor = mapData.config.gridColor ?? DEFAULT_GRID_COLOR;
  const gridOpacity = mapData.config.gridOpacity ?? DEFAULT_GRID_OPACITY;
  const hexById = new Map(mapData.hexes.map((h) => [h.id, h]));
  const poly = (id: string) =>
    hexById.get(id)?.vertices.map((v) => `${v.x.toFixed(1)},${v.y.toFixed(1)}`).join(' ') ?? '';

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<image x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none" xlink:href="${esc(resolveImageHref(mapData.image))}"/>`,
  ];

  if (includeRegions) {
    for (const region of mapData.regions) {
      const fillOpacity = includeRegionFills ? 0.22 : 0;
      for (const id of region.hexIds) {
        parts.push(
          `<polygon points="${poly(id)}" fill="${esc(region.color)}" fill-opacity="${fillOpacity}" stroke="${esc(region.color)}" stroke-width="2.5"/>`
        );
      }
      const hexes = region.hexIds.map((id) => hexById.get(id)).filter(Boolean);
      if (hexes.length > 0) {
        const cx = hexes.reduce((s, h) => s + h!.center.x, 0) / hexes.length;
        const cy = hexes.reduce((s, h) => s + h!.center.y, 0) / hexes.length;
        parts.push(
          `<text x="${cx}" y="${cy}" text-anchor="middle" font-family="Arial" font-weight="700" font-size="${Math.max(12, hexSize * 0.45)}" fill="${esc(region.color)}" stroke="#0b1120" stroke-width="3" paint-order="stroke">${esc(region.name)}</text>`
        );
      }
    }
  }

  if (includeGrid) {
    const grid = mapData.hexes.map((h) => `<polygon points="${poly(h.id)}"/>`).join('');
    parts.push(
      `<g fill="none" stroke="${esc(gridColor)}" stroke-opacity="${gridOpacity}" stroke-width="1">${grid}</g>`
    );
  }

  if (includeCoordinates) {
    const fontSize = Math.max(8, hexSize * 0.28);
    parts.push(
      `<g font-family="Arial" font-size="${fontSize}" fill="#ffffff" fill-opacity="0.7" text-anchor="middle">` +
        mapData.hexes
          .map((h) => `<text x="${h.center.x}" y="${h.center.y + hexSize * 0.62}">${h.q},${h.r}</text>`)
          .join('') +
        `</g>`
    );
  }

  const visibleEvents = includeEvents
    ? mapData.annotations.filter(
        (a) => (a.status ?? 'scheduled') !== 'cancelled' && isAnnotationActiveOnTurn(a, turn)
      )
    : [];
  const visibleIds = new Set(visibleEvents.map((e) => e.id));

  if (includeEvents && includeEventLinks) {
    for (const ev of visibleEvents) {
      const from = hexById.get(ev.hexId);
      for (const targetId of ev.linkedEventIds ?? []) {
        if (!visibleIds.has(targetId)) continue;
        const target = mapData.annotations.find((a) => a.id === targetId);
        const to = target ? hexById.get(target.hexId) : undefined;
        if (!from || !to) continue;
        parts.push(
          `<line x1="${from.center.x}" y1="${from.center.y}" x2="${to.center.x}" y2="${to.center.y}" stroke="#fbbf24" stroke-opacity="0.8" stroke-width="2" stroke-dasharray="6 4"/>`
        );
      }
    }
  }

  if (includeEvents && includeStoryPath) {
    const beats = getLinearDialogueEvents(mapData).filter((e) => visibleIds.has(e.id));
    const pts = beats
      .map((e) => hexById.get(e.hexId))
      .filter(Boolean)
      .map((h) => `${h!.center.x},${h!.center.y}`);
    if (pts.length > 1) {
      parts.push(
        `<polyline points="${pts.join(' ')}" fill="none" stroke="#a78bfa" stroke-width="3" stroke-dasharray="10 6" stroke-opacity="0.9"/>`
      );
    }
  }

  // Event markers: one badge per hex, colored by the first event's category
  const byHex = new Map<string, typeof visibleEvents>();
  for (const ev of visibleEvents) byHex.set(ev.hexId, [...(byHex.get(ev.hexId) ?? []), ev]);
  const r = Math.max(7, hexSize * 0.32);
  for (const [hexId, events] of byHex) {
    const hex = hexById.get(hexId);
    if (!hex) continue;
    const first = events[0];
    const style = ANNOTATION_CATEGORY_STYLES[first.category as AnnotationCategory];
    const statusColor = EVENT_STATUS_META[first.status ?? 'scheduled'].dotColor;
    parts.push(
      `<circle cx="${hex.center.x}" cy="${hex.center.y}" r="${r}" fill="${style.hexColor}" stroke="#ffffff" stroke-width="2"/>`,
      `<circle cx="${hex.center.x + r * 0.75}" cy="${hex.center.y - r * 0.75}" r="${r * 0.32}" fill="${statusColor}" stroke="#0b1120" stroke-width="1"/>`,
      `<text x="${hex.center.x}" y="${hex.center.y + r * 0.36}" text-anchor="middle" font-family="Arial" font-weight="700" font-size="${r}" fill="#ffffff">${
        events.length > 1 ? events.length : esc(style.shortLabel.charAt(0))
      }</text>`
    );
  }

  parts.push('</svg>');
  return renderSvgToPng(parts.join(''), opts.width ?? W);
}
