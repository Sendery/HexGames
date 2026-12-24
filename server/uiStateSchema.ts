import { z } from 'zod';
import { AnnotationCategory, BoardEffectKind, View } from '../types';
import { BOARD_EFFECTS } from '../services/tiles/stage';

/**
 * Zod schemas for the shared workspace UI state. Used to validate browser sync
 * payloads (`POST /api/workspace`) and MCP tool arguments, so both transports
 * accept exactly the same shape.
 */

export const ViewSchema = z.enum([View.Setup, View.Editor, View.Timeline, View.Story, View.Compendium, View.Table, View.Export]);
export const CanvasToolSchema = z.enum(['inspect', 'pan', 'measure']);
export const SidebarTabSchema = z.enum(['events', 'regions', 'board']);
export const TimelineTabSchema = z.enum(['matrix', 'flow', 'manage', 'milestones', 'alerts']);
export const StoryModeSchema = z.enum(['player', 'editor', 'cast', 'chapters']);
export const CompendiumTabSchema = z.enum(['items', 'rules']);
export const CompendiumFiltersPatchSchema = z
  .object({
    search: z.string().max(200),
    itemTag: z.string().max(60),
    ruleCategoryId: z.string().max(80),
    ruleStatus: z.enum(['all', 'active', 'inactive']),
  })
  .partial();
export const EventStatusSchema = z.enum(['scheduled', 'active', 'resolved', 'cancelled']);
export const EventEditorModeSchema = z.enum(['list', 'add', 'edit']);

const categoryValues = Object.values(AnnotationCategory) as [
  AnnotationCategory,
  ...AnnotationCategory[],
];
export const CategorySchema = z.enum(categoryValues);

export const LayerSettingsPatchSchema = z.object({
  showRegions: z.boolean().optional(),
  showEventLinks: z.boolean().optional(),
  showStoryPath: z.boolean().optional(),
  hoverZoom: z.number().min(1).max(4).optional(),
  previewPlayerView: z.boolean().optional(),
});

export const EventFiltersPatchSchema = z.object({
  categories: z.partialRecord(CategorySchema, z.boolean()).optional(),
  statuses: z.partialRecord(EventStatusSchema, z.boolean()).optional(),
  search: z.string().max(200).optional(),
});

export const TimelineFiltersPatchSchema = z.object({
  search: z.string().max(200).optional(),
  status: z.union([EventStatusSchema, z.literal('all')]).optional(),
  priority: z.enum(['low', 'normal', 'high', 'critical', 'all']).optional(),
  category: z.union([CategorySchema, z.literal('all')]).optional(),
  groupBy: z.enum(['none', 'category', 'status', 'region']).optional(),
});

export const ViewportCommandSchema = z.object({
  action: z.enum(['fit', 'zoom_in', 'zoom_out', 'set_zoom', 'center_hex', 'center_region']),
  zoom: z.number().min(0.15).max(10).optional(),
  hexId: z.string().optional(),
  regionId: z.string().optional(),
  nonce: z.number(),
});

export const BoardEffectSchema = z.object({
  kind: z.enum(BOARD_EFFECTS.map((e) => e.id) as [BoardEffectKind, ...BoardEffectKind[]]),
  hexId: z.string().max(24).optional(),
  radius: z.number().min(0).max(12).optional(),
  strength: z.number().min(0).max(1).optional(),
  nonce: z.number(),
});

export const EventEditorStateSchema = z.object({
  hexId: z.string(),
  eventId: z.string().nullable(),
  mode: EventEditorModeSchema,
});

export const WorkspaceUIStatePatchSchema = z.object({
  view: ViewSchema.optional(),
  turnFilterEnabled: z.boolean().optional(),
  currentTurn: z.number().int().min(1).optional(),
  isPlaying: z.boolean().optional(),
  previewEncounterId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/).nullable().optional(),
  activeEncounterId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/).nullable().optional(),
  focusedHexId: z.string().nullable().optional(),
  focusedEventId: z.string().nullable().optional(),
  measureHexIds: z.tuple([z.string().nullable(), z.string().nullable()]).optional(),
  focusedDialogueEventId: z.string().nullable().optional(),
  activeDialogueLineIndex: z.number().int().min(0).nullable().optional(),
  activeTool: CanvasToolSchema.optional(),
  sidebarTab: SidebarTabSchema.optional(),
  timelineTab: TimelineTabSchema.optional(),
  storyMode: StoryModeSchema.optional(),
  storyAutoPlay: z.boolean().optional(),
  focusedChapterId: z.string().nullable().optional(),
  compendiumTab: CompendiumTabSchema.optional(),
  compendiumFilters: CompendiumFiltersPatchSchema.optional(),
  timelineFilters: TimelineFiltersPatchSchema.optional(),
  layers: LayerSettingsPatchSchema.optional(),
  filters: EventFiltersPatchSchema.optional(),
  viewportCommand: ViewportCommandSchema.nullable().optional(),
  boardEffect: BoardEffectSchema.nullable().optional(),
  eventEditor: EventEditorStateSchema.nullable().optional(),
  locale: z.string().max(10).optional(),
});
