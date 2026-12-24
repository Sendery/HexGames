import {
  Hex,
  Point,
  MapData,
  Annotation,
  AnnotationCategory,
  Region,
  HexOrientation,
  RenderOptions,
  TurnActivation,
} from '../types';
import {
  ANNOTATION_CATEGORY_STYLES,
  DEFAULT_GRID_COLOR,
  DEFAULT_GRID_OPACITY,
  DEFAULT_HEX_ORIENTATION,
  EVENT_PRIORITY_META,
} from '../constants';
import {
  doesAnnotationTriggerOnTurn,
  generateCsvSchedule,
  generateDialoguesMarkdown,
  generateHexGrid,
  generateMarkdownLegend,
  getHexDistance,
  getHexVertices,
  hasEventDialogue,
  isAnnotationActiveOnTurn,
  NEIGHBOR_DIRECTIONS_ODD_Q,
  NEIGHBOR_DIRECTIONS_ODD_R,
} from './hexCore';

export * from './hexCore';
import { formatTurnActivation as formatTurnActivationCore } from './hexCore';
import { t } from '../i18n';

/** Browser version: translated with the active interface language. */
export const formatTurnActivation = (ta: TurnActivation, turnLabel = 'Turn'): string =>
  formatTurnActivationCore(ta, turnLabel, t);

const hexToRgba = (hexColor: string, alpha: number): string => {
  const clean = hexColor.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(255, 255, 255, ${alpha})`;
};

export const drawHexGridPreview = (
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  canvasWidth: number,
  canvasHeight: number,
  hexSize: number,
  orientation: HexOrientation = 'pointy',
  gridColor: string = '#ffffff',
  gridOpacity: number = 0.55
) => {
  if (!image.complete || image.naturalWidth === 0) return;

  const scale = Math.min(canvasWidth / image.naturalWidth, canvasHeight / image.naturalHeight);
  const scaledWidth = image.naturalWidth * scale;
  const scaledHeight = image.naturalHeight * scale;
  const offsetX = (canvasWidth - scaledWidth) / 2;
  const offsetY = (canvasHeight - scaledHeight) / 2;

  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  ctx.drawImage(image, offsetX, offsetY, scaledWidth, scaledHeight);

  const grid = generateHexGrid(image.naturalWidth, image.naturalHeight, hexSize, orientation);

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  ctx.strokeStyle = hexToRgba(gridColor, gridOpacity);
  ctx.lineWidth = Math.max(1 / scale, 1.25 / scale);

  ctx.beginPath();
  for (const hex of grid) {
    hex.vertices.forEach((vertex, index) => {
      if (index === 0) ctx.moveTo(vertex.x, vertex.y);
      else ctx.lineTo(vertex.x, vertex.y);
    });
    ctx.closePath();
  }
  ctx.stroke();
  ctx.restore();
};

const drawHexPath = (ctx: CanvasRenderingContext2D, vertices: Point[]) => {
  ctx.beginPath();
  vertices.forEach((vertex, index) => {
    if (index === 0) ctx.moveTo(vertex.x, vertex.y);
    else ctx.lineTo(vertex.x, vertex.y);
  });
  ctx.closePath();
};

const drawAnnotationsOnHex = (
  ctx: CanvasRenderingContext2D,
  hex: Hex,
  annotations: Annotation[],
  hexSize: number,
  currentTurn: number | null,
  focusedEventId?: string | null
) => {
  if (annotations.length === 0) return;

  const drawBadge = (x: number, y: number, radius: number, ann: Annotation) => {
    const style = ANNOTATION_CATEGORY_STYLES[ann.category];
    if (!style) return;

    const isDimmed = ann.status === 'resolved' || ann.status === 'cancelled';
    const isTriggering = doesAnnotationTriggerOnTurn(ann, currentTurn);
    const isFocused = focusedEventId === ann.id;
    const isHighPriority = ann.priority === 'critical' || ann.priority === 'high';

    ctx.save();
    if (isDimmed) ctx.globalAlpha = 0.45;

    if ((isTriggering || isFocused) && !isDimmed) {
      ctx.beginPath();
      ctx.arc(x, y, radius + Math.max(3, radius * 0.25), 0, Math.PI * 2);
      ctx.strokeStyle = isFocused
        ? '#facc15'
        : ann.priority === 'critical'
        ? '#f43f5e'
        : '#38bdf8';
      ctx.lineWidth = Math.max(2, radius * 0.16);
      ctx.stroke();
    }

    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = Math.max(4, radius * 0.45);
    ctx.shadowOffsetY = 2;

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = style.hexColor;
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = Math.max(1.5, radius * 0.14);
    ctx.strokeStyle = isHighPriority
      ? EVENT_PRIORITY_META[ann.priority!].borderColor
      : 'rgba(15, 23, 42, 0.92)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.round(
      radius * 1.15
    )}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(style.icon, x, y + radius * 0.05);

    if (hasEventDialogue(ann)) {
      const tagR = Math.max(5, radius * 0.38);
      const tx = x + radius * 0.72;
      const ty = y - radius * 0.72;
      ctx.beginPath();
      ctx.arc(tx, ty, tagR, 0, Math.PI * 2);
      ctx.fillStyle = '#8b5cf6';
      ctx.fill();
      ctx.lineWidth = Math.max(1, tagR * 0.25);
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();

      const label = ann.dialogue?.linearOrder ? String(ann.dialogue.linearOrder) : '•';
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.max(6, Math.round(tagR * 1.15))}px "JetBrains Mono", monospace`;
      ctx.fillText(label, tx, ty + 0.5);
    }
    ctx.restore();
  };

  if (annotations.length === 1) {
    const badgeRadius = Math.max(8, Math.min(hexSize * 0.36, 28));
    drawBadge(hex.center.x, hex.center.y, badgeRadius, annotations[0]);
  } else {
    const visibleItems = annotations.slice(0, 5);
    const overflowCount = annotations.length - visibleItems.length;
    const totalSlots = visibleItems.length + (overflowCount > 0 ? 1 : 0);
    const badgeRadius = Math.max(6, Math.min(hexSize * 0.24, 18));
    const placementRadius = hexSize * 0.46;

    visibleItems.forEach((annotation, idx) => {
      const angle = ((Math.PI * 2) / totalSlots) * idx - Math.PI / 2;
      const iconX = hex.center.x + placementRadius * Math.cos(angle);
      const iconY = hex.center.y + placementRadius * Math.sin(angle);
      drawBadge(iconX, iconY, badgeRadius, annotation);
    });

    if (overflowCount > 0) {
      const angle = ((Math.PI * 2) / totalSlots) * visibleItems.length - Math.PI / 2;
      const ox = hex.center.x + placementRadius * Math.cos(angle);
      const oy = hex.center.y + placementRadius * Math.sin(angle);
      ctx.save();
      ctx.beginPath();
      ctx.arc(ox, oy, badgeRadius, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#38bdf8';
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = `700 ${Math.max(8, Math.round(badgeRadius * 0.95))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${overflowCount}`, ox, oy);
      ctx.restore();
    }
  }
};

const drawEventDependencyLinks = (
  ctx: CanvasRenderingContext2D,
  annotations: Annotation[],
  hexMap: Map<string, Hex>,
  hexSize: number,
  focusedEventId?: string | null
) => {
  const annById = new Map(annotations.map((a) => [a.id, a]));

  for (const source of annotations) {
    if (!source.linkedEventIds || source.linkedEventIds.length === 0) continue;
    const sourceHex = hexMap.get(source.hexId);
    if (!sourceHex) continue;

    for (const targetId of source.linkedEventIds) {
      const target = annById.get(targetId);
      if (!target) continue;
      const targetHex = hexMap.get(target.hexId);
      if (!targetHex || targetHex.id === sourceHex.id) continue;

      const isHighlighted = focusedEventId === source.id || focusedEventId === target.id;
      const dx = targetHex.center.x - sourceHex.center.x;
      const dy = targetHex.center.y - sourceHex.center.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) continue;

      const mx =
        (sourceHex.center.x + targetHex.center.x) / 2 -
        (dy / dist) * Math.min(40, dist * 0.16);
      const my =
        (sourceHex.center.y + targetHex.center.y) / 2 +
        (dx / dist) * Math.min(40, dist * 0.16);

      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([6, 5]);
      ctx.moveTo(sourceHex.center.x, sourceHex.center.y);
      ctx.quadraticCurveTo(mx, my, targetHex.center.x, targetHex.center.y);
      ctx.strokeStyle = isHighlighted
        ? 'rgba(250, 204, 21, 0.92)'
        : 'rgba(56, 189, 248, 0.62)';
      ctx.lineWidth = isHighlighted
        ? Math.max(2.5, hexSize * 0.065)
        : Math.max(1.5, hexSize * 0.04);
      ctx.stroke();
      ctx.setLineDash([]);

      const angle = Math.atan2(targetHex.center.y - my, targetHex.center.x - mx);
      const headLen = Math.max(8, hexSize * 0.24);
      const tipX = targetHex.center.x - Math.cos(angle) * (hexSize * 0.36);
      const tipY = targetHex.center.y - Math.sin(angle) * (hexSize * 0.36);

      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(
        tipX - headLen * Math.cos(angle - Math.PI / 6),
        tipY - headLen * Math.sin(angle - Math.PI / 6)
      );
      ctx.lineTo(
        tipX - headLen * Math.cos(angle + Math.PI / 6),
        tipY - headLen * Math.sin(angle + Math.PI / 6)
      );
      ctx.closePath();
      ctx.fillStyle = isHighlighted ? '#facc15' : '#38bdf8';
      ctx.fill();
      ctx.restore();
    }
  }
};

const drawLinearDialoguePath = (
  ctx: CanvasRenderingContext2D,
  annotations: Annotation[],
  hexMap: Map<string, Hex>,
  hexSize: number
) => {
  const ordered = annotations
    .filter(hasEventDialogue)
    .sort((a, b) => {
      const la = a.dialogue?.linearOrder ?? Number.MAX_SAFE_INTEGER;
      const lb = b.dialogue?.linearOrder ?? Number.MAX_SAFE_INTEGER;
      if (la !== lb) return la - lb;
      return (a.turnActivation.startTurn ?? 0) - (b.turnActivation.startTurn ?? 0);
    });

  if (ordered.length < 2) return;

  for (let i = 0; i < ordered.length - 1; i++) {
    const aHex = hexMap.get(ordered[i].hexId);
    const bHex = hexMap.get(ordered[i + 1].hexId);
    if (!aHex || !bHex || aHex.id === bHex.id) continue;

    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([4, 6]);
    ctx.moveTo(aHex.center.x, aHex.center.y);
    ctx.lineTo(bHex.center.x, bHex.center.y);
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.72)';
    ctx.lineWidth = Math.max(1.8, hexSize * 0.045);
    ctx.stroke();
    ctx.setLineDash([]);

    const angle = Math.atan2(bHex.center.y - aHex.center.y, bHex.center.x - aHex.center.x);
    const midX = (aHex.center.x + bHex.center.x) / 2;
    const midY = (aHex.center.y + bHex.center.y) / 2;
    const head = Math.max(7, hexSize * 0.18);
    ctx.beginPath();
    ctx.moveTo(midX + Math.cos(angle) * head * 0.5, midY + Math.sin(angle) * head * 0.5);
    ctx.lineTo(
      midX - head * Math.cos(angle - Math.PI / 6),
      midY - head * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      midX - head * Math.cos(angle + Math.PI / 6),
      midY - head * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fillStyle = 'rgba(196, 181, 253, 0.9)';
    ctx.fill();
    ctx.restore();
  }
};

const drawRegionOverlay = (
  ctx: CanvasRenderingContext2D,
  region: Region,
  hexMap: Map<string, Hex>,
  orientation: HexOrientation,
  hexSize: number,
  showFill: boolean
) => {
  const regionHexIds = new Set(region.hexIds);
  if (regionHexIds.size === 0) return;

  if (showFill) {
    ctx.save();
    ctx.fillStyle = hexToRgba(region.color, 0.2);
    ctx.beginPath();
    for (const hexId of region.hexIds) {
      const hex = hexMap.get(hexId);
      if (!hex) continue;
      hex.vertices.forEach((v, idx) => {
        if (idx === 0) ctx.moveTo(v.x, v.y);
        else ctx.lineTo(v.x, v.y);
      });
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.strokeStyle = region.color;
  ctx.lineWidth = Math.max(2.5, hexSize * 0.09);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();

  for (const hexId of region.hexIds) {
    const hex = hexMap.get(hexId);
    if (!hex) continue;

    const parity = orientation === 'pointy' ? Math.abs(hex.r % 2) : Math.abs(hex.q % 2);
    const neighborDirections =
      orientation === 'pointy'
        ? NEIGHBOR_DIRECTIONS_ODD_R[parity]
        : NEIGHBOR_DIRECTIONS_ODD_Q[parity];

    for (let i = 0; i < 6; i++) {
      const [dq, dr] = neighborDirections[i];
      const neighborId = `${hex.q + dq},${hex.r + dr}`;
      if (!regionHexIds.has(neighborId)) {
        const v1 = hex.vertices[i];
        const v2 = hex.vertices[(i + 1) % 6];
        ctx.moveTo(v1.x, v1.y);
        ctx.lineTo(v2.x, v2.y);
      }
    }
  }
  ctx.stroke();
  ctx.restore();
};

export const drawMap = (
  ctx: CanvasRenderingContext2D,
  mapData: MapData,
  image: HTMLImageElement,
  hoveredHex: Hex | null,
  hoverZoomLevel: number,
  options: RenderOptions
) => {
  const { hexes, annotations, config, regions } = mapData;
  const orientation = config.orientation ?? DEFAULT_HEX_ORIENTATION;

  if (!options.pictureBelow) ctx.drawImage(image, 0, 0, config.imageWidth, config.imageHeight);

  const hexMap = new Map(hexes.map((h) => [h.id, h]));
  const selectedHexesSet = new Set(options.selectedRegionHexIds ?? []);

  const activeAnnotations: Annotation[] = [];
  const annotationsByHex = new Map<string, Annotation[]>();
  for (const ann of annotations) {
    if (!options.visibleCategories[ann.category]) continue;
    const status = ann.status ?? 'scheduled';
    if (options.visibleStatuses && !options.visibleStatuses[status]) continue;
    if (!isAnnotationActiveOnTurn(ann, options.currentTurn)) continue;

    activeAnnotations.push(ann);
    const list = annotationsByHex.get(ann.hexId);
    if (list) list.push(ann);
    else annotationsByHex.set(ann.hexId, [ann]);
  }

  if (options.showRegions) {
    for (const region of regions) {
      drawRegionOverlay(
        ctx,
        region,
        hexMap,
        orientation,
        config.hexSize,
        options.showRegionFills
      );
    }
  }

  if (options.showGrid) {
    ctx.save();
    ctx.strokeStyle = hexToRgba(options.gridColor, options.gridOpacity);
    ctx.lineWidth = Math.max(1, config.hexSize * 0.025);
    ctx.beginPath();
    for (const hex of hexes) {
      if (hex.id === hoveredHex?.id && hoverZoomLevel > 1.02) continue;
      hex.vertices.forEach((v, idx) => {
        if (idx === 0) ctx.moveTo(v.x, v.y);
        else ctx.lineTo(v.x, v.y);
      });
      ctx.closePath();
    }
    ctx.stroke();
    ctx.restore();
  }

  if (selectedHexesSet.size > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.95)';
    ctx.lineWidth = Math.max(2, config.hexSize * 0.07);
    ctx.beginPath();
    for (const hexId of selectedHexesSet) {
      const hex = hexMap.get(hexId);
      if (!hex) continue;
      hex.vertices.forEach((v, idx) => {
        if (idx === 0) ctx.moveTo(v.x, v.y);
        else ctx.lineTo(v.x, v.y);
      });
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if (options.focusedHexId) {
    const focused = hexMap.get(options.focusedHexId);
    if (focused) {
      ctx.save();
      drawHexPath(ctx, focused.vertices);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.18)';
      ctx.fill();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(3, config.hexSize * 0.1);
      ctx.stroke();
      ctx.restore();
    }
  }

  if (options.showCoordinates && config.hexSize >= 18) {
    ctx.save();
    const coordFontSize = Math.max(8, Math.min(13, Math.round(config.hexSize * 0.26)));
    ctx.font = `600 ${coordFontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(241, 245, 249, 0.78)';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineWidth = 2.5;
    const yOffset = config.hexSize * 0.72;
    for (const hex of hexes) {
      if (hex.id === hoveredHex?.id && hoverZoomLevel > 1.02) continue;
      const label = `${hex.q},${hex.r}`;
      ctx.strokeText(label, hex.center.x, hex.center.y + yOffset);
      ctx.fillText(label, hex.center.x, hex.center.y + yOffset);
    }
    ctx.restore();
  }

  if (options.showDialoguePaths !== false) {
    drawLinearDialoguePath(ctx, activeAnnotations, hexMap, config.hexSize);
  }

  if (options.showEventLinks !== false) {
    drawEventDependencyLinks(
      ctx,
      activeAnnotations,
      hexMap,
      config.hexSize,
      options.focusedEventId
    );
  }

  for (const hex of hexes) {
    if (hex.id === hoveredHex?.id && hoverZoomLevel > 1.02) continue;
    const hexAnnotations = annotationsByHex.get(hex.id);
    if (hexAnnotations && hexAnnotations.length > 0) {
      drawAnnotationsOnHex(
        ctx,
        hex,
        hexAnnotations,
        config.hexSize,
        options.currentTurn,
        options.focusedEventId
      );
    }
  }

  if (options.showRegions) {
    const fontSize = Math.max(14, Math.min(34, Math.round(config.hexSize * 0.52)));
    ctx.save();
    ctx.font = `700 ${fontSize}px "Outfit", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const region of regions) {
      const regionHexes = region.hexIds
        .map((id) => hexMap.get(id))
        .filter(Boolean) as Hex[];
      if (regionHexes.length === 0) continue;

      const centerX = regionHexes.reduce((sum, h) => sum + h.center.x, 0) / regionHexes.length;
      const centerY = regionHexes.reduce((sum, h) => sum + h.center.y, 0) / regionHexes.length;

      ctx.strokeStyle = 'rgba(11, 17, 32, 0.92)';
      ctx.lineWidth = Math.max(4, fontSize * 0.22);
      ctx.lineJoin = 'round';
      ctx.strokeText(region.name, centerX, centerY);
      ctx.fillStyle = region.color;
      ctx.fillText(region.name, centerX, centerY);
    }
    ctx.restore();
  }

  if (options.measureHexIds) {
    const [startId, endId] = options.measureHexIds;
    const startHex = startId ? hexMap.get(startId) : null;
    const endHex = endId ? hexMap.get(endId) : hoveredHex;

    if (startHex) {
      ctx.save();
      drawHexPath(ctx, startHex.vertices);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(3, config.hexSize * 0.09);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
      ctx.fill();
      ctx.stroke();

      if (endHex && endHex.id !== startHex.id) {
        drawHexPath(ctx, endHex.vertices);
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = Math.max(3, config.hexSize * 0.09);
        ctx.fillStyle = 'rgba(52, 211, 153, 0.2)';
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.setLineDash([8, 6]);
        ctx.moveTo(startHex.center.x, startHex.center.y);
        ctx.lineTo(endHex.center.x, endHex.center.y);
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = Math.max(2.5, config.hexSize * 0.06);
        ctx.stroke();
        ctx.setLineDash([]);

        const dist = getHexDistance(startHex, endHex, orientation);
        const midX = (startHex.center.x + endHex.center.x) / 2;
        const midY = (startHex.center.y + endHex.center.y) / 2;
        const label = dist === 1 ? t('1 hex') : t('{n} hexes', { n: dist });
        const pillFontSize = Math.max(12, Math.min(20, Math.round(config.hexSize * 0.36)));
        ctx.font = `600 ${pillFontSize}px "JetBrains Mono", monospace`;
        const metrics = ctx.measureText(label);
        const pw = metrics.width + 18;
        const ph = pillFontSize + 12;

        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(midX - pw / 2, midY - ph / 2, pw, ph, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, midX, midY);
      }
      ctx.restore();
    }
  }

  if (hoveredHex) {
    if (hoverZoomLevel > 1.02) {
      ctx.save();
      const scale = hoverZoomLevel;
      const elevation = Math.min(24, config.hexSize * 0.45);
      const scaledSize = config.hexSize * scale;
      const elevatedCenter = { x: hoveredHex.center.x, y: hoveredHex.center.y - elevation };
      const scaledVertices = getHexVertices(elevatedCenter, scaledSize, orientation);

      ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
      ctx.shadowBlur = 32;
      ctx.shadowOffsetX = 10;
      ctx.shadowOffsetY = elevation + 10;

      drawHexPath(ctx, scaledVertices);
      ctx.fillStyle = selectedHexesSet.has(hoveredHex.id)
        ? 'rgba(56, 189, 248, 0.25)'
        : '#0b1120';
      ctx.fill();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(3, config.hexSize * 0.08);
      ctx.stroke();

      ctx.clip();
      ctx.save();
      ctx.shadowColor = 'transparent';
      ctx.translate(elevatedCenter.x, elevatedCenter.y);
      ctx.scale(scale, scale);
      ctx.translate(-hoveredHex.center.x, -hoveredHex.center.y);
      ctx.drawImage(image, 0, 0, config.imageWidth, config.imageHeight);
      ctx.restore();
      ctx.restore();

      const hexAnnotations = annotationsByHex.get(hoveredHex.id);
      if (hexAnnotations && hexAnnotations.length > 0) {
        const scaledHex = { ...hoveredHex, center: elevatedCenter, vertices: scaledVertices };
        drawAnnotationsOnHex(
          ctx,
          scaledHex,
          hexAnnotations,
          scaledSize,
          options.currentTurn,
          options.focusedEventId
        );
      }
    } else {
      ctx.save();
      drawHexPath(ctx, hoveredHex.vertices);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(2.5, config.hexSize * 0.07);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
};

export const findHexAt = (point: Point, hexes: Hex[], size: number): Hex | null => {
  let closestHex: Hex | null = null;
  let minDistanceSq = Infinity;
  const maxDistSq = size * size * 1.05;

  for (const hex of hexes) {
    const dx = point.x - hex.center.x;
    const dy = point.y - hex.center.y;
    const distSq = dx * dx + dy * dy;
    if (distSq <= maxDistSq && distSq < minDistanceSq) {
      minDistanceSq = distSq;
      closestHex = hex;
    }
  }

  if (!closestHex) return null;

  let isInside = false;
  const vertices = closestHex.vertices;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i].x;
    const yi = vertices[i].y;
    const xj = vertices[j].x;
    const yj = vertices[j].y;
    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi;
    if (intersect) isInside = !isInside;
  }

  return isInside ? closestHex : null;
};

export const imageElementToDataUrl = (image: HTMLImageElement): string => {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return image.src;
  ctx.drawImage(image, 0, 0);
  return canvas.toDataURL('image/png');
};

export const sanitizeFilename = (name: string, fallback = 'hex-map'): string => {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
};

export const downloadJson = (mapData: MapData, filename: string) => {
  const jsonString = JSON.stringify(mapData, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export const renderMapToCanvas = (
  canvas: HTMLCanvasElement,
  mapData: MapData,
  image: HTMLImageElement,
  options: RenderOptions
) => {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  drawMap(ctx, mapData, image, null, 1.0, options);
};

export const downloadPng = (
  mapData: MapData,
  filename: string,
  options?: Partial<RenderOptions>
) => {
  const offscreenCanvas = document.createElement('canvas');
  offscreenCanvas.width = mapData.config.imageWidth;
  offscreenCanvas.height = mapData.config.imageHeight;
  const ctx = offscreenCanvas.getContext('2d');
  if (!ctx) return;

  const allVisible = Object.fromEntries(
    Object.values(AnnotationCategory).map((cat) => [cat, true])
  ) as Record<AnnotationCategory, boolean>;

  const resolvedOptions: RenderOptions = {
    visibleCategories: options?.visibleCategories ?? allVisible,
    currentTurn: options?.currentTurn ?? null,
    showGrid: options?.showGrid ?? mapData.config.showGrid ?? true,
    showCoordinates: options?.showCoordinates ?? mapData.config.showCoordinates ?? false,
    showRegions: options?.showRegions ?? true,
    showRegionFills: options?.showRegionFills ?? mapData.config.showRegionFills ?? true,
    showEventLinks: options?.showEventLinks ?? true,
    gridColor: options?.gridColor ?? mapData.config.gridColor ?? DEFAULT_GRID_COLOR,
    gridOpacity: options?.gridOpacity ?? mapData.config.gridOpacity ?? DEFAULT_GRID_OPACITY,
  };

  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.onload = () => {
    drawMap(ctx, mapData, image, null, 1.0, resolvedOptions);
    offscreenCanvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 'image/png');
  };
  image.src = mapData.image;
};

export const downloadMarkdownLegend = (mapData: MapData, filename: string) => {
  const md = generateMarkdownLegend(mapData);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export const downloadCsvSchedule = (mapData: MapData, filename: string) => {
  const csv = generateCsvSchedule(mapData);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export const downloadDialoguesMarkdown = (mapData: MapData, filename: string) => {
  const md = generateDialoguesMarkdown(mapData);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};