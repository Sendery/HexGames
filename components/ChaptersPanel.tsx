import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapData } from '../types';
import { t } from '../i18n';
import { getAnnotationLabel } from '../services/hexCore';
import {
  buildChapterTree,
  createChapter,
  deleteChapter,
  findBrokenMentions,
  makeMention,
  MentionKind,
  moveChapter,
  parseChapterContent,
  resolveMention,
  updateChapter,
} from '../services/storyChapters';
import { ConfirmRequest } from './ui';
import {
  AddIcon,
  AlertTriangleIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BookMarkedIcon,
  DeleteIcon,
  EditIcon,
  EyeIcon,
  IndentIcon,
  LinkIcon,
  MapPinIcon,
  OutdentIcon,
  SearchIcon,
} from './icons';

/**
 * Story › Chapters: the written story as a tree of chapters and scenes.
 * The text is plain; links are `@[label](kind:id)` and are shown as chips (never as HTML).
 * All changes use the pure helpers of services/storyChapters (the same ones the MCP tools use).
 */

const KIND_LABEL: Record<MentionKind, string> = {
  event: 'Event',
  character: 'Cast member',
  item: 'Item',
  rule: 'Rule',
  region: 'Region',
  chapter: 'Chapter',
};
const KIND_TONE: Record<MentionKind, string> = {
  event: 'bg-sky-950/70 border-sky-700/70 text-sky-100',
  character: 'bg-violet-950/70 border-violet-700/70 text-violet-100',
  item: 'bg-amber-950/60 border-amber-700/70 text-amber-100',
  rule: 'bg-emerald-950/60 border-emerald-700/70 text-emerald-100',
  region: 'bg-teal-950/60 border-teal-700/70 text-teal-100',
  chapter: 'bg-slate-800 border-slate-600 text-slate-100',
};

export interface ChaptersPanelProps {
  mapData: MapData;
  setMapData: React.Dispatch<React.SetStateAction<MapData | null>>;
  focusedChapterId: string | null;
  onFocusChapter: (id: string | null) => void;
  /** Follow a link chip. */
  onOpenMention: (kind: MentionKind, id: string) => void;
  onConfirm: (request: ConfirmRequest) => void;
  onError: (message: string) => void;
}

export const ChaptersPanel: React.FC<ChaptersPanelProps> = ({
  mapData,
  setMapData,
  focusedChapterId,
  onFocusChapter,
  onOpenMention,
  onConfirm,
  onError,
}) => {
  const rows = useMemo(() => buildChapterTree(mapData.chapters || []), [mapData.chapters]);
  const broken = useMemo(() => findBrokenMentions(mapData), [mapData]);
  const selected = rows.find((r) => r.chapter.id === focusedChapterId) ?? null;

  const run = (fn: (m: MapData) => MapData): boolean => {
    try {
      setMapData((prev) => (prev ? fn(prev) : prev));
      return true;
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
      return false;
    }
  };
  /** Creates synchronously against the current props so the new id can be focused. */
  const add = (parentId: string | null, afterId?: string) => {
    try {
      const res = createChapter(mapData, { title: parentId ? t('New scene') : t('New chapter'), parentId, afterId });
      setMapData(res.map);
      onFocusChapter(res.chapter.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };
  const indent = (id: string) => {
    const idx = rows.findIndex((r) => r.chapter.id === id);
    const row = rows[idx];
    const prevSibling = [...rows.slice(0, idx)].reverse().find((r) => r.chapter.parentId === row.chapter.parentId);
    if (prevSibling) run((m) => moveChapter(m, id, { parentId: prevSibling.chapter.id }));
  };
  const outdent = (id: string) => {
    const row = rows.find((r) => r.chapter.id === id);
    const parent = rows.find((r) => r.chapter.id === row?.chapter.parentId);
    if (!parent) return;
    const siblings = rows.filter((r) => r.chapter.parentId === parent.chapter.parentId);
    run((m) => moveChapter(m, id, { parentId: parent.chapter.parentId, index: siblings.findIndex((r) => r.chapter.id === parent.chapter.id) + 1 }));
  };

  return (
    <div className="h-full flex flex-col lg:flex-row min-h-0">
      {/* Tree */}
      <aside className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950/60 p-3 flex flex-col gap-2 overflow-y-auto">
        <button
          type="button"
          onClick={() => onFocusChapter(null)}
          className={`w-full text-left px-2.5 py-2 rounded-lg border text-sm flex items-center gap-2 ${
            focusedChapterId === null ? 'bg-sky-950/50 border-sky-500/60 text-white' : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
          }`}
        >
          <BookMarkedIcon /> <span className="font-semibold">{t('Story summary')}</span>
        </button>
        <div className="flex items-center justify-between pt-1">
          <p className="text-xs font-semibold text-slate-400">{t('Chapters')}</p>
          <button
            type="button"
            onClick={() => add(null)}
            className="flex items-center gap-1 px-2 py-1 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md"
          >
            <AddIcon className="w-3.5 h-3.5" /> {t('Add chapter')}
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="text-xs text-slate-400 p-2 bg-slate-900/60 border border-slate-800 rounded-md">
            {t('Write the story as chapters and scenes. Link events, cast members, items and rules inside the text.')}
          </p>
        ) : (
          <ul className="space-y-0.5" role="tree" aria-label={t('Chapters')}>
            {rows.map((row) => {
              const active = row.chapter.id === focusedChapterId;
              return (
                <li key={row.chapter.id} role="treeitem" aria-selected={active} aria-level={row.depth + 1}>
                  <button
                    type="button"
                    onClick={() => onFocusChapter(row.chapter.id)}
                    style={{ paddingLeft: `${0.5 + row.depth * 0.9}rem` }}
                    className={`w-full text-left pr-2 py-1.5 rounded-md text-sm flex items-baseline gap-1.5 ${
                      active ? 'bg-sky-950/60 text-white ring-1 ring-sky-600/60' : 'text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="font-mono text-xs text-sky-400 tabular-nums shrink-0">{row.number}</span>
                    <span className="truncate">{row.chapter.title}</span>
                    {row.chapter.linkedEventId && <MapPinIcon className="w-3 h-3 text-slate-500 shrink-0 self-center" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {broken.length > 0 && (
          <div className="mt-auto p-2 rounded-md border border-amber-700/60 bg-amber-950/30 text-xs text-amber-100 space-y-1">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangleIcon className="w-3.5 h-3.5" /> {broken.length === 1 ? t('1 broken link') : t('{n} broken links', { n: broken.length })}
            </p>
            {broken.slice(0, 4).map((b, i) => (
              <button key={i} type="button" onClick={() => onFocusChapter(b.chapterId)} className="block w-full text-left truncate hover:underline">
                {b.chapterTitle}: {b.label}
              </button>
            ))}
          </div>
        )}
      </aside>

      {/* Editor */}
      <div className="flex-grow min-w-0 overflow-y-auto p-5">
        {selected ? (
          <ChapterEditor
            key={selected.chapter.id}
            mapData={mapData}
            number={selected.number}
            title={selected.chapter.title}
            content={selected.chapter.content}
            linkedEventId={selected.chapter.linkedEventId ?? ''}
            onChange={(patch) => run((m) => updateChapter(m, selected.chapter.id, patch).map)}
            onOpenMention={onOpenMention}
            toolbar={
              <div className="flex flex-wrap items-center gap-1">
                <IconButton label={t('Move up')} onClick={() => run((m) => moveChapter(m, selected.chapter.id, { direction: 'up' }))}>
                  <ArrowUpIcon />
                </IconButton>
                <IconButton label={t('Move down')} onClick={() => run((m) => moveChapter(m, selected.chapter.id, { direction: 'down' }))}>
                  <ArrowDownIcon />
                </IconButton>
                <IconButton label={t('Make it a scene of the chapter above')} onClick={() => indent(selected.chapter.id)}>
                  <IndentIcon />
                </IconButton>
                <IconButton label={t('Move it one level out')} onClick={() => outdent(selected.chapter.id)} disabled={!selected.chapter.parentId}>
                  <OutdentIcon />
                </IconButton>
                <button
                  type="button"
                  onClick={() => add(selected.chapter.id)}
                  className="flex items-center gap-1 px-2 py-1 text-xs text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md"
                >
                  <AddIcon className="w-3.5 h-3.5" /> {t('Add scene')}
                </button>
                <button
                  type="button"
                  onClick={() => add(selected.chapter.parentId, selected.chapter.id)}
                  className="flex items-center gap-1 px-2 py-1 text-xs text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md"
                >
                  <AddIcon className="w-3.5 h-3.5" /> {t('Add after')}
                </button>
                <IconButton
                  label={t('Delete')}
                  tone="danger"
                  onClick={() =>
                    onConfirm({
                      title: t('Delete "{name}"?', { name: selected.chapter.title }),
                      message: selected.hasChildren
                        ? t('Its scenes are deleted too. You can undo this.')
                        : t('You can undo this.'),
                      confirmLabel: t('Delete'),
                      tone: 'danger',
                      onConfirm: () => {
                        if (run((m) => deleteChapter(m, selected.chapter.id).map)) onFocusChapter(null);
                      },
                    })
                  }
                >
                  <DeleteIcon />
                </IconButton>
              </div>
            }
          />
        ) : (
          <ChapterEditor
            key="summary"
            mapData={mapData}
            isSummary
            title={t('Story summary')}
            content={mapData.storySummary ?? ''}
            linkedEventId=""
            onChange={(patch) => patch.content !== undefined && run((m) => ({ ...m, storySummary: patch.content }))}
            onOpenMention={onOpenMention}
          />
        )}
      </div>
    </div>
  );
};

const IconButton: React.FC<{
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
  tone?: 'danger';
}> = ({ label, onClick, children, disabled, tone }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-label={label}
    title={label}
    className={`p-1.5 rounded-md disabled:opacity-30 ${tone === 'danger' ? 'text-rose-300 hover:bg-rose-950/50' : 'text-slate-300 hover:text-white hover:bg-slate-800'}`}
  >
    {children}
  </button>
);

// ---------------------------------------------------------------------------- editor

const ChapterEditor: React.FC<{
  mapData: MapData;
  number?: string;
  title: string;
  content: string;
  linkedEventId: string;
  isSummary?: boolean;
  onChange: (patch: { title?: string; content?: string; linkedEventId?: string | null }) => void;
  onOpenMention: (kind: MentionKind, id: string) => void;
  toolbar?: React.ReactNode;
}> = ({ mapData, number, title, content, linkedEventId, isSummary, onChange, onOpenMention, toolbar }) => {
  const [mode, setMode] = useState<'write' | 'read'>(content.trim() ? 'read' : 'write');
  const [titleDraft, setTitleDraft] = useState(title);
  const [draft, setDraft] = useState(content);
  const [picker, setPicker] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const cursorRef = useRef(0);

  // Changes from an agent (MCP) or undo arrive while the text is not being edited
  useEffect(() => {
    if (document.activeElement !== textRef.current) setDraft(content);
  }, [content]);
  useEffect(() => setTitleDraft(title), [title]);

  // Save typing after a short pause (and on blur), so the map is not rewritten on every key
  useEffect(() => {
    if (draft === content) return;
    const timer = window.setTimeout(() => onChange({ content: draft }), 700);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const insertMention = (kind: MentionKind, id: string, label: string) => {
    const at = cursorRef.current;
    const mention = makeMention(label, kind, id);
    const next = `${draft.slice(0, at)}${mention}${draft.slice(at)}`;
    setDraft(next);
    onChange({ content: next });
    setPicker(false);
    setMode('write');
    window.requestAnimationFrame(() => {
      const el = textRef.current;
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = at + mention.length;
    });
  };

  const linkedEvent = mapData.annotations.find((a) => a.id === linkedEventId);
  const words = draft.split(/\s+/).filter(Boolean).length;

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-baseline gap-2 min-w-0 flex-grow">
          {number && <span className="font-mono text-sm text-sky-400 tabular-nums">{number}</span>}
          {isSummary ? (
            <h3 className="text-xl font-bold text-white">{title}</h3>
          ) : (
            <input
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => titleDraft.trim() && titleDraft !== title && onChange({ title: titleDraft })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              aria-label={t('Chapter title')}
              maxLength={160}
              className="flex-grow min-w-0 bg-transparent text-xl font-bold text-white border-b border-transparent hover:border-slate-700 focus:border-sky-500 focus:outline-none"
            />
          )}
        </div>
        {toolbar}
      </div>

      {!isSummary && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-2 text-slate-400">
            <MapPinIcon className="w-4 h-4" />
            <span className="text-xs">{t('Map event')}</span>
            <select
              value={linkedEventId}
              onChange={(e) => onChange({ linkedEventId: e.target.value || null })}
              className="px-2 py-1 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-100 max-w-[260px]"
            >
              <option value="">{t('None')}</option>
              {mapData.annotations.map((a) => (
                <option key={a.id} value={a.id}>
                  {getAnnotationLabel(a)} ({a.hexId})
                </option>
              ))}
            </select>
          </label>
          {linkedEvent && (
            <button
              type="button"
              onClick={() => onOpenMention('event', linkedEvent.id)}
              className="flex items-center gap-1 px-2 py-1 text-xs text-sky-200 hover:text-white hover:bg-slate-800 rounded-md"
            >
              <MapPinIcon className="w-3.5 h-3.5" /> {t('Locate on the map')}
            </button>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <div role="tablist" aria-label={t('Chapter view')} className="inline-flex p-0.5 bg-slate-950/80 border border-slate-800 rounded-lg">
          {(['read', 'write'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md ${mode === m ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              {m === 'read' ? <EyeIcon className="w-3.5 h-3.5" /> : <EditIcon className="w-3.5 h-3.5" />}
              {m === 'read' ? t('Read') : t('Write')}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500 tabular-nums">{t('{n} words', { n: words })}</span>
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                cursorRef.current = textRef.current?.selectionStart ?? draft.length;
                setPicker((v) => !v);
              }}
              aria-expanded={picker}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md"
            >
              <LinkIcon className="w-3.5 h-3.5" /> {t('Insert link')}
            </button>
            {picker && <MentionPicker mapData={mapData} onPick={insertMention} onClose={() => setPicker(false)} />}
          </div>
        </div>
      </div>

      {mode === 'write' ? (
        <div className="space-y-1">
          <textarea
            ref={textRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onSelect={(e) => (cursorRef.current = (e.target as HTMLTextAreaElement).selectionStart)}
            onBlur={() => draft !== content && onChange({ content: draft })}
            rows={18}
            maxLength={50_000}
            placeholder={isSummary ? t('What is this story about? Who are the main characters, what is at stake?') : t('Write the chapter…')}
            className="w-full px-3.5 py-3 text-[15px] leading-relaxed bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 font-serif"
          />
          <p className="text-xs text-slate-500">
            {t('Links look like @[name](kind:id) while writing and become buttons in Read mode.')}
          </p>
        </div>
      ) : (
        <ChapterReader mapData={mapData} content={draft} onOpenMention={onOpenMention} onWrite={() => setMode('write')} />
      )}
    </div>
  );
};

const ChapterReader: React.FC<{
  mapData: MapData;
  content: string;
  onOpenMention: (kind: MentionKind, id: string) => void;
  onWrite: () => void;
}> = ({ mapData, content, onOpenMention, onWrite }) => {
  if (!content.trim()) {
    return (
      <button type="button" onClick={onWrite} className="w-full py-10 text-sm text-slate-400 border border-dashed border-slate-700 rounded-lg hover:text-white">
        {t('Nothing written yet. Click to write.')}
      </button>
    );
  }
  return (
    <div className="px-4 py-3.5 bg-slate-950/60 border border-slate-800 rounded-lg text-[15px] leading-relaxed text-slate-100 whitespace-pre-wrap font-serif">
      {parseChapterContent(content).map((seg, i) => {
        if (seg.type === 'text') return <React.Fragment key={i}>{seg.text}</React.Fragment>;
        const current = resolveMention(mapData, seg.kind, seg.id);
        if (current === null) {
          return (
            <span key={i} title={t('This link points to something that was deleted.')} className="px-1 rounded border border-rose-800/70 bg-rose-950/40 text-rose-200 line-through font-sans text-[13px]">
              {seg.label}
            </span>
          );
        }
        return (
          <button
            key={i}
            type="button"
            onClick={() => onOpenMention(seg.kind, seg.id)}
            title={`${t(KIND_LABEL[seg.kind])}: ${current}`}
            className={`inline px-1.5 py-px rounded border font-sans text-[13px] font-medium hover:brightness-125 ${KIND_TONE[seg.kind]}`}
          >
            {seg.label}
          </button>
        );
      })}
    </div>
  );
};

const MentionPicker: React.FC<{
  mapData: MapData;
  onPick: (kind: MentionKind, id: string, label: string) => void;
  onClose: () => void;
}> = ({ mapData, onPick, onClose }) => {
  const [query, setQuery] = useState('');
  const options = useMemo(() => {
    const all: { kind: MentionKind; id: string; label: string; hint?: string }[] = [
      ...mapData.annotations.map((a) => ({ kind: 'event' as const, id: a.id, label: getAnnotationLabel(a), hint: a.hexId })),
      ...(mapData.characters || []).map((c) => ({ kind: 'character' as const, id: c.id, label: c.name, hint: c.role })),
      ...(mapData.items || []).map((i) => ({ kind: 'item' as const, id: i.id, label: i.name })),
      ...(mapData.rules || []).map((r) => ({ kind: 'rule' as const, id: r.id, label: r.name })),
      ...mapData.regions.map((r) => ({ kind: 'region' as const, id: r.id, label: r.name })),
      ...(mapData.chapters || []).map((c) => ({ kind: 'chapter' as const, id: c.id, label: c.title })),
    ];
    const q = query.trim().toLowerCase();
    return (q ? all.filter((o) => o.label.toLowerCase().includes(q) || o.hint?.toLowerCase().includes(q)) : all).slice(0, 40);
  }, [mapData, query]);
  return (
    <div
      className="absolute right-0 z-20 mt-1 w-80 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl overflow-hidden"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <label className="relative block border-b border-slate-800">
        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500">
          <SearchIcon />
        </span>
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('Search events, cast, items, rules…')}
          className="w-full pl-8 pr-3 py-2 text-sm bg-transparent text-slate-100 focus:outline-none"
        />
      </label>
      <ul className="max-h-72 overflow-y-auto py-1">
        {options.length === 0 && <li className="px-3 py-2 text-xs text-slate-400">{t('Nothing found.')}</li>}
        {options.map((o) => (
          <li key={`${o.kind}:${o.id}`}>
            <button
              type="button"
              onClick={() => onPick(o.kind, o.id, o.label)}
              className="w-full text-left px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800 flex items-center justify-between gap-2"
            >
              <span className="truncate">{o.label}</span>
              <span className={`shrink-0 px-1.5 py-px text-[10px] rounded border ${KIND_TONE[o.kind]}`}>{t(KIND_LABEL[o.kind])}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};
