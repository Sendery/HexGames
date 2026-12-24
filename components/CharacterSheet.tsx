import React from 'react';
import type { CharacterCondition, CharacterStats, Equipment, GameItem, InventoryEntry, ItemSlot, ItemUse, ReferenceCharacter } from '../types';
import {
  BASE_DICE,
  BONUS_LABEL,
  COMBAT,
  conditionOf,
  ITEM_SLOTS,
  MAX_TRAINING,
  RARITY_LABEL,
  sheetValues,
  SKILLS,
  SLOT_LABEL,
  STATES,
  USE_LABEL,
} from '../services/characterSheet';
import { Glyph, GlyphName, itemGlyph } from './rpg';
import { CloseIcon, MinusIcon, AddIcon } from './icons';
import { t } from '../i18n';

/** The character sheet shared with the PyRats app: what the cast cards show and what the forms edit. */

const SLOT_GLYPH: Record<ItemSlot, GlyphName> = {
  weapon: 'sword',
  offhand: 'shield',
  head: 'helm',
  charm: 'gem',
  coat: 'armor',
  boots: 'boots',
  belt: 'chest',
  ring: 'ring',
};
/** Same colours as the frames in PyRats. */
const RARITY_DYE = ['#8a7759', '#5f8a35', '#3d7393', '#6f3f72', '#b2740f'];
const labelClass = 'block text-xs text-slate-400 mb-1';
const inputClass = 'w-full px-2.5 py-1.5 text-sm bg-slate-900 border border-slate-800 rounded-md text-slate-100';

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
export const bonusText = (item: GameItem) =>
  Object.entries(item.bonuses ?? {})
    .filter(([, n]) => n)
    .map(([key, n]) => `${t(BONUS_LABEL[key] ?? key)} ${signed(n)}`)
    .join(', ');

const Meter: React.FC<{ label: string; glyph: GlyphName; value: number; max: number; dye: string }> = ({ label, glyph, value, max, dye }) => (
  <div>
    <p className="flex items-center gap-1 text-xs text-slate-300">
      <Glyph name={glyph} className="w-4 h-4" /> {label}
      <span className="ml-auto font-bold tabular-nums text-slate-100">
        {value}/{max}
      </span>
    </p>
    <div role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} className="h-2 mt-0.5 rounded-full bg-slate-700/50 overflow-hidden">
      <div className="h-full rounded-full" style={{ width: `${(100 * value) / max}%`, background: dye }} />
    </div>
  </div>
);

const ItemPicture: React.FC<{ item: GameItem; className: string }> = ({ item, className }) =>
  item.image ? <img src={item.image} alt="" className="w-full h-full object-cover" /> : <Glyph name={itemGlyph(item.name)} className={className} />;

/** Life, courage, worn items and skills on a cast card. */
export const SheetSummary: React.FC<{ character: ReferenceCharacter & { stats: CharacterStats }; items: GameItem[] }> = ({ character, items }) => {
  const values = sheetValues(character, items);
  const now = conditionOf(character);
  const byId = new Map(items.map((i) => [i.id, i]));
  const overloaded = values.load > values.maxLoad;
  return (
    <>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        <Meter label={t('Life')} glyph="health" value={values.life} max={values.maxLife} dye="#a4372a" />
        <Meter label={t('Courage')} glyph="cunning" value={values.courage} max={values.maxCourage} dye="#3d7393" />
      </div>
      {now.states.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t('States')}>
          {now.states.map((state) => (
            <li key={state} className="px-2 py-0.5 text-xs font-bold rounded border border-current text-rose-400">
              {t(STATES[state])}
            </li>
          ))}
        </ul>
      )}
      <ul className="grid grid-cols-8 gap-1.5" aria-label={t('Worn')}>
        {ITEM_SLOTS.map((slot) => {
          const item = byId.get(character.equipment?.[slot] ?? '');
          const title = item ? [`${t(SLOT_LABEL[slot])}: ${item.name}`, bonusText(item)].filter(Boolean).join(' · ') : t('{slot}: empty', { slot: t(SLOT_LABEL[slot]) });
          return (
            <li key={slot} title={title} className="slot aspect-square grid place-items-center overflow-hidden text-[#e8c98f]" style={item && { outline: `2px solid ${RARITY_DYE[item.rarity ?? 0]}` }}>
              {item ? <ItemPicture item={item} className="w-3/4 h-3/4" /> : <Glyph name={SLOT_GLYPH[slot]} className="w-1/2 h-1/2 opacity-30" />}
              <span className="sr-only">{title}</span>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-slate-300 tabular-nums">
        {Object.entries(COMBAT).map(([key, [label]], i) => (
          <React.Fragment key={key}>
            {i > 0 && ' · '}
            {t(label)} <strong className="text-slate-100">{values.combat[key]}</strong>
          </React.Fragment>
        ))}
      </p>
      <details className="relative z-10 text-sm text-slate-300">
        <summary className="cursor-pointer font-bold">{t('Skills')}</summary>
        <dl className="grid grid-cols-2 gap-x-4 mt-1">
          {Object.entries(SKILLS).map(([key, [label]]) => (
            <div key={key} className="flex justify-between border-b border-dotted border-slate-600">
              <dt>
                {t(label)}
                {now.training[key] ? <span className="text-xs text-slate-400"> {'●'.repeat(now.training[key])}</span> : null}
              </dt>
              <dd className="font-bold tabular-nums text-slate-100">{values.skills[key]}</dd>
            </div>
          ))}
        </dl>
      </details>
      <p className="text-xs text-slate-400 tabular-nums">
        {t('{n} coins', { n: now.coins })} · {t('Experience {n}/{max}', { n: now.xp, max: values.xpForNextLevel })} ·{' '}
        <span className={overloaded ? 'font-bold text-rose-400' : ''}>{t('Load {n}/{max}', { n: values.load, max: values.maxLoad })}</span>
      </p>
      {now.notes && <p className="font-serif italic text-sm leading-snug text-slate-300 line-clamp-2">{now.notes}</p>}
    </>
  );
};

/** One of the six dice of the game. An older value such as `2d6` stays selectable. */
export const DieSelect: React.FC<{ value: string; onChange: (die: string) => void }> = ({ value, onChange }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} className="w-full px-2 py-1 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100">
    {[...new Set([...BASE_DICE, value])].map((die) => (
      <option key={die} value={die}>
        {die}
      </option>
    ))}
  </select>
);

/** Worn items, state of play and training in the character form. */
export const SheetFields: React.FC<{
  stats: CharacterStats;
  items: GameItem[];
  inventory: InventoryEntry[];
  equipment: Equipment;
  condition: CharacterCondition;
  /** Wearing something that is not carried yet also puts it in the inventory. */
  onWear: (slot: ItemSlot, itemId: string) => void;
  onCondition: (condition: CharacterCondition) => void;
}> = ({ stats, items, inventory, equipment, condition, onWear, onCondition }) => {
  const values = sheetValues({ stats, inventory, equipment, condition }, items);
  const number = (key: 'wounds' | 'courageSpent' | 'coins' | 'xp', label: string) => (
    <label className="block">
      <span className={labelClass}>{label}</span>
      <input type="number" min={0} value={condition[key]} onChange={(e) => onCondition({ ...condition, [key]: Number(e.target.value) })} className={inputClass} />
    </label>
  );
  const train = (key: string, points: number) => {
    const { [key]: _old, ...rest } = condition.training;
    onCondition({ ...condition, training: points ? { ...rest, [key]: points } : rest });
  };
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="text-sm font-bold text-slate-200 mb-1">{t('Worn')}</legend>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {ITEM_SLOTS.map((slot) => (
            <label key={slot} className="block min-w-0">
              <span className={labelClass}>{t(SLOT_LABEL[slot])}</span>
              <select value={equipment[slot] ?? ''} onChange={(e) => onWear(slot, e.target.value)} className={inputClass}>
                <option value="">{t('Nothing')}</option>
                {items
                  .filter((i) => i.slot === slot)
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {[i.name, bonusText(i)].filter(Boolean).join(' · ')}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-bold text-slate-200 mb-1">{t('Right now')}</legend>
        <p className="text-sm text-slate-300 mb-2 tabular-nums">
          {t('Life')} {values.life}/{values.maxLife} · {t('Courage')} {values.courage}/{values.maxCourage}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {number('wounds', t('Wounds'))}
          {number('courageSpent', t('Courage spent'))}
          {number('coins', t('Coins'))}
          {number('xp', t('Experience'))}
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2" role="group" aria-label={t('States')}>
          {Object.entries(STATES).map(([key, label]) => {
            const on = condition.states.includes(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => onCondition({ ...condition, states: on ? condition.states.filter((s) => s !== key) : [...condition.states, key] })}
                className={`px-2.5 py-1 text-sm rounded-md border ${on ? 'bg-sky-900/60 border-sky-600 text-white' : 'border-slate-700 text-slate-300 hover:text-white'}`}
              >
                {t(label)}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-bold text-slate-200 mb-1">
          {t('Training')} <span className="font-normal text-slate-400">{t('{n} points left', { n: values.trainingLeft })}</span>
        </legend>
        <div className="grid sm:grid-cols-2 gap-x-6">
          {Object.entries(SKILLS).map(([key, [label]]) => {
            const points = condition.training[key] ?? 0;
            return (
              <div key={key} className="flex items-center gap-1 text-sm text-slate-300">
                <span className="flex-grow">
                  {t(label)} <strong className="tabular-nums text-slate-100">{values.skills[key]}</strong>
                </span>
                <button type="button" disabled={!points} onClick={() => train(key, points - 1)} aria-label={t('Less {skill}', { skill: t(label) })} className="p-1.5 disabled:opacity-30">
                  <MinusIcon />
                </button>
                <span className="w-9 text-center tabular-nums">
                  {points}/{MAX_TRAINING}
                </span>
                <button
                  type="button"
                  disabled={points >= MAX_TRAINING || !values.trainingLeft}
                  onClick={() => train(key, points + 1)}
                  aria-label={t('More {skill}', { skill: t(label) })}
                  className="p-1.5 disabled:opacity-30"
                >
                  <AddIcon />
                </button>
              </div>
            );
          })}
        </div>
      </fieldset>
      <label className="block">
        <span className={labelClass}>{t('Sheet notes')}</span>
        <textarea rows={2} maxLength={3000} value={condition.notes} onChange={(e) => onCondition({ ...condition, notes: e.target.value })} className={inputClass} />
      </label>
    </div>
  );
};

export interface ItemSheet {
  slot: ItemSlot | null;
  rarity: number;
  bonuses: Record<string, number>;
  weight: number;
  use: ItemUse | null;
  kidText: string;
}
export const itemSheet = (item: GameItem | null): ItemSheet => ({
  slot: item?.slot ?? null,
  rarity: item?.rarity ?? 0,
  bonuses: item?.bonuses ?? {},
  weight: item?.weight ?? 1,
  use: item?.use ?? null,
  kidText: item?.kidText ?? '',
});

/** How an item is worn or used, in the item form. */
export const ItemSheetFields: React.FC<{ value: ItemSheet; onChange: (value: ItemSheet) => void }> = ({ value, onChange }) => {
  const set = (patch: Partial<ItemSheet>) => onChange({ ...value, ...patch });
  const setBonus = (key: string, n: number) => set({ bonuses: { ...value.bonuses, [key]: n } });
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-bold text-slate-200 mb-1">{t('On the character sheet')}</legend>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <label className="block">
          <span className={labelClass}>{t('Worn on')}</span>
          <select value={value.slot ?? ''} onChange={(e) => set({ slot: (e.target.value || null) as ItemSlot | null })} className={inputClass}>
            <option value="">{t('Not worn')}</option>
            {ITEM_SLOTS.map((slot) => (
              <option key={slot} value={slot}>
                {t(SLOT_LABEL[slot])}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>{t('Rarity')}</span>
          <select value={value.rarity} onChange={(e) => set({ rarity: Number(e.target.value) })} className={inputClass}>
            {RARITY_LABEL.map((label, i) => (
              <option key={label} value={i}>
                {t(label)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>{t('Weight')}</span>
          <input type="number" min={0} max={999} value={value.weight} onChange={(e) => set({ weight: Number(e.target.value) })} className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>{t('When used')}</span>
          <span className="flex gap-1">
            <select
              value={value.use?.kind ?? ''}
              onChange={(e) => set({ use: e.target.value ? { kind: e.target.value as ItemUse['kind'], amount: value.use?.amount ?? 0 } : null })}
              className={inputClass}
            >
              <option value="">{t('Nothing')}</option>
              {Object.entries(USE_LABEL).map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {t(label)}
                </option>
              ))}
            </select>
            {(value.use?.kind === 'heal' || value.use?.kind === 'courage') && (
              <input
                type="number"
                min={0}
                max={999}
                aria-label={t('Amount')}
                value={value.use.amount}
                onChange={(e) => set({ use: { ...value.use!, amount: Number(e.target.value) } })}
                className={`${inputClass} !w-16`}
              />
            )}
          </span>
        </label>
      </div>
      <div>
        <span className={labelClass}>{t('Bonuses while worn')}</span>
        <div className="flex flex-wrap gap-2">
          {Object.entries(value.bonuses).map(([key, n]) => (
            <span key={key} className="flex items-center gap-1 text-sm text-slate-200">
              {t(BONUS_LABEL[key] ?? key)}
              <input
                type="number"
                min={-99}
                max={99}
                aria-label={t(BONUS_LABEL[key] ?? key)}
                value={n}
                onChange={(e) => setBonus(key, Number(e.target.value))}
                className={`${inputClass} !w-16`}
              />
              <button
                type="button"
                aria-label={t('Remove {name}', { name: t(BONUS_LABEL[key] ?? key) })}
                onClick={() => set({ bonuses: Object.fromEntries(Object.entries(value.bonuses).filter(([k]) => k !== key)) })}
                className="p-1"
              >
                <CloseIcon className="w-3 h-3" />
              </button>
            </span>
          ))}
          <select value="" aria-label={t('Add a bonus')} onChange={(e) => setBonus(e.target.value, 1)} className={`${inputClass} !w-auto`}>
            <option value="">{t('Add a bonus')}</option>
            {Object.entries(BONUS_LABEL)
              .filter(([key]) => !(key in value.bonuses))
              .map(([key, label]) => (
                <option key={key} value={key}>
                  {t(label)}
                </option>
              ))}
          </select>
        </div>
      </div>
      <label className="block">
        <span className={labelClass}>{t('Short sentence for the player')}</span>
        <input value={value.kidText} maxLength={400} onChange={(e) => set({ kidText: e.target.value })} className={inputClass} />
      </label>
    </fieldset>
  );
};
