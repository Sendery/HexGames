import type { Encounter, MapData, WorkspaceUIState, WorkspaceUIStatePatch } from '../types';

export const ENCOUNTER_ID = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const HEX_ID = /^-?\d{1,5},-?\d{1,5}$/;
const LIMIT = 12;
const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const number = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
const point = (x: unknown) => isRecord(x) && number(x.x, -100000, 100000) && number(x.y, -100000, 100000);

/** A child board is an independent raster map with native coordinates; no URL requests or nested boards. */
export function requireEncounter(parent: MapData, raw: unknown): Encounter {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !ENCOUNTER_ID.test(raw.id) ||
      typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 120 ||
      typeof raw.anchorHexId !== 'string' || !(parent.hexes ?? []).some(h => h.id === raw.anchorHexId) ||
      !number(raw.unlockTurn, 1, 999) || !Number.isInteger(raw.unlockTurn)) {
    throw new Error('Invalid encounter name, ID, anchor hex or unlock turn.');
  }
  const map = raw.map;
  if (!isRecord(map) || typeof map.image !== 'string' || map.image.length >= 5_000_000 ||
      !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(map.image) ||
      !isRecord(map.config) || !number(map.config.imageWidth, 32, 5000) ||
      !number(map.config.imageHeight, 32, 5000) || !number(map.config.hexSize, 5, 500) ||
      !['pointy','flat'].includes(String(map.config.orientation)) ||
      !Array.isArray(map.hexes) || !map.hexes.length || map.hexes.length > 5000 ||
      !Array.isArray(map.regions) || map.regions.length > 500 ||
      !Array.isArray(map.annotations) || map.annotations.length > 1000 ||
      (map.encounters !== undefined && (!Array.isArray(map.encounters) || map.encounters.length))) {
    throw new Error('Expected an independent raster HexGames JSON map, with no nested encounters.');
  }
  const ids = new Set<string>();
  for (const cell of map.hexes) {
    if (!isRecord(cell) || typeof cell.id !== 'string' || !HEX_ID.test(cell.id) ||
        ids.has(cell.id) || !number(cell.q, -99999, 99999) || !Number.isInteger(cell.q) ||
        !number(cell.r, -99999, 99999) || !Number.isInteger(cell.r) ||
        cell.id !== [cell.q, cell.r].join(',') || !point(cell.center) ||
        !Array.isArray(cell.vertices) || cell.vertices.length !== 6 || !cell.vertices.every(point)) {
      throw new Error('The encounter grid contains an invalid or duplicate hex.');
    }
    ids.add(cell.id);
  }
  for (const event of map.annotations) {
    if (!isRecord(event) || typeof event.id !== 'string' || typeof event.hexId !== 'string' ||
        !ids.has(event.hexId) || typeof event.text !== 'string') throw new Error('An encounter event has an invalid hex.');
  }
  for (const region of map.regions) {
    if (!isRecord(region) || !Array.isArray(region.hexIds) ||
        !region.hexIds.every(id => typeof id === 'string' && ids.has(id))) {
      throw new Error('An encounter region has an invalid hex.');
    }
  }
  const { encounters: _nested, ...board } = map;
  return {id: raw.id, name: raw.name.trim(), anchorHexId: raw.anchorHexId,
    unlockTurn: raw.unlockTurn, map: { ...board, name: raw.name.trim() } as Encounter['map']};
}

export function readEncounters(parent: MapData): Encounter[] {
  const values = parent.encounters;
  if (!Array.isArray(values)) return [];
  const found = new Set<string>();
  return values.slice(0, LIMIT).flatMap(raw => {
    try {
      const row = requireEncounter(parent, raw);
      if (found.has(row.id)) return [];
      found.add(row.id);
      return [row];
    } catch { return []; }
  });
}

export function upsertEncounter(parent: MapData, raw: unknown): MapData {
  const entry = requireEncounter(parent, raw);
  const old = parent.encounters ?? [];
  if (!old.some(e => e.id === entry.id)) {
    if (old.length >= LIMIT) throw new Error('This adventure has the maximum of 12 encounters.');
    return { ...parent, encounters:[...old, entry] };
  }
  return { ...parent, encounters:old.map(e => e.id === entry.id ? entry : e) };
}

export function deleteEncounter(parent: MapData, id: string): MapData {
  if (!(parent.encounters ?? []).some(e => e.id === id)) throw new Error('Unknown encounter.');
  return {...parent, encounters:(parent.encounters ?? []).filter(e => e.id !== id)};
}

export const encounterSummary = ({id,name,anchorHexId,unlockTurn}: Encounter) => ({id,name,anchorHexId,unlockTurn});
export const visibleEncounters = (parent: MapData|null, currentTurn: number) =>
  (parent?.encounters ?? []).filter(e => e.unlockTurn <= currentTurn);

type EncounterUI = Pick<WorkspaceUIState,'currentTurn'> & Partial<Pick<WorkspaceUIState,'activeEncounterId'>>;
export const playingEncounter = (parent: MapData|null, ui: EncounterUI) =>
  visibleEncounters(parent, ui.currentTurn).find(e => e.id === ui.activeEncounterId);

export type RuntimeMap = MapData & { encounterId?: string };
const childBoards = new WeakMap<Encounter['map'], RuntimeMap>();
export function playbackMap(parent: MapData|null, ui: EncounterUI): RuntimeMap|null {
  const entry = playingEncounter(parent, ui);
  if (!entry) return parent;
  let board = childBoards.get(entry.map);
  if (!board) {
    board = {...entry.map, encounterId: entry.id};
    childBoards.set(entry.map, board);
  }
  return board;
}

export function selectEncounter(parent: MapData|null, currentTurn: number, id: string|null, mode: 'play'|'preview'): WorkspaceUIStatePatch {
  if (id !== null) {
    if (!(parent?.encounters ?? []).some(e => e.id === id)) throw new Error('Unknown encounter.');
    if (mode === 'play' && !visibleEncounters(parent, currentTurn).some(e => e.id === id)) {
      throw new Error('This encounter is not unlocked in the current phase.');
    }
  }
  return mode === 'play' ? {activeEncounterId:id} : {previewEncounterId:id};
}
