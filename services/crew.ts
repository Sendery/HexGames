import PYRATS_ITEMS from '../data/pyratsItems.json';
import { REGION_COLOR_PALETTE } from '../constants';
import type { CharacterStats, GameItem, ItemSlot, ItemUse, MapData, ReferenceCharacter } from '../types';
import { BASE_DICE, cleanEquipment, conditionOf, normalizeCondition } from './characterSheet';
import { normalizeStats } from './compendium';

/**
 * The crew: the characters with a sheet and what they carry, in the format HexGames and PyRats share
 * (docs/crew-format.md). DOM-free.
 */

export const CREW_FORMAT = 'hexgames-pyrats-crew';

export interface CrewItem {
  id: string;
  name: string;
  description: string;
  kidText: string;
  slot: ItemSlot | null;
  rarity: number;
  bonuses: Record<string, number>;
  weight: number;
  price: number;
  use: ItemUse | null;
  /** Number of the PyRats illustration, or -1. */
  art: number;
}

export interface CrewMember {
  id: string;
  name: string;
  role: string;
  player: string;
  opponent: boolean;
  /** Number of the PyRats portrait, or -1. */
  portrait: number;
  stats: CharacterStats;
  equipment: Partial<Record<ItemSlot, string>>;
  inventory: { itemId: string; quantity: number }[];
  condition: ReturnType<typeof conditionOf>;
}

export interface Crew {
  format: typeof CREW_FORMAT;
  version: 1;
  characters: CrewMember[];
  items: CrewItem[];
}

const itemArt = (art: number) => `/pyrats/items/${art}.webp`;
const crewArt = (portrait: number) => `/pyrats/crew/${portrait}.webp`;
const artNumber = (url: string | undefined, folder: string) => {
  const found = url?.match(new RegExp(`^/pyrats/${folder}/(\\d+)\\.webp$`));
  return found ? Number(found[1]) : -1;
};

/** PyRats rolls a single die. "2d8+1" travels as d8, and stays as it was here. */
const sharedDie = (die: string) => {
  const faces = `d${die.match(/d(\d+)/i)?.[1]}`;
  return BASE_DICE.includes(faces) ? faces : 'd6';
};

export function buildCrew(map: MapData): Crew {
  const items = map.items ?? [];
  const known = new Set(items.map((i) => i.id));
  const characters = (map.characters ?? []).flatMap((c): CrewMember[] => {
    if (!c.stats) return [];
    const inventory = (c.inventory ?? []).filter((e) => known.has(e.itemId)).map(({ itemId, quantity }) => ({ itemId, quantity }));
    return [
      {
        id: c.id,
        name: c.name,
        role: c.role ?? '',
        player: c.player ?? '',
        opponent: c.opponent ?? false,
        portrait: artNumber(c.defaultGifUrl, 'crew'),
        stats: { ...c.stats, level: Math.max(1, c.stats.level), baseDie: sharedDie(c.stats.baseDie) },
        equipment: cleanEquipment(c, items) ?? {},
        inventory,
        condition: conditionOf(c),
      },
    ];
  });
  const carried = new Set(characters.flatMap((c) => c.inventory.map((e) => e.itemId)));
  return {
    format: CREW_FORMAT,
    version: 1,
    characters,
    items: items
      .filter((i) => carried.has(i.id))
      .map((i) => ({
        id: i.id,
        name: i.name,
        description: i.description ?? '',
        kidText: i.kidText ?? '',
        slot: i.slot ?? null,
        rarity: i.rarity ?? 0,
        bonuses: i.bonuses ?? {},
        weight: i.weight ?? 1,
        price: i.price ?? 0,
        use: i.use ?? null,
        art: artNumber(i.image, 'items'),
      })),
  };
}

/**
 * Adds or updates the characters and items of `crew`. Characters are matched by id, and by name the
 * first time. Nothing is deleted, and what PyRats does not know (voice, images, dialogues, tags) stays.
 */
export function mergeCrew(map: MapData, crew: Crew): MapData {
  const items = [...(map.items ?? [])];
  for (const incoming of crew.items) {
    const at = items.findIndex((i) => i.id === incoming.id);
    const old: GameItem | undefined = items[at];
    const next: GameItem = {
      ...old,
      id: incoming.id,
      name: incoming.name,
      description: incoming.description || undefined,
      kidText: incoming.kidText || undefined,
      slot: incoming.slot ?? undefined,
      rarity: incoming.rarity,
      bonuses: incoming.bonuses,
      weight: incoming.weight,
      price: incoming.price,
      use: incoming.use ?? undefined,
      image: old?.image ?? (incoming.art >= 0 ? itemArt(incoming.art) : undefined),
      tags: old?.tags ?? ['pyrats'],
    };
    if (old) items[at] = next;
    else items.push(next);
  }

  const characters = [...(map.characters ?? [])];
  const incomingIds = new Set(crew.characters.map((c) => c.id));
  for (const incoming of crew.characters) {
    let at = characters.findIndex((c) => c.id === incoming.id);
    if (at < 0) {
      const name = incoming.name.trim().toLowerCase();
      at = characters.findIndex((c) => !incomingIds.has(c.id) && c.name.trim().toLowerCase() === name);
    }
    const old: ReferenceCharacter | undefined = characters[at];
    const sameDie = old?.stats && sharedDie(old.stats.baseDie) === incoming.stats.baseDie;
    const next: ReferenceCharacter = {
      voiceName: 'Kore',
      ...old,
      color: old?.color ?? REGION_COLOR_PALETTE[characters.length % REGION_COLOR_PALETTE.length],
      id: old?.id ?? incoming.id,
      name: incoming.name,
      role: incoming.role || undefined,
      player: incoming.player || undefined,
      opponent: incoming.opponent || undefined,
      defaultGifUrl: old?.defaultGifUrl ?? (incoming.portrait >= 0 ? crewArt(incoming.portrait) : undefined),
      stats: normalizeStats({ ...incoming.stats, baseDie: sameDie ? old.stats!.baseDie : incoming.stats.baseDie }),
      inventory: incoming.inventory,
      condition: normalizeCondition(incoming.condition),
    };
    next.equipment = cleanEquipment({ equipment: incoming.equipment, inventory: incoming.inventory }, items);
    if (old) characters[at] = next;
    else characters.push(next);
  }
  const usesTag = items.some((i) => i.tags.includes('pyrats'));
  return {
    ...map,
    items,
    characters,
    itemTags: usesTag ? [...new Set([...(map.itemTags ?? []), 'pyrats'])] : map.itemTags,
  };
}

/** The crew a new PyRats campaign starts with, and its whole hold. Existing entries are not touched. */
export function starterCrew(map: MapData): MapData {
  const member = (
    portrait: number,
    name: string,
    role: string,
    player: string,
    stats: CharacterStats,
    worn: Partial<Record<ItemSlot, string>>
  ): CrewMember => ({
    id: `pyrats-crew-${portrait}`,
    name,
    role,
    player,
    opponent: portrait === 2,
    portrait,
    stats,
    equipment: worn,
    inventory: PYRATS_ITEMS.filter((i) => i.owner === portrait).map((i) => ({ itemId: i.id, quantity: i.count })),
    condition: conditionOf({}),
  });
  const s = (strength: number, dexterity: number, cunning: number, health: number, level: number, baseDie: string) => ({
    strength, dexterity, cunning, health, level, baseDie,
  });
  const crew = [
    member(0, 'Capitana Whiskers', 'Rata Pirata Heroica', 'Jugador 1', s(3, 4, 2, 8, 2, 'd6'), { weapon: 'pyrats-0', boots: 'pyrats-23', coat: 'pyrats-19' }),
    member(1, 'Grumete Bigotes', 'Explorador Ratero', 'Jugador 2', s(2, 5, 3, 6, 1, 'd6'), { weapon: 'pyrats-1', coat: 'pyrats-21' }),
    member(2, 'Barón Colmillos', 'Corsario rival', '', s(4, 3, 5, 10, 3, 'd8'), { head: 'pyrats-5' }),
  ];
  const known = new Set((map.items ?? []).map((i) => i.id));
  const has = (c: CrewMember) =>
    map.characters?.some((o) => o.id === c.id || (Boolean(o.stats) && o.name.trim().toLowerCase() === c.name.toLowerCase()));
  return mergeCrew(map, {
    format: CREW_FORMAT,
    version: 1,
    characters: crew.filter((c) => !has(c)),
    items: PYRATS_ITEMS.filter((i) => !known.has(i.id)).map(({ count: _count, owner: _owner, ...i }) => ({
      ...i,
      slot: (i.slot ?? null) as ItemSlot | null,
      bonuses: i.bonuses as unknown as Record<string, number>,
      use: (i.use ?? null) as ItemUse | null,
    })),
  });
}
