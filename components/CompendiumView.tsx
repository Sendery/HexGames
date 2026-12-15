import { PYRATS_CATEGORIES, PYRATS_RULES } from '../data/pyratsRules';
import React, { useMemo, useState } from 'react';
import { CompendiumFilters, CompendiumTab, GameItem, GameRule, MapData } from '../types';
import { t } from '../i18n';
import {
  addItemTag,
  createItem,
  createRule,
  createRuleCategory,
  deleteItem,
  deleteItemTag,
  deleteRule,
  deleteRuleCategory,
  filterItems,
  filterRules,
  findCharactersWithItem,
  ItemInput,
  mergeStarterRules,
  normalizeTag,
  renameItemTag,
  renameRuleCategory,
  RuleInput,
  updateItem,
  updateRule,
} from '../services/compendium';
import { STARTER_RULES, STARTER_RULE_CATEGORIES } from '../data/starterRules';
import { findChaptersMentioning } from '../services/storyChapters';
import { ConfirmRequest, Modal, Tabs } from './ui';
import { ImageField, ImageGalleryField } from './ImageField';
import {
  AddIcon,
  BookMarkedIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  DeleteIcon,
  EditIcon,
  PackageIcon,
  ScrollIcon,
  SearchIcon,
  TagIcon,
} from './icons';

/**
 * Compendium workspace: Items (equipment, consumables, artefacts) and Rules (the rule book).
 * Every change goes through `onApply`, a pure MapData → MapData function from services/compendium,
 * so the browser and the MCP tools share the same rules (tag clean-up, inventories, …).
 */

interface Props {
  mapData: MapData;
  tab: CompendiumTab;
  filters: CompendiumFilters;
  onUiChange: (patch: { compendiumTab?: CompendiumTab; compendiumFilters?: Partial<CompendiumFilters> }) => void;
  /** Apply a change; returns false (and shows the error) when it was refused. */
  onApply: (change: (map: MapData) => MapData, message?: string) => boolean;
  onLoadStarterRules: () => void;
  onLoadPyRatsRules: () => void;
  onConfirm: (request: ConfirmRequest) => void;
  onError: (message: string) => void;
  onOpenCharacter: (characterId: string) => void;
  onOpenChapter: (chapterId: string) => void;
  /** Domain helpers bound by the host (create/update return the created entity). */
  actions: {
    createItem: (input: ItemInput) => GameItem | null;
    updateItem: (id: string, patch: Partial<ItemInput>) => GameItem | null;
    deleteItem: (id: string) => void;
    addTag: (tag: string) => void;
    renameTag: (from: string, to: string) => void;
    deleteTag: (tag: string) => void;
    createRule: (input: RuleInput) => GameRule | null;
    updateRule: (id: string, patch: Partial<RuleInput>) => GameRule | null;
    deleteRule: (id: string) => void;
    addCategory: (name: string) => void;
    renameCategory: (id: string, name: string) => void;
    deleteCategory: (id: string) => void;
  };
}

const inputClass =
  'w-full px-2.5 py-1.5 text-sm bg-slate-950 border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500';
const labelClass = 'block text-xs font-medium text-slate-400 mb-1';

const CompendiumView: React.FC<Props> = ({
  mapData,
  tab,
  filters: rawFilters,
  onUiChange,
  onLoadStarterRules,
  onLoadPyRatsRules,
  onConfirm,
  onError,
  onOpenCharacter,
  onOpenChapter,
  actions,
}) => {
  const items = mapData.items || [];
  const rules = mapData.rules || [];
  const tags = mapData.itemTags || [];
  const categories = mapData.ruleCategories || [];
  const [editingItem, setEditingItem] = useState<GameItem | 'new' | null>(null);
  const [editingRule, setEditingRule] = useState<GameRule | 'new' | null>(null);

  const setFilters = (patch: Partial<CompendiumFilters>) => onUiChange({ compendiumFilters: patch });
  // A tag or category that no longer exists (deleted, or set by an agent by mistake) must not hide everything
  const filters: CompendiumFilters = {
    ...rawFilters,
    itemTag: tags.includes(rawFilters.itemTag) ? rawFilters.itemTag : '',
    ruleCategoryId: categories.some((c) => c.id === rawFilters.ruleCategoryId) ? rawFilters.ruleCategoryId : '',
  };
  const filtersActive = Boolean(filters.search || (tab === 'items' ? filters.itemTag : filters.ruleCategoryId || filters.ruleStatus !== 'all'));

  return (
    <div className="w-full max-w-[1440px] mx-auto px-4 pb-6">
      <div className="bg-slate-900/85 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">{t('Compendium')}</h2>
            <p className="text-sm text-slate-400">
              {t('{items} items · {rules} rules ({active} active)', {
                items: items.length,
                rules: rules.length,
                active: rules.filter((r) => r.isActive).length,
              })}
            </p>
          </div>
          <Tabs<CompendiumTab>
            label={t('Compendium')}
            value={tab}
            onChange={(id) => onUiChange({ compendiumTab: id })}
            items={[
              {
                id: 'items',
                label: (
                  <span className="flex items-center gap-1.5">
                    <PackageIcon /> {t('Items')}
                  </span>
                ) as unknown as string,
                badge: <span className="font-mono text-xs text-slate-400 tabular-nums">{items.length}</span>,
              },
              {
                id: 'rules',
                label: (
                  <span className="flex items-center gap-1.5">
                    <ScrollIcon /> {t('Rules')}
                  </span>
                ) as unknown as string,
                badge: <span className="font-mono text-xs text-slate-400 tabular-nums">{rules.length}</span>,
              },
            ]}
          />
        </div>

        {/* Filter bar */}
        <div className="px-5 py-3 border-b border-slate-800 flex flex-wrap items-center gap-2">
          <label className="relative flex-grow min-w-[200px] max-w-sm">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500">
              <SearchIcon />
            </span>
            <input
              value={filters.search}
              onChange={(e) => setFilters({ search: e.target.value })}
              placeholder={tab === 'items' ? t('Search items') : t('Search rules')}
              aria-label={tab === 'items' ? t('Search items') : t('Search rules')}
              className={`${inputClass} pl-8`}
            />
          </label>
          {tab === 'items' ? (
            <select
              value={filters.itemTag}
              onChange={(e) => setFilters({ itemTag: e.target.value })}
              aria-label={t('Filter by tag')}
              className="px-2.5 py-1.5 text-sm bg-slate-950 border border-slate-800 rounded-md text-slate-100"
            >
              <option value="">{t('All tags')}</option>
              {tags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          ) : (
            <>
              <select
                value={filters.ruleCategoryId}
                onChange={(e) => setFilters({ ruleCategoryId: e.target.value })}
                aria-label={t('Filter by category')}
                className="px-2.5 py-1.5 text-sm bg-slate-950 border border-slate-800 rounded-md text-slate-100"
              >
                <option value="">{t('All Categories')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={filters.ruleStatus}
                onChange={(e) => setFilters({ ruleStatus: e.target.value as CompendiumFilters['ruleStatus'] })}
                aria-label={t('Filter by status')}
                className="px-2.5 py-1.5 text-sm bg-slate-950 border border-slate-800 rounded-md text-slate-100"
              >
                <option value="all">{t('Active and inactive')}</option>
                <option value="active">{t('Active only')}</option>
                <option value="inactive">{t('Inactive only')}</option>
              </select>
            </>
          )}
          {filtersActive && (
            <button
              type="button"
              onClick={() => setFilters({ search: '', itemTag: '', ruleCategoryId: '', ruleStatus: 'all' })}
              className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white hover:bg-slate-800 rounded-md"
            >
              {t('Show everything')}
            </button>
          )}
          <div className="flex-grow" />
          {tab === 'rules' && (
            <button
              type="button"
              onClick={onLoadStarterRules}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md"
              title={t('Adds a generic rule book (movement, combat, magic, exploration…). Rules you already have are kept.')}
            >
              <BookMarkedIcon /> {t('Load starter rules')}
            </button>
          )}
          {tab === 'rules' && (
            <button type="button" onClick={onLoadPyRatsRules}
              className="px-3 py-1.5 text-sm bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md">
              {t('Load PyRats rules')}
            </button>
          )}
          <button
            type="button"
            onClick={() => (tab === 'items' ? setEditingItem('new') : setEditingRule('new'))}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md"
          >
            <AddIcon /> {tab === 'items' ? t('Add item') : t('Add rule')}
          </button>
        </div>

        <div className="flex flex-col lg:flex-row min-h-[60vh]">
          <aside className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 p-4">
            {tab === 'items' ? (
              <LabelManager
                title={t('Item tags')}
                emptyText={t('No tags yet. Tags group items: potion, weapon, story item…')}
                entries={tags.map((tag) => ({
                  id: tag,
                  name: tag,
                  count: items.filter((i) => i.tags.includes(tag)).length,
                }))}
                selectedId={filters.itemTag}
                onSelect={(id) => setFilters({ itemTag: filters.itemTag === id ? '' : id })}
                onAdd={(name) => actions.addTag(name)}
                onRename={(id, name) => actions.renameTag(id, name)}
                onDelete={(id) =>
                  onConfirm({
                    title: t('Delete tag "{name}"?', { name: id }),
                    message: t('The tag is removed from every item. You can undo this.'),
                    confirmLabel: t('Delete'),
                    tone: 'danger',
                    onConfirm: () => actions.deleteTag(id),
                  })
                }
                placeholder={t('New tag')}
              />
            ) : (
              <LabelManager
                title={t('Rule categories')}
                emptyText={t('No categories yet.')}
                entries={categories.map((c) => ({
                  id: c.id,
                  name: c.name,
                  count: rules.filter((r) => r.categoryIds.includes(c.id)).length,
                }))}
                selectedId={filters.ruleCategoryId}
                onSelect={(id) => setFilters({ ruleCategoryId: filters.ruleCategoryId === id ? '' : id })}
                onAdd={(name) => actions.addCategory(name)}
                onRename={(id, name) => actions.renameCategory(id, name)}
                onDelete={(id) =>
                  onConfirm({
                    title: t('Delete category "{name}"?', { name: categories.find((c) => c.id === id)?.name ?? id }),
                    message: t('The rules stay; they just lose this category. You can undo this.'),
                    confirmLabel: t('Delete'),
                    tone: 'danger',
                    onConfirm: () => actions.deleteCategory(id),
                  })
                }
                placeholder={t('New category')}
              />
            )}
          </aside>

          <section className="flex-grow min-w-0 p-4">
            {tab === 'items' ? (
              <ItemsGrid mapData={mapData} items={filterItems(items, filters)} total={items.length} onOpen={setEditingItem} onAdd={() => setEditingItem('new')} />
            ) : (
              <RulesList
                rules={filterRules(rules, filters)}
                total={rules.length}
                categories={categories}
                onOpen={setEditingRule}
                onToggle={(rule) => actions.updateRule(rule.id, { isActive: !rule.isActive })}
                onLoadStarter={onLoadStarterRules}
              />
            )}
          </section>
        </div>
      </div>

      {editingItem && (
        <ItemEditor
          mapData={mapData}
          item={editingItem === 'new' ? null : editingItem}
          onClose={() => setEditingItem(null)}
          onError={onError}
          onSave={(input) => {
            const saved = editingItem === 'new' ? actions.createItem(input) : actions.updateItem(editingItem.id, input);
            if (saved) setEditingItem(null);
          }}
          onDelete={
            editingItem === 'new'
              ? undefined
              : () =>
                  onConfirm({
                    title: t('Delete item "{name}"?', { name: editingItem.name }),
                    message: t('It is also removed from every inventory. You can undo this.'),
                    confirmLabel: t('Delete'),
                    tone: 'danger',
                    onConfirm: () => {
                      actions.deleteItem(editingItem.id);
                      setEditingItem(null);
                    },
                  })
          }
          onOpenCharacter={(id) => {
            setEditingItem(null);
            onOpenCharacter(id);
          }}
          onOpenChapter={(id) => {
            setEditingItem(null);
            onOpenChapter(id);
          }}
        />
      )}
      {editingRule && (
        <RuleEditor
          rule={editingRule === 'new' ? null : editingRule}
          categories={categories}
          items={items.filter((i) => editingRule !== 'new' && i.ruleIds?.includes(editingRule.id))}
          onClose={() => setEditingRule(null)}
          onError={onError}
          onSave={(input) => {
            const saved = editingRule === 'new' ? actions.createRule(input) : actions.updateRule(editingRule.id, input);
            if (saved) setEditingRule(null);
          }}
          onDelete={
            editingRule === 'new'
              ? undefined
              : () =>
                  onConfirm({
                    title: t('Delete rule "{name}"?', { name: editingRule.name }),
                    message: t('Items that use it lose the reference. You can undo this.'),
                    confirmLabel: t('Delete'),
                    tone: 'danger',
                    onConfirm: () => {
                      actions.deleteRule(editingRule.id);
                      setEditingRule(null);
                    },
                  })
          }
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------- tags / categories

const LabelManager: React.FC<{
  title: string;
  emptyText: string;
  entries: { id: string; name: string; count: number }[];
  selectedId: string;
  onSelect: (id: string) => void;
  onAdd: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  placeholder: string;
}> = ({ title, emptyText, entries, selectedId, onSelect, onAdd, onRename, onDelete, placeholder }) => {
  const [draft, setDraft] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5">
        <TagIcon /> {title}
      </p>
      {entries.length === 0 && <p className="text-xs text-slate-500">{emptyText}</p>}
      <ul className="space-y-0.5">
        {entries.map((e) => (
          <li key={e.id} className="group flex items-center gap-1">
            {renaming?.id === e.id ? (
              <input
                autoFocus
                value={renaming.name}
                onChange={(ev) => setRenaming({ id: e.id, name: ev.target.value })}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' && renaming.name.trim()) {
                    onRename(e.id, renaming.name);
                    setRenaming(null);
                  } else if (ev.key === 'Escape') {
                    ev.stopPropagation();
                    setRenaming(null);
                  }
                }}
                onBlur={() => setRenaming(null)}
                className="flex-grow px-2 py-1 text-xs bg-slate-950 border border-sky-600 rounded text-slate-100"
              />
            ) : (
              <button
                type="button"
                onClick={() => onSelect(e.id)}
                aria-pressed={selectedId === e.id}
                className={`flex-grow min-w-0 flex items-center justify-between gap-2 px-2 py-1 rounded text-xs text-left ${
                  selectedId === e.id ? 'bg-sky-950/70 text-white ring-1 ring-sky-600/60' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span className="truncate">{e.name}</span>
                <span className="font-mono text-slate-500 tabular-nums">{e.count}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setRenaming({ id: e.id, name: e.name })}
              aria-label={t('Rename {name}', { name: e.name })}
              className="p-1 text-slate-500 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100"
            >
              <EditIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(e.id)}
              aria-label={t('Delete {name}', { name: e.name })}
              className="p-1 text-slate-500 hover:text-rose-300 opacity-0 group-hover:opacity-100 focus:opacity-100"
            >
              <DeleteIcon className="w-3.5 h-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          onAdd(draft);
          setDraft('');
        }}
        className="flex gap-1.5 pt-1"
      >
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={placeholder} className="flex-grow min-w-0 px-2 py-1 text-xs bg-slate-950 border border-slate-800 rounded text-slate-100" />
        <button type="submit" aria-label={t('Add')} className="p-1.5 bg-slate-800 hover:bg-slate-700 rounded text-slate-200">
          <AddIcon className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};

// ---------------------------------------------------------------------------- items

const ItemsGrid: React.FC<{
  mapData: MapData;
  items: GameItem[];
  total: number;
  onOpen: (item: GameItem) => void;
  onAdd: () => void;
}> = ({ mapData, items, total, onOpen, onAdd }) => {
  if (total === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center py-16 space-y-2">
        <PackageIcon className="w-8 h-8 text-slate-600" />
        <p className="text-sm font-medium text-slate-300">{t('No items yet')}</p>
        <p className="text-xs text-slate-400 max-w-sm">
          {t('Items are the equipment, consumables and artefacts of your world. Cast members can carry them in their inventory.')}
        </p>
        <button type="button" onClick={onAdd} className="mt-2 px-3 py-1.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md">
          {t('Add item')}
        </button>
      </div>
    );
  }
  if (items.length === 0) return <p className="text-sm text-slate-400 py-8 text-center">{t('No items match the filters.')}</p>;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
      {items.map((item) => {
        const carriers = findCharactersWithItem(mapData, item.id);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onOpen(item)}
            className="text-left flex flex-col justify-start bg-slate-950/60 border border-slate-800 hover:border-sky-600/70 rounded-lg overflow-hidden transition-colors"
          >
            <div className="w-full aspect-[4/3] bg-slate-900 flex items-center justify-center">
              {item.image ? <img src={item.image} alt="" className="w-full h-full object-cover" /> : <PackageIcon className="w-8 h-8 text-slate-700" />}
            </div>
            <div className="p-2.5 space-y-1">
              <p className="text-sm font-semibold text-white truncate">{item.name}</p>
              <p className="text-xs text-slate-400 tabular-nums">
                {[
                  item.price !== undefined ? t('Price {n}', { n: item.price }) : '',
                  item.minLevel !== undefined ? t('Level {n}+', { n: item.minLevel }) : '',
                ]
                  .filter(Boolean)
                  .join(' · ') || ' '}
              </p>
              <div className="flex flex-wrap gap-1 min-h-[1.25rem]">
                {item.tags.slice(0, 3).map((tag) => (
                  <span key={tag} className="px-1.5 py-0.5 text-[10px] rounded bg-slate-800 text-slate-300">
                    {tag}
                  </span>
                ))}
                {item.tags.length > 3 && <span className="text-[10px] text-slate-500">+{item.tags.length - 3}</span>}
              </div>
              {carriers.length > 0 && (
                <p className="text-[11px] text-emerald-300 truncate">
                  {t('Carried by {names}', { names: carriers.map((c) => c.character.name).join(', ') })}
                </p>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
};

const ItemEditor: React.FC<{
  mapData: MapData;
  item: GameItem | null;
  onClose: () => void;
  onSave: (input: ItemInput) => void;
  onDelete?: () => void;
  onError: (message: string) => void;
  onOpenCharacter: (id: string) => void;
  onOpenChapter: (id: string) => void;
}> = ({ mapData, item, onClose, onSave, onDelete, onError, onOpenCharacter, onOpenChapter }) => {
  const [name, setName] = useState(item?.name ?? '');
  const [description, setDescription] = useState(item?.description ?? '');
  const [image, setImage] = useState(item?.image ?? '');
  const [price, setPrice] = useState(item?.price?.toString() ?? '');
  const [minLevel, setMinLevel] = useState(item?.minLevel?.toString() ?? '');
  const [tags, setTags] = useState<string[]>(item?.tags ?? []);
  const [newTag, setNewTag] = useState('');
  const [ruleIds, setRuleIds] = useState<string[]>(item?.ruleIds ?? []);
  const [ruleQuery, setRuleQuery] = useState('');
  const allTags = useMemo(() => [...new Set([...(mapData.itemTags || []), ...tags])], [mapData.itemTags, tags]);
  const rules = mapData.rules || [];
  const carriers = item ? findCharactersWithItem(mapData, item.id) : [];
  const chapters = item ? findChaptersMentioning(mapData, 'item', item.id) : [];
  const ruleMatches = ruleQuery.trim()
    ? rules.filter((r) => !ruleIds.includes(r.id) && r.name.toLowerCase().includes(ruleQuery.trim().toLowerCase())).slice(0, 6)
    : [];
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v));

  return (
    <Modal title={item ? t('Edit item') : t('New item')} onClose={onClose} widthClass="max-w-2xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return onError(t('The name is required.'));
          onSave({ name, description, image, price: num(price), minLevel: num(minLevel), tags, ruleIds });
        }}
        className="space-y-4"
      >
        <div className="grid sm:grid-cols-[1fr_1.4fr] gap-4">
          <ImageField value={image} onChange={setImage} label={t('Image')} onError={onError} />
          <div className="space-y-3">
            <label className="block">
              <span className={labelClass}>{t('Name')}</span>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={t('e.g., Healing Potion')} className={inputClass} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className={labelClass}>{t('Price')}</span>
                <input type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} className={inputClass} />
              </label>
              <label className="block">
                <span className={labelClass}>{t('Minimum level')}</span>
                <input type="number" min={0} step={1} value={minLevel} onChange={(e) => setMinLevel(e.target.value)} className={inputClass} />
              </label>
            </div>
          </div>
        </div>
        <label className="block">
          <span className={labelClass}>{t('Description')}</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={4000} className={inputClass} />
        </label>

        <div>
          <span className={labelClass}>{t('Tags')}</span>
          <div className="flex flex-wrap gap-1.5">
            {allTags.map((tag) => {
              const on = tags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setTags(on ? tags.filter((x) => x !== tag) : [...tags, tag])}
                  className={`px-2 py-1 text-xs rounded-md border ${on ? 'bg-sky-900/60 border-sky-600 text-white' : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'}`}
                >
                  {tag}
                </button>
              );
            })}
            <input
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                const clean = normalizeTag(newTag);
                if (clean && !tags.includes(clean)) setTags([...tags, clean]);
                setNewTag('');
              }}
              placeholder={t('New tag, then Enter')}
              className="w-40 px-2 py-1 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-100"
            />
          </div>
        </div>

        <div>
          <span className={labelClass}>{t('Rules that apply')}</span>
          <div className="flex flex-wrap gap-1.5 mb-1.5">
            {ruleIds.map((id) => (
              <span key={id} className="flex items-center gap-1 pl-2 pr-1 py-0.5 text-xs rounded-md bg-violet-950/60 border border-violet-700/60 text-violet-100">
                {rules.find((r) => r.id === id)?.name ?? id}
                <button type="button" onClick={() => setRuleIds(ruleIds.filter((x) => x !== id))} aria-label={t('Remove')} className="p-0.5 hover:text-white">
                  <CloseIcon className="w-3 h-3" />
                </button>
              </span>
            ))}
            {ruleIds.length === 0 && <span className="text-xs text-slate-500">{rules.length ? t('None') : t('There are no rules yet (Compendium › Rules).')}</span>}
          </div>
          {rules.length > 0 && (
            <div className="relative">
              <input value={ruleQuery} onChange={(e) => setRuleQuery(e.target.value)} placeholder={t('Search a rule to add…')} className={inputClass} />
              {ruleMatches.length > 0 && (
                <ul className="absolute z-10 mt-1 w-full bg-slate-900 border border-slate-700 rounded-md shadow-xl overflow-hidden">
                  {ruleMatches.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setRuleIds([...ruleIds, r.id]);
                          setRuleQuery('');
                        }}
                        className="w-full text-left px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
                      >
                        {r.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {(carriers.length > 0 || chapters.length > 0) && (
          <div className="text-xs text-slate-400 space-y-1 border-t border-slate-800 pt-3">
            {carriers.length > 0 && (
              <p className="flex flex-wrap items-center gap-1.5">
                {t('Carried by')}:
                {carriers.map(({ character, quantity }) => (
                  <button key={character.id} type="button" onClick={() => onOpenCharacter(character.id)} className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 hover:text-white">
                    {character.name} ×{quantity}
                  </button>
                ))}
              </p>
            )}
            {chapters.length > 0 && (
              <p className="flex flex-wrap items-center gap-1.5">
                {t('Mentioned in')}:
                {chapters.map((ch) => (
                  <button key={ch.id} type="button" onClick={() => onOpenChapter(ch.id)} className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 hover:text-white">
                    {ch.title}
                  </button>
                ))}
              </p>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          {onDelete ? (
            <button type="button" onClick={onDelete} className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-rose-300 hover:bg-rose-950/50 rounded-md">
              <DeleteIcon /> {t('Delete')}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800 rounded-md">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-1.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md">
              {t('Save item')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};

// ---------------------------------------------------------------------------- rules

const RulesList: React.FC<{
  rules: GameRule[];
  total: number;
  categories: { id: string; name: string }[];
  onOpen: (rule: GameRule) => void;
  onToggle: (rule: GameRule) => void;
  onLoadStarter: () => void;
}> = ({ rules, total, categories, onOpen, onToggle, onLoadStarter }) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  if (total === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center py-16 space-y-2">
        <ScrollIcon className="w-8 h-8 text-slate-600" />
        <p className="text-sm font-medium text-slate-300">{t('No rules yet')}</p>
        <p className="text-xs text-slate-400 max-w-sm">
          {t('Keep the mechanics and lore of your game here. Active rules are visible to players at the table.')}
        </p>
        <button type="button" onClick={onLoadStarter} className="mt-2 px-3 py-1.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md">
          {t('Load starter rules')}
        </button>
      </div>
    );
  }
  if (rules.length === 0) return <p className="text-sm text-slate-400 py-8 text-center">{t('No rules match the filters.')}</p>;
  const groups: { id: 'active' | 'inactive'; title: string; list: GameRule[] }[] = [
    { id: 'active', title: t('Active rules'), list: rules.filter((r) => r.isActive) },
    { id: 'inactive', title: t('Inactive rules'), list: rules.filter((r) => !r.isActive) },
  ];
  return (
    <div className="space-y-4">
      {groups
        .filter((g) => g.list.length)
        .map((g) => (
          <section key={g.id}>
            <button
              type="button"
              onClick={() => setCollapsed((c) => ({ ...c, [g.id]: !c[g.id] }))}
              aria-expanded={!collapsed[g.id]}
              className="flex items-center gap-1.5 text-sm font-semibold text-slate-200 mb-2"
            >
              {collapsed[g.id] ? <ChevronRightIcon /> : <ChevronDownIcon className="w-4 h-4" />}
              {g.title} <span className="font-mono text-xs text-slate-500 tabular-nums">{g.list.length}</span>
            </button>
            {!collapsed[g.id] && (
              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {g.list.map((rule) => (
                  <div
                    key={rule.id}
                    className={`p-3 rounded-lg border flex flex-col gap-1.5 ${
                      rule.isActive ? 'bg-emerald-950/20 border-emerald-900/60' : 'bg-slate-950/50 border-slate-800 opacity-80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button type="button" onClick={() => onOpen(rule)} className="text-left text-sm font-semibold text-white hover:text-sky-300">
                        {rule.name}
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.isActive}
                        aria-label={rule.isActive ? t('Deactivate {name}', { name: rule.name }) : t('Activate {name}', { name: rule.name })}
                        onClick={() => onToggle(rule)}
                        className={`shrink-0 w-8 h-4 rounded-full relative transition-colors ${rule.isActive ? 'bg-emerald-600' : 'bg-slate-700'}`}
                      >
                        <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${rule.isActive ? 'left-[18px]' : 'left-0.5'}`} />
                      </button>
                    </div>
                    <button type="button" onClick={() => onOpen(rule)} className="text-left text-xs text-slate-400 line-clamp-3">
                      {rule.description || '—'}
                    </button>
                    <div className="flex flex-wrap gap-1 mt-auto">
                      {rule.categoryIds.map((id) => (
                        <span key={id} className="px-1.5 py-0.5 text-[10px] rounded bg-slate-800 text-slate-300">
                          {catName.get(id) ?? id}
                        </span>
                      ))}
                      {rule.examples.length > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded text-slate-500">
                          {t('{n} examples', { n: rule.examples.length })}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
    </div>
  );
};

const RuleEditor: React.FC<{
  rule: GameRule | null;
  categories: { id: string; name: string }[];
  items: GameItem[];
  onClose: () => void;
  onSave: (input: RuleInput) => void;
  onDelete?: () => void;
  onError: (message: string) => void;
}> = ({ rule, categories, items, onClose, onSave, onDelete, onError }) => {
  const [name, setName] = useState(rule?.name ?? '');
  const [description, setDescription] = useState(rule?.description ?? '');
  const [categoryIds, setCategoryIds] = useState<string[]>(rule?.categoryIds ?? []);
  const [examples, setExamples] = useState<string[]>(rule?.examples ?? []);
  const [example, setExample] = useState('');
  const [images, setImages] = useState<string[]>(rule?.images ?? []);
  const [isActive, setIsActive] = useState(rule?.isActive ?? true);
  return (
    <Modal title={rule ? t('Edit rule') : t('New rule')} onClose={onClose} widthClass="max-w-2xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return onError(t('The name is required.'));
          onSave({ name, description, categoryIds, examples: example.trim() ? [...examples, example] : examples, images, isActive });
        }}
        className="space-y-4"
      >
        <div className="flex items-end gap-3">
          <label className="block flex-grow">
            <span className={labelClass}>{t('Name')}</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={t('e.g., Difficult Terrain')} className={inputClass} />
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-200 cursor-pointer">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="accent-emerald-500 w-4 h-4" />
            {t('Active')}
          </label>
        </div>
        <p className="-mt-2 text-xs text-slate-500">{t('Active rules are in play and players can read them.')}</p>
        <label className="block">
          <span className={labelClass}>{t('Description')}</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={8000} className={inputClass} />
        </label>
        <div>
          <span className={labelClass}>{t('Categories')}</span>
          {categories.length === 0 ? (
            <p className="text-xs text-slate-500">{t('No categories yet.')}</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => {
                const on = categoryIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setCategoryIds(on ? categoryIds.filter((x) => x !== c.id) : [...categoryIds, c.id])}
                    className={`px-2 py-1 text-xs rounded-md border ${on ? 'bg-sky-900/60 border-sky-600 text-white' : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'}`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div>
          <span className={labelClass}>{t('Examples')}</span>
          <ul className="space-y-1 mb-1.5">
            {examples.map((ex, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-slate-200 bg-slate-950/60 border border-slate-800 rounded-md px-2.5 py-1.5">
                <span className="flex-grow">{ex}</span>
                <button type="button" onClick={() => setExamples(examples.filter((_, j) => j !== i))} aria-label={t('Remove')} className="p-0.5 text-slate-500 hover:text-rose-300">
                  <CloseIcon className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
          <input
            value={example}
            onChange={(e) => setExample(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (example.trim()) setExamples([...examples, example.trim()]);
              setExample('');
            }}
            placeholder={t('New example, then Enter')}
            className={inputClass}
          />
        </div>
        <ImageGalleryField values={images} onChange={setImages} label={t('Reference images')} onError={onError} />
        {items.length > 0 && (
          <p className="text-xs text-slate-400 border-t border-slate-800 pt-3">
            {t('Used by items: {names}', { names: items.map((i) => i.name).join(', ') })}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 pt-1">
          {onDelete ? (
            <button type="button" onClick={onDelete} className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-rose-300 hover:bg-rose-950/50 rounded-md">
              <DeleteIcon /> {t('Delete')}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800 rounded-md">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-1.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md">
              {t('Save rule')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};

export default CompendiumView;

// ---------------------------------------------------------------------------- host (binds the domain actions)

export const CompendiumWorkspace: React.FC<{
  mapData: MapData;
  setMapData: React.Dispatch<React.SetStateAction<MapData | null>>;
  tab: CompendiumTab;
  filters: CompendiumFilters;
  onUiChange: Props['onUiChange'];
  onOpenCharacter: (id: string) => void;
  onOpenChapter: (id: string) => void;
  onConfirm: (request: ConfirmRequest) => void;
  notify: (message: string, options?: { tone?: 'info' | 'success' | 'warning' | 'agent' }) => void;
}> = ({ mapData, setMapData, notify, ...rest }) => {
  const onError = (message: string) => notify(message, { tone: 'warning' });
  /** Runs a pure change against the current map; domain errors become a toast. */
  const apply = <R,>(fn: (map: MapData) => { map: MapData; result: R }, message?: string): R | null => {
    try {
      const { map, result } = fn(mapData);
      setMapData(map);
      if (message) notify(message, { tone: 'success' });
      return result;
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
      return null;
    }
  };
  const plain = (fn: (map: MapData) => MapData, message?: string) => apply((m) => ({ map: fn(m), result: true }), message);
  return (
    <CompendiumView
      {...rest}
      mapData={mapData}
      onError={onError}
      onApply={(change, message) => plain(change, message) !== null}
      onLoadStarterRules={() =>
        apply((m) => {
          const r = mergeStarterRules(m, { rules: STARTER_RULES, categories: STARTER_RULE_CATEGORIES });
          return { map: r.map, result: r };
        }) &&
        notify(t('Starter rules loaded. Rules you already had were kept.'), { tone: 'success' })
      }
      onLoadPyRatsRules={() =>
        plain(m => mergeStarterRules(m, { rules: PYRATS_RULES, categories: PYRATS_CATEGORIES }).map,
          t('Starter rules loaded. Rules you already had were kept.'))
      }
      actions={{
        createItem: (input) => apply((m) => { const r = createItem(m, input); return { map: r.map, result: r.item }; }, t('Item "{name}" saved', { name: input.name })),
        updateItem: (id, patch) => apply((m) => { const r = updateItem(m, id, patch); return { map: r.map, result: r.item }; }, t('Item "{name}" saved', { name: patch.name ?? '' })),
        deleteItem: (id) => plain((m) => deleteItem(m, id), t('Item deleted. You can undo this.')),
        addTag: (tag) => plain((m) => addItemTag(m, tag)),
        renameTag: (from, to) => plain((m) => renameItemTag(m, from, to)),
        deleteTag: (tag) => plain((m) => deleteItemTag(m, tag)),
        createRule: (input) => apply((m) => { const r = createRule(m, input); return { map: r.map, result: r.rule }; }, t('Rule "{name}" saved', { name: input.name })),
        updateRule: (id, patch) => apply((m) => { const r = updateRule(m, id, patch); return { map: r.map, result: r.rule }; }),
        deleteRule: (id) => plain((m) => deleteRule(m, id), t('Rule deleted. You can undo this.')),
        addCategory: (name) => plain((m) => createRuleCategory(m, name).map),
        renameCategory: (id, name) => plain((m) => renameRuleCategory(m, id, name)),
        deleteCategory: (id) => plain((m) => deleteRuleCategory(m, id)),
      }}
    />
  );
};
