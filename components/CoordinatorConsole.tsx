import React, { useMemo, useState } from 'react';
import { StoryFlow } from './StoryFlow';
import {
  Annotation,
  AnnotationCategory,
  EventPriority,
  EventStatus,
  MapData,
  Region,
  TimelineConfig,
  TimelineMilestone,
  TurnActivation,
  TurnActivationType,
  TimelineTab,
  TimelineFilters,
  TimelineGroupBy,
} from '../types';
import {
  ANNOTATION_CATEGORY_STYLES,
  DEFAULT_TIMELINE_CONFIG,
  EVENT_PRIORITY_META,
  EVENT_STATUS_META,
  REGION_COLOR_PALETTE,
  TURN_UNIT_OPTIONS,
} from '../constants';
import {
  doesAnnotationTriggerOnTurn,
  formatTurnActivation,
  getAnnotationLabel,
  getCoordinationAlerts,
  isAnnotationActiveOnTurn,
} from '../services/mapService';
import {
  AddIcon,
  AlertTriangleIcon,
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DeleteIcon,
  EditIcon,
  FlagIcon,
  GitBranchIcon,
  WorkflowIcon,
  MessageSquareIcon,
  SearchIcon,
  SlidersIcon,
  TableIcon,
} from './icons';
import { t } from '../i18n';


interface CoordinatorConsoleProps {
  mapData: MapData;
  currentTurn: number;
  turnFilterEnabled: boolean;
  onSelectTurn: (turn: number) => void;
  onJumpToHex: (hexId: string, eventId?: string) => void;
  onSaveAnnotation: (annotation: Annotation) => void;
  onBatchUpdateAnnotations: (updater: (prev: Annotation[]) => Annotation[]) => void;
  onDeleteAnnotation: (annotationId: string) => void;
  onUpdateTimeline: (timeline: TimelineConfig) => void;
  onEditEvent: (annotation: Annotation) => void;
  /** Open the event dialog over the Timeline (used by the Story flow). */
  onEditEventInPlace?: (annotation: Annotation) => void;
  onOpenDialogue?: (annotation: Annotation) => void;
  onEditRegion: (region: Region) => void;
  onDeleteRegion: (regionId: string) => void;
  /** Return to the Map workspace (after locating or editing something there). */
  onClose: () => void;
  activeTab: ConsoleTab;
  onTabChange: (tab: ConsoleTab) => void;
  filters: TimelineFilters;
  onFiltersChange: (patch: Partial<TimelineFilters>) => void;
}

type ConsoleTab = TimelineTab;
type GroupByMode = TimelineGroupBy;

const shiftTurnActivation = (ta: TurnActivation, delta: number): TurnActivation => {
  if (ta.type === TurnActivationType.Permanent) return ta;
  const nextStart = Math.max(1, (ta.startTurn ?? 1) + delta);
  if (ta.type === TurnActivationType.Range || (ta.type === TurnActivationType.Interval && ta.endTurn)) {
    const span = Math.max(0, (ta.endTurn ?? nextStart) - (ta.startTurn ?? 1));
    return { ...ta, startTurn: nextStart, endTurn: nextStart + span };
  }
  return { ...ta, startTurn: nextStart };
};

export const CoordinatorConsole: React.FC<CoordinatorConsoleProps> = ({
  mapData,
  currentTurn,
  onSelectTurn,
  onJumpToHex,
  onSaveAnnotation,
  onBatchUpdateAnnotations,
  onDeleteAnnotation,
  onUpdateTimeline,
  onEditEvent,
  onEditEventInPlace,
  onOpenDialogue,
  onEditRegion,
  onDeleteRegion,
  onClose,
  activeTab,
  onTabChange: setActiveTab,
  filters,
  onFiltersChange,
}) => {
  const timeline = mapData.timeline ?? DEFAULT_TIMELINE_CONFIG;
  const turnLabel = t(timeline.turnLabel || 'Turn');
  const maxTurn = Math.max(1, timeline.maxTurn || 12);

  const { groupBy, search: searchQuery, status: statusFilter, priority: priorityFilter, category: categoryFilter } =
    filters;
  const setGroupBy = (groupBy: GroupByMode) => onFiltersChange({ groupBy });
  const setSearchQuery = (search: string) => onFiltersChange({ search });
  const setStatusFilter = (status: EventStatus | 'all') => onFiltersChange({ status });
  const setPriorityFilter = (priority: EventPriority | 'all') => onFiltersChange({ priority });
  const setCategoryFilter = (category: AnnotationCategory | 'all') => onFiltersChange({ category });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Quick-add event form inside Management tab
  const [quickHexId, setQuickHexId] = useState<string>(mapData.hexes[0]?.id ?? '0,0');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickCategory, setQuickCategory] = useState<AnnotationCategory>(AnnotationCategory.Interest);
  const [quickTurnType, setQuickTurnType] = useState<TurnActivationType>(TurnActivationType.Exact);
  const [quickStartTurn, setQuickStartTurn] = useState<number>(currentTurn);
  const [quickEndTurn, setQuickEndTurn] = useState<number>(currentTurn + 2);
  const [quickPriority, setQuickPriority] = useState<EventPriority>('normal');

  // Milestone form state
  const [milestoneTitle, setMilestoneTitle] = useState('');
  const [milestoneStart, setMilestoneStart] = useState<number>(currentTurn);
  const [milestoneEnd, setMilestoneEnd] = useState<string>('');
  const [milestoneColor, setMilestoneColor] = useState<string>(REGION_COLOR_PALETTE[0]);
  const [milestoneNotes, setMilestoneNotes] = useState('');

  const alerts = useMemo(() => getCoordinationAlerts(mapData), [mapData]);

  const regionByHex = useMemo(() => {
    const map = new Map<string, Region[]>();
    for (const r of mapData.regions) {
      for (const hid of r.hexIds) {
        const list = map.get(hid) ?? [];
        list.push(r);
        map.set(hid, list);
      }
    }
    return map;
  }, [mapData.regions]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...mapData.annotations]
      .filter((ann) => {
        const st = ann.status ?? 'scheduled';
        const pr = ann.priority ?? 'normal';
        if (statusFilter !== 'all' && st !== statusFilter) return false;
        if (priorityFilter !== 'all' && pr !== priorityFilter) return false;
        if (categoryFilter !== 'all' && ann.category !== categoryFilter) return false;
        if (!q) return true;
        return (
          getAnnotationLabel(ann).toLowerCase().includes(q) ||
          ann.text.toLowerCase().includes(q) ||
          ann.hexId.toLowerCase().includes(q) ||
          ann.category.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const sa = a.turnActivation.startTurn ?? 0;
        const sb = b.turnActivation.startTurn ?? 0;
        return sa - sb || a.hexId.localeCompare(b.hexId);
      });
  }, [mapData.annotations, searchQuery, statusFilter, priorityFilter, categoryFilter]);

  const groupedEvents = useMemo(() => {
    if (groupBy === 'none') {
      return [{ groupTitle: t('All events ({n})', { n: filteredEvents.length }), items: filteredEvents }];
    }
    const groups = new Map<string, Annotation[]>();
    for (const ann of filteredEvents) {
      let keys: string[] = [];
      if (groupBy === 'category') {
        keys = [ann.category];
      } else if (groupBy === 'status') {
        keys = [t(EVENT_STATUS_META[ann.status ?? 'scheduled'].label)];
      } else if (groupBy === 'region') {
        const regs = regionByHex.get(ann.hexId) ?? [];
        keys = regs.length > 0 ? regs.map((r) => r.name) : [t('Unassigned Territory')];
      }
      for (const key of keys) {
        const arr = groups.get(key) ?? [];
        arr.push(ann);
        groups.set(key, arr);
      }
    }
    return Array.from(groups.entries()).map(([groupTitle, items]) => ({
      groupTitle: `${groupTitle} (${items.length})`,
      items,
    }));
  }, [filteredEvents, groupBy, regionByHex]);

  const turns = useMemo(() => Array.from({ length: maxTurn }, (_, i) => i + 1), [maxTurn]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (selectedIds.size === filteredEvents.length && filteredEvents.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredEvents.map((e) => e.id)));
    }
  };

  const handleBatchStatus = (status: EventStatus) => {
    if (selectedIds.size === 0) return;
    onBatchUpdateAnnotations((prev) =>
      prev.map((a) => (selectedIds.has(a.id) ? { ...a, status } : a))
    );
  };

  const handleBatchShift = (delta: number) => {
    if (selectedIds.size === 0) return;
    onBatchUpdateAnnotations((prev) =>
      prev.map((a) =>
        selectedIds.has(a.id)
          ? { ...a, turnActivation: shiftTurnActivation(a.turnActivation, delta) }
          : a
      )
    );
  };

  const handleBatchDelete = () => {
    if (selectedIds.size === 0) return;
    onBatchUpdateAnnotations((prev) => prev.filter((a) => !selectedIds.has(a.id)));
    setSelectedIds(new Set());
  };

  const handleQuickCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickHexId) return;
    const start = Math.max(1, quickStartTurn);
    let ta: TurnActivation = { type: TurnActivationType.Permanent };
    if (quickTurnType === TurnActivationType.Exact) {
      ta = { type: TurnActivationType.Exact, startTurn: start };
    } else if (quickTurnType === TurnActivationType.Start) {
      ta = { type: TurnActivationType.Start, startTurn: start };
    } else if (quickTurnType === TurnActivationType.Range) {
      ta = {
        type: TurnActivationType.Range,
        startTurn: start,
        endTurn: Math.max(start, quickEndTurn),
      };
    } else if (quickTurnType === TurnActivationType.Interval) {
      ta = { type: TurnActivationType.Interval, startTurn: start, interval: 2 };
    }

    onSaveAnnotation({
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      hexId: quickHexId,
      category: quickCategory,
      title: quickTitle.trim() || `${quickCategory} Event`,
      text: '',
      turnActivation: ta,
      status: 'scheduled',
      priority: quickPriority,
      linkedEventIds: [],
    });
    setQuickTitle('');
  };

  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!milestoneTitle.trim()) return;
    const start = Math.max(1, milestoneStart);
    const endNum = milestoneEnd.trim() ? Math.max(start, parseInt(milestoneEnd, 10) || start) : undefined;
    const nextMilestone: TimelineMilestone = {
      id: `ms-${Date.now()}`,
      title: milestoneTitle.trim(),
      startTurn: start,
      endTurn: endNum,
      color: milestoneColor,
      notes: milestoneNotes.trim() || undefined,
    };
    onUpdateTimeline({
      ...timeline,
      milestones: [...timeline.milestones, nextMilestone],
    });
    setMilestoneTitle('');
    setMilestoneNotes('');
    setMilestoneEnd('');
  };

  const handleDeleteMilestone = (id: string) => {
    onUpdateTimeline({
      ...timeline,
      milestones: timeline.milestones.filter((m) => m.id !== id),
    });
  };

  const activeCountNow = mapData.annotations.filter((a) =>
    isAnnotationActiveOnTurn(a, currentTurn)
  ).length;
  const triggeringCountNow = mapData.annotations.filter((a) =>
    doesAnnotationTriggerOnTurn(a, currentTurn)
  ).length;

  return (
    <div className="w-full max-w-[1440px] mx-auto px-4 pb-4">
      <div className="w-full h-[calc(100vh-5.5rem)] min-h-[560px] bg-slate-900 border border-slate-800 rounded-xl flex flex-col overflow-hidden">
        {/* Console Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <h2 className="text-lg font-bold text-white whitespace-nowrap">
              {t('Timeline')}</h2>
            <span className="text-xs text-slate-400 font-mono tabular-nums hidden sm:inline">
              {t('{total} total · {active} active on {turn} · {triggering} triggering', {
                total: mapData.annotations.length,
                active: activeCountNow,
                turn: `${turnLabel} ${currentTurn}`,
                triggering: triggeringCountNow,
              })}</span>
          </div>

          <div className="flex items-center gap-3">
            {/* Segmented Tab Switcher */}
            <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
              {[
                { id: 'matrix' as ConsoleTab, label: t('Schedule'), icon: <TableIcon /> },
                { id: 'flow' as ConsoleTab, label: t('Story flow'), icon: <WorkflowIcon /> },
                { id: 'manage' as ConsoleTab, label: t('Events'), icon: <SlidersIcon /> },
                { id: 'milestones' as ConsoleTab, label: t('Phases'), icon: <FlagIcon /> },
                {
                  id: 'alerts' as ConsoleTab,
                  label: alerts.length > 0 ? t('Alerts ({n})', { n: alerts.length }) : t('Alerts'),
                  icon: <AlertTriangleIcon />,
                },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>


          </div>
        </div>

        {/* Filter Bar (shared for Matrix & Manager) */}
        {(activeTab === 'matrix' || activeTab === 'manage') && (
          <div className="px-5 py-2.5 border-b border-slate-800 bg-slate-950/40 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-grow">
              <div className="relative w-56">
                <SearchIcon className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('Filter events or hex...')}
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as EventStatus | 'all')}
                aria-label={t('Filter by status')}
                className="px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-200"
              >
                <option value="all">{t('All Statuses')}</option>
                {(Object.keys(EVENT_STATUS_META) as EventStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {t(EVENT_STATUS_META[st].label)}
                  </option>
                ))}
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as EventPriority | 'all')}
                aria-label={t('Filter by priority')}
                className="px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-200"
              >
                <option value="all">{t('All Priorities')}</option>
                {(Object.keys(EVENT_PRIORITY_META) as EventPriority[]).map((pr) => (
                  <option key={pr} value={pr}>
                    {t(EVENT_PRIORITY_META[pr].label)}
                  </option>
                ))}
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as AnnotationCategory | 'all')}
                aria-label={t('Filter by category')}
                className="px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-200"
              >
                <option value="all">{t('All Categories')}</option>
                {Object.values(AnnotationCategory).map((cat) => (
                  <option key={cat} value={cat}>
                    {t(cat)}
                  </option>
                ))}
              </select>
            </div>

            {activeTab === 'matrix' && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400">{t('Group by:')}</span>
                <select
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
                  className="px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-200"
                >
                  <option value="none">{t('Chronological')}</option>
                  <option value="region">{t('Region')}</option>
                  <option value="category">{t('Category')}</option>
                  <option value="status">{t('Status')}</option>
                </select>
              </div>
            )}
          </div>
        )}

        {/* Main Body */}
        <div className="flex-grow overflow-auto p-5">
          {/* TAB 1: TIMELINE MATRIX */}
          {activeTab === 'matrix' && (
            <div className="space-y-4">
              {filteredEvents.length === 0 ? (
                <div className="text-center py-16 space-y-2">
                  <p className="text-base font-semibold text-slate-200">
                    {t('No events match your current filters')}</p>
                  <p className="text-xs text-slate-400">
                    {t('Switch to Event Manager to create a scheduled event, or click any hex on the map.')}</p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-800 rounded-lg bg-slate-950/50">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      {/* Milestone Row if present */}
                      {timeline.milestones.length > 0 && (
                        <tr className="border-b border-slate-800/80 bg-slate-900/80">
                          <th className="sticky left-0 z-10 bg-slate-900 px-3 py-1.5 text-left text-xs font-medium text-slate-400 min-w-[270px] border-r border-slate-800">
                            {t('Phases')}</th>
                          {turns.map((t) => {
                            const ms = timeline.milestones.find(
                              (m) => t >= m.startTurn && t <= (m.endTurn ?? m.startTurn)
                            );
                            return (
                              <th
                                key={`ms-${t}`}
                                title={ms ? `${ms.title}${ms.notes ? `: ${ms.notes}` : ''}` : undefined}
                                className="px-1 py-1 text-center min-w-[34px] border-r border-slate-800/40"
                                style={{
                                  backgroundColor: ms ? `${ms.color}26` : undefined,
                                  color: ms ? ms.color : undefined,
                                }}
                              >
                                {ms && ms.startTurn === t ? (
                                  <span className="truncate block max-w-[90px] font-semibold">
                                    {ms.title}
                                  </span>
                                ) : null}
                              </th>
                            );
                          })}
                          <th className="px-3 py-1.5 text-right text-slate-400 min-w-[120px]">
                            {t('Actions')}</th>
                        </tr>
                      )}

                      {/* Turn Number Header */}
                      <tr className="border-b border-slate-800 bg-slate-900/60">
                        <th className="sticky left-0 z-10 bg-slate-900 px-3 py-2.5 text-left font-semibold text-slate-200 min-w-[270px] border-r border-slate-800">
                          {t('Event · Hex')}</th>
                        {turns.map((t) => (
                          <th key={t} className="p-0 min-w-[34px] border-r border-slate-800/40">
                            <button
                              type="button"
                              onClick={() => onSelectTurn(t)}
                              className={`w-full py-2 font-mono tabular-nums transition-colors ${
                                t === currentTurn
                                  ? 'bg-sky-600 text-white font-bold'
                                  : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                              }`}
                            >
                              {t}
                            </button>
                          </th>
                        ))}
                        <th className="px-3 py-2.5 text-right font-semibold text-slate-300 min-w-[120px]">
                          {t('Coordinate')}</th>
                      </tr>
                    </thead>

                    <tbody>
                      {groupedEvents.map((group) => (
                        <React.Fragment key={group.groupTitle}>
                          {groupBy !== 'none' && (
                            <tr className="bg-slate-900/70 border-b border-slate-800">
                              <td
                                colSpan={turns.length + 2}
                                className="px-3 py-1.5 font-semibold text-slate-300"
                              >
                                {group.groupTitle}
                              </td>
                            </tr>
                          )}

                          {group.items.map((ann) => {
                            const style = ANNOTATION_CATEGORY_STYLES[ann.category];
                            const status = ann.status ?? 'scheduled';
                            return (
                              <tr
                                key={`${group.groupTitle}-${ann.id}`}
                                className="border-b border-slate-800/60 hover:bg-slate-900/40"
                              >
                                <td className="sticky left-0 z-10 bg-slate-950/95 px-3 py-2 border-r border-slate-800">
                                  <div className="flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onJumpToHex(ann.hexId, ann.id);
                                        onClose();
                                      }}
                                      className="flex items-center gap-2 min-w-0 text-left hover:text-sky-300 transition-colors"
                                    >
                                      <span
                                        className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${style.color}`}
                                      >
                                        {style.icon}
                                      </span>
                                      <span className="font-medium text-slate-100 truncate max-w-[155px]">
                                        {getAnnotationLabel(ann)}
                                      </span>
                                    </button>
                                    <span className="font-mono text-slate-400 tabular-nums shrink-0">
                                      ({ann.hexId})
                                    </span>
                                  </div>
                                </td>

                                {turns.map((t) => {
                                  const active = isAnnotationActiveOnTurn(ann, t);
                                  const triggers = doesAnnotationTriggerOnTurn(ann, t);
                                  const isSelectedCol = t === currentTurn;
                                  return (
                                    <td
                                      key={t}
                                      onClick={() => {
                                        onSelectTurn(t);
                                        onJumpToHex(ann.hexId, ann.id);
                                      }}
                                      title={`${getAnnotationLabel(ann)} · ${turnLabel} ${t}`}
                                      className={`p-1 text-center cursor-pointer border-r border-slate-800/30 ${
                                        isSelectedCol ? 'bg-sky-950/35' : ''
                                      }`}
                                    >
                                      {active && (
                                        <div
                                          className={`h-4 rounded-sm mx-auto transition-opacity ${
                                            status === 'resolved' || status === 'cancelled'
                                              ? 'opacity-35'
                                              : 'opacity-90'
                                          }`}
                                          style={{
                                            backgroundColor: style.hexColor,
                                            outline: triggers ? '2px solid #f8fafc' : undefined,
                                          }}
                                        />
                                      )}
                                    </td>
                                  );
                                })}

                                <td className="px-3 py-1.5 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    {ann.turnActivation.type !== TurnActivationType.Permanent && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onSaveAnnotation({
                                              ...ann,
                                              turnActivation: shiftTurnActivation(
                                                ann.turnActivation,
                                                -1
                                              ),
                                            })
                                          }
                                          title={t('Shift -1 {label}', { label: turnLabel })}
                                          className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded"
                                        >
                                          <ChevronLeftIcon className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onSaveAnnotation({
                                              ...ann,
                                              turnActivation: shiftTurnActivation(
                                                ann.turnActivation,
                                                1
                                              ),
                                            })
                                          }
                                          title={t('Shift +1 {label}', { label: turnLabel })}
                                          className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded"
                                        >
                                          <ChevronRightIcon className="w-3.5 h-3.5" />
                                        </button>
                                      </>
                                    )}
                                    {onOpenDialogue && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenDialogue(ann)}
                                        title={t('Open dialogue & audio')}
                                        className={`p-1 rounded hover:bg-slate-800 ${
                                          ann.dialogue
                                            ? 'text-violet-400 hover:text-violet-300'
                                            : 'text-slate-400 hover:text-violet-400'
                                        }`}
                                      >
                                        <MessageSquareIcon className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => onEditEvent(ann)}
                                      title={t('Edit event')}
                                      className="p-1 text-slate-400 hover:text-sky-400 hover:bg-slate-800 rounded"
                                    >
                                      <EditIcon className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: EVENT MANAGER & BULK COORDINATION */}
          {activeTab === 'manage' && (
            <div className="space-y-5">
              {/* Quick Schedule Form */}
              <form
                onSubmit={handleQuickCreate}
                className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
              >
                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    {t('Quick Schedule Event')}</label>
                  <input
                    type="text"
                    value={quickTitle}
                    onChange={(e) => setQuickTitle(e.target.value)}
                    placeholder={t('Event title...')}
                    className="w-full px-3 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-400 mb-1">{t('Hex')}</label>
                  <select
                    value={quickHexId}
                    onChange={(e) => setQuickHexId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                  >
                    {mapData.hexes.map((h) => (
                      <option key={h.id} value={h.id}>
                        ({h.q}, {h.r})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-400 mb-1">{t('Category')}</label>
                  <select
                    value={quickCategory}
                    onChange={(e) => setQuickCategory(e.target.value as AnnotationCategory)}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                  >
                    {Object.values(AnnotationCategory).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-400 mb-1">{t('Timing')}</label>
                  <select
                    value={quickTurnType}
                    onChange={(e) => setQuickTurnType(e.target.value as TurnActivationType)}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                  >
                    <option value={TurnActivationType.Exact}>{t('Exact {label}', { label: turnLabel })}</option>
                    <option value={TurnActivationType.Start}>{t('From {label} +', { label: turnLabel })}</option>
                    <option value={TurnActivationType.Range}>{t('Range')}</option>
                    <option value={TurnActivationType.Interval}>{t('Every 2 {label}s', { label: turnLabel })}</option>
                    <option value={TurnActivationType.Permanent}>{t('Permanent')}</option>
                  </select>
                </div>
                <div className="md:col-span-2 flex gap-1.5">
                  {quickTurnType !== TurnActivationType.Permanent && (
                    <input
                      type="number"
                      min={1}
                      value={quickStartTurn}
                      onChange={(e) => setQuickStartTurn(Math.max(1, Number(e.target.value) || 1))}
                      title={t('Start {label}', { label: turnLabel })}
                      className="w-full px-2 py-1.5 text-xs font-mono bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                    />
                  )}
                  {quickTurnType === TurnActivationType.Range && (
                    <input
                      type="number"
                      min={quickStartTurn}
                      value={quickEndTurn}
                      onChange={(e) => setQuickEndTurn(Math.max(1, Number(e.target.value) || 1))}
                      title={t('End {label}', { label: turnLabel })}
                      className="w-full px-2 py-1.5 text-xs font-mono bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                    />
                  )}
                  <select
                    value={quickPriority}
                    onChange={(e) => setQuickPriority(e.target.value as EventPriority)}
                    aria-label={t('Priority')}
                    className="w-full px-2 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                  >
                    {(Object.keys(EVENT_PRIORITY_META) as EventPriority[]).map((p) => (
                      <option key={p} value={p}>
                        {t(EVENT_PRIORITY_META[p].label)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-1">
                  <button
                    type="submit"
                    className="w-full py-1.5 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors flex items-center justify-center gap-1"
                  >
                    <AddIcon /> {t('Add')}</button>
                </div>
              </form>

              {/* Bulk Action Toolbar */}
              {selectedIds.size > 0 && (
                <div className="px-4 py-2.5 bg-sky-950/50 border border-sky-800/80 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="font-semibold text-sky-200 tabular-nums">
                    {selectedIds.size} {t('selected')}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleBatchStatus('active')}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-emerald-300 rounded-md"
                    >
                      {t('Mark Active')}</button>
                    <button
                      type="button"
                      onClick={() => handleBatchStatus('resolved')}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md"
                    >
                      {t('Mark Resolved')}</button>
                    <button
                      type="button"
                      onClick={() => handleBatchShift(-1)}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md"
                    >
                      {t('Shift -1 {label}', { label: turnLabel })}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBatchShift(1)}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md"
                    >
                      {t('Shift +1 {label}', { label: turnLabel })}
                    </button>
                    <button
                      type="button"
                      onClick={handleBatchDelete}
                      className="px-2.5 py-1 bg-rose-900/70 hover:bg-rose-800 text-rose-100 rounded-md"
                    >
                      {t('Delete Selected')}</button>
                  </div>
                </div>
              )}

              {/* Data Grid */}
              <div className="overflow-x-auto border border-slate-800 rounded-lg">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400">
                      <th className="p-2.5 text-left w-8">
                        <input
                          type="checkbox"
                          checked={
                            filteredEvents.length > 0 && selectedIds.size === filteredEvents.length
                          }
                          onChange={toggleSelectAllFiltered}
                          className="accent-sky-500"
                        />
                      </th>
                      <th className="p-2.5 text-left">{t('Event')}</th>
                      <th className="p-2.5 text-left">{t('Hex')}</th>
                      <th className="p-2.5 text-left">{t('Schedule')}</th>
                      <th className="p-2.5 text-left">{t('Status')}</th>
                      <th className="p-2.5 text-left">{t('Priority')}</th>
                      <th className="p-2.5 text-left">{t('Links')}</th>
                      <th className="p-2.5 text-right">{t('Actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEvents.map((ann) => {
                      const style = ANNOTATION_CATEGORY_STYLES[ann.category];
                      const st = ann.status ?? 'scheduled';
                      const pr = ann.priority ?? 'normal';
                      return (
                        <tr
                          key={ann.id}
                          className="border-b border-slate-800/60 hover:bg-slate-950/50"
                        >
                          <td className="p-2.5">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(ann.id)}
                              onChange={() => toggleSelect(ann.id)}
                              className="accent-sky-500"
                            />
                          </td>
                          <td className="p-2.5">
                            <div className="flex items-center gap-2">
                              <span
                                className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${style.color}`}
                              >
                                {style.icon}
                              </span>
                              <div>
                                <p className="font-semibold text-slate-100">
                                  {getAnnotationLabel(ann)}
                                </p>
                                {ann.text && (
                                  <p className="text-slate-400 truncate max-w-xs">{ann.text}</p>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="p-2.5 font-mono text-sky-400 tabular-nums">
                            <button
                              type="button"
                              onClick={() => {
                                onJumpToHex(ann.hexId, ann.id);
                                onClose();
                              }}
                              className="hover:underline"
                            >
                              ({ann.hexId})
                            </button>
                          </td>
                          <td className="p-2.5 font-mono text-slate-200 tabular-nums">
                            {formatTurnActivation(ann.turnActivation, turnLabel)}
                          </td>
                          <td className="p-2.5">
                            <select
                              value={st}
                              onChange={(e) =>
                                onSaveAnnotation({
                                  ...ann,
                                  status: e.target.value as EventStatus,
                                })
                              }
                              className={`px-2 py-1 bg-slate-950 border border-slate-800 rounded text-xs font-medium ${EVENT_STATUS_META[st].textColor}`}
                            >
                              {(Object.keys(EVENT_STATUS_META) as EventStatus[]).map((s) => (
                                <option key={s} value={s}>
                                  {t(EVENT_STATUS_META[s].label)}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2.5">
                            <span className={`font-medium ${EVENT_PRIORITY_META[pr].textColor}`}>
                              {t(EVENT_PRIORITY_META[pr].label)}
                            </span>
                          </td>
                          <td className="p-2.5 text-slate-400 font-mono tabular-nums">
                            {ann.linkedEventIds && ann.linkedEventIds.length > 0 ? (
                              <span className="inline-flex items-center gap-1 text-sky-400">
                                <GitBranchIcon className="w-3.5 h-3.5" />
                                {ann.linkedEventIds.length}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="p-2.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              {onOpenDialogue && (
                                <button
                                  type="button"
                                  onClick={() => onOpenDialogue(ann)}
                                  title={t('Open event dialogue')}
                                  className={`p-1 rounded hover:bg-slate-800 ${
                                    ann.dialogue
                                      ? 'text-violet-400 hover:text-violet-300'
                                      : 'text-slate-400 hover:text-violet-400'
                                  }`}
                                >
                                  <MessageSquareIcon className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onEditEvent(ann)}
                                className="p-1 text-slate-400 hover:text-sky-400 rounded hover:bg-slate-800"
                              >
                                <EditIcon className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteAnnotation(ann.id)}
                                className="p-1 text-slate-400 hover:text-rose-400 rounded hover:bg-slate-800"
                              >
                                <DeleteIcon className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: TIMELINE HORIZON & MILESTONES */}
          {activeTab === 'milestones' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 space-y-5">
                <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl space-y-4">
                  <h3 className="text-sm font-semibold text-white">{t('Timeline Settings')}</h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-400 mb-1">
                        {t('Turn Unit Name')}</label>
                      <select
                        value={timeline.turnLabel}
                        onChange={(e) =>
                          onUpdateTimeline({ ...timeline, turnLabel: e.target.value })
                        }
                        className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                      >
                        {TURN_UNIT_OPTIONS.map((unit) => (
                          <option key={unit} value={unit}>
                            {t(unit)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-400 mb-1">
                        {t('Horizon (max {label}s)', { label: turnLabel })}
                      </label>
                      <input
                        type="number"
                        min={4}
                        max={60}
                        value={timeline.maxTurn}
                        onChange={(e) =>
                          onUpdateTimeline({
                            ...timeline,
                            maxTurn: Math.max(4, Math.min(60, Number(e.target.value) || 12)),
                          })
                        }
                        className="w-full px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      {t('Playback Speed')}</label>
                    <select
                      value={timeline.playbackSpeedMs}
                      onChange={(e) =>
                        onUpdateTimeline({
                          ...timeline,
                          playbackSpeedMs: Number(e.target.value) || 1400,
                        })
                      }
                      className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                    >
                      <option value={700}>{t('Fast (0.7s / {label})', { label: turnLabel.toLowerCase() })}</option>
                      <option value={1400}>{t('Normal (1.4s / {label})', { label: turnLabel.toLowerCase() })}</option>
                      <option value={2400}>{t('Slow (2.4s / {label})', { label: turnLabel.toLowerCase() })}</option>
                    </select>
                  </div>
                </div>

                <form
                  onSubmit={handleAddMilestone}
                  className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl space-y-3"
                >
                  <h3 className="text-sm font-semibold text-white">{t('Add phase')}</h3>
                  <input
                    type="text"
                    value={milestoneTitle}
                    onChange={(e) => setMilestoneTitle(e.target.value)}
                    placeholder={t('e.g., Siege Preparation, Solar Eclipse...')}
                    className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        {t('Start {label}', { label: turnLabel })}
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={milestoneStart}
                        onChange={(e) =>
                          setMilestoneStart(Math.max(1, Number(e.target.value) || 1))
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        {t('End (optional)')}</label>
                      <input
                        type="number"
                        min={milestoneStart}
                        value={milestoneEnd}
                        placeholder={t('Single')}
                        onChange={(e) => setMilestoneEnd(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">{t('Color')}</label>
                      <input
                        type="color"
                        value={milestoneColor}
                        onChange={(e) => setMilestoneColor(e.target.value)}
                        className="w-full h-8 p-0.5 bg-slate-900 border border-slate-800 rounded-lg cursor-pointer"
                      />
                    </div>
                  </div>
                  <input
                    type="text"
                    value={milestoneNotes}
                    onChange={(e) => setMilestoneNotes(e.target.value)}
                    placeholder={t('Optional phase notes or global rules...')}
                    className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={!milestoneTitle.trim()}
                    className="w-full py-2 px-4 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg transition-colors"
                  >
                    {t('Add Milestone')}</button>
                </form>
              </div>

              <div className="lg:col-span-7 space-y-3">
                <h3 className="text-sm font-semibold text-white">
                  {t('Phases ({n})', { n: timeline.milestones.length })}
                </h3>
                {timeline.milestones.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center border border-slate-800 rounded-xl bg-slate-950/40">
                    {t('No phases added yet. Milestones highlight chapters and era bands directly on the timeline ruler.')}</p>
                ) : (
                  <div className="space-y-2">
                    {[...timeline.milestones]
                      .sort((a, b) => a.startTurn - b.startTurn)
                      .map((ms) => (
                        <div
                          key={ms.id}
                          className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl flex items-start justify-between gap-3"
                        >
                          <div className="flex items-start gap-3">
                            <span
                              className="w-3.5 h-3.5 rounded-sm mt-1 shrink-0"
                              style={{ backgroundColor: ms.color }}
                            />
                            <div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => onSelectTurn(ms.startTurn)}
                                  className="text-sm font-semibold text-white hover:text-sky-400 transition-colors"
                                >
                                  {ms.title}
                                </button>
                                <span className="text-xs font-mono text-sky-400 tabular-nums">
                                  {ms.endTurn && ms.endTurn > ms.startTurn
                                    ? `${turnLabel}s ${ms.startTurn}–${ms.endTurn}`
                                    : `${turnLabel} ${ms.startTurn}`}
                                </span>
                              </div>
                              {ms.notes && (
                                <p className="text-xs text-slate-400 mt-1">{ms.notes}</p>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteMilestone(ms.id)}
                            aria-label={t('Delete {name}', { name: ms.title })}
                            className="p-1.5 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800"
                          >
                            <DeleteIcon />
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STORY FLOW: swimlanes by story thread, merges and decisions */}
          {activeTab === 'flow' && (
            <StoryFlow
              mapData={mapData}
              currentTurn={currentTurn}
              turnLabel={turnLabel}
              onOpenEvent={(eventId) => {
                const ann = mapData.annotations.find((a) => a.id === eventId);
                if (ann) (onEditEventInPlace ?? onEditEvent)(ann);
              }}
            />
          )}

          {/* TAB 4: COORDINATION ALERTS & REGION SUMMARY */}
          {activeTab === 'alerts' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 space-y-3">
                <h3 className="text-sm font-semibold text-white">
                  {t('Coordination diagnostics ({n})', { n: alerts.length })}
                </h3>
                {alerts.length === 0 ? (
                  <div className="p-6 border border-slate-800 rounded-xl bg-slate-950/40 flex items-center gap-3 text-xs text-emerald-300">
                    <CheckCircleIcon className="w-5 h-5 shrink-0" />
                    <span>
                      {t('Timeline pacing looks balanced. No event spikes, hex stacks, or out-of-range triggers detected.')}</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {alerts.map((al) => (
                      <div
                        key={al.id}
                        className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-start gap-2.5">
                          <AlertTriangleIcon
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              al.severity === 'warning' ? 'text-amber-400' : 'text-sky-400'
                            }`}
                          />
                          <span className="text-slate-200">{t(al.messageKey, { ...al.params, label: t(String(al.params.label ?? 'Turn')) })}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (al.turn) onSelectTurn(al.turn);
                            if (al.hexId) {
                              onJumpToHex(al.hexId);
                              onClose();
                            }
                          }}
                          className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-sky-300 rounded-md shrink-0 whitespace-nowrap"
                        >
                          {t('Inspect')}</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-6 space-y-3">
                <h3 className="text-sm font-semibold text-white">
                  {t('Regions overview ({n})', { n: mapData.regions.length })}
                </h3>
                {mapData.regions.length === 0 ? (
                  <p className="text-xs text-slate-400 p-6 border border-slate-800 rounded-xl bg-slate-950/40">
                    {t('No regions defined yet. Create regions from the Regions tab in the editor sidebar.')}</p>
                ) : (
                  <div className="border border-slate-800 rounded-xl overflow-hidden">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400">
                          <th className="p-2.5 text-left">{t('Region')}</th>
                          <th className="p-2.5 text-right">{t('Hexes')}</th>
                          <th className="p-2.5 text-right">{t('Events')}</th>
                          <th className="p-2.5 text-right">{t('Active ({turn})', { turn: `${turnLabel} ${currentTurn}` })}</th>
                          <th className="p-2.5 text-right">{t('Actions')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mapData.regions.map((region) => {
                          const hexSet = new Set(region.hexIds);
                          const regionEvents = mapData.annotations.filter((a) =>
                            hexSet.has(a.hexId)
                          );
                          const activeRegionEvents = regionEvents.filter((a) =>
                            isAnnotationActiveOnTurn(a, currentTurn)
                          );
                          return (
                            <tr
                              key={region.id}
                              className="border-b border-slate-800/60 hover:bg-slate-950/40"
                            >
                              <td className="p-2.5">
                                <span className="flex items-center gap-2 font-medium text-slate-100">
                                  <span
                                    className="w-3 h-3 rounded-sm shrink-0"
                                    style={{ backgroundColor: region.color }}
                                  />
                                  {region.name}
                                </span>
                              </td>
                              <td className="p-2.5 text-right font-mono tabular-nums text-slate-300">
                                {region.hexIds.length}
                              </td>
                              <td className="p-2.5 text-right font-mono tabular-nums text-slate-300">
                                {regionEvents.length}
                              </td>
                              <td className="p-2.5 text-right font-mono tabular-nums text-sky-400">
                                {activeRegionEvents.length}
                              </td>
                              <td className="p-2.5 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onEditRegion(region);
                                      onClose();
                                    }}
                                    className="p-1 text-slate-400 hover:text-sky-400 rounded hover:bg-slate-800"
                                  >
                                    <EditIcon className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteRegion(region.id)}
                                    className="p-1 text-slate-400 hover:text-rose-400 rounded hover:bg-slate-800"
                                  >
                                    <DeleteIcon className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
