import type { CharacterCondition, CharacterStats, Equipment, GameItem, ItemSlot, MapData, ReferenceCharacter } from '../types';

/**
 * The character sheet, with the same slots, keys and sums as the PyRats app (godot/campaign.gd).
 * DOM-free. `examples/crew-v1.json` holds the expected results and is checked by the tests of both
 * projects: change a rule here only together with PyRats and that file. See docs/crew-format.md.
 */

export const ITEM_SLOTS: ItemSlot[] = ['weapon', 'offhand', 'head', 'charm', 'coat', 'boots', 'belt', 'ring'];
export const SLOT_LABEL: Record<ItemSlot, string> = {
  weapon: 'Weapon',
  offhand: 'Off hand',
  head: 'Head',
  charm: 'Charm',
  coat: 'Coat',
  boots: 'Boots',
  belt: 'Belt',
  ring: 'Ring',
};
export const RARITY_LABEL = ['Common', 'Uncommon', 'Rare', 'Epic', 'Mythic'];
export const USE_LABEL = { heal: 'Heals', courage: 'Restores courage', cure: 'Cures', spend: 'Spent when used' } as const;

type Attribute = 'strength' | 'dexterity' | 'cunning' | 'health';
/** Item bonus key of each base stat. */
const ATTRIBUTE_KEY: Record<Attribute, string> = { strength: 'fuerza', dexterity: 'destreza', cunning: 'astucia', health: 'vida' };

/** key: [label, stat it starts from] */
export const COMBAT: Record<string, [string, Attribute]> = {
  dano: ['Damage', 'strength'],
  defensa: ['Defence', 'dexterity'],
  iniciativa: ['Initiative', 'dexterity'],
  punteria: ['Aim', 'dexterity'],
};
export const SKILLS: Record<string, [string, Attribute]> = {
  abordaje: ['Boarding', 'strength'],
  trepar: ['Climbing', 'strength'],
  sigilo: ['Stealth', 'dexterity'],
  cerraduras: ['Lockpicking', 'dexterity'],
  navegacion: ['Sailing', 'cunning'],
  percepcion: ['Perception', 'cunning'],
  carisma: ['Charisma', 'cunning'],
  curar: ['Healing', 'cunning'],
};
export const STATES: Record<string, string> = {
  envenenado: 'Poisoned',
  aturdido: 'Stunned',
  herido: 'Wounded',
  inspirado: 'Inspired',
  oculto: 'Hidden',
  asustado: 'Scared',
};
/** Every bonus an item can give, with its label. */
export const BONUS_LABEL: Record<string, string> = {
  fuerza: 'Strength',
  destreza: 'Dexterity',
  astucia: 'Cunning',
  vida: 'Health',
  suerte: 'Luck',
  ...Object.fromEntries([...Object.entries(COMBAT), ...Object.entries(SKILLS)].map(([key, [label]]) => [key, label])),
};
export const MAX_TRAINING = 3;
export const BASE_DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];

export const DEFAULT_CONDITION: CharacterCondition = {
  wounds: 0,
  courageSpent: 0,
  xp: 0,
  coins: 20,
  training: {},
  states: [],
  notes: '',
};

const whole = (value: unknown) => Math.max(0, Math.round(Number(value) || 0));

export const conditionOf = (c: Pick<ReferenceCharacter, 'condition'>): CharacterCondition => ({ ...DEFAULT_CONDITION, ...c.condition });

export function normalizeCondition(value: Partial<CharacterCondition>): CharacterCondition {
  const c = { ...DEFAULT_CONDITION, ...value };
  return {
    wounds: whole(c.wounds),
    courageSpent: whole(c.courageSpent),
    xp: whole(c.xp),
    coins: whole(c.coins),
    training: Object.fromEntries(
      Object.entries(c.training).flatMap(([key, points]) =>
        SKILLS[key] && whole(points) > 0 ? [[key, Math.min(MAX_TRAINING, whole(points))]] : []
      )
    ),
    states: [...new Set(c.states.filter((s) => STATES[s]))],
    notes: c.notes.trim().slice(0, 3000),
  };
}

/** Keeps only worn items that exist, fit their slot and are carried. */
export function cleanEquipment(character: Pick<ReferenceCharacter, 'equipment' | 'inventory'>, items: GameItem[]): Equipment | undefined {
  const byId = new Map(items.map((i) => [i.id, i]));
  const kept = ITEM_SLOTS.flatMap((slot) => {
    const id = character.equipment?.[slot];
    return id && byId.get(id)?.slot === slot && character.inventory?.some((e) => e.itemId === id) ? [[slot, id] as const] : [];
  });
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/** Wear a carried item in its own slot, or pass `null` to leave a slot empty. */
export function changeEquipment(map: MapData, characterId: string, slot: ItemSlot, itemId: string | null): MapData {
  const character = map.characters?.find((c) => c.id === characterId);
  if (!character) throw new Error(`Character "${characterId}" not found.`);
  if (itemId) {
    const item = map.items?.find((i) => i.id === itemId);
    if (!item) throw new Error(`Item "${itemId}" not found.`);
    if (item.slot !== slot) throw new Error(`"${item.name}" is not worn in the ${slot} slot.`);
    if (!character.inventory?.some((e) => e.itemId === itemId)) throw new Error(`${character.name} does not carry "${item.name}".`);
  }
  const { [slot]: _previous, ...rest } = character.equipment ?? {};
  const equipment = itemId ? { ...rest, [slot]: itemId } : rest;
  return { ...map, characters: map.characters!.map((c) => (c.id === characterId ? { ...c, equipment } : c)) };
}

export interface SheetValues {
  attributes: Record<Attribute, number>;
  combat: Record<string, number>;
  skills: Record<string, number>;
  life: number;
  maxLife: number;
  courage: number;
  maxCourage: number;
  load: number;
  maxLoad: number;
  xpForNextLevel: number;
  trainingLeft: number;
}

/** Every value PyRats shows, from the stats, what is worn and what was trained. */
export function sheetValues(
  character: Pick<ReferenceCharacter, 'equipment' | 'inventory' | 'condition'> & { stats: CharacterStats },
  items: GameItem[]
): SheetValues {
  const { stats } = character;
  const now = conditionOf(character);
  const byId = new Map(items.map((i) => [i.id, i]));
  const worn = Object.values(cleanEquipment(character, items) ?? {}).map((id) => byId.get(id)!);
  const gear = (key: string) => worn.reduce((sum, item) => sum + (item.bonuses?.[key] ?? 0), 0);
  const attribute = (key: Attribute) => stats[key] + gear(ATTRIBUTE_KEY[key]);
  const within = (value: number, max: number) => Math.min(max, Math.max(0, value));

  const maxLife = Math.max(1, attribute('health'));
  const maxCourage = Math.max(1, attribute('cunning') + stats.level);
  const trained = Object.values(now.training).reduce((sum, points) => sum + points, 0);
  return {
    attributes: { strength: attribute('strength'), dexterity: attribute('dexterity'), cunning: attribute('cunning'), health: attribute('health') },
    combat: Object.fromEntries(Object.entries(COMBAT).map(([key, [, from]]) => [key, attribute(from) + gear(key)])),
    skills: Object.fromEntries(Object.entries(SKILLS).map(([key, [, from]]) => [key, attribute(from) + (now.training[key] ?? 0) + gear(key)])),
    life: within(maxLife - now.wounds, maxLife),
    maxLife,
    courage: within(maxCourage - now.courageSpent, maxCourage),
    maxCourage,
    load: (character.inventory ?? []).reduce((sum, e) => sum + (byId.get(e.itemId)?.weight ?? 1) * e.quantity, 0),
    maxLoad: 15 + 5 * attribute('strength'),
    xpForNextLevel: 100 * stats.level,
    trainingLeft: Math.max(0, 2 * stats.level - trained),
  };
}
