import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Annotation,
  DialogueLine,
  DialogueSequence,
  MapData,
  ReferenceCharacter,
} from '../types';
import { DIALOGUE_EMOTION_OPTIONS, DEFAULT_TIMELINE_CONFIG } from '../constants';
import {
  formatTurnActivation,
  getAnnotationLabel,
  getLinearDialogueEvents,
  getNextLinearOrder,
  isSafeMediaUrl,
  syncDialogueFullText,
} from '../services/hexCore';
import {
  generateAnimatedGifWithAI,
  generateDialogueAudioWithAI,
  generateDialogueWithAI,
} from '../services/geminiService';
import {
  AddIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  CloseIcon,
  DeleteIcon,
  FilmIcon,
  MapPinIcon,
  MessageSquareIcon,
  MicIcon,
  PauseIcon,
  PlayIcon,
  SaveIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SparklesIcon,
  SquareIcon,
  UploadIcon,
  Volume2Icon,
} from './icons';

interface DialogueStudioModalProps {
  mapData: MapData;
  initialEventId?: string | null;
  initialMode?: 'player' | 'editor';
  initialLineIndex?: number | null;
  onSaveDialogue: (eventId: string, dialogue: DialogueSequence | undefined) => void;
  onReorderLinearDialogues: (orderedEventIds: string[]) => void;
  onJumpToHex: (hexId: string, eventId?: string) => void;
  onOpenCharacters?: () => void;
  onActiveStateChange?: (eventId: string | null, lineIndex: number | null) => void;
  onClose: () => void;
}

export const DialogueStudioModal: React.FC<DialogueStudioModalProps> = ({
  mapData,
  initialEventId = null,
  initialMode = 'player',
  initialLineIndex = 0,
  onSaveDialogue,
  onReorderLinearDialogues,
  onJumpToHex,
  onOpenCharacters,
  onActiveStateChange,
  onClose,
}) => {
  const characters = mapData.characters || [];
  const charMap = useMemo(
    () => new Map(characters.map((c) => [c.id, c])),
    [characters]
  );
  const linearDialogueEvents = useMemo(
    () => getLinearDialogueEvents(mapData),
    [mapData]
  );
  const timeline = mapData.timeline ?? DEFAULT_TIMELINE_CONFIG;
  const turnLabel = timeline.turnLabel || 'Turn';

  const resolvedInitialEventId =
    initialEventId ||
    linearDialogueEvents[0]?.id ||
    mapData.annotations[0]?.id ||
    null;

  const [selectedEventId, setSelectedEventId] = useState<string | null>(
    resolvedInitialEventId
  );
  const [mode, setMode] = useState<'player' | 'editor'>(initialMode);
  const [activeLineIdx, setActiveLineIdx] = useState<number>(initialLineIndex ?? 0);
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false);

  const selectedEvent = useMemo(
    () => mapData.annotations.find((a) => a.id === selectedEventId) || null,
    [mapData.annotations, selectedEventId]
  );

  // Sync externally focused event or line from MCP
  useEffect(() => {
    if (initialEventId) {
      setSelectedEventId(initialEventId);
    }
  }, [initialEventId]);

  useEffect(() => {
    if (typeof initialLineIndex === 'number') {
      setActiveLineIdx(Math.max(0, initialLineIndex));
    }
  }, [initialLineIndex]);

  // Propagate focus state upstream
  useEffect(() => {
    onActiveStateChange?.(selectedEventId, activeLineIdx);
  }, [selectedEventId, activeLineIdx, onActiveStateChange]);

  // Editor working draft for selected event
  const [title, setTitle] = useState('');
  const [linearOrder, setLinearOrder] = useState<number>(1);
  const [sceneGifUrl, setSceneGifUrl] = useState('');
  const [audioTrackUrl, setAudioTrackUrl] = useState('');
  const [audioTrackName, setAudioTrackName] = useState('');
  const [lines, setLines] = useState<DialogueLine[]>([]);
  const [fullScriptText, setFullScriptText] = useState('');

  // AI & Recording states
  const [selectedAiCharIds, setSelectedAiCharIds] = useState<Set<string>>(
    () => new Set(characters.map((c) => c.id))
  );
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLineCount, setAiLineCount] = useState(4);
  const [aiTone, setAiTone] = useState('dramatic adventure');
  const [sceneGifPrompt, setSceneGifPrompt] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Voice recording ref
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [isRecording, setIsRecording] = useState(false);

  // Hydrate draft when selectedEvent changes
  useEffect(() => {
    if (!selectedEvent) return;
    const d = selectedEvent.dialogue;
    setTitle(d?.title || getAnnotationLabel(selectedEvent));
    setLinearOrder(d?.linearOrder ?? getNextLinearOrder(mapData));
    setSceneGifUrl(d?.sceneGifUrl || '');
    setAudioTrackUrl(d?.audioTrackUrl || '');
    setAudioTrackName(d?.audioTrackName || '');
    setLines(d?.lines ? d.lines.map((l) => ({ ...l })) : []);
    setFullScriptText(d?.fullScriptText || '');
    setSceneGifPrompt(getAnnotationLabel(selectedEvent));
    setErrorMsg(null);
    setActiveLineIdx(0);
    setIsAutoPlaying(false);
  }, [selectedEvent?.id]);

  // Keep AI character checkboxes synced when characters list grows
  useEffect(() => {
    setSelectedAiCharIds((prev) => {
      if (prev.size > 0) return prev;
      return new Set(characters.map((c) => c.id));
    });
  }, [characters]);

  // Escape closes modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Linear auto-advance playback timer in Player mode
  useEffect(() => {
    if (!isAutoPlaying || mode !== 'player' || !selectedEvent) return;
    const currentLines = selectedEvent.dialogue?.lines ?? [];
    const curLine = currentLines[activeLineIdx];
    const delayMs = Math.max(1800, (curLine?.durationSec ?? 4) * 1000);

    const timer = window.setTimeout(() => {
      if (activeLineIdx + 1 < currentLines.length) {
        setActiveLineIdx(activeLineIdx + 1);
      } else {
        const currentBeatIndex = linearDialogueEvents.findIndex(
          (e) => e.id === selectedEvent.id
        );
        if (currentBeatIndex >= 0 && currentBeatIndex + 1 < linearDialogueEvents.length) {
          const nextEv = linearDialogueEvents[currentBeatIndex + 1];
          setSelectedEventId(nextEv.id);
          setActiveLineIdx(0);
          onJumpToHex(nextEv.hexId, nextEv.id);
        } else {
          setIsAutoPlaying(false);
        }
      }
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    isAutoPlaying,
    mode,
    selectedEvent,
    activeLineIdx,
    linearDialogueEvents,
    onJumpToHex,
  ]);

  const activePlayerLines = selectedEvent?.dialogue?.lines ?? [];
  const activePlayerLine = activePlayerLines[activeLineIdx];
  const activePlayerCharacter = activePlayerLine?.characterId
    ? charMap.get(activePlayerLine.characterId)
    : undefined;
  const activeCharacterGif =
    activePlayerLine?.gifUrl || activePlayerCharacter?.defaultGifUrl || '';
  const activeSceneGif = selectedEvent?.dialogue?.sceneGifUrl || '';
  const currentLinearIndex = linearDialogueEvents.findIndex(
    (e) => e.id === selectedEventId
  );

  const handleStepBeat = (dir: -1 | 1) => {
    if (linearDialogueEvents.length === 0) return;
    const nextIdx =
      currentLinearIndex === -1
        ? 0
        : (currentLinearIndex + dir + linearDialogueEvents.length) %
          linearDialogueEvents.length;
    const target = linearDialogueEvents[nextIdx];
    setSelectedEventId(target.id);
    setActiveLineIdx(0);
    onJumpToHex(target.hexId, target.id);
  };

  const handleMoveLinearBeat = (eventId: string, dir: -1 | 1) => {
    const ids = linearDialogueEvents.map((e) => e.id);
    const idx = ids.indexOf(eventId);
    if (idx === -1) return;
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= ids.length) return;
    const next = [...ids];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    onReorderLinearDialogues(next);
  };

  const handleSaveCurrentDialogue = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedEvent) return;

    if (sceneGifUrl.trim() && !isSafeMediaUrl(sceneGifUrl)) {
      setErrorMsg('Scene GIF URL must be a valid http(s), relative, or image data URL.');
      return;
    }
    if (audioTrackUrl.trim() && !isSafeMediaUrl(audioTrackUrl)) {
      setErrorMsg('Audio track URL must be a valid http(s), relative, or audio data URL.');
      return;
    }

    const normalizedLines: DialogueLine[] = lines
      .filter((l) => l.text.trim() || l.gifUrl)
      .map((l, idx) => ({
        ...l,
        order: idx + 1,
        speakerName: l.speakerName.trim() || 'Narrator',
        text: l.text.trim(),
      }));

    const nextSeq: DialogueSequence = {
      title: title.trim() || getAnnotationLabel(selectedEvent),
      linearOrder: Math.max(1, linearOrder || 1),
      sceneGifUrl: sceneGifUrl.trim() || undefined,
      audioTrackUrl: audioTrackUrl.trim() || undefined,
      audioTrackName: audioTrackName.trim() || undefined,
      lines: normalizedLines,
      fullScriptText:
        fullScriptText.trim() ||
        syncDialogueFullText({
          lines: normalizedLines,
        }),
    };

    onSaveDialogue(selectedEvent.id, nextSeq);
    setMode('player');
    setErrorMsg(null);
  };

  const handleAddManualLine = () => {
    const defaultChar = characters[lines.length % Math.max(1, characters.length)];
    const nextOrder = lines.length + 1;
    setLines((prev) => [
      ...prev,
      {
        id: `dl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        order: nextOrder,
        characterId: defaultChar?.id,
        speakerName: defaultChar?.name || 'Narrator',
        text: '',
        emotion: 'neutral',
        durationSec: 4,
      },
    ]);
  };

  const handleUpdateLine = (lineId: string, patch: Partial<DialogueLine>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== lineId) return l;
        return { ...l, ...patch };
      })
    );
  };

  const handleFileToDataUrl = (
    file: File,
    acceptPrefix: 'image/' | 'audio/',
    onSuccess: (dataUrl: string, name: string) => void
  ) => {
    if (!file.type.startsWith(acceptPrefix)) {
      setErrorMsg(`Please choose a valid ${acceptPrefix === 'image/' ? 'GIF/image' : 'audio'} file.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onSuccess(reader.result, file.name);
        setErrorMsg(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleToggleRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            setAudioTrackUrl(reader.result);
            setAudioTrackName(`Recorded Voice (${new Date().toLocaleTimeString()})`);
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Microphone access unavailable for voice recording.'
      );
    }
  };

  const handleGenerateAiDialogue = async () => {
    if (!selectedEvent) return;
    setBusyAction('dialogue');
    setErrorMsg(null);
    try {
      const regionNames = mapData.regions
        .filter((r) => r.hexIds.includes(selectedEvent.hexId))
        .map((r) => r.name);
      const cast = characters.filter((c) => selectedAiCharIds.has(c.id));

      const generated = await generateDialogueWithAI({
        eventTitle: title.trim() || getAnnotationLabel(selectedEvent),
        eventNotes: selectedEvent.text,
        eventCategory: selectedEvent.category,
        hexId: selectedEvent.hexId,
        regionNames,
        characters: cast.length > 0 ? cast : characters,
        prompt: aiPrompt,
        lineCount: aiLineCount,
        tone: aiTone,
      });

      setTitle(generated.title);
      setLines(generated.lines);
      setFullScriptText(generated.fullScriptText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate AI dialogue.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateSceneGif = async () => {
    const prompt =
      sceneGifPrompt.trim() ||
      title.trim() ||
      (selectedEvent ? getAnnotationLabel(selectedEvent) : 'Fantasy hex encounter');
    setBusyAction('scene-gif');
    setErrorMsg(null);
    try {
      const res = await generateAnimatedGifWithAI({
        prompt,
        target: 'scene',
      });
      setSceneGifUrl(res.gifDataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate scene GIF.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateLineGif = async (line: DialogueLine) => {
    const char = line.characterId ? charMap.get(line.characterId) : undefined;
    const prompt = `${line.speakerName} reacting (${line.emotion || 'expressive'}): ${
      line.text || title
    }`;
    setBusyAction(`gif-${line.id}`);
    setErrorMsg(null);
    try {
      const res = await generateAnimatedGifWithAI({
        prompt,
        target: 'line',
        character: char,
      });
      handleUpdateLine(line.id, { gifUrl: res.gifDataUrl });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate line GIF.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateTrackAudio = async () => {
    if (lines.length === 0 && !fullScriptText.trim()) {
      setErrorMsg('Add dialogue lines or transcript text before generating an audio track.');
      return;
    }
    setBusyAction('audio-track');
    setErrorMsg(null);
    try {
      const res = await generateDialogueAudioWithAI({
        lines: lines.length > 0 ? lines : undefined,
        text: lines.length === 0 ? fullScriptText : undefined,
        characters,
        style: aiTone,
      });
      setAudioTrackUrl(res.audioDataUrl);
      setAudioTrackName(`AI Voice Track · ${title || 'Dialogue'}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to synthesize dialogue audio.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateLineAudio = async (line: DialogueLine) => {
    if (!line.text.trim()) {
      setErrorMsg('Write line text before synthesizing voice audio.');
      return;
    }
    const char = line.characterId ? charMap.get(line.characterId) : undefined;
    setBusyAction(`audio-${line.id}`);
    setErrorMsg(null);
    try {
      const res = await generateDialogueAudioWithAI({
        text: line.text,
        voiceName: char?.voiceName || 'Kore',
        style:
          [char?.voiceStyle, line.emotion && line.emotion !== 'neutral' ? line.emotion : undefined]
            .filter(Boolean)
            .join(', ') || undefined,
      });
      handleUpdateLine(line.id, { audioUrl: res.audioDataUrl });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to synthesize line audio.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-xs flex items-center justify-center z-50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border border-slate-800 rounded-xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Modal Bar */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <MessageSquareIcon className="w-5 h-5 text-sky-400 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-white leading-tight">
                Dialogue &amp; Linear Story Studio
              </h2>
              <p className="text-xs text-slate-400">
                {linearDialogueEvents.length} linear dialogue beats · {characters.length} reference characters
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center p-1 bg-slate-950 border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setMode('player')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'player' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Linear Player
              </button>
              <button
                type="button"
                onClick={() => setMode('editor')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'editor' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Edit Dialogue
              </button>
            </div>

            {onOpenCharacters && (
              <button
                type="button"
                onClick={onOpenCharacters}
                className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Characters ({characters.length})
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Dialogue Studio"
              className="p-1.5 text-slate-400 hover:text-white rounded-md"
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        {/* Main Body: Left Linear Beats Track + Right Stage/Editor */}
        <div className="flex-grow min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Rail: Linear Story Points & Map Events */}
          <aside className="w-full lg:w-72 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950/60 p-3 flex flex-col gap-3 overflow-y-auto shrink-0">
            <div>
              <p className="text-[11px] font-semibold text-slate-400 mb-2">
                Linear Story Sequence
              </p>
              {linearDialogueEvents.length === 0 ? (
                <p className="text-xs text-slate-500 p-2 bg-slate-900/60 border border-slate-800 rounded-md">
                  No dialogues attached yet. Select any map event below to author beat #1.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {linearDialogueEvents.map((ev, idx) => {
                    const active = ev.id === selectedEventId;
                    const d = ev.dialogue!;
                    return (
                      <div
                        key={ev.id}
                        className={`p-2 rounded-lg border transition-colors ${
                          active
                            ? 'bg-sky-950/50 border-sky-500/60 text-white'
                            : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEventId(ev.id);
                              onJumpToHex(ev.hexId, ev.id);
                            }}
                            className="text-left min-w-0 flex-grow"
                          >
                            <p className="text-xs font-semibold truncate">
                              <span className="font-mono text-sky-400 tabular-nums mr-1">
                                #{d.linearOrder ?? idx + 1}
                              </span>
                              {d.title || getAnnotationLabel(ev)}
                            </p>
                            <p className="text-[11px] text-slate-400 truncate mt-0.5">
                              ({ev.hexId}) · {d.lines.length} lines
                              {d.audioTrackUrl ? ' · Audio' : ''}
                              {d.sceneGifUrl ? ' · GIF' : ''}
                            </p>
                          </button>
                          <div className="flex flex-col shrink-0">
                            <button
                              type="button"
                              onClick={() => handleMoveLinearBeat(ev.id, -1)}
                              disabled={idx === 0}
                              aria-label="Move beat earlier"
                              className="p-0.5 text-slate-500 hover:text-white disabled:opacity-25"
                            >
                              <ArrowUpIcon />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveLinearBeat(ev.id, 1)}
                              disabled={idx === linearDialogueEvents.length - 1}
                              aria-label="Move beat later"
                              className="p-0.5 text-slate-500 hover:text-white disabled:opacity-25"
                            >
                              <ArrowDownIcon />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {mapData.annotations.some((a) => !a.dialogue) && (
              <div className="pt-2 border-t border-slate-800">
                <p className="text-[11px] font-semibold text-slate-400 mb-1.5">
                  Other Map Events (Add Dialogue)
                </p>
                <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                  {mapData.annotations
                    .filter((a) => !a.dialogue)
                    .map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => {
                          setSelectedEventId(ev.id);
                          setMode('editor');
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-md border text-xs transition-colors flex items-center justify-between gap-2 ${
                          ev.id === selectedEventId
                            ? 'bg-sky-950/50 border-sky-500/60 text-white'
                            : 'bg-slate-900/40 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span className="truncate">{getAnnotationLabel(ev)}</span>
                        <span className="font-mono text-[11px] text-slate-500 shrink-0">
                          ({ev.hexId})
                        </span>
                      </button>
                    ))}
                </div>
              </div>
            )}
          </aside>

          {/* Right Pane: Player OR Studio Editor */}
          <div className="flex-grow min-w-0 overflow-y-auto p-5">
            {!selectedEvent ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-2">
                <MessageSquareIcon className="w-8 h-8 text-slate-600" />
                <p className="text-sm font-medium text-slate-300">
                  No events exist on the map yet.
                </p>
                <p className="text-xs text-slate-500 max-w-sm">
                  Click any hex tile on the map to create an event first, then attach character dialogues, animated GIFs, and audio tracks.
                </p>
              </div>
            ) : mode === 'player' ? (
              <div className="space-y-4">
                {/* Player Header */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono text-sky-400 font-semibold tabular-nums">
                        Beat #{selectedEvent.dialogue?.linearOrder ?? '—'}
                      </span>
                      <span>·</span>
                      <span>Hex ({selectedEvent.hexId})</span>
                      <span>·</span>
                      <span>{formatTurnActivation(selectedEvent.turnActivation, turnLabel)}</span>
                    </div>
                    <h3 className="text-lg font-bold text-white mt-0.5">
                      {selectedEvent.dialogue?.title || getAnnotationLabel(selectedEvent)}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onJumpToHex(selectedEvent.hexId, selectedEvent.id)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <MapPinIcon /> Locate Hex
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('editor')}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md whitespace-nowrap shrink-0"
                    >
                      Edit Scene
                    </button>
                  </div>
                </div>

                {/* Visual Cutscene Stage (Scene GIF + Speaking Character GIF + Dialogue Text) */}
                {!selectedEvent.dialogue ? (
                  <div className="p-8 bg-slate-950/70 border border-slate-800 rounded-xl text-center space-y-3">
                    <p className="text-sm text-slate-300">
                      This event does not have a dialogue sequence yet.
                    </p>
                    <button
                      type="button"
                      onClick={() => setMode('editor')}
                      className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-lg"
                    >
                      Create Dialogue for This Event
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 bg-slate-950/80 border border-slate-800 rounded-xl p-4">
                      {/* Visual GIF Frame */}
                      <div className="md:col-span-5 flex flex-col gap-3">
                        <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden bg-slate-900 border border-slate-800 flex items-center justify-center">
                          {activeCharacterGif && isSafeMediaUrl(activeCharacterGif) ? (
                            <img
                              src={activeCharacterGif}
                              alt={activePlayerLine?.speakerName || 'Character GIF'}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain"
                            />
                          ) : activeSceneGif && isSafeMediaUrl(activeSceneGif) ? (
                            <img
                              src={activeSceneGif}
                              alt="Scene GIF"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center p-4 text-center">
                              <div
                                className="w-16 h-16 rounded-full flex items-center justify-center text-xl font-bold text-slate-950 mb-2"
                                style={{
                                  backgroundColor: activePlayerCharacter?.color || '#38bdf8',
                                }}
                              >
                                {(activePlayerLine?.speakerName || title || 'EV')
                                  .slice(0, 2)
                                  .toUpperCase()}
                              </div>
                              <p className="text-xs text-slate-400">
                                {activePlayerLine?.speakerName || 'No GIF attached'}
                              </p>
                            </div>
                          )}

                          {activeSceneGif &&
                            activeCharacterGif &&
                            isSafeMediaUrl(activeSceneGif) && (
                              <img
                                src={activeSceneGif}
                                alt="Scene backdrop thumbnail"
                                referrerPolicy="no-referrer"
                                className="absolute bottom-2 right-2 w-20 h-14 object-cover rounded border border-slate-700 shadow-md"
                              />
                            )}
                        </div>

                        {/* Separate Audio Track Player */}
                        {selectedEvent.dialogue.audioTrackUrl &&
                          isSafeMediaUrl(selectedEvent.dialogue.audioTrackUrl) && (
                            <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-lg space-y-1.5">
                              <div className="flex items-center gap-1.5 text-xs text-slate-300">
                                <Volume2Icon className="w-3.5 h-3.5 text-sky-400" />
                                <span className="truncate font-medium">
                                  {selectedEvent.dialogue.audioTrackName || 'Dialogue Audio Track'}
                                </span>
                              </div>
                              <audio
                                controls
                                src={selectedEvent.dialogue.audioTrackUrl}
                                className="w-full h-8"
                              />
                            </div>
                          )}
                      </div>

                      {/* Dialogue Lines & Script Reader */}
                      <div className="md:col-span-7 flex flex-col justify-between gap-3">
                        {activePlayerLines.length > 0 ? (
                          <>
                            <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-lg space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 text-xs">
                                  <span
                                    className="font-bold text-sm"
                                    style={{
                                      color: activePlayerCharacter?.color || '#38bdf8',
                                    }}
                                  >
                                    {activePlayerLine?.speakerName}
                                  </span>
                                  {activePlayerLine?.emotion && (
                                    <>
                                      <span className="text-slate-600">·</span>
                                      <span className="text-slate-400 capitalize">
                                        {activePlayerLine.emotion}
                                      </span>
                                    </>
                                  )}
                                </div>
                                <span className="font-mono text-xs text-slate-500 tabular-nums">
                                  Line {activeLineIdx + 1} / {activePlayerLines.length}
                                </span>
                              </div>
                              <p className="text-sm text-slate-100 leading-relaxed">
                                "{activePlayerLine?.text}"
                              </p>
                              {activePlayerLine?.audioUrl &&
                                isSafeMediaUrl(activePlayerLine.audioUrl) && (
                                  <audio
                                    controls
                                    src={activePlayerLine.audioUrl}
                                    className="w-full h-8 pt-1"
                                  />
                                )}
                            </div>

                            {/* Linear Beat Controls */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleStepBeat(-1)}
                                  disabled={linearDialogueEvents.length <= 1}
                                  className="px-2.5 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded-md flex items-center gap-1"
                                >
                                  <SkipBackIcon /> Prev Beat
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveLineIdx((i) => Math.max(0, i - 1))
                                  }
                                  disabled={activeLineIdx === 0}
                                  className="px-2.5 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded-md"
                                >
                                  Prev Line
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setIsAutoPlaying((p) => !p)}
                                  className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1 ${
                                    isAutoPlaying
                                      ? 'bg-amber-500 text-slate-950'
                                      : 'bg-sky-600 hover:bg-sky-500 text-white'
                                  }`}
                                >
                                  {isAutoPlaying ? <PauseIcon /> : <PlayIcon />}
                                  {isAutoPlaying ? 'Pause' : 'Play Linear'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveLineIdx((i) =>
                                      Math.min(activePlayerLines.length - 1, i + 1)
                                    )
                                  }
                                  disabled={activeLineIdx >= activePlayerLines.length - 1}
                                  className="px-2.5 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded-md"
                                >
                                  Next Line
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStepBeat(1)}
                                  disabled={linearDialogueEvents.length <= 1}
                                  className="px-2.5 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded-md flex items-center gap-1"
                                >
                                  Next Beat <SkipForwardIcon />
                                </button>
                              </div>
                            </div>

                            {/* Script Line List */}
                            <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                              {activePlayerLines.map((line, idx) => (
                                <button
                                  key={line.id}
                                  type="button"
                                  onClick={() => setActiveLineIdx(idx)}
                                  className={`w-full text-left px-3 py-2 rounded-md border text-xs transition-colors ${
                                    idx === activeLineIdx
                                      ? 'bg-sky-950/50 border-sky-600/70 text-white'
                                      : 'bg-slate-900/50 border-slate-800 text-slate-300 hover:border-slate-700'
                                  }`}
                                >
                                  <span className="font-semibold text-sky-300 mr-1.5">
                                    {line.speakerName}:
                                  </span>
                                  <span>{line.text}</span>
                                </button>
                              ))}
                            </div>
                          </>
                        ) : (
                          <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-lg space-y-2">
                            <p className="text-xs font-semibold text-slate-300">
                              Stored Dialogue Script
                            </p>
                            <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                              {selectedEvent.dialogue.fullScriptText || 'No text lines recorded.'}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : (
              /* Studio Editor Form */
              <form onSubmit={handleSaveCurrentDialogue} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-9">
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Dialogue / Cutscene Title (Hex {selectedEvent.hexId})
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Linear Beat #
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={linearOrder}
                      onChange={(e) =>
                        setLinearOrder(Math.max(1, parseInt(e.target.value, 10) || 1))
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-950 border border-slate-800 rounded-lg text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>

                {/* Scene GIF + Separate Audio Track */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-800">
                  {/* Scene GIF */}
                  <div className="space-y-2 p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                        <FilmIcon className="w-4 h-4 text-sky-400" /> Scene GIF (Optional)
                      </span>
                      {sceneGifUrl && (
                        <button
                          type="button"
                          onClick={() => setSceneGifUrl('')}
                          className="text-[11px] text-rose-400 hover:text-rose-300"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    {sceneGifUrl && isSafeMediaUrl(sceneGifUrl) && (
                      <img
                        src={sceneGifUrl}
                        alt="Scene GIF preview"
                        referrerPolicy="no-referrer"
                        className="w-full h-28 object-cover rounded-md bg-slate-900 border border-slate-800"
                      />
                    )}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={sceneGifUrl}
                        onChange={(e) => setSceneGifUrl(e.target.value)}
                        placeholder="Paste GIF URL or upload..."
                        className="flex-grow px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500"
                      />
                      <label className="px-2.5 py-1.5 text-xs text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0">
                        <UploadIcon /> File
                        <input
                          type="file"
                          accept="image/gif,image/webp,image/png,image/svg+xml"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleFileToDataUrl(f, 'image/', (u) => setSceneGifUrl(u));
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={sceneGifPrompt}
                        onChange={(e) => setSceneGifPrompt(e.target.value)}
                        placeholder="AI animated scene GIF prompt..."
                        className="flex-grow px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500"
                      />
                      <button
                        type="button"
                        onClick={handleGenerateSceneGif}
                        disabled={busyAction !== null}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-400 rounded-md flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <SparklesIcon />
                        {busyAction === 'scene-gif' ? 'Generating...' : 'AI GIF'}
                      </button>
                    </div>
                  </div>

                  {/* Separate Audio Track */}
                  <div className="space-y-2 p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                        <Volume2Icon className="w-4 h-4 text-sky-400" /> Separate Audio Track
                      </span>
                      {audioTrackUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setAudioTrackUrl('');
                            setAudioTrackName('');
                          }}
                          className="text-[11px] text-rose-400 hover:text-rose-300"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    {audioTrackUrl && isSafeMediaUrl(audioTrackUrl) && (
                      <audio controls src={audioTrackUrl} className="w-full h-8" />
                    )}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={audioTrackName}
                        onChange={(e) => setAudioTrackName(e.target.value)}
                        placeholder="Track label (e.g. Tavern briefing voice)"
                        className="flex-grow px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="px-2.5 py-1.5 text-xs text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0">
                        <UploadIcon /> Audio File
                        <input
                          type="file"
                          accept="audio/*"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              handleFileToDataUrl(f, 'audio/', (url, fname) => {
                                setAudioTrackUrl(url);
                                if (!audioTrackName) setAudioTrackName(fname);
                              });
                            }
                          }}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleToggleRecording}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md border flex items-center gap-1 whitespace-nowrap shrink-0 ${
                          isRecording
                            ? 'bg-rose-600 border-rose-500 text-white'
                            : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                        }`}
                      >
                        {isRecording ? <SquareIcon /> : <MicIcon />}
                        {isRecording ? 'Stop Mic' : 'Record'}
                      </button>
                      <button
                        type="button"
                        onClick={handleGenerateTrackAudio}
                        disabled={busyAction !== null}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-400 rounded-md flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <SparklesIcon />
                        {busyAction === 'audio-track' ? 'Synthesizing...' : 'AI Voice Track'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* AI Script Generator Box */}
                <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <SparklesIcon className="w-4 h-4 text-sky-400" />
                      Generate Dialogue Script from Reference Characters
                    </span>
                    <div className="flex items-center gap-2 text-xs">
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={aiLineCount}
                        onChange={(e) =>
                          setAiLineCount(Math.min(12, Math.max(1, parseInt(e.target.value, 10) || 4)))
                        }
                        title="Lines count"
                        className="w-14 px-2 py-1 font-mono bg-slate-900 border border-slate-800 rounded text-slate-100"
                      />
                      <span className="text-slate-400">lines</span>
                    </div>
                  </div>

                  {characters.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {characters.map((ch) => {
                        const checked = selectedAiCharIds.has(ch.id);
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() =>
                              setSelectedAiCharIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(ch.id)) next.delete(ch.id);
                                else next.add(ch.id);
                                return next;
                              })
                            }
                            className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                              checked
                                ? 'bg-sky-950/60 border-sky-500 text-sky-200'
                                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {ch.name}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap sm:flex-nowrap gap-2">
                    <input
                      type="text"
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="Scene direction (e.g. Debate whether to cross the cursed bridge)..."
                      className="flex-grow px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500"
                    />
                    <input
                      type="text"
                      value={aiTone}
                      onChange={(e) => setAiTone(e.target.value)}
                      placeholder="Tone..."
                      className="w-36 px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500"
                    />
                    <button
                      type="button"
                      onClick={handleGenerateAiDialogue}
                      disabled={busyAction !== null}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-400 rounded-md whitespace-nowrap shrink-0"
                    >
                      {busyAction === 'dialogue' ? 'Writing...' : 'Generate Script'}
                    </button>
                  </div>
                </div>

                {/* Structured Dialogue Lines */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300">
                      Dialogue Lines ({lines.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleAddManualLine}
                      className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md flex items-center gap-1"
                    >
                      <AddIcon /> Add Line
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {lines.map((line, idx) => {
                      const char = line.characterId ? charMap.get(line.characterId) : undefined;
                      const previewGif = line.gifUrl || char?.defaultGifUrl || '';
                      return (
                        <div
                          key={line.id}
                          className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg space-y-2"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-slate-500 tabular-nums w-6">
                              #{idx + 1}
                            </span>
                            <select
                              value={line.characterId || ''}
                              onChange={(e) => {
                                const cid = e.target.value || undefined;
                                const found = cid ? charMap.get(cid) : undefined;
                                handleUpdateLine(line.id, {
                                  characterId: cid,
                                  speakerName: found ? found.name : line.speakerName,
                                });
                              }}
                              className="px-2 py-1 text-xs bg-slate-900 border border-slate-800 rounded text-slate-100"
                            >
                              <option value="">Custom Speaker</option>
                              {characters.map((ch) => (
                                <option key={ch.id} value={ch.id}>
                                  {ch.name}
                                </option>
                              ))}
                            </select>

                            <input
                              type="text"
                              value={line.speakerName}
                              onChange={(e) =>
                                handleUpdateLine(line.id, { speakerName: e.target.value })
                              }
                              placeholder="Speaker"
                              className="w-32 px-2 py-1 text-xs bg-slate-900 border border-slate-800 rounded text-slate-100"
                            />

                            <select
                              value={line.emotion || 'neutral'}
                              onChange={(e) =>
                                handleUpdateLine(line.id, { emotion: e.target.value })
                              }
                              className="px-2 py-1 text-xs bg-slate-900 border border-slate-800 rounded text-slate-100"
                            >
                              {DIALOGUE_EMOTION_OPTIONS.map((em) => (
                                <option key={em} value={em}>
                                  {em}
                                </option>
                              ))}
                            </select>

                            <div className="ml-auto flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleGenerateLineGif(line)}
                                disabled={busyAction !== null}
                                title="Generate AI character reaction GIF for this line"
                                className="px-2 py-1 text-[11px] font-medium text-indigo-300 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded flex items-center gap-1"
                              >
                                <FilmIcon className="w-3 h-3" />
                                {busyAction === `gif-${line.id}` ? '...' : 'AI GIF'}
                              </button>
                              <label className="px-2 py-1 text-[11px] font-medium text-slate-300 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded cursor-pointer">
                                GIF File
                                <input
                                  type="file"
                                  accept="image/gif,image/webp,image/png,image/svg+xml"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) {
                                      handleFileToDataUrl(f, 'image/', (u) =>
                                        handleUpdateLine(line.id, { gifUrl: u })
                                      );
                                    }
                                  }}
                                  className="hidden"
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => handleGenerateLineAudio(line)}
                                disabled={busyAction !== null}
                                title="Generate AI voice clip for this line"
                                className="px-2 py-1 text-[11px] font-medium text-sky-300 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded flex items-center gap-1"
                              >
                                <Volume2Icon className="w-3 h-3" />
                                {busyAction === `audio-${line.id}` ? '...' : 'AI Voice'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setLines((prev) => prev.filter((item) => item.id !== line.id))
                                }
                                aria-label="Remove line"
                                className="p-1 text-slate-400 hover:text-rose-400"
                              >
                                <DeleteIcon />
                              </button>
                            </div>
                          </div>

                          <div className="flex items-start gap-2.5">
                            {previewGif && isSafeMediaUrl(previewGif) && (
                              <img
                                src={previewGif}
                                alt={line.speakerName}
                                referrerPolicy="no-referrer"
                                className="w-12 h-12 rounded-md object-cover bg-slate-900 border border-slate-800 shrink-0"
                              />
                            )}
                            <textarea
                              rows={2}
                              value={line.text}
                              onChange={(e) =>
                                handleUpdateLine(line.id, { text: e.target.value })
                              }
                              placeholder="Spoken dialogue line..."
                              className="flex-grow px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded text-slate-100 placeholder-slate-500"
                            />
                          </div>

                          {line.audioUrl && isSafeMediaUrl(line.audioUrl) && (
                            <audio controls src={line.audioUrl} className="w-full h-7" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Stored Full Script Text */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-400">
                      Stored Full Text Transcript
                    </label>
                    {lines.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFullScriptText(syncDialogueFullText({ lines }))}
                        className="text-[11px] text-sky-400 hover:text-sky-300"
                      >
                        Sync from lines
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={fullScriptText}
                    onChange={(e) => setFullScriptText(e.target.value)}
                    placeholder="Optional complete narrative / dialogue text..."
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500"
                  />
                </div>

                {errorMsg && (
                  <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-800/60 px-3 py-2 rounded-lg">
                    {errorMsg}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
                  {selectedEvent.dialogue ? (
                    <button
                      type="button"
                      onClick={() => {
                        onSaveDialogue(selectedEvent.id, undefined);
                        setMode('player');
                      }}
                      className="px-3 py-2 text-xs font-medium text-rose-300 bg-rose-950/40 hover:bg-rose-950 border border-rose-800/60 rounded-lg"
                    >
                      Remove Dialogue
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMode('player')}
                      className="px-4 py-2 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg flex items-center gap-1.5"
                    >
                      <SaveIcon /> Save Dialogue
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
