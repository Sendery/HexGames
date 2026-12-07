import { MapData, StoryChapter } from '../types';
import { getAnnotationLabel } from './hexCore';

/**
 * Story › Chapters: a tree of chapters and scenes with plain-text content.
 * Links to other things are written inline as `@[label](kind:id)`, e.g. `@[Captain Veyra](character:char-1)`.
 * They are parsed into segments and rendered as safe chips (never as HTML).
 * DOM-free: used by the browser and by the MCP tools.
 */

export type MentionKind = 'event' | 'character' | 'item' | 'rule' | 'region' | 'chapter';
export const MENTION_KINDS: MentionKind[] = ['event', 'character', 'item', 'rule', 'region', 'chapter'];

export type ChapterSegment =
  | { type: 'text'; text: string }
  | { type: 'mention'; label: string; kind: MentionKind; id: string };

const MENTION_RE = /@\[([^\]\n]{1,80})\]\((event|character|item|rule|region|chapter):([A-Za-z0-9_.:-]{1,80})\)/g;

export const makeMention = (label: string, kind: MentionKind, id: string) =>
  `@[${label.replace(/[[\]\n]/g, ' ').trim().slice(0, 80) || kind}](${kind}:${id})`;

export function parseChapterContent(content: string): ChapterSegment[] {
  const out: ChapterSegment[] = [];
  let last = 0;
  for (const m of content.matchAll(MENTION_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ type: 'text', text: content.slice(last, at) });
    out.push({ type: 'mention', label: m[1], kind: m[2] as MentionKind, id: m[3] });
    last = at + m[0].length;
  }
  if (last < content.length) out.push({ type: 'text', text: content.slice(last) });
  return out;
}

export const listMentions = (content: string) =>
  parseChapterContent(content).filter((s): s is Extract<ChapterSegment, { type: 'mention' }> => s.type === 'mention');

/** Current name of a linked thing, or null when it no longer exists. */
export function resolveMention(map: MapData, kind: MentionKind, id: string): string | null {
  switch (kind) {
    case 'event': {
      const a = map.annotations.find((x) => x.id === id);
      return a ? getAnnotationLabel(a) : null;
    }
    case 'character':
      return map.characters?.find((x) => x.id === id)?.name ?? null;
    case 'item':
      return map.items?.find((x) => x.id === id)?.name ?? null;
    case 'rule':
      return map.rules?.find((x) => x.id === id)?.name ?? null;
    case 'region':
      return map.regions.find((x) => x.id === id)?.name ?? null;
    case 'chapter':
      return map.chapters?.find((x) => x.id === id)?.title ?? null;
  }
}

/** Mentions whose target was deleted. */
export function findBrokenMentions(map: MapData) {
  return (map.chapters || []).flatMap((ch) =>
    listMentions(ch.content)
      .filter((m) => resolveMention(map, m.kind, m.id) === null)
      .map((m) => ({ chapterId: ch.id, chapterTitle: ch.title, ...m }))
  );
}

/** Chapters that link to a thing (by mention or, for events, as their linked event). */
export function findChaptersMentioning(map: MapData, kind: MentionKind, id: string): StoryChapter[] {
  return (map.chapters || []).filter(
    (ch) => (kind === 'event' && ch.linkedEventId === id) || listMentions(ch.content).some((m) => m.kind === kind && m.id === id)
  );
}

// ---------------------------------------------------------------------------- tree

export interface ChapterTreeRow {
  chapter: StoryChapter;
  depth: number;
  /** "1", "1.2", "1.2.1" */
  number: string;
  hasChildren: boolean;
}

const siblingsOf = (chapters: StoryChapter[], parentId: string | null) =>
  chapters.filter((c) => c.parentId === parentId).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

/** Chapters in reading order (depth-first), numbered. Orphans (missing parent) are shown at the top level. */
export function buildChapterTree(chapters: StoryChapter[]): ChapterTreeRow[] {
  const ids = new Set(chapters.map((c) => c.id));
  const norm = chapters.map((c) => (c.parentId && !ids.has(c.parentId) ? { ...c, parentId: null } : c));
  const rows: ChapterTreeRow[] = [];
  const seen = new Set<string>();
  const walk = (parentId: string | null, depth: number, prefix: string) => {
    siblingsOf(norm, parentId).forEach((chapter, i) => {
      if (seen.has(chapter.id)) return;
      seen.add(chapter.id);
      const number = prefix ? `${prefix}.${i + 1}` : String(i + 1);
      const hasChildren = norm.some((c) => c.parentId === chapter.id);
      rows.push({ chapter, depth, number, hasChildren });
      walk(chapter.id, depth + 1, number);
    });
  };
  walk(null, 0, '');
  return rows;
}

const descendantsOf = (chapters: StoryChapter[], id: string): Set<string> => {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const c of chapters) if (c.parentId === cur && !out.has(c.id)) {
      out.add(c.id);
      stack.push(c.id);
    }
  }
  return out;
};

export const newChapterId = () => `chap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function assertParent(map: MapData, parentId: string | null | undefined) {
  if (parentId && !(map.chapters || []).some((c) => c.id === parentId)) throw new Error(`Parent chapter "${parentId}" not found.`);
}
function assertEvent(map: MapData, eventId: string | undefined) {
  if (eventId && !map.annotations.some((a) => a.id === eventId)) throw new Error(`Event "${eventId}" not found.`);
}

export type ChapterInput = { title: string; content?: string; parentId?: string | null; linkedEventId?: string };

/** Adds a chapter at the end of its parent (or after `afterId` when given). */
export function createChapter(map: MapData, input: ChapterInput & { afterId?: string }): { map: MapData; chapter: StoryChapter } {
  const chapters = map.chapters || [];
  const parentId = input.parentId ?? null;
  assertParent(map, parentId);
  assertEvent(map, input.linkedEventId);
  const siblings = siblingsOf(chapters, parentId);
  const afterIdx = input.afterId ? siblings.findIndex((s) => s.id === input.afterId) : -1;
  const chapter: StoryChapter = {
    id: newChapterId(),
    parentId,
    title: input.title.trim().slice(0, 160) || 'Untitled chapter',
    content: (input.content ?? '').slice(0, 50_000),
    order: 0,
    linkedEventId: input.linkedEventId || undefined,
  };
  const ordered = [...siblings];
  ordered.splice(afterIdx >= 0 ? afterIdx + 1 : ordered.length, 0, chapter);
  const orderOf = new Map(ordered.map((c, i) => [c.id, i + 1]));
  const next = [...chapters, chapter].map((c) => (orderOf.has(c.id) ? { ...c, order: orderOf.get(c.id)! } : c));
  return { map: { ...map, chapters: next }, chapter: next.find((c) => c.id === chapter.id)! };
}

export function updateChapter(
  map: MapData,
  chapterId: string,
  patch: { title?: string; content?: string; linkedEventId?: string | null }
): { map: MapData; chapter: StoryChapter } {
  const chapters = map.chapters || [];
  const existing = chapters.find((c) => c.id === chapterId);
  if (!existing) throw new Error(`Chapter "${chapterId}" not found.`);
  if (patch.linkedEventId) assertEvent(map, patch.linkedEventId);
  const chapter: StoryChapter = {
    ...existing,
    ...(patch.title !== undefined ? { title: patch.title.trim().slice(0, 160) || existing.title } : {}),
    ...(patch.content !== undefined ? { content: patch.content.slice(0, 50_000) } : {}),
    ...(patch.linkedEventId !== undefined ? { linkedEventId: patch.linkedEventId || undefined } : {}),
  };
  return { map: { ...map, chapters: chapters.map((c) => (c.id === chapterId ? chapter : c)) }, chapter };
}

/** Deletes a chapter and all its sub-chapters. */
export function deleteChapter(map: MapData, chapterId: string): { map: MapData; deletedIds: string[] } {
  const chapters = map.chapters || [];
  if (!chapters.some((c) => c.id === chapterId)) throw new Error(`Chapter "${chapterId}" not found.`);
  const gone = new Set([chapterId, ...descendantsOf(chapters, chapterId)]);
  return { map: { ...map, chapters: chapters.filter((c) => !gone.has(c.id)) }, deletedIds: [...gone] };
}

/**
 * Moves a chapter: one step up/down among its siblings, and/or under another parent
 * (null = top level) at `index` (default: last). A chapter cannot move under itself.
 */
export function moveChapter(
  map: MapData,
  chapterId: string,
  move: { direction?: 'up' | 'down'; parentId?: string | null; index?: number }
): MapData {
  const chapters = map.chapters || [];
  const chapter = chapters.find((c) => c.id === chapterId);
  if (!chapter) throw new Error(`Chapter "${chapterId}" not found.`);
  const targetParent = move.parentId !== undefined ? move.parentId : chapter.parentId;
  if (targetParent) {
    assertParent(map, targetParent);
    if (targetParent === chapterId || descendantsOf(chapters, chapterId).has(targetParent)) {
      throw new Error('A chapter cannot be moved inside itself.');
    }
  }
  const siblings = siblingsOf(chapters, targetParent).filter((c) => c.id !== chapterId);
  let index: number;
  if (move.direction && targetParent === chapter.parentId) {
    const current = siblingsOf(chapters, targetParent).findIndex((c) => c.id === chapterId);
    index = Math.max(0, Math.min(siblings.length, current + (move.direction === 'up' ? -1 : 1)));
  } else {
    index = Math.max(0, Math.min(siblings.length, move.index ?? siblings.length));
  }
  const ordered = [...siblings];
  ordered.splice(index, 0, { ...chapter, parentId: targetParent });
  const orderOf = new Map(ordered.map((c, i) => [c.id, i + 1]));
  const oldSiblings = siblingsOf(chapters, chapter.parentId).filter((c) => c.id !== chapterId);
  const oldOrder = new Map(oldSiblings.map((c, i) => [c.id, i + 1]));
  return {
    ...map,
    chapters: chapters.map((c) => {
      if (c.id === chapterId) return { ...c, parentId: targetParent, order: orderOf.get(c.id)! };
      if (orderOf.has(c.id)) return { ...c, order: orderOf.get(c.id)! };
      if (oldOrder.has(c.id)) return { ...c, order: oldOrder.get(c.id)! };
      return c;
    }),
  };
}

// ---------------------------------------------------------------------------- export

const plainText = (content: string) =>
  parseChapterContent(content)
    .map((s) => (s.type === 'text' ? s.text : `**${s.label}**`))
    .join('');

export function generateStoryMarkdown(map: MapData): string {
  const lines: string[] = [`# ${map.name?.trim() || 'Hex map'}: Story`, ''];
  if (map.storySummary?.trim()) lines.push('## Summary', '', plainText(map.storySummary.trim()), '');
  const rows = buildChapterTree(map.chapters || []);
  if (!rows.length) lines.push('_No chapters yet._', '');
  for (const row of rows) {
    const level = Math.min(6, row.depth + 2);
    lines.push(`${'#'.repeat(level)} ${row.number}. ${row.chapter.title}`, '');
    const ev = row.chapter.linkedEventId ? map.annotations.find((a) => a.id === row.chapter.linkedEventId) : undefined;
    if (ev) lines.push(`_Event: ${getAnnotationLabel(ev)} (hex ${ev.hexId})_`, '');
    if (row.chapter.content.trim()) lines.push(plainText(row.chapter.content.trim()), '');
  }
  return lines.join('\n');
}
