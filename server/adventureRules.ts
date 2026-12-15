import { createHash } from 'node:crypto';
import type { Application, Request } from 'express';
import { z } from 'zod';
import type { MapData } from '../types';
import { createRule, deleteRule, mergeStarterRules, updateRule } from '../services/compendium';
import { PYRATS_CATEGORIES, PYRATS_RULES } from '../data/pyratsRules';
import { workspaceStore } from './workspaceStore';

const adventureId = z.string().regex(/^[0-9a-f]{32}$/);
const revision = z.string().regex(/^[0-9a-f]{64}$/);
const ruleId = z.string().min(1).max(200);
const rule = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(8000),
  categoryIds: z.array(ruleId).max(30),
  examples: z.array(z.string().trim().max(1000)).max(50).optional(),
  isActive: z.boolean()
}).strict();
const action = z.discriminatedUnion('kind', [
  z.object({kind:z.literal('create'), rule}).strict(),
  z.object({kind:z.literal('update'), ruleId, rule:rule.partial()}).strict(),
  z.object({kind:z.literal('delete'), ruleId}).strict(),
  z.object({kind:z.literal('starter')}).strict(),
]);
export const AdventureRuleRead = z.object({adventureId}).strict();
export const AdventureRuleChange = z.object({adventureId, revision, action}).strict();
type Change = z.infer<typeof AdventureRuleChange>;

class RuleConflict extends Error {}
function requireAdventure(id: string) {
  const map = workspaceStore.getSnapshot().mapData;
  if (!map || map.adventureId !== id) throw new RuleConflict('This is not the selected adventure in HexGames.');
  return map;
}

const revisions = new WeakMap<MapData, string>();
export function adventureRuleRevision(map: MapData): string {
  const cached = revisions.get(map);
  if (cached) return cached;
  const revision = createHash('sha256')
    .update(JSON.stringify([map.adventureId, map.rules ?? [], map.ruleCategories ?? []])).digest('hex');
  revisions.set(map, revision);
  return revision;
}

export function adventureRuleBook(map: MapData) {
  // Include all rule fields (including examples and images) in the conflict check,
  // but do not transfer images in the light mobile editor response.
  const allRules = map.rules ?? [];
  const categories = map.ruleCategories ?? [];
  return {
    adventureId: map.adventureId,
    revision: adventureRuleRevision(map),
    rules: allRules.map(({images: _images, ...other}) => other),
    categories,
  };
}

export function readAdventureRules(id: string) {
  return adventureRuleBook(requireAdventure(id));
}

export function changeAdventureRules(input: Change) {
  const book = readAdventureRules(input.adventureId);
  if (book.revision !== input.revision) throw new RuleConflict('Rules changed. Sync the latest version before saving.');
  const a = input.action;
  const snapshot = workspaceStore.mutateMap((map) => {
    switch (a.kind) {
      case 'create': return createRule(map, a.rule).map;
      case 'update': return updateRule(map, a.ruleId, a.rule).map;
      case 'delete': return deleteRule(map, a.ruleId);
      case 'starter': return mergeStarterRules(map, {rules: PYRATS_RULES, categories: PYRATS_CATEGORIES}).map;
    }
  }, 'system');
  return adventureRuleBook(snapshot.mapData!);
}

export function mountAdventureRules(app: Application, canEdit: (request: Request) => boolean) {
  app.use('/api/play/rules', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!canEdit(req)) {res.status(403).json({error: 'Game Master pairing required.'}); return;}
    next();
  });
  app.get('/api/play/rules', (req,res) => {
    const read = AdventureRuleRead.safeParse(req.query);
    if (!read.success) {res.status(400).json({error: 'Invalid adventure.'}); return;}
    try {res.json(readAdventureRules(read.data.adventureId));}
    catch {res.status(409).json({error: 'Open the matching adventure in HexGames.'});}
  });
  app.post('/api/play/rules', (req,res) => {
    const change = AdventureRuleChange.safeParse(req.body);
    if (!change.success) {res.status(400).json({error: 'Invalid rule change.'}); return;}
    try {res.json(changeAdventureRules(change.data));}
    catch (error) {
      res.status(error instanceof RuleConflict ? 409 : 400)
        .json({error: error instanceof Error ? error.message : 'Invalid rule change.'});
    }
  });
}
