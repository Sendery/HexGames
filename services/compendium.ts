import {
  CharacterStats,
  CompendiumFilters,
  GameItem,
  GameRule,
  InventoryEntry,
  MapData,
  ReferenceCharacter,
  RuleCategory,
} from '../types';
import { BONUS_LABEL, cleanEquipment, RARITY_LABEL, SLOT_LABEL, USE_LABEL } from './characterSheet';

/**
 * Compendium (items and rules) and character sheets (stats, inventory).
 * DOM-free: used by the browser and by the MCP tools. Every function returns a new MapData.
 */

export const newCompendiumId = (prefix: 'item' | 'rule' | 'rcat') =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const DEFAULT_CHARACTER_STATS: CharacterStats = {
  level: 1,
  health: 5,
  strength: 1,
  dexterity: 1,
  cunning: 1,
  baseDie: 'd6',
};

export const STAT_KEYS: (keyof Omit<CharacterStats, 'baseDie'>)[] = ['level', 'health', 'strength', 'dexterity', 'cunning'];

/** Tags are short lowercase labels without surrounding spaces. */
export const normalizeTag = (tag: string) => tag.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 40);

const uniq = <T,>(list: T[]) => [...new Set(list)];

// ---------------------------------------------------------------------------- items

/** `null` clears the slot or the use. */
export type ItemInput = Omit<GameItem, 'id' | 'tags' | 'slot' | 'use'> & {
  tags?: string[];
  slot?: GameItem['slot'] | null;
  use?: GameItem['use'] | null;
};

const cleanItem = (item: ItemInput & Pick<GameItem, 'id'>): GameItem => ({
  ...item,
  slot: item.slot ?? undefined,
  use: item.use ?? undefined,
  kidText: item.kidText?.trim() || undefined,
  bonuses: item.bonuses && Object.fromEntries(Object.entries(item.bonuses).filter(([, n]) => n !== 0)),
  name: item.name.trim().slice(0, 120) || 'Item',
  description: item.description?.trim() || undefined,
  image: item.image?.trim() || undefined,
  price: item.price === undefined || Number.isNaN(item.price) ? undefined : Math.max(0, item.price),
  minLevel: item.minLevel === undefined || Number.isNaN(item.minLevel) ? undefined : Math.max(0, Math.round(item.minLevel)),
  tags: uniq((item.tags || []).map(normalizeTag).filter(Boolean)),
  ruleIds: item.ruleIds?.length ? uniq(item.ruleIds) : undefined,
});

/** New tags used by an item are added to the tag list automatically. */
const withTags = (map: MapData, tags: string[]): string[] => uniq([...(map.itemTags || []), ...tags]);

export function createItem(map: MapData, input: ItemInput): { map: MapData; item: GameItem } {
  const item = cleanItem({ ...input, id: newCompendiumId('item'), tags: input.tags || [] });
  assertRulesExist(map, item.ruleIds);
  return { map: { ...map, items: [...(map.items || []), item], itemTags: withTags(map, item.tags) }, item };
}

export function updateItem(map: MapData, itemId: string, patch: Partial<ItemInput>): { map: MapData; item: GameItem } {
  const items = map.items || [];
  const existing = items.find((i) => i.id === itemId);
  if (!existing) throw new Error(`Item "${itemId}" not found.`);
  const item = cleanItem({ ...existing, ...patch, id: existing.id, tags: patch.tags ?? existing.tags });
  assertRulesExist(map, item.ruleIds);
  return {
    map: { ...map, items: items.map((i) => (i.id === itemId ? item : i)), itemTags: withTags(map, item.tags) },
    item,
  };
}

/** Deletes the item and removes it from every inventory. */
export function deleteItem(map: MapData, itemId: string): MapData {
  if (!(map.items || []).some((i) => i.id === itemId)) throw new Error(`Item "${itemId}" not found.`);
  return {
    ...map,
    items: (map.items || []).filter((i) => i.id !== itemId),
    characters: (map.characters || []).map((c) =>
      c.inventory?.some((e) => e.itemId === itemId)
        ? { ...c, inventory: c.inventory.filter((e) => e.itemId !== itemId) }
        : c
    ),
  };
}

export function addItemTag(map: MapData, tag: string): MapData {
  const clean = normalizeTag(tag);
  if (!clean) throw new Error('The tag is empty.');
  return { ...map, itemTags: withTags(map, [clean]) };
}

/** Removes the tag from the list and from every item. */
export function deleteItemTag(map: MapData, tag: string): MapData {
  const clean = normalizeTag(tag);
  return {
    ...map,
    itemTags: (map.itemTags || []).filter((t) => t !== clean),
    items: (map.items || []).map((i) => (i.tags.includes(clean) ? { ...i, tags: i.tags.filter((t) => t !== clean) } : i)),
  };
}

export function renameItemTag(map: MapData, from: string, to: string): MapData {
  const a = normalizeTag(from);
  const b = normalizeTag(to);
  if (!b) throw new Error('The new tag is empty.');
  if (!(map.itemTags || []).includes(a)) throw new Error(`Tag "${from}" not found.`);
  return {
    ...map,
    itemTags: uniq((map.itemTags || []).map((t) => (t === a ? b : t))),
    items: (map.items || []).map((i) => (i.tags.includes(a) ? { ...i, tags: uniq(i.tags.map((t) => (t === a ? b : t))) } : i)),
  };
}

export function filterItems(items: GameItem[], filters: Pick<CompendiumFilters, 'search' | 'itemTag'>): GameItem[] {
  const q = filters.search.trim().toLowerCase();
  return items.filter(
    (i) =>
      (!filters.itemTag || i.tags.includes(filters.itemTag)) &&
      (!q || `${i.name} ${i.description ?? ''} ${i.tags.join(' ')}`.toLowerCase().includes(q))
  );
}

// ---------------------------------------------------------------------------- rules

export type RuleInput = Omit<GameRule, 'id' | 'categoryIds' | 'examples' | 'images' | 'isActive'> &
  Partial<Pick<GameRule, 'categoryIds' | 'examples' | 'images' | 'isActive'>>;

function assertRulesExist(map: MapData, ruleIds: string[] | undefined) {
  const known = new Set((map.rules || []).map((r) => r.id));
  const missing = (ruleIds || []).filter((id) => !known.has(id));
  if (missing.length) throw new Error(`Unknown rule(s): ${missing.join(', ')}.`);
}

function assertCategoriesExist(map: MapData, categoryIds: string[]) {
  const known = new Set((map.ruleCategories || []).map((c) => c.id));
  const missing = categoryIds.filter((id) => !known.has(id));
  if (missing.length) throw new Error(`Unknown rule categor${missing.length > 1 ? 'ies' : 'y'}: ${missing.join(', ')}.`);
}

const cleanRule = (rule: GameRule): GameRule => ({
  ...rule,
  name: rule.name.trim().slice(0, 120) || 'Rule',
  description: rule.description.trim(),
  categoryIds: uniq(rule.categoryIds),
  examples: rule.examples.map((e) => e.trim()).filter(Boolean),
  images: rule.images.map((e) => e.trim()).filter(Boolean),
});

export function createRule(map: MapData, input: RuleInput): { map: MapData; rule: GameRule } {
  const rule = cleanRule({
    id: newCompendiumId('rule'),
    name: input.name,
    description: input.description ?? '',
    categoryIds: input.categoryIds ?? [],
    examples: input.examples ?? [],
    images: input.images ?? [],
    isActive: input.isActive ?? true,
  });
  assertCategoriesExist(map, rule.categoryIds);
  return { map: { ...map, rules: [...(map.rules || []), rule] }, rule };
}

export function updateRule(map: MapData, ruleId: string, patch: Partial<RuleInput>): { map: MapData; rule: GameRule } {
  const rules = map.rules || [];
  const existing = rules.find((r) => r.id === ruleId);
  if (!existing) throw new Error(`Rule "${ruleId}" not found.`);
  const rule = cleanRule({ ...existing, ...patch, id: existing.id } as GameRule);
  assertCategoriesExist(map, rule.categoryIds);
  return { map: { ...map, rules: rules.map((r) => (r.id === ruleId ? rule : r)) }, rule };
}

/** Deletes the rule and removes it from items that referenced it. */
export function deleteRule(map: MapData, ruleId: string): MapData {
  if (!(map.rules || []).some((r) => r.id === ruleId)) throw new Error(`Rule "${ruleId}" not found.`);
  return {
    ...map,
    rules: (map.rules || []).filter((r) => r.id !== ruleId),
    items: (map.items || []).map((i) =>
      i.ruleIds?.includes(ruleId) ? { ...i, ruleIds: i.ruleIds.filter((id) => id !== ruleId) } : i
    ),
  };
}

export function createRuleCategory(map: MapData, name: string): { map: MapData; category: RuleCategory } {
  const clean = name.trim().slice(0, 60);
  if (!clean) throw new Error('The category name is empty.');
  const existing = (map.ruleCategories || []).find((c) => c.name.toLowerCase() === clean.toLowerCase());
  if (existing) return { map, category: existing };
  const category = { id: newCompendiumId('rcat'), name: clean };
  return { map: { ...map, ruleCategories: [...(map.ruleCategories || []), category] }, category };
}

export function renameRuleCategory(map: MapData, categoryId: string, name: string): MapData {
  const clean = name.trim().slice(0, 60);
  if (!clean) throw new Error('The category name is empty.');
  if (!(map.ruleCategories || []).some((c) => c.id === categoryId)) throw new Error(`Category "${categoryId}" not found.`);
  return { ...map, ruleCategories: (map.ruleCategories || []).map((c) => (c.id === categoryId ? { ...c, name: clean } : c)) };
}

/** Deletes the category and removes it from every rule. */
export function deleteRuleCategory(map: MapData, categoryId: string): MapData {
  if (!(map.ruleCategories || []).some((c) => c.id === categoryId)) throw new Error(`Category "${categoryId}" not found.`);
  return {
    ...map,
    ruleCategories: (map.ruleCategories || []).filter((c) => c.id !== categoryId),
    rules: (map.rules || []).map((r) =>
      r.categoryIds.includes(categoryId) ? { ...r, categoryIds: r.categoryIds.filter((id) => id !== categoryId) } : r
    ),
  };
}

/** Adds the starter rules and categories that the map does not have yet (by id). */
export function mergeStarterRules(
  map: MapData,
  starter: { rules: GameRule[]; categories: RuleCategory[] }
): { map: MapData; addedRules: number; addedCategories: number } {
  const ruleIds = new Set((map.rules || []).map((r) => r.id));
  const catIds = new Set((map.ruleCategories || []).map((c) => c.id));
  const newCats = starter.categories.filter((c) => !catIds.has(c.id));
  const newRules = starter.rules.filter((r) => !ruleIds.has(r.id));
  return {
    map: {
      ...map,
      ruleCategories: [...(map.ruleCategories || []), ...newCats],
      rules: [...(map.rules || []), ...newRules.map((r) => ({ ...r, examples: [...r.examples], images: [...r.images] }))],
    },
    addedRules: newRules.length,
    addedCategories: newCats.length,
  };
}

export function filterRules(
  rules: GameRule[],
  filters: Pick<CompendiumFilters, 'search' | 'ruleCategoryId' | 'ruleStatus'>
): GameRule[] {
  const q = filters.search.trim().toLowerCase();
  return rules.filter(
    (r) =>
      (!filters.ruleCategoryId || r.categoryIds.includes(filters.ruleCategoryId)) &&
      (filters.ruleStatus === 'all' || (filters.ruleStatus === 'active') === r.isActive) &&
      (!q || `${r.name} ${r.description} ${r.examples.join(' ')}`.toLowerCase().includes(q))
  );
}

// ---------------------------------------------------------------------------- character sheets

export const normalizeStats = (stats: Partial<CharacterStats> | undefined): CharacterStats => {
  const base = { ...DEFAULT_CHARACTER_STATS, ...(stats || {}) };
  const out = { ...base };
  for (const key of STAT_KEYS) out[key] = Math.max(key === 'level' ? 1 : 0, Math.round(Number(base[key]) || 0));
  out.baseDie = /^\d{0,2}d\d{1,3}([+-]\d{1,3})?$/i.test(String(base.baseDie).trim())
    ? String(base.baseDie).trim().toLowerCase()
    : DEFAULT_CHARACTER_STATS.baseDie;
  return out;
};

const mapCharacter = (map: MapData, characterId: string, fn: (c: ReferenceCharacter) => ReferenceCharacter): MapData => {
  const list = map.characters || [];
  if (!list.some((c) => c.id === characterId)) throw new Error(`Character "${characterId}" not found.`);
  return { ...map, characters: list.map((c) => (c.id === characterId ? fn(c) : c)) };
};

/** Adds `quantity` of an item (a negative quantity takes items away; 0 or less removes the entry). */
export function changeInventory(map: MapData, characterId: string, itemId: string, quantity: number): MapData {
  if (!(map.items || []).some((i) => i.id === itemId)) throw new Error(`Item "${itemId}" not found.`);
  return mapCharacter(map, characterId, (c) => {
    const inv = c.inventory || [];
    const current = inv.find((e) => e.itemId === itemId)?.quantity ?? 0;
    const next = current + Math.round(quantity);
    const rest = inv.filter((e) => e.itemId !== itemId);
    return { ...c, inventory: next > 0 ? [...rest, { itemId, quantity: next }] : rest };
  });
}

export function setInventory(map: MapData, characterId: string, inventory: InventoryEntry[]): MapData {
  const known = new Set((map.items || []).map((i) => i.id));
  const missing = inventory.filter((e) => !known.has(e.itemId)).map((e) => e.itemId);
  if (missing.length) throw new Error(`Unknown item(s): ${missing.join(', ')}.`);
  const merged = new Map<string, number>();
  for (const e of inventory) merged.set(e.itemId, (merged.get(e.itemId) ?? 0) + Math.round(e.quantity));
  return mapCharacter(map, characterId, (c) => ({
    ...c,
    inventory: [...merged].filter(([, q]) => q > 0).map(([itemId, quantity]) => ({ itemId, quantity })),
  }));
}

export function getInventoryDetails(map: MapData, character: ReferenceCharacter) {
  const items = new Map((map.items || []).map((i) => [i.id, i]));
  return (character.inventory || []).flatMap((e) => {
    const item = items.get(e.itemId);
    return item ? [{ item, quantity: e.quantity }] : [];
  });
}

/** Total price of what a character carries (items without a price count as 0). */
export const inventoryValue = (map: MapData, character: ReferenceCharacter) =>
  getInventoryDetails(map, character).reduce((sum, { item, quantity }) => sum + (item.price ?? 0) * quantity, 0);

export function findCharactersWithItem(map: MapData, itemId: string) {
  return (map.characters || []).flatMap((c) => {
    const entry = c.inventory?.find((e) => e.itemId === itemId);
    return entry ? [{ character: c, quantity: entry.quantity }] : [];
  });
}

// ---------------------------------------------------------------------------- export

export function generateCompendiumMarkdown(map: MapData): string {
  const lines: string[] = [`# ${map.name?.trim() || 'Hex map'}: Compendium`, ''];
  const items = map.items || [];
  const rules = map.rules || [];
  const cats = new Map((map.ruleCategories || []).map((c) => [c.id, c.name]));
  const ruleNames = new Map(rules.map((r) => [r.id, r.name]));
  lines.push('## Items', '');
  if (!items.length) lines.push('_No items._', '');
  for (const i of [...items].sort((a, b) => a.name.localeCompare(b.name))) {
    const meta = [
      i.price !== undefined ? `price ${i.price}` : '',
      i.minLevel !== undefined ? `level ${i.minLevel}+` : '',
      i.slot ? SLOT_LABEL[i.slot].toLowerCase() : '',
      i.rarity ? RARITY_LABEL[i.rarity].toLowerCase() : '',
      ...Object.entries(i.bonuses ?? {}).map(([key, n]) => `${BONUS_LABEL[key] ?? key} ${n > 0 ? '+' : ''}${n}`),
      i.use ? `${USE_LABEL[i.use.kind].toLowerCase()}${i.use.amount ? ` ${i.use.amount}` : ''}` : '',
      i.tags.length ? i.tags.map((t) => `\`${t}\``).join(' ') : '',
    ].filter(Boolean);
    lines.push(`### ${i.name}`, '');
    if (meta.length) lines.push(meta.join(' · '), '');
    if (i.description) lines.push(i.description, '');
    if (i.ruleIds?.length) lines.push(`Rules: ${i.ruleIds.map((id) => ruleNames.get(id) ?? id).join(', ')}`, '');
  }
  const characters = (map.characters || []).filter((c) => c.stats || c.inventory?.length);
  if (characters.length) {
    lines.push('## Character sheets', '');
    for (const c of characters) {
      lines.push(`### ${c.name}${c.role ? ` (${c.role})` : ''}`, '');
      if (c.stats) {
        const s = c.stats;
        lines.push(
          `Level ${s.level} · Health ${s.health} · Strength ${s.strength} · Dexterity ${s.dexterity} · Cunning ${s.cunning} · Base die ${s.baseDie}`,
          ''
        );
      }
      const worn = Object.values(cleanEquipment(c, items) ?? {}).map((id) => items.find((i) => i.id === id)!.name);
      if (worn.length) lines.push(`Worn: ${worn.join(', ')}`, '');
      const inv = getInventoryDetails(map, c);
      if (inv.length) lines.push(`Inventory: ${inv.map(({ item, quantity }) => `${item.name} ×${quantity}`).join(', ')}`, '');
    }
  }
  lines.push('## Rules', '');
  if (!rules.length) lines.push('_No rules._', '');
  for (const active of [true, false]) {
    const group = rules.filter((r) => r.isActive === active);
    if (!group.length) continue;
    lines.push(`### ${active ? 'Active rules' : 'Inactive rules'}`, '');
    for (const r of group) {
      const catNames = r.categoryIds.map((id) => cats.get(id)).filter(Boolean);
      lines.push(`#### ${r.name}${catNames.length ? ` (${catNames.join(', ')})` : ''}`, '');
      if (r.description) lines.push(r.description, '');
      for (const ex of r.examples) lines.push(`- ${ex}`);
      if (r.examples.length) lines.push('');
    }
  }
  return lines.join('\n');
}
