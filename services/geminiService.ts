import { gmFetch } from './sessionClient';
import { CharacterVoiceName, DialogueLine, ReferenceCharacter } from '../types';

export interface GeneratedMapResult {
  imageDataUrl: string;
  title: string;
}

const svgToPngDataUrl = (svgMarkup: string, width: number, height: number): Promise<string> => {
  return new Promise((resolve, reject) => {
    const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Could not initialize canvas context for map rendering.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const pngDataUrl = canvas.toDataURL('image/png');
        URL.revokeObjectURL(url);
        resolve(pngDataUrl);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Generated SVG map could not be rasterized into an image.'));
    };

    img.src = url;
  });
};

export async function generateMapWithAI(
  prompt: string,
  aspectRatio: string = '4:3',
  style: string = 'fantasy'
): Promise<GeneratedMapResult> {
  const response = await gmFetch('/api/gemini/generate-map', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, aspectRatio, style }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Map generation failed (${response.status}).`);
  }

  const imageDataUrl = await svgToPngDataUrl(
    payload.svg,
    payload.width || 1200,
    payload.height || 900
  );

  return {
    imageDataUrl,
    title: payload.title || 'Generated Map',
  };
}

export async function generateDialogueWithAI(params: {
  eventTitle: string;
  eventNotes?: string;
  eventCategory?: string;
  hexId: string;
  regionNames?: string[];
  characters: ReferenceCharacter[];
  prompt?: string;
  lineCount?: number;
  tone?: string;
  language?: string;
}): Promise<{ title: string; lines: DialogueLine[]; fullScriptText: string }> {
  const response = await gmFetch('/api/gemini/generate-dialogue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Dialogue generation failed (${response.status}).`);
  }
  return payload;
}

export async function generateAnimatedGifWithAI(params: {
  prompt: string;
  target?: 'character' | 'scene' | 'line';
  character?: ReferenceCharacter;
  frameCount?: number;
  frameDelayMs?: number;
}): Promise<{ gifDataUrl: string; width: number; height: number; frameCount: number }> {
  const response = await gmFetch('/api/gemini/generate-gif', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Animated GIF generation failed (${response.status}).`);
  }
  return payload;
}

export async function generateDialogueAudioWithAI(params: {
  text?: string;
  lines?: DialogueLine[];
  characters?: ReferenceCharacter[];
  voiceName?: CharacterVoiceName;
  style?: string;
}): Promise<{ audioDataUrl: string; mimeType: string }> {
  const response = await gmFetch('/api/gemini/generate-audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Audio generation failed (${response.status}).`);
  }
  return payload;
}
