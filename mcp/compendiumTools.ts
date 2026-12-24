import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { View } from '../types';
import { workspaceStore } from '../server/workspaceStore';
import { CompendiumFiltersPatchSchema } from '../server/uiStateSchema';
import { BonusesSchema, ItemSlotSchema, ItemUseSchema, RaritySchema } from '../server/crew';
import { isSafeMediaUrl } from '../services/hexCore';
import {
  addItemTag,
  changeInventory,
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
  generateCompendiumMarkdown,
  mergeStarterRules,
  renameItemTag,
  renameRuleCategory,
  updateItem,
  updateRule,
} from '../services/compendium';
import {
  buildChapterTree,
  createChapter,
  deleteChapter,
  findBrokenMentions,
  generateStoryMarkdown,
  listMentions,
  moveChapter,
  resolveMention,
  updateChapter,
} from '../services/storyChapters';
import { STARTER_RULES, STARTER_RULE_CATEGORIES } from '../data/starterRules';

/**
 * MCP tools for Compendium (Items, Rules), character inventories and Story › Chapters.
 * Every mutation goes through workspaceStore.mutateMap (live in the browser, undoable).
 */

import type { LiveMcpForward } from './liveMcpBridge';

type OkJson = (payload: unknown) => { content: { type: 'text'; text: string }[] };

const ImageUrlSchema = z
  .string()
  .max(12_000_000)
  .refine((v) => v.trim() === '' || isSafeMediaUrl(v), {
    message: 'Image must be an https://, http://, / URL or an image data URI.',
  });

const ItemFieldsSchema = {
  name: z.string().min(1).max(120),
  description: z.string().max(4000).optional(),
  image: ImageUrlSchema.optional().describe('Image URL or image data URI ("" removes it)'),
  price: z.number().min(0).max(1e9).optional(),
  minLevel: z.number().int().min(0).max(999).optional().describe('Minimum level to use it'),
  slot: ItemSlotSchema.nullable().optional().describe('Where it is worn; null = only carried'),
  rarity: RaritySchema.optional().describe('0 common, 1 uncommon, 2 rare, 3 epic, 4 mythic'),
  bonuses: BonusesSchema.optional().describe('What it adds while worn, e.g. {"dano":2}. Keys: fuerza, destreza, astucia, vida, suerte, dano, defensa, iniciativa, punteria, abordaje, trepar, sigilo, cerraduras, navegacion, percepcion, carisma, curar'),
  weight: z.number().int().min(0).max(999).optional(),
  use: ItemUseSchema.nullable().optional().describe('What happens when it is used up; null = nothing'),
  kidText: z.string().max(400).optional().describe('One short sentence for the children sheet in PyRats'),
  tags: z.array(z.string().max(40)).max(30).optional().describe('Tags; new tags are added to the tag list'),
  ruleIds: z.array(z.string()).max(50).optional().describe('Rules that apply to this item'),
};

const RuleFieldsSchema = {
  name: z.string().min(1).max(120),
  description: z.string().max(8000).optional(),
  categoryIds: z.array(z.string()).max(30).optional(),
  examples: z.array(z.string().max(1000)).max(50).optional(),
  images: z.array(ImageUrlSchema).max(24).optional(),
  isActive: z.boolean().optional().describe('Active rules are in play and visible to players'),
};

/** Items and rules can carry large data-URI images: summarise them in listings. */
const itemSummary = (i: { image?: string } & Record<string, unknown>, withImage = false) => ({
  ...i,
  image: withImage ? i.image : undefined,
  hasImage: Boolean(i.image),
});
const ruleSummary = (r: { images: string[] } & Record<string, unknown>, withImages = false) => ({
  ...r,
  images: withImages ? r.images : undefined,
  imageCount: r.images.length,
});

export function registerCompendiumAndChapterTools(server: McpServer, okJson: OkJson, forward?: LiveMcpForward) {
  const requireMap = () => workspaceStore.requireMap();

  // ======================================================================= Compendium UI

  server.registerTool(
    'set_compendium_filters',
    {
      title: 'Compendium Filters',
      description:
        'Open the Compendium workspace (Items or Rules tab) and set its filter bar: search text, item tag, rule category and rule status (all / active / inactive). Empty strings clear a filter.',
      inputSchema: {
        tab: z.enum(['items', 'rules']).optional(),
        ...CompendiumFiltersPatchSchema.shape,
      },
    },
    async ({ tab, ...filters }) => {
      const map = requireMap();
      if (filters.itemTag && !(map.itemTags || []).includes(filters.itemTag.trim().toLowerCase())) {
        throw new Error(`Item tag "${filters.itemTag}" does not exist. Tags: ${(map.itemTags || []).join(', ') || 'none'}.`);
      }
      if (filters.ruleCategoryId && !(map.ruleCategories || []).some((c) => c.id === filters.ruleCategoryId)) {
        throw new Error(`Rule category "${filters.ruleCategoryId}" does not exist (see list_rules → categories).`);
      }
      if (filters.itemTag) filters.itemTag = filters.itemTag.trim().toLowerCase();
      const snap = workspaceStore.updateUIState(
        { view: View.Compendium, ...(tab ? { compendiumTab: tab } : {}), compendiumFilters: filters },
        'mcp'
      );
      return okJson({ compendiumTab: snap.uiState.compendiumTab, compendiumFilters: snap.uiState.compendiumFilters });
    }
  );

  // ======================================================================= Items

  server.registerTool(
    'list_items',
    {
      title: 'List Items',
      description:
        'List the Compendium items (name, description, price, minimum level, tags, rules) and who carries them. Optional search and tag filters, like Compendium › Items.',
      inputSchema: {
        search: z.string().max(200).optional(),
        tag: z.string().max(40).optional(),
        includeImages: z.boolean().optional().describe('Include image data (may be large). Default false.'),
      },
    },
    async ({ search = '', tag = '', includeImages = false }) => {
      const map = requireMap();
      const items = filterItems(map.items || [], { search, itemTag: tag.trim().toLowerCase() });
      return okJson({
        count: items.length,
        tags: map.itemTags || [],
        items: items.map((i) => ({
          ...itemSummary(i as never, includeImages),
          carriedBy: findCharactersWithItem(map, i.id).map(({ character, quantity }) => ({
            characterId: character.id,
            name: character.name,
            quantity,
          })),
        })),
      });
    }
  );

  server.registerTool(
    'create_item',
    {
      title: 'Create Item',
      description: 'Add an item to Compendium › Items (equipment, consumables, artefacts…).',
      inputSchema: ItemFieldsSchema,
    },
    async (args) => {
      const holder: { item?: unknown } = {};
      const snap = workspaceStore.mutateMap((current) => {
        const res = createItem(current, args);
        holder.item = res.item;
        return res.map;
      });
      return okJson({ created: itemSummary(holder.item as never), version: snap.version });
    }
  );

  server.registerTool(
    'update_item',
    {
      title: 'Update Item',
      description: 'Edit a Compendium item. Only the fields given change; `tags` and `ruleIds` replace the lists.',
      inputSchema: { itemId: z.string(), ...z.object(ItemFieldsSchema).partial().shape },
    },
    async ({ itemId, ...patch }) => {
      const holder: { item?: unknown } = {};
      const snap = workspaceStore.mutateMap((current) => {
        const res = updateItem(current, itemId, patch);
        holder.item = res.item;
        return res.map;
      });
      return okJson({ updated: itemSummary(holder.item as never), version: snap.version });
    }
  );

  server.registerTool(
    'delete_item',
    {
      title: 'Delete Item',
      description: 'Delete a Compendium item. It is also removed from every inventory. Undo with `undo`.',
      inputSchema: { itemId: z.string() },
    },
    async ({ itemId }) => {
      const snap = workspaceStore.mutateMap((current) => deleteItem(current, itemId));
      return okJson({ deleted: itemId, version: snap.version });
    }
  );

  server.registerTool(
    'manage_item_tags',
    {
      title: 'Manage Item Tags',
      description:
        'Add, rename or delete an item tag (Compendium › Items tag list). Deleting removes the tag from every item; renaming updates every item.',
      inputSchema: {
        action: z.enum(['add', 'rename', 'delete']),
        tag: z.string().min(1).max(40),
        newTag: z.string().max(40).optional().describe('Required for rename'),
      },
    },
    async ({ action, tag, newTag }) => {
      if (action === 'rename' && !newTag) throw new Error('newTag is required to rename a tag.');
      const snap = workspaceStore.mutateMap((current) =>
        action === 'add' ? addItemTag(current, tag) : action === 'delete' ? deleteItemTag(current, tag) : renameItemTag(current, tag, newTag!)
      );
      return okJson({ tags: snap.mapData?.itemTags ?? [], version: snap.version });
    }
  );

  server.registerTool(
    'change_inventory',
    {
      title: 'Give or Take an Item',
      description:
        "Change how many of an item a cast member carries (Story › Cast › Inventory). A positive quantity gives items, a negative one takes them; reaching 0 removes the item from the inventory.",
      inputSchema: {
        characterId: z.string(),
        itemId: z.string(),
        quantity: z.number().int().min(-99_999).max(99_999).refine((q) => q !== 0, 'Quantity cannot be 0'),
      },
    },
    async ({ characterId, itemId, quantity }) => {
      const snap = workspaceStore.mutateMap((current) => changeInventory(current, characterId, itemId, quantity));
      const character = snap.mapData?.characters?.find((c) => c.id === characterId);
      return okJson({ characterId, inventory: character?.inventory ?? [], version: snap.version });
    }
  );

  // ======================================================================= Rules

  server.registerTool(
    'list_rules',
    {
      title: 'List Rules',
      description:
        'List the rule book (Compendium › Rules) with categories, examples and active state. Optional search, category and status filters.',
      inputSchema: {
        search: z.string().max(200).optional(),
        categoryId: z.string().optional(),
        status: z.enum(['all', 'active', 'inactive']).optional(),
        includeImages: z.boolean().optional(),
      },
    },
    async ({ search = '', categoryId = '', status = 'all', includeImages = false }) => {
      if (forward) return forward('list_rules', { search, categoryId, status, includeImages });
      const map = requireMap();
      const rules = filterRules(map.rules || [], { search, ruleCategoryId: categoryId, ruleStatus: status });
      return okJson({
        count: rules.length,
        total: (map.rules || []).length,
        categories: map.ruleCategories || [],
        rules: rules.map((r) => ruleSummary(r as never, includeImages)),
      });
    }
  );

  server.registerTool(
    'create_rule',
    {
      title: 'Create Rule',
      description: 'Add a rule to Compendium › Rules (mechanics or lore), with categories, examples and images.',
      inputSchema: RuleFieldsSchema,
    },
    async (args) => {
      if (forward) return forward('create_rule', args);
      const holder: { rule?: unknown } = {};
      const snap = workspaceStore.mutateMap((current) => {
        const res = createRule(current, { ...args, description: args.description ?? '' });
        holder.rule = res.rule;
        return res.map;
      });
      return okJson({ created: ruleSummary(holder.rule as never), version: snap.version });
    }
  );

  server.registerTool(
    'update_rule',
    {
      title: 'Update Rule',
      description: 'Edit a rule; use `isActive` to put it in or out of play. Lists given replace the old ones.',
      inputSchema: { ruleId: z.string(), ...z.object(RuleFieldsSchema).partial().shape },
    },
    async ({ ruleId, ...patch }) => {
      if (forward) return forward('update_rule', { ruleId, ...patch });
      const holder: { rule?: unknown } = {};
      const snap = workspaceStore.mutateMap((current) => {
        const res = updateRule(current, ruleId, patch);
        holder.rule = res.rule;
        return res.map;
      });
      return okJson({ updated: ruleSummary(holder.rule as never), version: snap.version });
    }
  );

  server.registerTool(
    'delete_rule',
    {
      title: 'Delete Rule',
      description: 'Delete a rule (also removed from items that referenced it). Undo with `undo`.',
      inputSchema: { ruleId: z.string() },
    },
    async ({ ruleId }) => {
      if (forward) return forward('delete_rule', { ruleId });
      const snap = workspaceStore.mutateMap((current) => deleteRule(current, ruleId));
      return okJson({ deleted: ruleId, version: snap.version });
    }
  );

  server.registerTool(
    'manage_rule_categories',
    {
      title: 'Manage Rule Categories',
      description:
        'Add, rename or delete a rule category. Deleting removes the category from every rule (the rules stay).',
      inputSchema: {
        action: z.enum(['add', 'rename', 'delete']),
        name: z.string().max(60).optional().describe('Name for add / rename'),
        categoryId: z.string().optional().describe('Category for rename / delete'),
      },
    },
    async ({ action, name, categoryId }) => {
      if (forward) return forward('manage_rule_categories', { action, name, categoryId });
      const holder: { category?: unknown } = {};
      const snap = workspaceStore.mutateMap((current) => {
        if (action === 'add') {
          if (!name) throw new Error('name is required.');
          const res = createRuleCategory(current, name);
          holder.category = res.category;
          return res.map;
        }
        if (!categoryId) throw new Error('categoryId is required.');
        if (action === 'rename') {
          if (!name) throw new Error('name is required.');
          return renameRuleCategory(current, categoryId, name);
        }
        return deleteRuleCategory(current, categoryId);
      });
      return okJson({ ...(holder.category ? { category: holder.category } : {}), categories: snap.mapData?.ruleCategories ?? [], version: snap.version });
    }
  );

  server.registerTool(
    'load_starter_rules',
    {
      title: 'Load Starter Rules',
      description: `Add the starter rule book (${STARTER_RULES.length} generic tabletop rules in ${STARTER_RULE_CATEGORIES.length} categories: movement, combat, magic, exploration…) to Compendium › Rules. Rules already in the map are kept. Undo with \`undo\`.`,
      inputSchema: {},
    },
    async () => {
      if (forward) return forward('load_starter_rules', {});
      const holder = { rules: 0, categories: 0 };
      const snap = workspaceStore.mutateMap((current) => {
        const res = mergeStarterRules(current, { rules: STARTER_RULES, categories: STARTER_RULE_CATEGORIES });
        holder.rules = res.addedRules;
        holder.categories = res.addedCategories;
        return res.map;
      });
      return okJson({ addedRules: holder.rules, addedCategories: holder.categories, version: snap.version });
    }
  );

  // ======================================================================= Story › Chapters

  server.registerTool(
    'list_chapters',
    {
      title: 'List Story Chapters',
      description:
        'List Story › Chapters in reading order with numbering (1, 1.1, …), depth, linked event and links found in the text. Set includeContent for the full text.',
      inputSchema: { includeContent: z.boolean().optional() },
    },
    async ({ includeContent = false }) => {
      const map = requireMap();
      return okJson({
        summary: map.storySummary ?? '',
        chapters: buildChapterTree(map.chapters || []).map(({ chapter, depth, number }) => ({
          id: chapter.id,
          number,
          depth,
          title: chapter.title,
          parentId: chapter.parentId,
          linkedEventId: chapter.linkedEventId,
          links: listMentions(chapter.content).map((m) => ({
            kind: m.kind,
            id: m.id,
            label: m.label,
            exists: resolveMention(map, m.kind, m.id) !== null,
          })),
          ...(includeContent ? { content: chapter.content } : { words: chapter.content.split(/\s+/).filter(Boolean).length }),
        })),
        brokenLinks: findBrokenMentions(map),
        linkSyntax: '@[label](kind:id) with kind = event | character | item | rule | region | chapter',
      });
    }
  );

  const ChapterContentSchema = z
    .string()
    .max(50_000)
    .describe('Plain text. Link things inline with @[label](kind:id), kind = event | character | item | rule | region | chapter');

  server.registerTool(
    'create_chapter',
    {
      title: 'Create Chapter',
      description:
        'Add a chapter or scene to Story › Chapters, at the end of its parent (or right after `afterId`). Optionally link it to a map event.',
      inputSchema: {
        title: z.string().min(1).max(160),
        content: ChapterContentSchema.optional(),
        parentId: z.string().nullable().optional().describe('Parent chapter (null or omitted = top level)'),
        afterId: z.string().optional().describe('Sibling to insert after'),
        linkedEventId: z.string().optional(),
        open: z.boolean().optional().describe('Open it in the browser (Story › Chapters)'),
      },
    },
    async ({ open, ...input }) => {
      const holder: { id?: string } = {};
      const snap = workspaceStore.mutateMap((current) => {
        const res = createChapter(current, input);
        holder.id = res.chapter.id;
        return res.map;
      });
      if (open) workspaceStore.updateUIState({ view: View.Story, storyMode: 'chapters', focusedChapterId: holder.id! }, 'mcp');
      const row = buildChapterTree(snap.mapData?.chapters || []).find((r) => r.chapter.id === holder.id);
      return okJson({ created: { id: holder.id, number: row?.number, title: row?.chapter.title }, version: snap.version });
    }
  );

  server.registerTool(
    'update_chapter',
    {
      title: 'Update Chapter',
      description: 'Edit a chapter title, text or linked event (linkedEventId "" or null unlinks).',
      inputSchema: {
        chapterId: z.string(),
        title: z.string().min(1).max(160).optional(),
        content: ChapterContentSchema.optional(),
        linkedEventId: z.string().nullable().optional(),
      },
    },
    async ({ chapterId, ...patch }) => {
      const snap = workspaceStore.mutateMap((current) => updateChapter(current, chapterId, patch).map);
      return okJson({ updated: chapterId, version: snap.version });
    }
  );

  server.registerTool(
    'move_chapter',
    {
      title: 'Move Chapter',
      description:
        'Reorder a chapter one step (direction up/down) or move it under another parent (parentId, null = top level) at a position (index, 0-based).',
      inputSchema: {
        chapterId: z.string(),
        direction: z.enum(['up', 'down']).optional(),
        parentId: z.string().nullable().optional(),
        index: z.number().int().min(0).optional(),
      },
    },
    async ({ chapterId, ...move }) => {
      const snap = workspaceStore.mutateMap((current) => moveChapter(current, chapterId, move));
      return okJson({
        order: buildChapterTree(snap.mapData?.chapters || []).map((r) => `${r.number} ${r.chapter.title}`),
        version: snap.version,
      });
    }
  );

  server.registerTool(
    'delete_chapter',
    {
      title: 'Delete Chapter',
      description: 'Delete a chapter and all its sub-chapters. Undo with `undo`.',
      inputSchema: { chapterId: z.string() },
    },
    async ({ chapterId }) => {
      const holder: { ids: string[] } = { ids: [] };
      const snap = workspaceStore.mutateMap((current) => {
        const res = deleteChapter(current, chapterId);
        holder.ids = res.deletedIds;
        return res.map;
      });
      if (holder.ids.includes(snap.uiState.focusedChapterId ?? '')) {
        workspaceStore.updateUIState({ focusedChapterId: null }, 'mcp');
      }
      return okJson({ deleted: holder.ids, version: snap.version });
    }
  );

  server.registerTool(
    'set_story_summary',
    {
      title: 'Set Story Summary',
      description: 'Replace the overall story summary shown at the top of Story › Chapters (same link syntax as chapters).',
      inputSchema: { summary: ChapterContentSchema },
    },
    async ({ summary }) => {
      const snap = workspaceStore.mutateMap((current) => ({ ...current, storySummary: summary }));
      return okJson({ version: snap.version });
    }
  );

  // ======================================================================= Resources

  server.registerResource(
    'workspace-compendium',
    'hexmap://workspace/compendium.md',
    {
      title: 'Compendium (Markdown)',
      description: 'Items, character sheets and the rule book as Markdown.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      const map = workspaceStore.getSnapshot().mapData;
      return {
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: map ? generateCompendiumMarkdown(map) : '# No active map' }],
      };
    }
  );

  server.registerResource(
    'workspace-story',
    'hexmap://workspace/story.md',
    {
      title: 'Story chapters (Markdown)',
      description: 'The story summary and every chapter in reading order.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      const map = workspaceStore.getSnapshot().mapData;
      return {
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: map ? generateStoryMarkdown(map) : '# No active map' }],
      };
    }
  );
}
