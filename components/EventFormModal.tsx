import React, { useState } from 'react';
import {
  Annotation,
  AnnotationCategory,
  EventPriority,
  EventStatus,
  Hex,
  TurnActivation,
  TurnActivationType,
} from '../types';
import {
  EVENT_PRIORITY_META,
  EVENT_STATUS_META,
} from '../constants';
import {
  doesAnnotationTriggerOnTurn,
  formatTurnActivation,
  getAnnotationLabel,
  hasEventDialogue,
  isAnnotationActiveOnTurn,
} from '../services/mapService';
import { Modal } from './ui';
import { CategorySeal, SealPicker, STATUS_DYE } from './rpg';
import {
  AddIcon,
  CheckCircleIcon,
  CloseIcon,
  DeleteIcon,
  EditIcon,
  EyeOffIcon,
  GitBranchIcon,
  MessageSquareIcon,
  SaveIcon,
} from './icons';
import { t } from '../i18n';


interface EventFormModalProps {
  hex: Hex;
  annotations: Annotation[];
  allAnnotations: Annotation[];
  regionNames: string[];
  turnLabel: string;
  initialEditAnnotation?: Annotation | null;
  initialMode?: 'list' | 'add' | 'edit';
  onSave: (annotation: Annotation) => void;
  onDelete: (annotationId: string) => void;
  onOpenDialogue?: (annotation: Annotation) => void;
  /** Creates a follow-up of a saved event (same hex and thread) and links it. Returns the new event. */
  onCreateFollowUp?: (causeId: string, draft: FollowUpDraft) => Annotation | null;
  onClose: () => void;
  /** Player view: details only, nothing can be changed. */
  readOnly?: boolean;
  maxTurn: number;
  /** Starting values for a new event (from the Story flow or a category seal on the map). */
  preset?: EventPreset | null;
  /** Hexes a new event can be moved to before saving. */
  places?: EventPlace[];
}

export interface EventPreset {
  thread?: string;
  turn?: number;
  category?: AnnotationCategory;
}

export interface EventPlace {
  id: string;
  label: string;
}

export interface FollowUpDraft {
  title: string;
  /** Turns after the cause starts. */
  turnsLater: number;
  decision: string;
}

interface EventFormProps {
  hex: Hex;
  currentTarget?: Annotation;
  isEditing: boolean;
  allAnnotations: Annotation[];
  turnLabel: string;
  onSubmit: (annotation: Annotation) => void;
  onCancel: () => void;
  onCreateFollowUp?: (causeId: string, draft: FollowUpDraft) => Annotation | null;
  maxTurn: number;
  preset?: EventPreset | null;
  places?: EventPlace[];
}

/** Add/edit form. Module-level so it keeps its state across parent re-renders. */
const EventForm: React.FC<EventFormProps> = ({
  hex,
  currentTarget,
  isEditing,
  allAnnotations,
  turnLabel,
  onSubmit,
  onCancel,
  onCreateFollowUp,
  maxTurn,
  preset,
  places,
}) => {
  const [placeId, setPlaceId] = useState(hex.id);
  const [followUp, setFollowUp] = useState<FollowUpDraft | null>(null);
  const [title, setTitle] = useState(currentTarget?.title || '');
  const [category, setCategory] = useState<AnnotationCategory>(
    currentTarget?.category || preset?.category || AnnotationCategory.Interest
  );
  const [status, setStatus] = useState<EventStatus>(currentTarget?.status || 'scheduled');
  const [priority, setPriority] = useState<EventPriority>(currentTarget?.priority || 'normal');
  const [text, setText] = useState(currentTarget?.text || '');
  const [turnActivation, setTurnActivation] = useState<TurnActivation>(
    currentTarget?.turnActivation ||
      (preset?.turn ? { type: TurnActivationType.Exact, startTurn: preset.turn } : { type: TurnActivationType.Permanent })
  );
  const [linkedEventIds, setLinkedEventIds] = useState<string[]>(
    currentTarget?.linkedEventIds || []
  );
  const [linkLabels, setLinkLabels] = useState<Record<string, string>>(currentTarget?.linkLabels || {});
  const [thread, setThread] = useState(currentTarget?.thread || preset?.thread || '');
  const [hiddenFromPlayers, setHiddenFromPlayers] = useState(Boolean(currentTarget?.hiddenFromPlayers));
  const knownThreads = Array.from(
    new Set(allAnnotations.map((a) => a.thread?.trim()).filter((v): v is string => Boolean(v)))
  ).sort();

  const linkableEvents = allAnnotations.filter((a) => a.id !== currentTarget?.id);

  const toggleLinkedEvent = (id: string) => {
    setLinkedEventIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const startTurn = Math.max(1, turnActivation.startTurn || 1);
    let sanitizedTurn: TurnActivation = { type: TurnActivationType.Permanent };

    if (turnActivation.type === TurnActivationType.Exact) {
      sanitizedTurn = { type: TurnActivationType.Exact, startTurn };
    } else if (turnActivation.type === TurnActivationType.Start) {
      sanitizedTurn = { type: TurnActivationType.Start, startTurn };
    } else if (turnActivation.type === TurnActivationType.Range) {
      sanitizedTurn = {
        type: TurnActivationType.Range,
        startTurn,
        endTurn: Math.max(startTurn, turnActivation.endTurn || startTurn),
      };
    } else if (turnActivation.type === TurnActivationType.Interval) {
      sanitizedTurn = {
        type: TurnActivationType.Interval,
        startTurn,
        interval: Math.max(1, turnActivation.interval || 2),
        endTurn: turnActivation.endTurn
          ? Math.max(startTurn, turnActivation.endTurn)
          : undefined,
      };
    }

    onSubmit({
      id:
        currentTarget?.id ||
        `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      hexId: placeId,
      category,
      title: title.trim() || undefined,
      text: text.trim(),
      turnActivation: sanitizedTurn,
      status,
      priority,
      linkedEventIds,
      linkLabels: (() => {
        const kept = Object.fromEntries(
          Object.entries(linkLabels)
            .map(([id, label]) => [id, label.trim()] as const)
            .filter(([id, label]) => label && linkedEventIds.includes(id))
        );
        return Object.keys(kept).length ? kept : undefined;
      })(),
      thread: thread.trim() || undefined,
      hiddenFromPlayers: hiddenFromPlayers || undefined,
      tags: currentTarget?.tags,
      dialogue: currentTarget?.dialogue,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col max-h-[calc(92vh-5rem)]">
      <div className="flex justify-between items-start gap-3 pb-3">
        <div>
          <h2 className="text-3xl leading-8">{isEditing ? t('Edit event') : t('New event')}</h2>
          {!isEditing && places ? (
            <label className="flex items-center gap-2 mt-1 text-sm text-slate-300">
              {t('Place')}
              <select value={placeId} onChange={(e) => setPlaceId(e.target.value)} className="px-2 py-1 bg-slate-950 border border-slate-700 rounded-md">
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="text-sm text-slate-300">{t('Hex ({id})', { id: `${hex.q}, ${hex.r}` })}</p>
          )}
        </div>
        <button type="button" onClick={onCancel} aria-label={t('Close form')} className="relative z-10 p-1 text-slate-400 hover:text-white">
          <CloseIcon />
        </button>
      </div>

      <div className="min-h-0 overflow-y-auto -ml-1.5 pl-1.5 pt-1 pr-2 grid md:grid-cols-2 gap-x-8 gap-y-4 content-start">
      <div className="space-y-4">
        <div>
          <label htmlFor="event-title" className="block text-sm font-bold text-slate-300 mb-1">
            {t('Event Title')}</label>
          <input
            id="event-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('e.g., Goblin Ambush, Supply Convoy, Beacon Lit...')}
            className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            autoFocus
          />
        </div>

        <SealPicker value={category} onChange={setCategory} label={t('Category')} />

        <div>
          <label htmlFor="text" className="block text-sm font-bold text-slate-300 mb-1">
            {t('Notes & Resolution Conditions')}</label>
          <textarea
            id="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="w-full p-2.5 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            rows={4}
            placeholder={t('Describe triggers, actors, rewards, or effects...')}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="thread" className="block text-sm font-bold text-slate-300 mb-1">
              {t('Story thread')}</label>
            <input
              id="thread"
              type="text"
              list="known-threads"
              value={thread}
              onChange={(e) => setThread(e.target.value)}
              placeholder={t('e.g., The siege, Smugglers...')}
              className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <datalist id="known-threads">
              {knownThreads.map((th) => (
                <option key={th} value={th} />
              ))}
            </datalist>
          </div>
          <label
            className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer ${
              hiddenFromPlayers ? 'bg-violet-950/40 border-violet-700/70' : 'bg-slate-950 border-slate-800'
            }`}
          >
            <input
              type="checkbox"
              checked={hiddenFromPlayers}
              onChange={(e) => setHiddenFromPlayers(e.target.checked)}
              className="accent-violet-500 mt-0.5"
            />
            <span className="text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-slate-100">
                <EyeOffIcon className="w-3.5 h-3.5" /> {t('Hidden from players')}</span>
              <span className="block text-slate-400 mt-0.5">{t('Story-critical: only the Game Master sees it.')}</span>
            </span>
          </label>
        </div>

      </div>
      <div className="space-y-4">
        {/* Timeline Schedule */}
        <div className="space-y-2.5">
          <span className="block text-sm font-bold text-slate-300">
            {t('When it happens ({label})', { label: turnLabel })}
          </span>
          <TurnStrip maxTurn={maxTurn} value={turnActivation} onChange={setTurnActivation} turnLabel={turnLabel} />
          <div className="grid grid-cols-5 gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
            {[
              { type: TurnActivationType.Permanent, label: t('Always') },
              { type: TurnActivationType.Exact, label: t('Exact') },
              { type: TurnActivationType.Start, label: t('From +') },
              { type: TurnActivationType.Range, label: t('Range') },
              { type: TurnActivationType.Interval, label: t('Repeat') },
            ].map((opt) => (
              <button
                key={opt.type}
                type="button"
                onClick={() => {
                  const baseStart = turnActivation.startTurn ?? 1;
                  if (opt.type === TurnActivationType.Permanent) {
                    setTurnActivation({ type: TurnActivationType.Permanent });
                  } else if (opt.type === TurnActivationType.Exact) {
                    setTurnActivation({ type: TurnActivationType.Exact, startTurn: baseStart });
                  } else if (opt.type === TurnActivationType.Start) {
                    setTurnActivation({ type: TurnActivationType.Start, startTurn: baseStart });
                  } else if (opt.type === TurnActivationType.Range) {
                    setTurnActivation({
                      type: TurnActivationType.Range,
                      startTurn: baseStart,
                      endTurn: Math.max(baseStart, turnActivation.endTurn ?? baseStart + 3),
                    });
                  } else {
                    setTurnActivation({
                      type: TurnActivationType.Interval,
                      startTurn: baseStart,
                      interval: turnActivation.interval ?? 2,
                      endTurn: turnActivation.endTurn,
                    });
                  }
                }}
                className={`py-1.5 px-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  turnActivation.type === opt.type
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {turnActivation.type === TurnActivationType.Exact && (
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <label htmlFor="exactTurn">{t('Occurs only on {label}:', { label: turnLabel })}</label>
              <input
                id="exactTurn"
                type="number"
                min={1}
                value={turnActivation.startTurn ?? 1}
                onChange={(e) =>
                  setTurnActivation({
                    ...turnActivation,
                    startTurn: Math.max(1, parseInt(e.target.value, 10) || 1),
                  })
                }
                className="w-20 px-2 py-1 font-mono bg-slate-950 border border-slate-800 rounded-md text-slate-100"
              />
            </div>
          )}

          {turnActivation.type === TurnActivationType.Start && (
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <label htmlFor="startTurn">{t('Starts on {label}:', { label: turnLabel })}</label>
              <input
                id="startTurn"
                type="number"
                min={1}
                value={turnActivation.startTurn ?? 1}
                onChange={(e) =>
                  setTurnActivation({
                    ...turnActivation,
                    startTurn: Math.max(1, parseInt(e.target.value, 10) || 1),
                  })
                }
                className="w-20 px-2 py-1 font-mono bg-slate-950 border border-slate-800 rounded-md text-slate-100"
              />
            </div>
          )}

          {turnActivation.type === TurnActivationType.Range && (
            <div className="flex items-center gap-2 flex-wrap text-xs text-slate-300">
              <label htmlFor="startTurnRange">{t('From:')}</label>
              <input
                id="startTurnRange"
                type="number"
                min={1}
                value={turnActivation.startTurn ?? 1}
                onChange={(e) =>
                  setTurnActivation({
                    ...turnActivation,
                    startTurn: Math.max(1, parseInt(e.target.value, 10) || 1),
                  })
                }
                className="w-20 px-2 py-1 font-mono bg-slate-950 border border-slate-800 rounded-md text-slate-100"
              />
              <label htmlFor="endTurnRange">{t('to:')}</label>
              <input
                id="endTurnRange"
                type="number"
                min={turnActivation.startTurn ?? 1}
                value={turnActivation.endTurn ?? 4}
                onChange={(e) =>
                  setTurnActivation({
                    ...turnActivation,
                    endTurn: Math.max(1, parseInt(e.target.value, 10) || 1),
                  })
                }
                className="w-20 px-2 py-1 font-mono bg-slate-950 border border-slate-800 rounded-md text-slate-100"
              />
            </div>
          )}

          {turnActivation.type === TurnActivationType.Interval && (
            <div className="grid grid-cols-3 gap-2 text-xs text-slate-300">
              <div>
                <label htmlFor="intEvery" className="block text-slate-400 mb-1">
                  {t('Every N {label}s', { label: turnLabel })}
                </label>
                <input
                  id="intEvery"
                  type="number"
                  min={1}
                  value={turnActivation.interval ?? 2}
                  onChange={(e) =>
                    setTurnActivation({
                      ...turnActivation,
                      interval: Math.max(1, parseInt(e.target.value, 10) || 1),
                    })
                  }
                  className="w-full px-2 py-1 font-mono bg-slate-950 border border-slate-800 rounded-md text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="intStart" className="block text-slate-400 mb-1">
                  {t('Start {label}', { label: turnLabel })}
                </label>
                <input
                  id="intStart"
                  type="number"
                  min={1}
                  value={turnActivation.startTurn ?? 1}
                  onChange={(e) =>
                    setTurnActivation({
                      ...turnActivation,
                      startTurn: Math.max(1, parseInt(e.target.value, 10) || 1),
                    })
                  }
                  className="w-full px-2 py-1 font-mono bg-slate-950 border border-slate-800 rounded-md text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="intEnd" className="block text-slate-400 mb-1">
                  {t('Until (opt)')}</label>
                <input
                  id="intEnd"
                  type="number"
                  min={turnActivation.startTurn ?? 1}
                  value={turnActivation.endTurn ?? ''}
                  placeholder="∞"
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    setTurnActivation({
                      ...turnActivation,
                      endTurn: val ? Math.max(1, parseInt(val, 10) || 1) : undefined,
                    });
                  }}
                  className="w-full px-2 py-1 font-mono bg-slate-950 border border-slate-800 rounded-md text-slate-100"
                />
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Choice
            label={t('Status')}
            value={status}
            onChange={setStatus}
            options={(Object.keys(EVENT_STATUS_META) as EventStatus[]).map((id) => ({ id, label: t(EVENT_STATUS_META[id].label), color: STATUS_DYE[id] }))}
          />
          <Choice
            label={t('Priority')}
            value={priority}
            onChange={setPriority}
            options={(Object.keys(EVENT_PRIORITY_META) as EventPriority[]).map((id) => ({ id, label: t(EVENT_PRIORITY_META[id].label), color: EVENT_PRIORITY_META[id].borderColor }))}
          />
        </div>

        {/* Linked / Chained Events */}
        {(linkableEvents.length > 0 || onCreateFollowUp) && (
          <div className="space-y-2 pt-3 border-t border-slate-800">
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
              <GitBranchIcon className="w-3.5 h-3.5" /> {t('Follow-up events (links)')}</span>
            <p className="text-xs text-slate-400">
              {t('Linking several follow-ups turns this event into a decision point in the Story flow. Name each choice.')}</p>
            <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
              {linkableEvents.map((candidate) => {
                const checked = linkedEventIds.includes(candidate.id);
                return (
                  <div key={candidate.id} className="space-y-1">
                  <label
                    key={candidate.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'bg-sky-950/40 border-sky-700/70 text-slate-100'
                        : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleLinkedEvent(candidate.id)}
                        className="accent-sky-500"
                      />
                      <span className="truncate">{getAnnotationLabel(candidate)}</span>
                    </span>
                    <span className="font-mono text-slate-400 shrink-0">
                      ({candidate.hexId})
                    </span>
                  </label>
                  {checked && (
                    <input
                      type="text"
                      value={linkLabels[candidate.id] ?? ''}
                      onChange={(e) => setLinkLabels((prev) => ({ ...prev, [candidate.id]: e.target.value }))}
                      placeholder={t('Decision or condition (optional), e.g. If they spare the scouts')}
                      aria-label={t('Decision leading to {event}', { event: getAnnotationLabel(candidate) })}
                      className="w-full ml-6 max-w-[calc(100%-1.5rem)] px-2.5 py-1 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  )}
                  </div>
                );
              })}
            </div>
            {onCreateFollowUp &&
              (followUp ? (
                <div className="p-2.5 space-y-2 rounded-md border border-sky-800/70 bg-sky-950/20">
                  <div className="grid grid-cols-[1fr_auto] gap-2">
                    <input
                      autoFocus
                      value={followUp.title}
                      onChange={(e) => setFollowUp({ ...followUp, title: e.target.value })}
                      placeholder={t('What happens next?')}
                      aria-label={t('Follow-up title')}
                      maxLength={120}
                      className="px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-100"
                    />
                    <label className="flex items-center gap-1.5 text-xs text-slate-400">
                      +
                      <input
                        type="number"
                        min={0}
                        max={999}
                        value={followUp.turnsLater}
                        onChange={(e) => setFollowUp({ ...followUp, turnsLater: Math.max(0, Number(e.target.value) || 0) })}
                        aria-label={t('{label}s later', { label: turnLabel })}
                        className="w-14 px-2 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-100 tabular-nums"
                      />
                      {t('{label}s later', { label: turnLabel })}
                    </label>
                  </div>
                  <input
                    value={followUp.decision}
                    onChange={(e) => setFollowUp({ ...followUp, decision: e.target.value })}
                    placeholder={t('Decision or condition (optional), e.g. If they spare the scouts')}
                    maxLength={120}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-100"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setFollowUp(null)} className="px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 rounded-md">
                      {t('Cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={!followUp.title.trim()}
                      onClick={() => {
                        const created = currentTarget && onCreateFollowUp(currentTarget.id, followUp);
                        if (!created) return;
                        setLinkedEventIds((prev) => [...prev, created.id]);
                        if (followUp.decision.trim()) setLinkLabels((prev) => ({ ...prev, [created.id]: followUp.decision.trim() }));
                        setFollowUp(null);
                      }}
                      className="px-2.5 py-1 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:opacity-40 rounded-md"
                    >
                      {t('Create and link')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!currentTarget}
                  title={!currentTarget ? t('Save this event first.') : undefined}
                  onClick={() => setFollowUp({ title: '', turnsLater: 1, decision: '' })}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-sky-200 bg-slate-900 hover:bg-slate-800 border border-dashed border-slate-700 rounded-md disabled:opacity-40"
                >
                  <AddIcon className="w-3.5 h-3.5" /> {t('Create and link follow-up')}
                </button>
              ))}
          </div>
        )}
      </div>
      </div>

      <div className="pt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="btn btn-quiet"
        >
          {t('Cancel')}</button>
        <button
          type="submit"
          className="btn btn-primary"
        >
          <SaveIcon /> {t('Save event')}</button>
      </div>
    </form>
  );
};

/** The campaign's turns in a row: shows when the event is on, and a click sets it. */
const TurnStrip: React.FC<{
  maxTurn: number;
  value: TurnActivation;
  onChange: (value: TurnActivation) => void;
  turnLabel: string;
}> = ({ maxTurn, value, onChange, turnLabel }) => {
  const pick = (turn: number) => {
    if (value.type === TurnActivationType.Permanent) return onChange({ type: TurnActivationType.Exact, startTurn: turn });
    const start = value.startTurn ?? 1;
    if (value.type === TurnActivationType.Range && turn > start) return onChange({ ...value, endTurn: turn });
    onChange({ ...value, startTurn: turn, ...(value.endTurn ? { endTurn: Math.max(turn, value.endTurn) } : {}) });
  };
  const probe = { turnActivation: value } as Annotation;
  return (
    <div className="flex flex-wrap gap-1">
      {Array.from({ length: maxTurn }, (_, i) => i + 1).map((turn) => {
        const on = isAnnotationActiveOnTurn(probe, turn);
        const starts = doesAnnotationTriggerOnTurn(probe, turn);
        return (
          <button
            key={turn}
            type="button"
            onClick={() => pick(turn)}
            aria-pressed={on}
            aria-label={`${turnLabel} ${turn}`}
            className={`w-8 h-9 font-display text-lg leading-none ${on ? 'text-[#fff3d8]' : 'text-slate-300 hover:bg-slate-700'}`}
            style={{
              clipPath: 'polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%)',
              background: starts ? '#9c3325' : on ? '#bb6a4c' : 'color-mix(in srgb, var(--color-slate-800) 70%, transparent)',
            }}
          >
            {turn}
          </button>
        );
      })}
    </div>
  );
};

function Choice<T extends string>({ label, value, onChange, options }: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { id: T; label: string; color: string }[];
}) {
  return (
    <fieldset>
      <legend className="text-sm font-bold text-slate-300 mb-1">{label}</legend>
      <div className="grid gap-0.5">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={o.id === value}
            onClick={() => onChange(o.id)}
            className={`flex items-center gap-2 px-2 py-1 text-sm text-left rounded-sm ${
              o.id === value ? 'bg-sky-950 font-bold ring-1 ring-sky-500' : 'text-slate-300 hover:bg-slate-800/60'
            }`}
          >
            <span className="w-2.5 h-2.5 rotate-45 border border-slate-500" style={{ background: o.id === value ? o.color : 'transparent' }} />
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export const EventFormModal: React.FC<EventFormModalProps> = ({
  maxTurn,
  preset,
  places,
  hex,
  annotations,
  allAnnotations,
  regionNames,
  turnLabel,
  initialEditAnnotation = null,
  initialMode,
  onSave,
  onDelete,
  onOpenDialogue,
  onCreateFollowUp,
  onClose,
  readOnly = false,
}) => {
  const [mode, setMode] = useState<'list' | 'edit' | 'add'>(
    readOnly ? 'list' : initialEditAnnotation ? 'edit' : initialMode === 'add' ? 'add' : 'list'
  );
  /** Opened straight into a form (from the event list, Timeline or MCP): closing the form closes the dialog. */
  const formIsEntryPoint = Boolean(initialEditAnnotation) || initialMode === 'add';
  const [currentTarget, setCurrentTarget] = useState<Annotation | undefined>(
    initialEditAnnotation ?? undefined
  );

  const backToList = () => {
    setMode('list');
    setCurrentTarget(undefined);
  };

  const handleCancelForm = () => {
    if (formIsEntryPoint) onClose();
    else backToList();
  };

  const handleSaveAndCloseForm = (annotation: Annotation) => {
    onSave(annotation);
    if (formIsEntryPoint) {
      onClose();
      return;
    }
    backToList();
  };

  const cycleStatus = (ann: Annotation) => {
    const order: EventStatus[] = ['scheduled', 'active', 'resolved', 'cancelled'];
    const current = ann.status ?? 'scheduled';
    const next = order[(order.indexOf(current) + 1) % order.length];
    onSave({ ...ann, status: next });
  };

  const renderList = () => (
    <>
      <div className="flex justify-between items-start gap-4 mb-4">
        <div>
          <h3 className="text-lg font-bold text-white">
            {t('Hex')}{' '}<span className="font-mono text-sky-400">({hex.q}, {hex.r})</span>
          </h3>
          {regionNames.length > 0 && (
            <p className="text-xs text-slate-400 mt-0.5">{t('Region: {names}', { names: regionNames.join(' · ') })}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('Close modal')}
          className="p-1 text-slate-400 hover:text-white rounded-md"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
        {annotations.length > 0 ? (
          annotations.map((ann) => {
            const st = ann.status ?? 'scheduled';
            const pr = ann.priority ?? 'normal';
            return (
              <div
                key={ann.id}
                className="bg-slate-950/75 border border-slate-800 p-3 rounded-lg flex justify-between items-start gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <CategorySeal category={ann.category} className="!w-9 !h-9" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-semibold text-slate-100">
                        {getAnnotationLabel(ann)}
                      </span>
                      {ann.hiddenFromPlayers && !readOnly && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-200 bg-violet-950/70 border border-violet-700/60 rounded"
                          title={t('Story-critical: only the Game Master sees it')}
                        >
                          <EyeOffIcon className="w-3 h-3" /> {t('GM only')}</span>
                      )}
                      <span className="text-xs text-slate-400">·</span>
                      <span className={`text-xs font-medium ${EVENT_STATUS_META[st].textColor}`}>
                        {t(EVENT_STATUS_META[st].label)}
                      </span>
                      {pr !== 'normal' && (
                        <>
                          <span className="text-xs text-slate-400">·</span>
                          <span className={`text-xs font-medium ${EVENT_PRIORITY_META[pr].textColor}`}>
                            {t(EVENT_PRIORITY_META[pr].label)}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-xs font-mono text-sky-400 mt-0.5">
                      {formatTurnActivation(ann.turnActivation, turnLabel)}
                      {ann.linkedEventIds && ann.linkedEventIds.length > 0
                        ? ` · ${ann.linkedEventIds.length} linked`
                        : ''}
                      {hasEventDialogue(ann)
                        ? ` · Dialogue #${ann.dialogue?.linearOrder ?? '•'} (${
                            ann.dialogue?.lines.length ?? 0
                          } lines)`
                        : ''}
                    </p>
                    {ann.thread && !readOnly && (
                      <p className="text-xs text-slate-400 mt-0.5">{t('Thread: {name}', { name: ann.thread })}</p>
                    )}
                    {ann.text && (
                      <p className="text-xs text-slate-400 break-words mt-1">{ann.text}</p>
                    )}
                  </div>
                </div>
                {!readOnly && (
                <div className="shrink-0 flex items-center gap-1">
                  {onOpenDialogue && (
                    <button
                      type="button"
                      onClick={() => onOpenDialogue(ann)}
                      title={t('Open event dialogue, GIFs & audio')}
                      aria-label={t('Event dialogue')}
                      className={`p-1.5 rounded-md hover:bg-slate-800 transition-colors ${
                        hasEventDialogue(ann)
                          ? 'text-violet-400 hover:text-violet-300'
                          : 'text-slate-400 hover:text-violet-400'
                      }`}
                    >
                      <MessageSquareIcon />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => cycleStatus(ann)}
                    title={t('Cycle status')}
                    aria-label={t('Cycle event status')}
                    className="p-1.5 text-slate-400 hover:text-emerald-400 rounded-md hover:bg-slate-800 transition-colors"
                  >
                    <CheckCircleIcon />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentTarget(ann);
                      setMode('edit');
                    }}
                    aria-label={t('Edit event')}
                    className="p-1.5 text-slate-400 hover:text-sky-400 rounded-md hover:bg-slate-800 transition-colors"
                  >
                    <EditIcon />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(ann.id)}
                    aria-label={t('Delete event')}
                    className="p-1.5 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800 transition-colors"
                  >
                    <DeleteIcon />
                  </button>
                </div>
                )}
              </div>
            );
          })
        ) : (
          <p className="text-sm text-slate-400 text-center py-8">
            {readOnly ? t('Nothing to see on this hex right now.') : t('No events on this hex yet.')}
          </p>
        )}
      </div>

      {!readOnly && (
      <div className="mt-5">
        <button
          type="button"
          onClick={() => {
            setCurrentTarget(undefined);
            setMode('add');
          }}
          className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-lg transition-colors flex items-center justify-center gap-2"
        >
          <AddIcon /> {t('Add event')}</button>
      </div>
      )}
    </>
  );

  const dialogTitle =
    mode === 'list' ? `Hex (${hex.q}, ${hex.r})` : mode === 'edit' ? t('Edit event') : t('New event');

  return (
    <Modal
      title={dialogTitle}
      hideTitle
      widthClass={mode === 'list' ? 'max-w-xl' : 'max-w-4xl'}
      onClose={onClose}
      closeOnBackdrop={mode === 'list'}
      onEscape={() => {
        if (mode !== 'list' && !formIsEntryPoint) {
          backToList();
          return true;
        }
        return false;
      }}
    >
      {mode === 'list' ? (
        renderList()
      ) : (
        <EventForm
          key={currentTarget?.id ?? 'new'}
          hex={hex}
          currentTarget={currentTarget}
          isEditing={mode === 'edit'}
          allAnnotations={allAnnotations}
          turnLabel={turnLabel}
          maxTurn={maxTurn}
          preset={preset}
          places={places}
          onSubmit={handleSaveAndCloseForm}
          onCancel={handleCancelForm}
          onCreateFollowUp={readOnly ? undefined : onCreateFollowUp}
        />
      )}
    </Modal>
  );
};
