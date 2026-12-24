import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { changeCrew, CrewChange, ItemSlotSchema, readCrew } from '../server/crew';
import { workspaceStore } from '../server/workspaceStore';
import { changeEquipment } from '../services/characterSheet';
import { starterCrew } from '../services/crew';
import type { LiveMcpForward } from './liveMcpBridge';

/** Characters shared with the PyRats app (Story › Cast). */
export function registerCrewTools(server: McpServer, forward?: LiveMcpForward) {
  const json = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });
  server.registerTool(
    'get_crew',
    {
      description:
        'Read every character that has a sheet, with stats, worn items, inventory, wounds, courage, experience, coins, training and states, in the format shared with PyRats. Returns a revision for change_crew.',
      inputSchema: {},
    },
    async () => (forward ? forward('get_crew', {}) : json(readCrew()))
  );
  server.registerTool(
    'change_crew',
    {
      description:
        'Add or update characters and the items they carry, like "Enviar a HexGames" in PyRats. Use the revision from get_crew. Nothing is deleted. Undo with `undo`.',
      inputSchema: CrewChange.shape,
    },
    async (args) => (forward ? forward('change_crew', args) : json(changeCrew(CrewChange.parse(args))))
  );
  server.registerTool(
    'load_pyrats_crew',
    {
      description:
        'Load PyRats crew (Story › Cast): the three starting characters of the PyRats app and its 48 items. Characters and items already here are kept as they are. Undo with `undo`.',
      inputSchema: {},
    },
    async () => {
      if (forward) return forward('load_pyrats_crew', {});
      workspaceStore.mutateMap(starterCrew);
      return json(readCrew());
    }
  );
  server.registerTool(
    'change_equipment',
    {
      description: 'Wear an item the character carries, in its slot, or leave the slot empty with itemId null (Story › Cast › Worn).',
      inputSchema: { characterId: z.string(), slot: ItemSlotSchema, itemId: z.string().nullable() },
    },
    async (args) => {
      if (forward) return forward('change_equipment', args);
      const snap = workspaceStore.mutateMap((map) => changeEquipment(map, args.characterId, args.slot, args.itemId));
      return json({ characterId: args.characterId, equipment: snap.mapData?.characters?.find((c) => c.id === args.characterId)?.equipment });
    }
  );
}
