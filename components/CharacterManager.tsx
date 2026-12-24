import React, { useState } from 'react';
import { CharacterCondition, CharacterStats, CharacterVoiceName, Equipment, GameItem, InventoryEntry, ReferenceCharacter } from '../types';
import { DEFAULT_CHARACTER_STATS, normalizeStats, STAT_KEYS } from '../services/compendium';
import { cleanEquipment, conditionOf, DEFAULT_CONDITION, normalizeCondition, sheetValues } from '../services/characterSheet';
import { DieSelect, SheetFields, SheetSummary } from './CharacterSheet';
import { ImageGalleryField } from './ImageField';
import { Glyph, GlyphName, itemGlyph, Portrait } from './rpg';

import { CHARACTER_VOICE_OPTIONS, REGION_COLOR_PALETTE } from '../constants';
import { isSafeMediaUrl } from '../services/hexCore';
import { generateAnimatedGifWithAI } from '../services/geminiService';
import {
  AddIcon,
  CloseIcon,
  DeleteIcon,
  EditIcon,
  FilmIcon,
  MinusIcon,
  PackageIcon,
  SaveIcon,
  SparklesIcon,
  UploadIcon,
} from './icons';
import { t } from '../i18n';

interface CharacterManagerProps {
  characters: ReferenceCharacter[];
  onSaveCharacter: (character: ReferenceCharacter) => void;
  onDeleteCharacter: (characterId: string) => void;
  variant?: 'panel' | 'modal';
  onClose?: () => void;
  /** Compendium items, for the inventory. */
  items?: GameItem[];
  /** Adds the crew and the items a new PyRats campaign starts with. */
  onLoadPyratsCrew?: () => void;
}

const STAT_LABEL: Record<keyof CharacterStats, string> = {
  level: 'Level',
  health: 'Health',
  strength: 'Strength',
  dexterity: 'Dexterity',
  cunning: 'Cunning',
  baseDie: 'Base die',
};

const STAT_GLYPH: Record<keyof CharacterStats, GlyphName> = {
  level: 'level',
  health: 'health',
  strength: 'strength',
  dexterity: 'dexterity',
  cunning: 'cunning',
  baseDie: 'die',
};
/** Labels that fit under a stat hexagon. */
const STAT_SHORT: Record<keyof CharacterStats, string> = { ...STAT_LABEL, baseDie: 'Die' };

export const CharacterManager: React.FC<CharacterManagerProps> = ({
  characters,
  onSaveCharacter,
  onDeleteCharacter,
  variant = 'panel',
  onClose,
  items = [],
  onLoadPyratsCrew,
}) => {
  const [stats, setStats] = useState<CharacterStats | null>(null);
  const [gallery, setGallery] = useState<string[]>([]);
  const [inventory, setInventory] = useState<InventoryEntry[]>([]);
  const [equipment, setEquipment] = useState<Equipment>({});
  const [condition, setCondition] = useState<CharacterCondition>(DEFAULT_CONDITION);
  const [player, setPlayer] = useState('');
  const [opponent, setOpponent] = useState(false);
  const [itemToAdd, setItemToAdd] = useState('');
  const itemById = new Map(items.map((i) => [i.id, i]));
  const changeQty = (itemId: string, delta: number) =>
    setInventory((inv) => {
      const found = inv.find((e) => e.itemId === itemId);
      if (!found) return delta > 0 ? [...inv, { itemId, quantity: delta }] : inv;
      const quantity = found.quantity + delta;
      return quantity <= 0 ? inv.filter((e) => e.itemId !== itemId) : inv.map((e) => (e.itemId === itemId ? { ...e, quantity } : e));
    });
  const inventoryTotal = inventory.reduce((sum, e) => sum + (itemById.get(e.itemId)?.price ?? 0) * e.quantity, 0);
  const [editing, setEditing] = useState<ReferenceCharacter | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(REGION_COLOR_PALETTE[0]);
  const [voiceName, setVoiceName] = useState<CharacterVoiceName>('Kore');
  const [voiceStyle, setVoiceStyle] = useState('');
  const [defaultGifUrl, setDefaultGifUrl] = useState('');
  const [gifPrompt, setGifPrompt] = useState('');
  const [isGeneratingGif, setIsGeneratingGif] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openNewForm = () => {
    setEditing(null);
    setName('');
    setRole('');
    setDescription('');
    setColor(REGION_COLOR_PALETTE[characters.length % REGION_COLOR_PALETTE.length]);
    setVoiceName('Kore');
    setVoiceStyle('');
    setDefaultGifUrl('');
    setGifPrompt('');
    setStats(null);
    setGallery([]);
    setInventory([]);
    setEquipment({});
    setCondition(DEFAULT_CONDITION);
    setPlayer('');
    setOpponent(false);
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const openEditForm = (ch: ReferenceCharacter) => {
    setEditing(ch);
    setName(ch.name);
    setRole(ch.role || '');
    setDescription(ch.description || '');
    setColor(ch.color || REGION_COLOR_PALETTE[0]);
    setVoiceName(ch.voiceName || 'Kore');
    setVoiceStyle(ch.voiceStyle || '');
    setDefaultGifUrl(ch.defaultGifUrl || '');
    setGifPrompt(
      [ch.name, ch.role, ch.description].filter(Boolean).join(', ')
    );
    setStats(ch.stats ? normalizeStats(ch.stats) : null);
    setGallery(ch.gallery || []);
    setInventory(ch.inventory || []);
    setEquipment(ch.equipment ?? {});
    setCondition(conditionOf(ch));
    setPlayer(ch.player ?? '');
    setOpponent(ch.opponent ?? false);
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const handleGifFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg(t('Please select a GIF, WebP, PNG, or SVG image file.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDefaultGifUrl(reader.result);
        setErrorMsg(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGenerateAiGif = async () => {
    const effectivePrompt =
      gifPrompt.trim() ||
      [name.trim() || 'Fantasy character', role.trim(), description.trim()]
        .filter(Boolean)
        .join(', ');
    if (!effectivePrompt) {
      setErrorMsg(t('Enter a character description or GIF prompt first.'));
      return;
    }
    setIsGeneratingGif(true);
    setErrorMsg(null);
    try {
      const result = await generateAnimatedGifWithAI({
        prompt: effectivePrompt,
        target: 'character',
        character: {
          id: editing?.id || 'preview',
          name: name.trim() || 'Character',
          role: role.trim() || undefined,
          description: description.trim() || undefined,
          color,
        },
      });
      setDefaultGifUrl(result.gifDataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to generate character GIF.'));
    } finally {
      setIsGeneratingGif(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg(t('Character name is required.'));
      return;
    }
    const cleanUrl = defaultGifUrl.trim();
    if (cleanUrl && !isSafeMediaUrl(cleanUrl)) {
      setErrorMsg(t('GIF URL must start with https://, http://, /, or image data URL.'));
      return;
    }

    const carried = inventory.filter((e) => itemById.has(e.itemId));
    onSaveCharacter({
      ...editing,
      id:
        editing?.id ||
        `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      role: role.trim() || undefined,
      description: description.trim() || undefined,
      color,
      voiceName,
      voiceStyle: voiceStyle.trim() || undefined,
      defaultGifUrl: cleanUrl || undefined,
      stats: stats ? normalizeStats(stats) : undefined,
      gallery,
      inventory: carried,
      player: player.trim() || undefined,
      opponent: opponent || undefined,
      equipment: cleanEquipment({ equipment, inventory: carried }, items),
      condition: stats ? normalizeCondition(condition) : editing?.condition,
    });
    setIsFormOpen(false);
    setEditing(null);
  };

  const content = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-slate-300">{t('Portrait, voice, sheet and inventory of everyone who speaks in your story.')}</p>
        <div className="flex items-center gap-1.5">
          {!isFormOpen && onLoadPyratsCrew && (
            <button type="button" onClick={onLoadPyratsCrew} className="btn btn-quiet shrink-0">
              <PackageIcon /> {t('Load the PyRats crew')}
            </button>
          )}
          {!isFormOpen && (
            <button
              type="button"
              onClick={openNewForm}
              className="btn btn-primary shrink-0"
            >
              <AddIcon /> {t('Add character')}</button>
          )}
          {variant === 'modal' && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close character library')}
              className="p-1.5 text-slate-400 hover:text-white rounded-md"
            >
              <CloseIcon />
            </button>
          )}
        </div>
      </div>

      {isFormOpen ? (
        <form
          onSubmit={handleSubmit}
          className="paper sheet space-y-4 p-8 max-w-3xl"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-3xl leading-8">
              {editing ? t('Edit {name}', { name: editing.name }) : t('New Reference Character')}
            </h2>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              {t('Cancel')}</button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1">{t('Name')}</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('Captain Veyra')}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">{t('Role / Title')}</label>
              <input
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder={t('Scout Commander')}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 items-end">
            <label className="block">
              <span className="block text-xs text-slate-400 mb-1">{t('Played by')}</span>
              <input
                value={player}
                maxLength={120}
                onChange={(e) => setPlayer(e.target.value)}
                placeholder={t('Player name')}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500"
              />
            </label>
            <label className="flex items-center gap-2 py-1.5 text-sm text-slate-200 cursor-pointer">
              <input type="checkbox" checked={opponent} onChange={(e) => setOpponent(e.target.checked)} className="accent-sky-500" />
              {t('Rival of the crew')}
            </label>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              {t('Lore, Personality & Appearance (AI Reference)')}</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('Silver-cloaked ranger, speaks concisely, scarred left brow...')}
              className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1">{t('Voice Preset')}</label>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value as CharacterVoiceName)}
                className="w-full px-2 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {CHARACTER_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {t(v.label)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">{t('Accent Color')}</label>
              <div className="flex items-center gap-1.5 pt-1">
                {REGION_COLOR_PALETTE.slice(0, 6).map((sw) => (
                  <button
                    key={sw}
                    type="button"
                    onClick={() => setColor(sw)}
                    aria-label={t('Color {color}', { color: sw })}
                    className={`w-5 h-5 rounded-full border ${
                      color.toLowerCase() === sw.toLowerCase()
                        ? 'border-white scale-110'
                        : 'border-slate-700'
                    }`}
                    style={{ backgroundColor: sw }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              {t('Voice Direction (Optional)')}</label>
            <input
              type="text"
              value={voiceStyle}
              onChange={(e) => setVoiceStyle(e.target.value)}
              placeholder={t('Calm, crisp tactical radio tone')}
              className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          {/* Character GIF Portrait */}
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <FilmIcon className="w-3.5 h-3.5 text-sky-400" />
                {t('Character GIF (Upload, URL, or AI)')}</span>
              {defaultGifUrl && (
                <button
                  type="button"
                  onClick={() => setDefaultGifUrl('')}
                  className="text-xs text-rose-400 hover:text-rose-300"
                >
                  {t('Clear GIF')}</button>
              )}
            </div>

            {defaultGifUrl && isSafeMediaUrl(defaultGifUrl) && (
              <div className="flex items-center gap-3 p-2 bg-slate-900 border border-slate-800 rounded-md">
                <img
                  src={defaultGifUrl}
                  alt={name || t('Character GIF preview')}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-md object-cover bg-slate-950 border border-slate-800 shrink-0"
                />
                <p className="text-xs text-slate-400 break-all line-clamp-2">
                  {defaultGifUrl.startsWith('data:image/gif')
                    ? t('Animated GIF loaded in character profile')
                    : defaultGifUrl}
                </p>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={defaultGifUrl}
                onChange={(e) => setDefaultGifUrl(e.target.value)}
                placeholder={t('Paste GIF / image URL or upload file...')}
                className="flex-grow px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <label className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0">
                <UploadIcon /> {t('Upload')}<input
                  type="file"
                  accept="image/gif,image/webp,image/png,image/svg+xml"
                  onChange={handleGifFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={gifPrompt}
                onChange={(e) => setGifPrompt(e.target.value)}
                placeholder={t('AI GIF prompt (defaults to name & traits)...')}
                className="flex-grow px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <button
                type="button"
                onClick={handleGenerateAiGif}
                disabled={isGeneratingGif}
                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-400 rounded-md transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <SparklesIcon /> {isGeneratingGif ? t('Generating...') : t('AI GIF')}
              </button>
            </div>
          </div>

          {/* Character sheet */}
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={stats !== null}
                onChange={(e) => setStats(e.target.checked ? { ...DEFAULT_CHARACTER_STATS } : null)}
                className="accent-sky-500"
              />
              {t('Character sheet (stats)')}
            </label>
            {stats && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {STAT_KEYS.map((key) => (
                  <label key={key} className="block">
                    <span className="block text-xs text-slate-400 mb-0.5">{t(STAT_LABEL[key])}</span>
                    <input
                      type="number"
                      min={key === 'level' ? 1 : 0}
                      value={stats[key]}
                      onChange={(e) => setStats({ ...stats, [key]: Number(e.target.value) })}
                      className="w-full px-2 py-1 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 tabular-nums"
                    />
                  </label>
                ))}
                <label className="block">
                  <span className="block text-xs text-slate-400 mb-0.5">{t('Base die')}</span>
                  <DieSelect value={stats.baseDie} onChange={(baseDie) => setStats({ ...stats, baseDie })} />
                </label>
              </div>
            )}
            {stats && (
              <SheetFields
                stats={stats}
                items={items}
                inventory={inventory}
                equipment={equipment}
                condition={condition}
                onCondition={setCondition}
                onWear={(slot, itemId) => {
                  const { [slot]: _previous, ...rest } = equipment;
                  setEquipment(itemId ? { ...rest, [slot]: itemId } : rest);
                  if (itemId && !inventory.some((e) => e.itemId === itemId)) changeQty(itemId, 1);
                }}
              />
            )}
          </div>

          {/* Inventory */}
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <PackageIcon className="w-3.5 h-3.5 text-amber-300" /> {t('Inventory')}
              </span>
              {inventory.length > 0 && (
                <span className="text-xs text-slate-400 tabular-nums">{t('Total value {n}', { n: inventoryTotal })}</span>
              )}
            </div>
            {items.length === 0 ? (
              <p className="text-xs text-slate-500">{t('Create items in the Compendium to fill inventories.')}</p>
            ) : (
              <>
                {inventory.length > 0 && (
                  <ul className="space-y-1">
                    {inventory.map((e) => {
                      const item = itemById.get(e.itemId);
                      if (!item) return null;
                      return (
                        <li key={e.itemId} className="flex items-center gap-2 px-2 py-1 bg-slate-900 border border-slate-800 rounded-md text-xs">
                          <span className="flex-grow truncate text-slate-100">{item.name}</span>
                          {item.minLevel !== undefined && stats && stats.level < item.minLevel && (
                            <span className="text-xs text-amber-300">{t('Needs level {n}', { n: item.minLevel })}</span>
                          )}
                          <button type="button" onClick={() => changeQty(e.itemId, -1)} aria-label={t('One less')} className="p-0.5 text-slate-400 hover:text-white">
                            <MinusIcon />
                          </button>
                          <span className="w-6 text-center tabular-nums text-slate-100">{e.quantity}</span>
                          <button type="button" onClick={() => changeQty(e.itemId, 1)} aria-label={t('One more')} className="p-0.5 text-slate-400 hover:text-white">
                            <AddIcon />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div className="flex gap-2">
                  <select
                    value={itemToAdd}
                    onChange={(e) => setItemToAdd(e.target.value)}
                    aria-label={t('Item to add')}
                    className="flex-grow px-2 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100"
                  >
                    <option value="">{t('Choose an item…')}</option>
                    {items.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                        {i.price !== undefined ? ` (${i.price})` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!itemToAdd}
                    onClick={() => {
                      changeQty(itemToAdd, 1);
                      setItemToAdd('');
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded-md"
                  >
                    {t('Give')}
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="pt-2 border-t border-slate-800">
            <ImageGalleryField values={gallery} onChange={setGallery} label={t('Gallery')} onError={setErrorMsg} />
          </div>

          {errorMsg && (
            <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-800/60 px-2.5 py-1.5 rounded-md">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            className="w-full py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors flex items-center justify-center gap-1.5"
          >
            <SaveIcon /> {t('Save character')}</button>
        </form>
      ) : characters.length === 0 ? (
        <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-lg text-center space-y-2">
          <p className="text-xs text-slate-400">
            {t('Cast members are the speakers in your story dialogues. Give them a portrait GIF and a voice preset.')}</p>
          <button
            type="button"
            onClick={openNewForm}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors"
          >
            {t('Add first cast member')}</button>
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 2xl:grid-cols-3">
          {characters.map((ch) => {
            const worn = new Set(Object.values(ch.equipment ?? {}));
            const attributes = ch.stats && sheetValues({ ...ch, stats: ch.stats }, items).attributes;
            const carried = (ch.inventory ?? []).flatMap((e) => {
              const item = itemById.get(e.itemId);
              if (worn.has(e.itemId) && e.quantity === 1) return [];
              return item ? [{ item, quantity: e.quantity }] : [];
            });
            return (
              <article key={ch.id} className="paper sheet p-6 flex flex-col gap-4">
                <div className="flex gap-4">
                  <Portrait name={ch.name} role={ch.role} color={ch.color} src={ch.defaultGifUrl && isSafeMediaUrl(ch.defaultGifUrl) ? ch.defaultGifUrl : undefined} className="w-28 h-32" />
                  <div className="min-w-0 flex-grow">
                    <h2 className="text-[1.7rem] leading-7">{ch.name}</h2>
                    <p className="font-bold text-slate-300">{ch.role || t('Character')}</p>
                    {ch.opponent ? (
                      <p className="text-sm font-bold text-rose-400">{t('Rival')}</p>
                    ) : (
                      ch.player && <p className="text-sm text-slate-300">{t('Played by {name}', { name: ch.player })}</p>
                    )}
                    {ch.description && <p className="font-serif italic text-slate-200 leading-snug mt-1 line-clamp-3">{ch.description}</p>}
                    <p className="text-xs text-slate-400 mt-1">{t('Voice: {name}', { name: ch.voiceName || 'Kore' })}</p>
                  </div>
                  <div className="relative z-10 flex flex-col gap-1 shrink-0">
                    <button type="button" onClick={() => openEditForm(ch)} aria-label={t('Edit {name}', { name: ch.name })} title={t('Edit {name}', { name: ch.name })} className="btn btn-quiet !p-2">
                      <EditIcon />
                    </button>
                    <button type="button" onClick={() => onDeleteCharacter(ch.id)} aria-label={t('Delete {name}', { name: ch.name })} title={t('Delete {name}', { name: ch.name })} className="p-2 text-slate-400 hover:text-rose-400">
                      <DeleteIcon />
                    </button>
                  </div>
                </div>
                {ch.stats ? (
                  <dl className="grid grid-cols-6 gap-1.5">
                    {([...STAT_KEYS, 'baseDie'] as (keyof CharacterStats)[]).map((key) => (
                      <div key={key} className="flex flex-col items-center text-center" title={t(STAT_LABEL[key])}>
                        <dd
                          className="order-1 grid place-items-center w-12 h-[3.3rem] font-display text-2xl leading-none text-[#fff3d8]"
                          style={{ clipPath: 'polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%)', background: 'linear-gradient(#6b4a2c, #38220f)' }}
                        >
                          {attributes && key in attributes ? attributes[key as keyof typeof attributes] : ch.stats![key]}
                        </dd>
                        <dt className="order-2 text-xs leading-tight mt-1 text-slate-300">
                          <Glyph name={STAT_GLYPH[key]} className="w-4 h-4 mx-auto mb-0.5" />
                          {t(STAT_SHORT[key])}
                        </dt>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <button type="button" onClick={() => openEditForm(ch)} className="py-3 text-sm border border-dashed border-slate-600 text-slate-300 hover:text-white">
                    {t('No character sheet yet. Add stats.')}
                  </button>
                )}
                {ch.stats && <SheetSummary character={{ ...ch, stats: ch.stats }} items={items} />}
                {carried.length > 0 && (
                  <ul className="flex flex-wrap gap-2 mt-auto" aria-label={t('Inventory')}>
                    {carried.map(({ item, quantity }) => (
                      <li key={item.id} title={`${item.name} ×${quantity}`} className="slot relative w-12 h-12 grid place-items-center text-[#e8c98f]">
                        {item.image ? <img src={item.image} alt={item.name} className="w-full h-full object-cover" /> : <Glyph name={itemGlyph(item.name)} className="w-7 h-7" />}
                        <span className="sr-only">{item.name}</span>
                        {quantity > 1 && <span className="absolute bottom-0 right-1 text-xs font-bold text-white-fixed">{quantity}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );

  if (variant === 'modal') {
    return (
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center z-50 p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget && onClose) onClose();
        }}
      >
        <div className="bg-slate-900 border border-slate-800 rounded-xl w-full max-w-xl max-h-[88vh] overflow-y-auto p-5 shadow-2xl">
          {content}
        </div>
      </div>
    );
  }

  return content;
};
