import React, { useEffect, useRef, useState } from 'react';
import { SessionInfo, SidebarTab, StoryMode, TimelineTab, View, WorkspaceUIState, WorkspaceUIStatePatch } from '../types';
import { t } from '../i18n';
import { Glyph, GlyphName } from './rpg';
import { ChevronLeftIcon, ChevronRightIcon } from './icons';

/**
 * Main navigation: the index of the campaign book. Every section of every workspace is listed,
 * always, so nothing hides behind a tab. Wide screens get the full index (collapsible to icons);
 * narrow ones get the workspaces in a row and the sections of the current one below.
 */

interface Entry {
  key: string;
  label: string;
  glyph: GlyphName;
  current: boolean;
  patch: WorkspaceUIStatePatch;
  badge?: number;
  warn?: boolean;
}
interface Group extends Entry {
  children: Entry[];
}

export interface IndexCounts {
  events: number;
  alerts: number;
  cast: number;
  chapters: number;
  items: number;
  rules: number;
  phases: number;
}

function buildIndex(ui: WorkspaceUIState, n: IndexCounts | null): Group[] {
  const at = (view: View) => ui.view === view;
  const time = (tab: TimelineTab, label: string, glyph: GlyphName, badge?: number, warn?: boolean): Entry => ({
    key: `t-${tab}`, label, glyph, badge, warn,
    current: at(View.Timeline) && ui.timelineTab === tab,
    patch: { view: View.Timeline, timelineTab: tab },
  });
  const story = (mode: StoryMode, label: string, glyph: GlyphName, badge?: number): Entry => ({
    key: `s-${mode}`, label, glyph, badge,
    current: at(View.Story) && ui.storyMode === mode,
    patch: { view: View.Story, storyMode: mode },
  });
  const sidebar = (tab: SidebarTab, label: string, glyph: GlyphName): Entry => ({
    key: `m-${tab}`, label, glyph,
    current: at(View.Editor) && ui.sidebarTab === tab,
    patch: { view: View.Editor, sidebarTab: tab },
  });
  const group = (view: View, label: string, glyph: GlyphName, children: Entry[] = []): Group => ({
    key: view, label, glyph, children, current: at(view), patch: { view },
  });
  return [
    group(View.Editor, t('Map'), 'map', [
      sidebar('events', t('Events on the map'), 'events'),
      sidebar('regions', t('Regions'), 'region'),
      sidebar('board', t('Board and effects'), 'gem'),
    ]),
    group(View.Timeline, t('Timeline'), 'timeline', [
      time('flow', t('Story flow'), 'tapestry'),
      time('matrix', t('Schedule'), 'schedule'),
      time('manage', t('Events'), 'events', n?.events),
      time('milestones', t('Phases'), 'phases', n?.phases),
      time('alerts', t('Alerts'), 'alerts', n?.alerts || undefined, true),
    ]),
    group(View.Story, t('Story'), 'story', [
      story('player', t('Play scenes'), 'play'),
      story('editor', t('Write scenes'), 'edit'),
      story('cast', t('Cast'), 'cast', n?.cast),
      story('chapters', t('Chapters'), 'chapters', n?.chapters),
    ]),
    group(View.Compendium, t('Compendium'), 'compendium', (['items', 'rules'] as const).map((tab) => ({
      key: `c-${tab}`,
      label: tab === 'items' ? t('Items') : t('Rules'),
      glyph: tab,
      badge: n?.[tab],
      current: at(View.Compendium) && ui.compendiumTab === tab,
      patch: { view: View.Compendium, compendiumTab: tab },
    }))),
    group(View.Table, t('Game table'), 'table'),
    group(View.Export, t('Export'), 'export'),
  ];
}

const COLLAPSE_KEY = 'hex-map-creator-index-collapsed';

export const CampaignIndex: React.FC<{
  ui: WorkspaceUIState;
  counts: IndexCounts | null;
  hasMap: boolean;
  session: SessionInfo | null;
  onGo: (patch: WorkspaceUIStatePatch) => void;
  onOpenRoom: () => void;
  /** Saved state, language, shortcuts, new map. */
  footer: React.ReactNode;
}> = ({ ui, counts, hasMap, session, onGo, onOpenRoom, footer }) => {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setCollapsed((was) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, was ? '0' : '1');
      } catch {
        // Storage unavailable: the choice lasts for this page only
      }
      return !was;
    });

  // Narrow screens: keep the current workspace and section in sight inside their scrolling rows.
  const barRef = useRef<HTMLElement>(null);
  useEffect(() => {
    barRef.current?.querySelectorAll<HTMLElement>('[aria-current="page"]').forEach((tab) => {
      const row = tab.parentElement!;
      row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
    });
  }, [ui.view, ui.timelineTab, ui.storyMode, ui.compendiumTab]);

  const groups = buildIndex(ui, counts);
  const active = groups.find((g) => g.current);
  const online = session?.players.filter((p) => p.connected).length ?? 0;
  const go = (e: Entry) => (e.key === View.Table && !hasMap ? onOpenRoom() : onGo(e.patch));
  const disabled = (e: Entry) => !hasMap && e.key !== View.Table;
  const hint = (e: Entry) => (disabled(e) ? t('Create or open a map first') : collapsed ? e.label : undefined);

  const link = (e: Entry, head: boolean) => (
    <button
      type="button"
      onClick={() => go(e)}
      disabled={disabled(e)}
      aria-current={e.current && !('children' in e && (e as Group).children.length) ? 'page' : undefined}
      aria-label={e.label}
      title={hint(e)}
      className={`index-link ${head ? 'index-head' : ''} ${collapsed ? '!px-0 justify-center' : ''}`}
    >
      <Glyph name={e.glyph} className={head ? 'w-6 h-6 text-sky-400' : 'w-4 h-4 opacity-80'} />
      {!collapsed && <span className="truncate flex-grow">{e.label}</span>}
      {e.badge !== undefined && !collapsed && (
        <span className={`tabular-nums text-xs ${e.warn ? 'px-1.5 rounded-full bg-amber-500 text-slate-950 font-bold' : 'opacity-60'}`}>
          {e.badge}
        </span>
      )}
      {e.warn && e.badge !== undefined && collapsed && <span className="absolute top-0.5 right-2 w-2 h-2 rounded-full bg-amber-500" />}
    </button>
  );

  return (
    <>
      <aside className={`hidden lg:block shrink-0 h-full overflow-y-auto overflow-x-hidden py-4 pl-4 ${collapsed ? 'w-[5.4rem]' : 'w-[15rem]'}`}>
        <div className="panel min-h-full flex flex-col mr-4 pt-3 pb-3">
          <div className={`flex items-center gap-2 px-3 pb-2.5 ${collapsed ? 'flex-col' : ''}`}>
            <Glyph name="compass" className="w-8 h-8 text-sky-300" />
            {!collapsed && <span className="font-display text-[1.45rem] leading-[1.35rem] text-slate-50 flex-grow">Hex Map Creator</span>}
            <button
              type="button"
              onClick={toggle}
              aria-label={collapsed ? t('Expand the index') : t('Collapse the index')}
              title={collapsed ? t('Expand the index') : t('Collapse the index')}
              className="relative z-10 p-1 text-slate-400 hover:text-white"
            >
              {collapsed ? <ChevronRightIcon /> : <ChevronLeftIcon />}
            </button>
          </div>
          <nav aria-label={t('Workspaces')} className="flex-grow">
            <ul className="space-y-1.5">
              {groups.map((g) => (
                <li key={g.key}>
                  {link(g, true)}
                  {g.key === View.Table && !collapsed && (
                    <button type="button" onClick={onOpenRoom} title={t('Room code and players')} className="index-link !gap-2">
                      <span className="tracking-widest text-sky-300 font-bold">{session?.roomCode ?? '······'}</span>
                      <span className="text-xs opacity-70 truncate">{online === 1 ? t('1 online') : t('{n} online', { n: online })}</span>
                    </button>
                  )}
                  {g.children.length > 0 && (
                    <ul>
                      {g.children.map((c) => (
                        <li key={c.key}>{link(c, false)}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </nav>
          <div data-collapsed={collapsed || undefined} className={`group/foot relative z-10 px-3 pt-3 mt-3 border-t border-slate-700 flex flex-wrap items-center gap-x-0.5 gap-y-1.5 ${collapsed ? 'justify-center' : ''}`}>{footer}</div>
        </div>
      </aside>

      <header ref={barRef} className="lg:hidden sticky top-0 z-30 panel !shadow-lg after:hidden">
        <nav aria-label={t('Workspaces')}>
          <div className="flex items-center gap-1 px-2 pt-1.5 overflow-x-auto relative">
            {groups.map((g) => (
              <button
                key={g.key}
                type="button"
                onClick={() => go(g)}
                disabled={disabled(g)}
                aria-current={g.current ? 'page' : undefined}
                className={`flex flex-col items-center gap-0.5 px-2.5 py-1.5 min-w-[4.2rem] text-xs whitespace-nowrap border-b-2 disabled:opacity-35 ${
                  g.current ? 'text-sky-200 border-sky-400 font-bold' : 'text-slate-300 border-transparent'
                }`}
              >
                <Glyph name={g.glyph} className="w-6 h-6" />
                {g.label}
              </button>
            ))}
            <span className="ml-auto flex items-center gap-1 pl-3">{footer}</span>
          </div>
          {active && active.children.length > 0 && (
            <div className="flex gap-1 px-2 py-1.5 overflow-x-auto relative border-t border-slate-700">
              {active.children.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => go(c)}
                  aria-current={c.current ? 'page' : undefined}
                  className={`flex items-center gap-1.5 px-3 py-2 text-sm whitespace-nowrap rounded-md ${
                    c.current ? 'bg-rose-700 text-slate-50 font-bold' : 'text-slate-300'
                  }`}
                >
                  <Glyph name={c.glyph} /> {c.label}
                  {c.badge !== undefined && <span className="text-xs opacity-70 tabular-nums">{c.badge}</span>}
                </button>
              ))}
            </div>
          )}
        </nav>
      </header>
    </>
  );
};
