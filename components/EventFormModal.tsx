import React, { useState, useEffect } from 'react';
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
  ANNOTATION_CATEGORY_STYLES,
  EVENT_PRIORITY_META,
  EVENT_STATUS_META,
} from '../constants';
import { formatTurnActivation, getAnnotationLabel, hasEventDialogue } from '../services/mapService';
import {
  AddIcon,
  CheckCircleIcon,
  CloseIcon,
  DeleteIcon,
  EditIcon,
  GitBranchIcon,
  MessageSquareIcon,
  SaveIcon,
} from './icons';

interface EventFormModalProps {
  hex: Hex;
  annotations: Annotation[];
  allAnnotations: Annotation[];
  regionNames: string[];
  turnLabel: string;
  initialEditAnnotation?: Annotation | null;
  onSave: (annotation: Annotation) => void;
  onDelete: (annotationId: string) => void;
  onOpenDialogue?: (annotation: Annotation) => void;
  onClose: () => void;
}

export const EventFormModal: React.FC<EventFormModalProps> = ({
  hex,
  annotations,
  allAnnotations,
  regionNames,
  turnLabel,
  initialEditAnnotation = null,
  onSave,
  onDelete,
  onOpenDialogue,
  onClose,
}) => {
  const [mode, setMode] = useState<'list' | 'edit' | 'add'>(
    initialEditAnnotation ? 'edit' : 'list'
  );
  const [currentTarget, setCurrentTarget] = useState<Annotation | undefined>(
    initialEditAnnotation ?? undefined
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mode !== 'list' && !initialEditAnnotation) {
          setMode('list');
          setCurrentTarget(undefined);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, initialEditAnnotation, onClose]);

  const handleSaveAndCloseForm = (annotation: Annotation) => {
    onSave(annotation);
    if (initialEditAnnotation) {
      onClose();
      return;
    }
    setMode('list');
    setCurrentTarget(undefined);
  };

  const cycleStatus = (ann: Annotation) => {
    const order: EventStatus[] = ['scheduled', 'active', 'resolved', 'cancelled'];
    const current = ann.status ?? 'scheduled';
    const next = order[(order.indexOf(current) + 1) % order.length];
    onSave({ ...ann, status: next });
  };

  const FormView = () => {
    const isEditing = mode === 'edit';
    const [title, setTitle] = useState(currentTarget?.title || '');
    const [category, setCategory] = useState<AnnotationCategory>(
      currentTarget?.category || AnnotationCategory.Interest
    );
    const [status, setStatus] = useState<EventStatus>(currentTarget?.status || 'scheduled');
    const [priority, setPriority] = useState<EventPriority>(currentTarget?.priority || 'normal');
    const [text, setText] = useState(currentTarget?.text || '');
    const [turnActivation, setTurnActivation] = useState<TurnActivation>(
      currentTarget?.turnActivation || { type: TurnActivationType.Permanent }
    );
    const [linkedEventIds, setLinkedEventIds] = useState<string[]>(
      currentTarget?.linkedEventIds || []
    );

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

      handleSaveAndCloseForm({
        id:
          currentTarget?.id ||
          `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        hexId: hex.id,
        category,
        title: title.trim() || undefined,
        text: text.trim(),
        turnActivation: sanitizedTurn,
        status,
        priority,
        linkedEventIds,
        dialogue: currentTarget?.dialogue,
      });
    };

    const handleCancel = () => {
      if (initialEditAnnotation) {
        onClose();
      } else {
        setMode('list');
        setCurrentTarget(undefined);
      }
    };

    return (
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex justify-between items-center">
          <h3 className="text-lg font-bold text-white">
            {isEditing ? 'Edit Event' : 'New Event'} ·{' '}
            <span className="font-mono text-sky-400">
              ({hex.q}, {hex.r})
            </span>
          </h3>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Close form"
            className="p-1 text-slate-400 hover:text-white rounded-md"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="space-y-3 max-h-[68vh] overflow-y-auto pr-1">
          <div>
            <label htmlFor="event-title" className="block text-xs font-medium text-slate-400 mb-1">
              Event Title
            </label>
            <input
              id="event-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Goblin Ambush, Supply Convoy, Beacon Lit..."
              className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="category" className="block text-xs font-medium text-slate-400 mb-1">
                Category
              </label>
              <select
                id="category"
                value={category}
                onChange={(e) => setCategory(e.target.value as AnnotationCategory)}
                className="w-full px-2.5 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {Object.values(AnnotationCategory).map((cat) => (
                  <option key={cat} value={cat}>
                    {ANNOTATION_CATEGORY_STYLES[cat].icon} {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="status" className="block text-xs font-medium text-slate-400 mb-1">
                Status
              </label>
              <select
                id="status"
                value={status}
                onChange={(e) => setStatus(e.target.value as EventStatus)}
                className="w-full px-2.5 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {(Object.keys(EVENT_STATUS_META) as EventStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {EVENT_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="priority" className="block text-xs font-medium text-slate-400 mb-1">
                Priority
              </label>
              <select
                id="priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as EventPriority)}
                className="w-full px-2.5 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {(Object.keys(EVENT_PRIORITY_META) as EventPriority[]).map((pr) => (
                  <option key={pr} value={pr}>
                    {EVENT_PRIORITY_META[pr].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="text" className="block text-xs font-medium text-slate-400 mb-1">
              Notes &amp; Resolution Conditions
            </label>
            <textarea
              id="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="w-full p-2.5 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              rows={2}
              placeholder="Describe triggers, actors, rewards, or effects..."
            />
          </div>

          {/* Timeline Schedule */}
          <div className="space-y-2.5 pt-3 border-t border-slate-800">
            <span className="block text-xs font-medium text-slate-400">
              Timeline Schedule ({turnLabel})
            </span>
            <div className="grid grid-cols-5 gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
              {[
                { type: TurnActivationType.Permanent, label: 'Always' },
                { type: TurnActivationType.Exact, label: 'Exact' },
                { type: TurnActivationType.Start, label: 'From +' },
                { type: TurnActivationType.Range, label: 'Range' },
                { type: TurnActivationType.Interval, label: 'Repeat' },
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
                <label htmlFor="exactTurn">Occurs only on {turnLabel}:</label>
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
                <label htmlFor="startTurn">Starts on {turnLabel}:</label>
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
                <label htmlFor="startTurnRange">From:</label>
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
                <label htmlFor="endTurnRange">to:</label>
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
                    Every N {turnLabel}s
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
                    Start {turnLabel}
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
                    Until (opt)
                  </label>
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

          {/* Linked / Chained Events */}
          {linkableEvents.length > 0 && (
            <div className="space-y-2 pt-3 border-t border-slate-800">
              <span className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                <GitBranchIcon className="w-3.5 h-3.5" /> Linked Follow-up Events
              </span>
              <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                {linkableEvents.map((candidate) => {
                  const checked = linkedEventIds.includes(candidate.id);
                  return (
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
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="pt-2 flex justify-end gap-2">
          <button
            type="button"
            onClick={handleCancel}
            className="px-4 py-2 text-sm font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-2 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-lg transition-colors flex items-center gap-2"
          >
            <SaveIcon /> Save Event
          </button>
        </div>
      </form>
    );
  };

  const ListView = () => (
    <>
      <div className="flex justify-between items-start gap-4 mb-4">
        <div>
          <h3 className="text-lg font-bold text-white">
            Hex <span className="font-mono text-sky-400">({hex.q}, {hex.r})</span>
          </h3>
          {regionNames.length > 0 && (
            <p className="text-xs text-slate-400 mt-0.5">Region: {regionNames.join(' · ')}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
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
                  <span
                    className={`w-7 h-7 mt-0.5 rounded-md shrink-0 flex items-center justify-center text-sm ${
                      ANNOTATION_CATEGORY_STYLES[ann.category].color
                    }`}
                  >
                    {ANNOTATION_CATEGORY_STYLES[ann.category].icon}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-semibold text-slate-100">
                        {getAnnotationLabel(ann)}
                      </span>
                      <span className="text-xs text-slate-500">·</span>
                      <span className={`text-xs font-medium ${EVENT_STATUS_META[st].textColor}`}>
                        {EVENT_STATUS_META[st].label}
                      </span>
                      {pr !== 'normal' && (
                        <>
                          <span className="text-xs text-slate-500">·</span>
                          <span className={`text-xs font-medium ${EVENT_PRIORITY_META[pr].textColor}`}>
                            {EVENT_PRIORITY_META[pr].label}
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
                    {ann.text && (
                      <p className="text-xs text-slate-400 break-words mt-1">{ann.text}</p>
                    )}
                  </div>
                </div>
                <div className="shrink-0 flex items-center gap-1">
                  {onOpenDialogue && (
                    <button
                      type="button"
                      onClick={() => onOpenDialogue(ann)}
                      title="Open event dialogue, GIFs & audio"
                      aria-label="Event dialogue"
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
                    title="Cycle status"
                    aria-label="Cycle event status"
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
                    aria-label="Edit event"
                    className="p-1.5 text-slate-400 hover:text-sky-400 rounded-md hover:bg-slate-800 transition-colors"
                  >
                    <EditIcon />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(ann.id)}
                    aria-label="Delete event"
                    className="p-1.5 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800 transition-colors"
                  >
                    <DeleteIcon />
                  </button>
                </div>
              </div>
            );
          })
        ) : (
          <p className="text-sm text-slate-400 text-center py-8">
            No events or notes on this hex yet.
          </p>
        )}
      </div>

      <div className="mt-5">
        <button
          type="button"
          onClick={() => {
            setCurrentTarget(undefined);
            setMode('add');
          }}
          className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors flex items-center justify-center gap-2"
        >
          <AddIcon /> Add Event / Note
        </button>
      </div>
    </>
  );

  return (
    <div
      className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center z-50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 rounded-xl p-6 w-full max-w-lg border border-slate-800 shadow-2xl">
        {mode === 'list' ? <ListView /> : <FormView />}
      </div>
    </div>
  );
};
