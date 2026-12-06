import React, { useState } from 'react';
import { CharacterVoiceName, ReferenceCharacter } from '../types';
import { CHARACTER_VOICE_OPTIONS, REGION_COLOR_PALETTE } from '../constants';
import { isSafeMediaUrl } from '../services/hexCore';
import { generateAnimatedGifWithAI } from '../services/geminiService';
import {
  AddIcon,
  CloseIcon,
  DeleteIcon,
  EditIcon,
  FilmIcon,
  SaveIcon,
  SparklesIcon,
  UploadIcon,
  UsersIcon,
} from './icons';

interface CharacterManagerProps {
  characters: ReferenceCharacter[];
  onSaveCharacter: (character: ReferenceCharacter) => void;
  onDeleteCharacter: (characterId: string) => void;
  variant?: 'panel' | 'modal';
  onClose?: () => void;
}

export const CharacterManager: React.FC<CharacterManagerProps> = ({
  characters,
  onSaveCharacter,
  onDeleteCharacter,
  variant = 'panel',
  onClose,
}) => {
  const [editing, setEditing] = useState<ReferenceCharacter | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(REGION_COLOR_PALETTE[0]);
  const [voiceName, setVoiceName] = useState<CharacterVoiceName>('Kore');
  const [voiceStyle, setVoiceStyle] = useState('');
  const [defaultGifUrl, setDefaultGifUrl] = useState('');
  const [gifPrompt, setGifPrompt] = useState('');
  const [isGeneratingGif, setIsGeneratingGif] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openNewForm = () => {
    setEditing(null);
    setName('');
    setRole('');
    setDescription('');
    setColor(REGION_COLOR_PALETTE[characters.length % REGION_COLOR_PALETTE.length]);
    setVoiceName('Kore');
    setVoiceStyle('');
    setDefaultGifUrl('');
    setGifPrompt('');
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const openEditForm = (ch: ReferenceCharacter) => {
    setEditing(ch);
    setName(ch.name);
    setRole(ch.role || '');
    setDescription(ch.description || '');
    setColor(ch.color || REGION_COLOR_PALETTE[0]);
    setVoiceName(ch.voiceName || 'Kore');
    setVoiceStyle(ch.voiceStyle || '');
    setDefaultGifUrl(ch.defaultGifUrl || '');
    setGifPrompt(
      [ch.name, ch.role, ch.description].filter(Boolean).join(', ')
    );
    setErrorMsg(null);
    setIsFormOpen(true);
  };

  const handleGifFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select a GIF, WebP, PNG, or SVG image file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDefaultGifUrl(reader.result);
        setErrorMsg(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGenerateAiGif = async () => {
    const effectivePrompt =
      gifPrompt.trim() ||
      [name.trim() || 'Fantasy character', role.trim(), description.trim()]
        .filter(Boolean)
        .join(', ');
    if (!effectivePrompt) {
      setErrorMsg('Enter a character description or GIF prompt first.');
      return;
    }
    setIsGeneratingGif(true);
    setErrorMsg(null);
    try {
      const result = await generateAnimatedGifWithAI({
        prompt: effectivePrompt,
        target: 'character',
        character: {
          id: editing?.id || 'preview',
          name: name.trim() || 'Character',
          role: role.trim() || undefined,
          description: description.trim() || undefined,
          color,
        },
      });
      setDefaultGifUrl(result.gifDataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate character GIF.');
    } finally {
      setIsGeneratingGif(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg('Character name is required.');
      return;
    }
    const cleanUrl = defaultGifUrl.trim();
    if (cleanUrl && !isSafeMediaUrl(cleanUrl)) {
      setErrorMsg('GIF URL must start with https://, http://, /, or image data URL.');
      return;
    }

    onSaveCharacter({
      id:
        editing?.id ||
        `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      role: role.trim() || undefined,
      description: description.trim() || undefined,
      color,
      voiceName,
      voiceStyle: voiceStyle.trim() || undefined,
      defaultGifUrl: cleanUrl || undefined,
    });
    setIsFormOpen(false);
    setEditing(null);
  };

  const content = (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UsersIcon className="w-4 h-4 text-sky-400" />
          <span className="text-xs font-semibold text-slate-200">
            Reference Characters ({characters.length})
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {!isFormOpen && (
            <button
              type="button"
              onClick={openNewForm}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <AddIcon /> Add Character
            </button>
          )}
          {variant === 'modal' && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close character library"
              className="p-1.5 text-slate-400 hover:text-white rounded-md"
            >
              <CloseIcon />
            </button>
          )}
        </div>
      </div>

      {isFormOpen ? (
        <form
          onSubmit={handleSubmit}
          className="space-y-3 p-3 bg-slate-950/75 border border-slate-800 rounded-lg"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-white">
              {editing ? `Edit ${editing.name}` : 'New Reference Character'}
            </h4>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Captain Veyra"
                className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Role / Title</label>
              <input
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Scout Commander"
                className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Lore, Personality &amp; Appearance (AI Reference)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Silver-cloaked ranger, speaks concisely, scarred left brow..."
              className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Voice Preset</label>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value as CharacterVoiceName)}
                className="w-full px-2 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {CHARACTER_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Accent Color</label>
              <div className="flex items-center gap-1.5 pt-1">
                {REGION_COLOR_PALETTE.slice(0, 6).map((sw) => (
                  <button
                    key={sw}
                    type="button"
                    onClick={() => setColor(sw)}
                    aria-label={`Color ${sw}`}
                    className={`w-5 h-5 rounded-full border ${
                      color.toLowerCase() === sw.toLowerCase()
                        ? 'border-white scale-110'
                        : 'border-slate-700'
                    }`}
                    style={{ backgroundColor: sw }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Voice Direction (Optional)
            </label>
            <input
              type="text"
              value={voiceStyle}
              onChange={(e) => setVoiceStyle(e.target.value)}
              placeholder="Calm, crisp tactical radio tone"
              className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          {/* Character GIF Portrait */}
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5">
                <FilmIcon className="w-3.5 h-3.5 text-sky-400" />
                Character GIF (Upload, URL, or AI)
              </span>
              {defaultGifUrl && (
                <button
                  type="button"
                  onClick={() => setDefaultGifUrl('')}
                  className="text-[11px] text-rose-400 hover:text-rose-300"
                >
                  Clear GIF
                </button>
              )}
            </div>

            {defaultGifUrl && isSafeMediaUrl(defaultGifUrl) && (
              <div className="flex items-center gap-3 p-2 bg-slate-900 border border-slate-800 rounded-md">
                <img
                  src={defaultGifUrl}
                  alt={name || 'Character GIF preview'}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-md object-cover bg-slate-950 border border-slate-800 shrink-0"
                />
                <p className="text-[11px] text-slate-400 break-all line-clamp-2">
                  {defaultGifUrl.startsWith('data:image/gif')
                    ? 'Animated GIF loaded in character profile'
                    : defaultGifUrl}
                </p>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={defaultGifUrl}
                onChange={(e) => setDefaultGifUrl(e.target.value)}
                placeholder="Paste GIF / image URL or upload file..."
                className="flex-grow px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <label className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0">
                <UploadIcon /> Upload
                <input
                  type="file"
                  accept="image/gif,image/webp,image/png,image/svg+xml"
                  onChange={handleGifFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={gifPrompt}
                onChange={(e) => setGifPrompt(e.target.value)}
                placeholder="AI GIF prompt (defaults to name & traits)..."
                className="flex-grow px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <button
                type="button"
                onClick={handleGenerateAiGif}
                disabled={isGeneratingGif}
                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-400 rounded-md transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <SparklesIcon /> {isGeneratingGif ? 'Generating...' : 'AI GIF'}
              </button>
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-800/60 px-2.5 py-1.5 rounded-md">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            className="w-full py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-md transition-colors flex items-center justify-center gap-1.5"
          >
            <SaveIcon /> Save Character
          </button>
        </form>
      ) : characters.length === 0 ? (
        <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-lg text-center space-y-2">
          <p className="text-xs text-slate-400">
            Create reference characters with GIF portraits and voice presets to cast them in map event dialogues.
          </p>
          <button
            type="button"
            onClick={openNewForm}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md transition-colors"
          >
            Create First Character
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {characters.map((ch) => (
            <div
              key={ch.id}
              className="flex items-center justify-between gap-2.5 p-2.5 bg-slate-950/75 border border-slate-800 rounded-lg"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {ch.defaultGifUrl && isSafeMediaUrl(ch.defaultGifUrl) ? (
                  <img
                    src={ch.defaultGifUrl}
                    alt={ch.name}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-md object-cover bg-slate-900 border border-slate-800 shrink-0"
                  />
                ) : (
                  <div
                    className="w-10 h-10 rounded-md flex items-center justify-center text-sm font-bold text-slate-950 shrink-0"
                    style={{ backgroundColor: ch.color || '#38bdf8' }}
                  >
                    {ch.name.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-100 truncate">{ch.name}</p>
                  <p className="text-[11px] text-slate-400 truncate">
                    {[ch.role || 'Character', ch.voiceName || 'Kore', ch.defaultGifUrl ? 'GIF' : 'No GIF'].join(' · ')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditForm(ch)}
                  aria-label={`Edit ${ch.name}`}
                  className="p-1.5 text-slate-400 hover:text-sky-400 rounded-md hover:bg-slate-800 transition-colors"
                >
                  <EditIcon />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteCharacter(ch.id)}
                  aria-label={`Delete ${ch.name}`}
                  className="p-1.5 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800 transition-colors"
                >
                  <DeleteIcon />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (variant === 'modal') {
    return (
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center z-50 p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget && onClose) onClose();
        }}
      >
        <div className="bg-slate-900 border border-slate-800 rounded-xl w-full max-w-xl max-h-[88vh] overflow-y-auto p-5 shadow-2xl">
          {content}
        </div>
      </div>
    );
  }

  return content;
};
