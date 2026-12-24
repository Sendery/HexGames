import { readEncounters } from './encounters';
import { normalizeBoard, normalizeStage } from './tiles/stage';
import {
  Annotation,
  AnnotationCategory,
  DialogueSequence,
  Hex,
  HexOrientation,
  MapData,
  Point,
  TurnActivation,
  TurnActivationType,
} from '../types';
import {
  DEFAULT_GRID_COLOR,
  DEFAULT_GRID_OPACITY,
  DEFAULT_HEX_ORIENTATION,
  DEFAULT_TIMELINE_CONFIG,
} from '../constants';

export const getHexVertices = (
  center: Point,
  size: number,
  orientation: HexOrientation = 'pointy'
): Point[] => {
  const vertices: Point[] = [];
  const offsetDeg = orientation === 'pointy' ? 30 : 0;
  for (let i = 0; i < 6; i++) {
    const angleDeg = 60 * i + offsetDeg;
    const angleRad = (Math.PI / 180) * angleDeg;
    vertices.push({
      x: center.x + size * Math.cos(angleRad),
      y: center.y + size * Math.sin(angleRad),
    });
  }
  return vertices;
};

export const generateHexGrid = (
  canvasWidth: number,
  canvasHeight: number,
  size: number,
  orientation: HexOrientation = 'pointy'
): Hex[] => {
  const hexes: Hex[] = [];

  if (orientation === 'pointy') {
    const hexWidth = Math.sqrt(3) * size;
    const hexHeight = 2 * size;
    const horizSpacing = hexWidth;
    const vertSpacing = (hexHeight * 3) / 4;

    const cols = Math.ceil(canvasWidth / horizSpacing) + 2;
    const rows = Math.ceil(canvasHeight / vertSpacing) + 2;

    for (let r = -1; r < rows; r++) {
      for (let q = -1; q < cols; q++) {
        const isOddRow = Math.abs(r % 2) === 1;
        const centerX = hexWidth / 2 + q * horizSpacing + (isOddRow ? horizSpacing / 2 : 0);
        const centerY = hexHeight / 2 + r * vertSpacing;
        const center: Point = { x: centerX, y: centerY };

        if (
          center.x + hexWidth / 2 > 0 &&
          center.x - hexWidth / 2 < canvasWidth &&
          center.y + hexHeight / 2 > 0 &&
          center.y - hexHeight / 2 < canvasHeight
        ) {
          hexes.push({
            id: `${q},${r}`,
            q,
            r,
            center,
            vertices: getHexVertices(center, size, orientation),
          });
        }
      }
    }
  } else {
    const hexWidth = 2 * size;
    const hexHeight = Math.sqrt(3) * size;
    const horizSpacing = (hexWidth * 3) / 4;
    const vertSpacing = hexHeight;

    const cols = Math.ceil(canvasWidth / horizSpacing) + 2;
    const rows = Math.ceil(canvasHeight / vertSpacing) + 2;

    for (let q = -1; q < cols; q++) {
      for (let r = -1; r < rows; r++) {
        const isOddCol = Math.abs(q % 2) === 1;
        const centerX = hexWidth / 2 + q * horizSpacing;
        const centerY = hexHeight / 2 + r * vertSpacing + (isOddCol ? vertSpacing / 2 : 0);
        const center: Point = { x: centerX, y: centerY };

        if (
          center.x + hexWidth / 2 > 0 &&
          center.x - hexWidth / 2 < canvasWidth &&
          center.y + hexHeight / 2 > 0 &&
          center.y - hexHeight / 2 < canvasHeight
        ) {
          hexes.push({
            id: `${q},${r}`,
            q,
            r,
            center,
            vertices: getHexVertices(center, size, orientation),
          });
        }
      }
    }
  }

  return hexes;
};

export const getHexDistance = (
  a: { q: number; r: number },
  b: { q: number; r: number },
  orientation: HexOrientation = 'pointy'
): number => {
  const toCube = (hex: { q: number; r: number }) => {
    if (orientation === 'pointy') {
      const x = hex.q - (hex.r - (hex.r & 1)) / 2;
      const z = hex.r;
      const y = -x - z;
      return { x, y, z };
    } else {
      const x = hex.q;
      const z = hex.r - (hex.q - (hex.q & 1)) / 2;
      const y = -x - z;
      return { x, y, z };
    }
  };

  const ca = toCube(a);
  const cb = toCube(b);
  return Math.max(Math.abs(ca.x - cb.x), Math.abs(ca.y - cb.y), Math.abs(ca.z - cb.z));
};

// Pointy-top (odd-r): edge order SE, SW, W, NW, NE, E
export const NEIGHBOR_DIRECTIONS_ODD_R = [
  [
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, 0],
  ],
  [
    [1, 1],
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, -1],
    [1, 0],
  ],
];

// Flat-top (odd-q): edge order SE, S, SW, NW, N, NE
export const NEIGHBOR_DIRECTIONS_ODD_Q = [
  [
    [1, 0],
    [0, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ],
  [
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1],
    [1, 0],
  ],
];

export const getHexNeighbors = (
  hex: { q: number; r: number },
  hexMap: Map<string, Hex>,
  orientation: HexOrientation = 'pointy'
): Hex[] => {
  const parity = orientation === 'pointy' ? Math.abs(hex.r % 2) : Math.abs(hex.q % 2);
  const dirs =
    orientation === 'pointy'
      ? NEIGHBOR_DIRECTIONS_ODD_R[parity]
      : NEIGHBOR_DIRECTIONS_ODD_Q[parity];

  const neighbors: Hex[] = [];
  for (const [dq, dr] of dirs) {
    const found = hexMap.get(`${hex.q + dq},${hex.r + dr}`);
    if (found) neighbors.push(found);
  }
  return neighbors;
};

export const getHexesInRadius = (
  centerHex: Hex,
  radius: number,
  allHexes: Hex[],
  orientation: HexOrientation = 'pointy'
): Hex[] => {
  const maxR = Math.max(0, Math.floor(radius));
  return allHexes.filter((h) => getHexDistance(centerHex, h, orientation) <= maxR);
};

export const isAnnotationActiveOnTurn = (
  annotation: Annotation,
  currentTurn: number | null
): boolean => {
  if (currentTurn === null) return true;
  if (annotation.status === 'cancelled') return false;
  const ta = annotation.turnActivation;
  if (!ta) return true;
  const start = ta.startTurn ?? 1;
  const end = ta.endTurn;
  const interval = Math.max(1, ta.interval ?? 2);

  switch (ta.type) {
    case TurnActivationType.Exact:
      return currentTurn === start;
    case TurnActivationType.Start:
      return currentTurn >= start;
    case TurnActivationType.Range: {
      const resolvedEnd = end ?? start;
      return currentTurn >= start && currentTurn <= resolvedEnd;
    }
    case TurnActivationType.Interval: {
      if (currentTurn < start) return false;
      if (end !== undefined && currentTurn > end) return false;
      return (currentTurn - start) % interval === 0;
    }
    case TurnActivationType.Permanent:
    default:
      return true;
  }
};

export const doesAnnotationTriggerOnTurn = (
  annotation: Annotation,
  currentTurn: number | null
): boolean => {
  if (currentTurn === null || annotation.status === 'cancelled') return false;
  const ta = annotation.turnActivation;
  if (!ta) return false;
  const start = ta.startTurn ?? 1;
  switch (ta.type) {
    case TurnActivationType.Exact:
      return currentTurn === start;
    case TurnActivationType.Start:
    case TurnActivationType.Range:
      return currentTurn === start;
    case TurnActivationType.Interval:
      return isAnnotationActiveOnTurn(annotation, currentTurn);
    case TurnActivationType.Permanent:
    default:
      return false;
  }
};

export const shiftTurnActivation = (ta: TurnActivation, delta: number): TurnActivation => {
  if (ta.type === TurnActivationType.Permanent) return ta;
  const nextStart = Math.max(1, (ta.startTurn ?? 1) + delta);
  if (
    ta.type === TurnActivationType.Range ||
    (ta.type === TurnActivationType.Interval && ta.endTurn)
  ) {
    const span = Math.max(0, (ta.endTurn ?? nextStart) - (ta.startTurn ?? 1));
    return { ...ta, startTurn: nextStart, endTurn: nextStart + span };
  }
  return { ...ta, startTurn: nextStart };
};

/** Translator signature shared with i18n `t()` (identity + placeholders by default, for the server). */
export type Translate = (key: string, params?: Record<string, string | number>) => string;
const identityTranslate: Translate = (key, params) =>
  params ? key.replace(/\{(\w+)\}/g, (m, k: string) => (params[k] !== undefined ? String(params[k]) : m)) : key;

export const formatTurnActivation = (
  ta: TurnActivation,
  turnLabel = 'Turn',
  tr: Translate = identityTranslate
): string => {
  const start = ta.startTurn ?? 1;
  switch (ta.type) {
    case TurnActivationType.Exact:
      return tr('{label} {n}', { label: turnLabel, n: start });
    case TurnActivationType.Start:
      return tr('{label} {n}+', { label: turnLabel, n: start });
    case TurnActivationType.Range:
      return tr('{label}s {from}–{to}', { label: turnLabel, from: start, to: ta.endTurn ?? start });
    case TurnActivationType.Interval: {
      const every = Math.max(1, ta.interval ?? 2);
      return ta.endTurn
        ? tr('Every {every} ({label}s {from}–{to})', { every, label: turnLabel, from: start, to: ta.endTurn })
        : tr('Every {every} from {label} {n}', { every, label: turnLabel, n: start });
    }
    case TurnActivationType.Permanent:
    default:
      return tr('Permanent');
  }
};

export const getAnnotationLabel = (ann: Annotation): string => {
  if (ann.title && ann.title.trim()) return ann.title.trim();
  if (ann.text && ann.text.trim()) {
    const t = ann.text.trim();
    return t.length > 36 ? `${t.slice(0, 35)}…` : t;
  }
  return ann.category;
};

export interface CoordinationAlert {
  id: string;
  severity: 'warning' | 'info';
  turn?: number;
  hexId?: string;
  /** English text (MCP, exports). */
  message: string;
  /** Same text as a translation key with placeholders, for the UI: t(messageKey, params). */
  messageKey: string;
  params: Record<string, string | number>;
  /** Events involved (e.g. the cause and its follow-up). */
  eventIds?: string[];
}

const fillTemplate = (key: string, params: Record<string, string | number>) =>
  key.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`));

export const getCoordinationAlerts = (mapData: MapData): CoordinationAlert[] => {
  const alerts: CoordinationAlert[] = [];
  const push = (a: Omit<CoordinationAlert, 'message'>) => alerts.push({ ...a, message: fillTemplate(a.messageKey, a.params) });
  const timeline = mapData.timeline ?? DEFAULT_TIMELINE_CONFIG;
  const turnLabel = timeline.turnLabel || 'Turn';
  const maxTurn = Math.max(1, timeline.maxTurn || 12);

  for (let t = 1; t <= maxTurn; t++) {
    const triggering = mapData.annotations.filter((a) => doesAnnotationTriggerOnTurn(a, t));
    const criticalOrHostile = triggering.filter(
      (a) =>
        a.priority === 'critical' ||
        a.priority === 'high' ||
        a.category === AnnotationCategory.Enemy ||
        a.category === AnnotationCategory.Danger
    );
    if (criticalOrHostile.length >= 3) {
      push({
        id: `spike-${t}`,
        severity: 'warning',
        turn: t,
        messageKey: '{label} {turn} has {n} high-intensity events triggering simultaneously.',
        params: { label: turnLabel, turn: t, n: criticalOrHostile.length },
      });
    }

    const hexBuckets = new Map<string, Annotation[]>();
    for (const ann of mapData.annotations) {
      if (ann.turnActivation.type === TurnActivationType.Permanent) continue;
      if (!isAnnotationActiveOnTurn(ann, t)) continue;
      const list = hexBuckets.get(ann.hexId) ?? [];
      list.push(ann);
      hexBuckets.set(ann.hexId, list);
    }
    for (const [hexId, list] of hexBuckets.entries()) {
      if (list.length >= 3) {
        push({
          id: `stack-${t}-${hexId}`,
          severity: 'info',
          turn: t,
          hexId,
          messageKey: 'Hex ({hex}) has {n} concurrent timed events on {label} {turn}.',
          params: { hex: hexId, n: list.length, label: turnLabel, turn: t },
        });
      }
    }
  }

  for (const ann of mapData.annotations) {
    const start = ann.turnActivation.startTurn ?? 1;
    if (ann.turnActivation.type !== TurnActivationType.Permanent && start > maxTurn) {
      push({
        id: `beyond-${ann.id}`,
        severity: 'warning',
        turn: start,
        hexId: ann.hexId,
        eventIds: [ann.id],
        messageKey: '"{name}" starts on {label} {turn}, beyond timeline horizon ({max}).',
        params: { name: getAnnotationLabel(ann), label: turnLabel, turn: start, max: maxTurn },
      });
    }
  }

  // A follow-up (linked event) should not start before the event that leads to it.
  const byId = new Map(mapData.annotations.map((a) => [a.id, a]));
  const firstTurn = (a: Annotation) =>
    a.turnActivation.type === TurnActivationType.Permanent ? null : a.turnActivation.startTurn ?? 1;
  for (const cause of mapData.annotations) {
    const causeTurn = firstTurn(cause);
    if (causeTurn === null) continue;
    for (const id of cause.linkedEventIds ?? []) {
      const next = byId.get(id);
      const nextTurn = next ? firstTurn(next) : null;
      if (!next || nextTurn === null || nextTurn >= causeTurn) continue;
      push({
        id: `order-${cause.id}-${next.id}`,
        severity: 'warning',
        turn: nextTurn,
        hexId: next.hexId,
        eventIds: [cause.id, next.id],
        messageKey: 'Follow-up "{next}" starts on {label} {nextTurn}, before "{cause}" ({label} {causeTurn}) that leads to it.',
        params: { next: getAnnotationLabel(next), cause: getAnnotationLabel(cause), label: turnLabel, nextTurn, causeTurn },
      });
    }
  }

  // Story-order problems first: they are mistakes, the rest are diagnostics.
  alerts.sort((a, b) => Number(b.id.startsWith('order-')) - Number(a.id.startsWith('order-')));
  return alerts.slice(0, 12);
};

/** Links `followUpId` as a follow-up of `causeId` (optionally naming the decision). Pure. */
export const linkFollowUp = (mapData: MapData, causeId: string, followUpId: string, decision?: string): MapData => {
  if (causeId === followUpId) throw new Error('An event cannot be its own follow-up.');
  if (!mapData.annotations.some((a) => a.id === followUpId)) throw new Error(`Event "${followUpId}" not found.`);
  if (!mapData.annotations.some((a) => a.id === causeId)) throw new Error(`Event "${causeId}" not found.`);
  return {
    ...mapData,
    annotations: mapData.annotations.map((a) => {
      if (a.id !== causeId) return a;
      const linkedEventIds = Array.from(new Set([...(a.linkedEventIds ?? []), followUpId]));
      const label = decision?.trim();
      return {
        ...a,
        linkedEventIds,
        ...(label ? { linkLabels: { ...(a.linkLabels ?? {}), [followUpId]: label.slice(0, 120) } } : {}),
      };
    }),
  };
};

export const getAnnotationCategoryCounts = (
  annotations: Annotation[],
  currentTurn: number | null = null
): Record<string, number> => {
  return annotations.reduce((acc, ann) => {
    if (!isAnnotationActiveOnTurn(ann, currentTurn)) return acc;
    acc[ann.category] = (acc[ann.category] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
};

export const isSafeMediaUrl = (url?: string | null): boolean => {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  if (/^data:(image|audio)\//i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

export const hasEventDialogue = (ann: Annotation): boolean => {
  const d = ann.dialogue;
  if (!d) return false;
  return Boolean(
    (d.lines && d.lines.length > 0) ||
      (d.fullScriptText && d.fullScriptText.trim()) ||
      d.sceneGifUrl ||
      d.audioTrackUrl
  );
};

export const syncDialogueFullText = (dialogue: DialogueSequence): string => {
  if (dialogue.lines && dialogue.lines.length > 0) {
    return [...dialogue.lines]
      .sort((a, b) => a.order - b.order)
      .map((line) => `${line.speakerName}: ${line.text}`)
      .join('\n');
  }
  return dialogue.fullScriptText?.trim() || '';
};

export const getLinearDialogueEvents = (mapData: MapData): Annotation[] => {
  return mapData.annotations
    .filter(hasEventDialogue)
    .sort((a, b) => {
      const la = a.dialogue?.linearOrder ?? Number.MAX_SAFE_INTEGER;
      const lb = b.dialogue?.linearOrder ?? Number.MAX_SAFE_INTEGER;
      if (la !== lb) return la - lb;
      const ta = a.turnActivation.startTurn ?? 0;
      const tb = b.turnActivation.startTurn ?? 0;
      return ta - tb || a.id.localeCompare(b.id);
    });
};

export const getNextLinearOrder = (mapData: MapData): number => {
  let maxOrder = 0;
  for (const ann of mapData.annotations) {
    const lo = ann.dialogue?.linearOrder;
    if (typeof lo === 'number' && lo > maxOrder) {
      maxOrder = lo;
    }
  }
  return maxOrder + 1;
};

/** Tiles and stage only appear on maps that use them, so image maps keep their old JSON. */
const hydrateBoard = (data: MapData): Pick<MapData, 'board' | 'stage'> => {
  const board = normalizeBoard(data.board, data.hexes || []);
  return { ...(board ? { board } : {}), ...(data.stage ? { stage: normalizeStage(data.stage, Boolean(board)) } : {}) };
};

export const newAdventureId = (): string => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, "0")).join("");

export const hydrateMapData = (data: MapData): MapData => ({
  ...hydrateBoard(data),
  adventureId: typeof data.adventureId === "string" && /^[0-9a-f]{32}$/.test(data.adventureId) ? data.adventureId : newAdventureId(),
  name: data.name || 'Untitled Realm',
  image: data.image,
  encounters: readEncounters(data).map(entry => ({ ...entry, map: hydrateMapData(entry.map) })),
  hexes: data.hexes || [],
  regions: data.regions || [],
  characters: (data.characters || []).map((ch) => ({
    ...ch,
    color: ch.color || '#38bdf8',
    voiceName: ch.voiceName || 'Kore',
    inventory: ch.inventory || [],
    gallery: ch.gallery || [],
  })),
  items: (data.items || []).map((item) => ({ ...item, tags: item.tags || [] })),
  itemTags: data.itemTags || [],
  rules: (data.rules || []).map((rule) => ({
    ...rule,
    description: rule.description || '',
    categoryIds: rule.categoryIds || [],
    examples: rule.examples || [],
    images: rule.images || [],
    isActive: rule.isActive ?? true,
  })),
  ruleCategories: data.ruleCategories || [],
  chapters: (data.chapters || []).map((ch, i) => ({ ...ch, parentId: ch.parentId ?? null, content: ch.content || '', order: ch.order ?? i + 1 })),
  storySummary: data.storySummary || '',
  annotations: (data.annotations || []).map((ann) => ({
    ...ann,
    status: ann.status || 'scheduled',
    priority: ann.priority || 'normal',
    linkedEventIds: ann.linkedEventIds || [],
    turnActivation: ann.turnActivation || { type: TurnActivationType.Permanent },
    dialogue: ann.dialogue
      ? {
          ...ann.dialogue,
          lines: [...(ann.dialogue.lines || [])]
            .map((line, index) => ({
              ...line,
              order: line.order ?? index + 1,
            }))
            .sort((a, b) => a.order - b.order),
        }
      : undefined,
  })),
  config: {
    ...data.config,
    orientation: data.config?.orientation || DEFAULT_HEX_ORIENTATION,
    gridColor: data.config?.gridColor || DEFAULT_GRID_COLOR,
    gridOpacity: data.config?.gridOpacity ?? DEFAULT_GRID_OPACITY,
    showGrid: data.config?.showGrid ?? true,
    showCoordinates: data.config?.showCoordinates ?? false,
    showRegionFills: data.config?.showRegionFills ?? true,
  },
  timeline: {
    maxTurn: data.timeline?.maxTurn ?? DEFAULT_TIMELINE_CONFIG.maxTurn,
    turnLabel: data.timeline?.turnLabel ?? DEFAULT_TIMELINE_CONFIG.turnLabel,
    playbackSpeedMs: data.timeline?.playbackSpeedMs ?? DEFAULT_TIMELINE_CONFIG.playbackSpeedMs,
    milestones: data.timeline?.milestones ?? [],
  },
});

export const generateMarkdownLegend = (mapData: MapData): string => {
  const lines: string[] = [];
  const title = mapData.name?.trim() || 'Hex Map Legend';
  const timeline = mapData.timeline ?? DEFAULT_TIMELINE_CONFIG;
  const turnLabel = timeline.turnLabel || 'Turn';

  lines.push(`# ${title}`);
  lines.push('');
  lines.push(
    `- **Dimensions**: ${mapData.config.imageWidth} × ${mapData.config.imageHeight} px`
  );
  lines.push(
    `- **Hex Grid**: ${mapData.hexes.length} tiles (${mapData.config.hexSize}px radius, ${
      mapData.config.orientation ?? 'pointy'
    }-top)`
  );
  lines.push(`- **Timeline Horizon**: ${timeline.maxTurn} ${turnLabel}s`);
  lines.push(`- **Regions**: ${mapData.regions.length}`);
  lines.push(`- **Events & Notes**: ${mapData.annotations.length}`);
  lines.push('');

  if (timeline.milestones.length > 0) {
    lines.push('## Timeline Phases & Milestones');
    lines.push('');
    lines.push(`| ${turnLabel}s | Milestone | Notes |`);
    lines.push('| --- | --- | --- |');
    for (const m of [...timeline.milestones].sort((a, b) => a.startTurn - b.startTurn)) {
      const span =
        m.endTurn && m.endTurn > m.startTurn ? `${m.startTurn}–${m.endTurn}` : `${m.startTurn}`;
      lines.push(`| ${span} | **${m.title}** | ${(m.notes || '—').replace(/\n/g, ' ')} |`);
    }
    lines.push('');
  }

  if (mapData.regions.length > 0) {
    lines.push('## Regions');
    lines.push('');
    for (const region of mapData.regions) {
      lines.push(
        `- **${region.name}** (${region.hexIds.length} hexes, color \`${region.color}\`): ${region.hexIds
          .map((id) => `\`(${id})\``)
          .join(', ')}`
      );
    }
    lines.push('');
  }

  lines.push('## Coordinated Events & Annotations');
  lines.push('');
  if (mapData.annotations.length === 0) {
    lines.push('_No events or annotations recorded._');
  } else {
    const annById = new Map(mapData.annotations.map((a) => [a.id, a]));
    const sorted = [...mapData.annotations].sort((a, b) => {
      const ta = a.turnActivation.startTurn ?? 0;
      const tb = b.turnActivation.startTurn ?? 0;
      return ta - tb || a.hexId.localeCompare(b.hexId);
    });
    lines.push('| Hex | Title | Category | Schedule | Status | Priority | Linked | Notes |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const ann of sorted) {
      const turnText = formatTurnActivation(ann.turnActivation, turnLabel);
      const linked = (ann.linkedEventIds || [])
        .map((id) => annById.get(id))
        .filter(Boolean)
        .map((target) => `${getAnnotationLabel(target!)} (${target!.hexId})`)
        .join(', ');
      const safeNotes = (ann.text || '—').replace(/\|/g, '\\|').replace(/\n/g, ' ');
      lines.push(
        `| (${ann.hexId}) | ${getAnnotationLabel(ann)} | ${ann.category} | ${turnText} | ${
          ann.status ?? 'scheduled'
        } | ${ann.priority ?? 'normal'} | ${linked || '—'} | ${safeNotes} |`
      );
    }
  }

  const characters = mapData.characters || [];
  if (characters.length > 0) {
    lines.push('## Reference Characters');
    lines.push('');
    for (const ch of characters) {
      const roleText = ch.role ? ` (${ch.role})` : '';
      const descText = ch.description ? ` — ${ch.description}` : '';
      lines.push(`- **${ch.name}**${roleText}${descText}`);
    }
    lines.push('');
  }

  const dialogueEvents = getLinearDialogueEvents(mapData);
  if (dialogueEvents.length > 0) {
    lines.push('## Linear Story & Event Dialogues');
    lines.push('');
    dialogueEvents.forEach((ann, idx) => {
      const d = ann.dialogue!;
      const orderNum = d.linearOrder ?? idx + 1;
      lines.push(
        `### #${orderNum} · ${d.title || getAnnotationLabel(ann)} — Hex (${ann.hexId})`
      );
      if (d.audioTrackName) {
        lines.push(`- Audio Track: ${d.audioTrackName}`);
      }
      if (d.lines.length > 0) {
        for (const line of d.lines) {
          const emotion = line.emotion && line.emotion !== 'neutral' ? ` [${line.emotion}]` : '';
          lines.push(`- **${line.speakerName}**${emotion}: "${line.text}"`);
        }
      } else if (d.fullScriptText) {
        lines.push(d.fullScriptText);
      }
      lines.push('');
    });
  }

  return lines.join('\n');
};

export const generateDialoguesMarkdown = (mapData: MapData): string => {
  const lines: string[] = [];
  const title = mapData.name?.trim() || 'Hex Map';
  const characters = mapData.characters || [];
  const dialogueEvents = getLinearDialogueEvents(mapData);
  const turnLabel = mapData.timeline?.turnLabel || 'Turn';

  lines.push(`# ${title} — Reference Cast & Linear Dialogues`);
  lines.push('');

  lines.push('## Reference Characters');
  lines.push('');
  if (characters.length === 0) {
    lines.push('_No reference characters defined yet._');
  } else {
    for (const ch of characters) {
      lines.push(
        `- **${ch.name}**${ch.role ? ` (${ch.role})` : ''} · Voice: ${ch.voiceName || 'Kore'}${
          ch.defaultGifUrl ? ' · GIF ready' : ''
        }${ch.description ? `\n  ${ch.description}` : ''}`
      );
    }
  }
  lines.push('');

  lines.push('## Linear Dialogue Sequence');
  lines.push('');
  if (dialogueEvents.length === 0) {
    lines.push('_No event dialogues created yet._');
  } else {
    dialogueEvents.forEach((ann, idx) => {
      const d = ann.dialogue!;
      const beat = d.linearOrder ?? idx + 1;
      lines.push(
        `### Beat #${beat}: ${d.title || getAnnotationLabel(ann)} (Hex ${ann.hexId} · ${formatTurnActivation(
          ann.turnActivation,
          turnLabel
        )})`
      );
      lines.push(
        `Scene GIF: ${d.sceneGifUrl ? 'Attached' : 'None'} · Audio Track: ${
          d.audioTrackUrl ? d.audioTrackName || 'Attached' : 'None'
        }`
      );
      lines.push('');
      if (d.lines.length > 0) {
        for (const line of d.lines) {
          lines.push(
            `${line.order}. **${line.speakerName}**${
              line.emotion && line.emotion !== 'neutral' ? ` _(${line.emotion})_` : ''
            }: ${line.text}`
          );
        }
      }
      if (d.fullScriptText && d.fullScriptText.trim()) {
        lines.push('');
        lines.push(`> Transcript:\n> ${d.fullScriptText.replace(/\n/g, '\n> ')}`);
      }
      lines.push('');
    });
  }

  return lines.join('\n');
};

export const generateCsvSchedule = (mapData: MapData): string => {
  const timeline = mapData.timeline ?? DEFAULT_TIMELINE_CONFIG;
  const turnLabel = timeline.turnLabel || 'Turn';
  const regionByHex = new Map<string, string[]>();
  for (const r of mapData.regions) {
    for (const hid of r.hexIds) {
      const arr = regionByHex.get(hid) ?? [];
      arr.push(r.name);
      regionByHex.set(hid, arr);
    }
  }
  const esc = (val: string) => `"${val.replace(/"/g, '""')}"`;

  const headers = [
    'Hex',
    'Title',
    'Category',
    'Regions',
    'Schedule',
    'StartTurn',
    'EndTurn',
    'Status',
    'Priority',
    'Notes',
  ];
  const rows = [headers.join(',')];
  for (const ann of mapData.annotations) {
    rows.push(
      [
        esc(ann.hexId),
        esc(getAnnotationLabel(ann)),
        esc(ann.category),
        esc((regionByHex.get(ann.hexId) ?? []).join('; ')),
        esc(formatTurnActivation(ann.turnActivation, turnLabel)),
        String(ann.turnActivation.startTurn ?? ''),
        String(ann.turnActivation.endTurn ?? ''),
        esc(ann.status ?? 'scheduled'),
        esc(ann.priority ?? 'normal'),
        esc(ann.text || ''),
      ].join(',')
    );
  }
  return rows.join('\n');
};
