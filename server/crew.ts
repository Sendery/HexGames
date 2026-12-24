import { createHash } from 'node:crypto';
import type { Application, Request } from 'express';
import { z } from 'zod';
import type { ItemSlot, MapData } from '../types';
import { BASE_DICE, BONUS_LABEL, ITEM_SLOTS, SKILLS, STATES } from '../services/characterSheet';
import { buildCrew, CREW_FORMAT, mergeCrew, type Crew } from '../services/crew';
import { workspaceStore } from './workspaceStore';

const id = z.string().min(1).max(200);
const count = z.number().int().min(0).max(99_999);
const keyOf = (keys: Record<string, unknown>) => z.string().refine((key) => Object.hasOwn(keys, key), 'Unknown key');
export const ItemSlotSchema = z.enum(ITEM_SLOTS as [ItemSlot, ...ItemSlot[]]);
export const BonusesSchema = z.record(keyOf(BONUS_LABEL), z.number().int().min(-99).max(99));
export const ItemUseSchema = z.object({ kind: z.enum(['heal', 'courage', 'cure', 'spend']), amount: z.number().int().min(0).max(999) }).strict();
export const RaritySchema = z.number().int().min(0).max(4);
export const ConditionSchema = z
  .object({
    wounds: count,
    courageSpent: count,
    xp: z.number().int().min(0).max(99_999_999),
    coins: z.number().int().min(0).max(99_999_999),
    training: z.record(keyOf(SKILLS), z.number().int().min(0).max(3)),
    states: z.array(keyOf(STATES)).max(6),
    notes: z.string().max(3000),
  })
  .strict();

const CrewSchema = z
  .object({
    format: z.literal(CREW_FORMAT),
    version: z.literal(1),
    characters: z
      .array(
        z
          .object({
            id,
            name: z.string().trim().min(1).max(120),
            role: z.string().max(120),
            player: z.string().max(120),
            opponent: z.boolean(),
            portrait: z.number().int().min(-1).max(2),
            stats: z
              .object({
                level: z.number().int().min(1).max(999),
                health: count,
                strength: z.number().int().min(0).max(999),
                dexterity: z.number().int().min(0).max(999),
                cunning: z.number().int().min(0).max(999),
                baseDie: z.enum(BASE_DICE as [string, ...string[]]),
              })
              .strict(),
            equipment: z.partialRecord(ItemSlotSchema, id),
            inventory: z.array(z.object({ itemId: id, quantity: z.number().int().min(1).max(99_999) }).strict()).max(200),
            condition: ConditionSchema,
          })
          .strict()
      )
      .max(100),
    items: z
      .array(
        z
          .object({
            id,
            name: z.string().trim().min(1).max(120),
            description: z.string().max(4000),
            kidText: z.string().max(400),
            slot: ItemSlotSchema.nullable(),
            rarity: RaritySchema,
            bonuses: BonusesSchema,
            weight: z.number().int().min(0).max(999),
            price: z.number().min(0).max(1e9),
            use: ItemUseSchema.nullable(),
            art: z.number().int().min(-1).max(47),
          })
          .strict()
      )
      .max(1000),
  })
  .strict()
  .superRefine((crew, context) => {
    const items = new Set(crew.items.map((i) => i.id));
    const missing = crew.characters.flatMap((c) => c.inventory).find((e) => !items.has(e.itemId));
    if (missing) context.addIssue({ code: 'custom', message: `Item "${missing.itemId}" is carried but not described.` });
    if (items.size !== crew.items.length || new Set(crew.characters.map((c) => c.id)).size !== crew.characters.length)
      context.addIssue({ code: 'custom', message: 'Repeated ids.' });
  });

export const CrewChange = z.object({ revision: z.string().regex(/^[0-9a-f]{64}$/), crew: CrewSchema }).strict();

class CrewConflict extends Error {}

const answer = (map: MapData) => {
  const crew = buildCrew(map);
  return { revision: createHash('sha256').update(JSON.stringify(crew)).digest('hex'), crew };
};

export const readCrew = () => answer(workspaceStore.requireMap());

/** Adds or updates characters. Never deletes. One undo step. */
export function changeCrew(input: z.infer<typeof CrewChange>) {
  if (readCrew().revision !== input.revision) throw new CrewConflict('The characters changed. Read them again before saving.');
  const snapshot = workspaceStore.mutateMap((map) => mergeCrew(map, input.crew as Crew), 'system');
  return answer(snapshot.mapData!);
}

export function mountCrew(app: Application, canEdit: (request: Request) => boolean) {
  app.use('/api/play/crew', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!canEdit(req)) {
      res.status(403).json({ error: 'Game Master pairing required.' });
      return;
    }
    if (!workspaceStore.getSnapshot().mapData) {
      res.status(409).json({ error: 'Open a map in HexGames first.' });
      return;
    }
    next();
  });
  app.get('/api/play/crew', (_req, res) => {
    res.json(readCrew());
  });
  app.post('/api/play/crew', (req, res) => {
    const change = CrewChange.safeParse(req.body);
    if (!change.success) {
      res.status(400).json({ error: `Invalid crew: ${change.error.issues[0].path.join('.')} ${change.error.issues[0].message}` });
      return;
    }
    try {
      res.json(changeCrew(change.data));
    } catch (error) {
      res.status(error instanceof CrewConflict ? 409 : 400).json({ error: error instanceof Error ? error.message : 'Invalid crew.' });
    }
  });
}
