import React from 'react';
import { AnnotationCategory, EventStatus } from '../types';
import { GLYPHS, GlyphName } from './icons/glyphs';
import { t } from '../i18n';

/** Shared pieces of the "Game Master's table" look (see docs/ui-rpg.md and index.css). */

export type { GlyphName };

export const Glyph: React.FC<{ name: GlyphName; className?: string }> = ({ name, className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 512 512"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
    // Static path data from our own generated file, never user content.
    dangerouslySetInnerHTML={{ __html: GLYPHS[name] }}
  />
);

/** Dyed wax per event category. Kept apart from CATEGORY styles, which also colour the board. */
export const CATEGORY_WAX: Record<AnnotationCategory, { wax: string; glyph: GlyphName }> = {
  [AnnotationCategory.Interest]: { wax: '#2f5f80', glyph: 'interest' },
  [AnnotationCategory.Resource]: { wax: '#4c7a3f', glyph: 'resource' },
  [AnnotationCategory.Enemy]: { wax: '#a02c22', glyph: 'enemy' },
  [AnnotationCategory.Terrain]: { wax: '#7c5430', glyph: 'terrain' },
  [AnnotationCategory.Objective]: { wax: '#6f3f72', glyph: 'objective' },
  [AnnotationCategory.Danger]: { wax: '#b2740f', glyph: 'danger' },
};

export const CategorySeal: React.FC<{ category: AnnotationCategory; className?: string; off?: boolean }> = ({
  category,
  className = '',
  off,
}) => {
  const { wax, glyph } = CATEGORY_WAX[category];
  return (
    <span className={`seal ${off ? 'seal-off' : ''} ${className}`} style={{ '--wax': wax } as React.CSSProperties} aria-hidden="true">
      <Glyph name={glyph} />
    </span>
  );
};

/** Wool dyes for story threads: readable on linen, unlike the neon region colours. */
export const WOOL = ['#2f5f80', '#a4372a', '#b57a14', '#54743a', '#6f3f72', '#2f776d', '#b3561f', '#6b4a2c'];
export const wool = (index: number) => WOOL[index % WOOL.length];

/** Status colours in the same dyes as the seals. */
export const STATUS_DYE: Record<EventStatus, string> = {
  scheduled: '#3d7393',
  active: '#5f8a35',
  resolved: '#8a7759',
  cancelled: '#a4372a',
};

/** Pick an event category by its seal. */
export const SealPicker: React.FC<{ value: AnnotationCategory; onChange: (c: AnnotationCategory) => void; label: string }> = ({
  value,
  onChange,
  label,
}) => (
  <div role="radiogroup" aria-label={label} className="grid grid-cols-6 gap-1">
    {Object.values(AnnotationCategory).map((cat) => {
      const on = cat === value;
      return (
        <button
          key={cat}
          type="button"
          role="radio"
          aria-checked={on}
          onClick={() => onChange(cat)}
          className={`flex flex-col items-center gap-1 px-0.5 py-1.5 rounded-md text-xs leading-tight text-center ${
            on ? 'font-bold text-slate-50 bg-sky-950 ring-2 ring-sky-500' : 'text-slate-400 hover:bg-slate-800/60'
          }`}
        >
          <CategorySeal category={cat} className="!w-9 !h-9" off={!on} />
          {t(cat)}
        </button>
      );
    })}
  </div>
);

const ITEM_GLYPHS: [RegExp, GlyphName][] = [
  [/espad|sword|daga|dagger|cuchill|blade/i, 'sword'],
  [/escudo|shield/i, 'shield'],
  [/poci|potion|elixir|frasco|vial/i, 'potion'],
  [/llave|key/i, 'key'],
  [/anillo|ring\b/i, 'ring'],
  [/libro|book|grimorio|tomo/i, 'book'],
  [/pergamino|scroll|mapa|carta|map\b|letter/i, 'scroll'],
  [/arco\b|bow\b|flecha|arrow/i, 'bow'],
  [/hacha|axe/i, 'axe'],
  [/armadura|armor|armour|cota|mail/i, 'armor'],
  [/moneda|coin|oro\b|gold/i, 'coins'],
  [/bast[oó]n|staff|vara|wand/i, 'staff'],
  [/pan\b|comida|food|bread|raci[oó]n|ration/i, 'food'],
  [/gema|gem\b|joya|jewel|cristal|crystal/i, 'gem'],
  [/l[aá]mpara|farol|lantern|antorcha|torch/i, 'lantern'],
  [/bota|boot/i, 'boots'],
];

/** Stand-in drawing for an item with no picture, guessed from its name. */
export const itemGlyph = (name: string): GlyphName => ITEM_GLYPHS.find(([re]) => re.test(name))?.[1] ?? 'chest';

/** Face for a character with no picture, guessed from the role. */
const face = (role = ''): GlyphName => {
  if (/capit|comand|command|soldad|soldier|guard|caballer|knight|sargent|sergeant/i.test(role)) return 'helm';
  if (/mago|maga|wizard|mage|hechic|brujo|sorcer/i.test(role)) return 'wizard';
  if (/elf/i.test(role)) return 'elf';
  if (/b[aá]rbar|barbarian|vikin|pirat/i.test(role)) return 'viking';
  return 'cast';
};

/** Framed portrait: the picture when there is one, otherwise a hooded silhouette in the character's colour. */
export const Portrait: React.FC<{ name: string; role?: string; color?: string; src?: string; className?: string }> = ({
  name,
  role,
  color = '#8f5c1c',
  src,
  className = 'w-24 h-28',
}) => (
  <span
    className={`relative inline-grid place-items-center overflow-hidden shrink-0 ${className}`}
    style={{
      background: `radial-gradient(circle at 50% 35%, color-mix(in srgb, ${color} 60%, #c9a35f), color-mix(in srgb, ${color} 40%, #1a0d05) 75%)`,
      boxShadow: 'inset 0 0 0 2px #1d1006, inset 0 0 0 5px #a9702a, inset 0 0 0 6px #f0cd84, inset 0 0 0 8px #1d1006, 0 6px 14px rgb(0 0 0 / .5)',
    }}
  >
    {src ? (
      <img src={src} alt={name} referrerPolicy="no-referrer" className="absolute inset-[7px] w-[calc(100%-14px)] h-[calc(100%-14px)] object-cover" />
    ) : (
      <Glyph name={face(role)} className="w-[72%] h-[72%] text-[#1d0f06] opacity-85 translate-y-[6%]" />
    )}
  </span>
);
