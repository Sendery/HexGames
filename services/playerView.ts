import { Annotation, GameRule, MapData, PlayerTableState, Region, WorkspaceUIState } from '../types';
import { encounterSummary, playingEncounter, visibleEncounters } from './encounters';
import { isAnnotationActiveOnTurn } from './hexCore';
import { filterStageForPlayers } from './tiles/stage';

/**
 * What players are allowed to see. DOM-free, used by the server (player stream,
 * player MCP) and by the Game Master's "players see" preview, so the rule lives in one place:
 *
 * - Players always follow the Game Master's current turn (never "all turns").
 * - Events marked story-critical (`hiddenFromPlayers`) and cancelled events are never sent.
 * - Only events active on the current turn are sent (no spoilers from future turns).
 * - Dialogues, cast, private notes of hidden events, coordination data and phases that
 *   have not started yet are stripped.
 * - Regions marked `hiddenFromPlayers` are not sent.
 * - From the Compendium only the active rules (and their categories) are sent. Items, character
 *   sheets, inventories and Story › Chapters are Game Master material and never sent.
 */

export const isRuleVisibleToPlayers = (rule: GameRule): boolean => rule.isActive;

export const isEventVisibleToPlayers = (ann: Annotation, currentTurn: number): boolean =>
  !ann.hiddenFromPlayers && ann.status !== 'cancelled' && isAnnotationActiveOnTurn(ann, currentTurn);

export const isRegionVisibleToPlayers = (region: Region): boolean => !region.hiddenFromPlayers;

/** Cheap identity of the map image so players only download it when it changes. */
export const imageKeyOf = (image: string | undefined | null): string | null => {
  if (!image) return null;
  let hash = 0;
  const step = Math.max(1, Math.floor(image.length / 4096));
  for (let i = 0; i < image.length; i += step) hash = (hash * 31 + image.charCodeAt(i)) | 0;
  return `${image.length.toString(36)}-${(hash >>> 0).toString(36)}`;
};

export function filterMapForPlayers(mapData: MapData, currentTurn: number): NonNullable<PlayerTableState['map']> {
  const visible = mapData.annotations.filter((a) => isEventVisibleToPlayers(a, currentTurn));
  const visibleIds = new Set(visible.map((a) => a.id));
  const annotations: Annotation[] = visible.map((a) => ({
    id: a.id,
    hexId: a.hexId,
    category: a.category,
    title: a.title,
    text: a.text,
    turnActivation: a.turnActivation,
    status: a.status,
    priority: a.priority,
    tags: a.tags,
    linkedEventIds: (a.linkedEventIds ?? []).filter((id) => visibleIds.has(id)),
  }));
  const timeline = mapData.timeline
    ? {
        ...mapData.timeline,
        milestones: mapData.timeline.milestones
          .filter((m) => m.startTurn <= currentTurn)
          .map(({ notes: _notes, ...m }) => m),
      }
    : undefined;
  const rules = (mapData.rules || []).filter(isRuleVisibleToPlayers);
  const usedCategories = new Set(rules.flatMap((r) => r.categoryIds));
  return {
    name: mapData.name,
    hexes: mapData.hexes,
    regions: mapData.regions.filter(isRegionVisibleToPlayers),
    annotations,
    config: mapData.config,
    ...(mapData.board ? { board: mapData.board } : {}),
    ...(mapData.stage ? { stage: filterStageForPlayers(mapData.stage, currentTurn) } : {}),
    timeline,
    rules,
    ruleCategories: (mapData.ruleCategories || []).filter((c) => usedCategories.has(c.id)),
  };
}

export function buildPlayerTableState(
  mapData: MapData | null,
  ui: Pick<WorkspaceUIState, 'currentTurn' | 'isPlaying'> & Partial<Pick<WorkspaceUIState, 'activeEncounterId' | 'boardEffect'>>,
  version: number,
  roomCode: string
): PlayerTableState {
  const currentTurn = Math.max(1, ui.currentTurn);
  const phase = mapData?.timeline?.milestones.find(
    (m) => currentTurn >= m.startTurn && currentTurn <= (m.endTurn ?? m.startTurn)
  );
  const active = playingEncounter(mapData, ui);
  const display = active && mapData ? { ...active.map, rules: mapData.rules, ruleCategories: mapData.ruleCategories } : mapData;
  return {
    activeEncounterId: active?.id ?? null,
    encounters: visibleEncounters(mapData, currentTurn).map(encounterSummary),
    version,
    hasMap: Boolean(mapData),
    map: display ? filterMapForPlayers(display, currentTurn) : null,
    imageKey: display ? imageKeyOf(display.image) : null,
    boardEffect: ui.boardEffect ?? null,
    currentTurn,
    isPlaying: ui.isPlaying,
    activePhase: phase?.title ?? null,
    roomCode,
  };
}
