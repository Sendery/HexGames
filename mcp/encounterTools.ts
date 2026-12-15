import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { LiveMcpForward } from './liveMcpBridge';
import { z } from 'zod';
import { deleteEncounter, ENCOUNTER_ID, encounterSummary, selectEncounter, upsertEncounter } from '../services/encounters';
import { workspaceStore } from '../server/workspaceStore';

export const EncounterSelection = z.strictObject({
  encounterId: z.string().regex(ENCOUNTER_ID).nullable(),
  mode: z.enum(['play','preview']).default('play'),
});
export type EncounterSelection = z.output<typeof EncounterSelection>;
export function setEncounterSelection(selection: EncounterSelection, source: 'mcp'|'ui' = 'mcp') {
  const snapshot = workspaceStore.getSnapshot();
  const patch = selectEncounter(snapshot.mapData, snapshot.uiState.currentTurn, selection.encounterId, selection.mode);
  return workspaceStore.updateUIState(patch, source);
}

export function registerEncounterTools(server: McpServer, forward?: LiveMcpForward) {
  const ok = (payload: unknown) => ({content:[{type:'text' as const, text: JSON.stringify(payload)}]});
  const id = z.string().regex(ENCOUNTER_ID);
  server.registerTool('list_encounters', {
    description: 'List the overview map’s linked encounters and their activation phase. Use get_encounter to inspect one independent child board.',
    inputSchema: z.strictObject({}), annotations:{readOnlyHint:true},
  }, () => {
    if (forward) return forward('list_encounters', {});
    const {mapData,uiState} = workspaceStore.getSnapshot();
    return ok({encounters:(mapData?.encounters ?? []).map(encounterSummary), activeEncounterId: uiState.activeEncounterId,
      previewEncounterId: uiState.previewEncounterId});
  });
  server.registerTool('get_encounter', {
    description: 'Read one linked, independent detailed board, including its native grid, clues and full JSON. Game Master only.',
    inputSchema: z.strictObject({encounterId:id, includeImage:z.boolean().default(false)}), annotations:{readOnlyHint:true},
  }, (args) => {
    if (forward) return forward('get_encounter', args);
    const entry = workspaceStore.requireMap().encounters?.find(e => e.id === args.encounterId);
    if (!entry) throw new Error('Unknown encounter.');
    return ok({...entry, map:{...entry.map,image: args.includeImage ? entry.map.image : undefined}});
  });
  server.registerTool('save_encounter', {
    description: 'Add or replace a named encounter board under a native overview hex. Supply an independent HexGames map export with inline PNG/JPEG/WebP art and no child encounters.',
    inputSchema: z.strictObject({ encounter: z.strictObject({
      id, name:z.string().min(1).max(120), anchorHexId:z.string().regex(/^-?\d{1,5},-?\d{1,5}$/),
      unlockTurn:z.number().int().min(1).max(999), map:z.record(z.string(),z.unknown()),
    })}),
  }, (args) => {
    if (forward) return forward('save_encounter', args);
    const snap = workspaceStore.mutateMap(map => upsertEncounter(map, args.encounter));
    return ok({version:snap.version,encounter:encounterSummary(snap.mapData!.encounters!.find(e => e.id === args.encounter.id)!)});
  });
  server.registerTool('delete_encounter', {
    description: 'Remove an encounter from the overview map. Undo restores its board and metadata.',
    inputSchema: z.strictObject({encounterId:id}),
  }, (args) => {
    if (forward) return forward('delete_encounter', args);
    const snap=workspaceStore.mutateMap(map => deleteEncounter(map,args.encounterId));
    return ok({version:snap.version,deleted:args.encounterId});
  });
  server.registerTool('select_encounter', {
    description: 'Show a linked encounter in play for the whole table, or preview it privately in the Game Master editor. Pass null to return to the overview. A live encounter must be unlocked in the current narrative phase.',
    inputSchema: EncounterSelection,
  }, (args) => {
    if (forward) return forward('select_encounter', args);
    const snap = setEncounterSelection(args);
    return ok({ok:true,activeEncounterId:snap.uiState.activeEncounterId,previewEncounterId:snap.uiState.previewEncounterId});
  });
}
