import { createRequire } from 'module';
import { GoogleGenAI, Type } from '@google/genai';
import { Resvg } from '@resvg/resvg-js';
import type * as GifencModule from 'gifenc';
import { CharacterVoiceName, DialogueLine, ReferenceCharacter } from '../types';

const require = createRequire(import.meta.url);
const { GIFEncoder, applyPalette, quantize } = require('gifenc') as typeof GifencModule;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'PLACEHOLDER_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your API key in Settings > Secrets to use AI features.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getTtsGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'PLACEHOLDER_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your API key in Settings > Secrets to use AI audio generation.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeSvgFrame(svg: string, width: number, height: number): string {
  const cleaned = svg
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href)\s*=\s*["']https?:\/\/[^"']*["']/gi, '');

  if (!cleaned.includes('viewBox')) {
    return cleaned.replace(
      /<svg\b/i,
      `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"`
    );
  }
  return cleaned;
}

export async function generateAiDialogueScript(params: {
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
}): Promise<{
  title: string;
  lines: DialogueLine[];
  fullScriptText: string;
}> {
  const ai = getGeminiClient();
  const lineCount = Math.min(12, Math.max(1, params.lineCount ?? 4));
  const charSummary =
    params.characters.length > 0
      ? params.characters
          .map(
            (c) =>
              `- id: "${c.id}", name: "${c.name}", role: "${c.role || 'Character'}", description: "${
                c.description || 'N/A'
              }", voiceStyle: "${c.voiceStyle || 'Natural'}"`
          )
          .join('\n')
      : '- No reference characters supplied; create fitting speaker names for the event.';

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Write an engaging, crisp tabletop/campaign scene dialogue for a hex map event.
Event Title: "${params.eventTitle}"
Hex Coordinate: (${params.hexId})
Regions: ${params.regionNames?.length ? params.regionNames.join(', ') : 'Unclaimed frontier'}
Event Category: ${params.eventCategory || 'Event'}
Event Notes: "${params.eventNotes || 'None'}"
Tone: ${params.tone || 'dramatic tactical adventure'}
Language: ${params.language || 'Match user prompt language or Spanish/English naturally'}
Additional Direction: "${params.prompt?.trim() || 'Follow the character personalities and event context.'}"
Target number of lines: ${lineCount}

Reference Characters Cast:
${charSummary}

Rules:
- Stay faithful to each character's role and personality description.
- Keep each line concise, vivid, and natural to read aloud (1-2 sentences per beat).
- Include characterId matching one of the reference character ids when a reference character speaks.
- Choose emotion from: neutral, urgent, whisper, determined, alarmed, triumphant, mysterious.`,
    config: {
      systemInstruction:
        'You are an expert narrative designer for interactive hex maps. Output structured dialogue JSON ready for live cutscene playback and voice synthesis.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          lines: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                characterId: { type: Type.STRING },
                speakerName: { type: Type.STRING },
                text: { type: Type.STRING },
                emotion: { type: Type.STRING },
                durationSec: { type: Type.NUMBER },
              },
              required: ['speakerName', 'text', 'emotion'],
            },
          },
        },
        required: ['title', 'lines'],
      },
    },
  });

  const raw = (response.text ?? '').trim();
  if (!raw) {
    throw new Error('Gemini returned an empty dialogue response.');
  }

  const parsed = JSON.parse(raw) as {
    title?: string;
    lines?: Array<{
      characterId?: string;
      speakerName?: string;
      text?: string;
      emotion?: string;
      durationSec?: number;
    }>;
  };

  const validCharMap = new Map(params.characters.map((c) => [c.id, c]));
  const charByName = new Map(
    params.characters.map((c) => [c.name.trim().toLowerCase(), c])
  );

  const lines: DialogueLine[] = (parsed.lines ?? [])
    .filter((item) => item.text && item.text.trim())
    .map((item, idx) => {
      const matchedChar =
        (item.characterId && validCharMap.get(item.characterId)) ||
        (item.speakerName && charByName.get(item.speakerName.trim().toLowerCase())) ||
        undefined;
      return {
        id: `dl-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        order: idx + 1,
        characterId: matchedChar?.id,
        speakerName: matchedChar?.name || item.speakerName?.trim() || 'Narrator',
        text: item.text!.trim(),
        emotion: item.emotion || 'neutral',
        durationSec:
          typeof item.durationSec === 'number' && item.durationSec > 0
            ? Math.min(20, Math.max(2, item.durationSec))
            : 4,
      };
    });

  if (lines.length === 0) {
    throw new Error('AI did not produce any dialogue lines.');
  }

  const fullScriptText = lines.map((l) => `${l.speakerName}: ${l.text}`).join('\n');

  return {
    title: parsed.title?.trim() || params.eventTitle || 'Event Dialogue',
    lines,
    fullScriptText,
  };
}

export async function generateAiAnimatedGif(params: {
  prompt: string;
  target?: 'character' | 'scene' | 'line';
  character?: ReferenceCharacter;
  frameCount?: number;
  frameDelayMs?: number;
}): Promise<{
  gifDataUrl: string;
  width: number;
  height: number;
  frameCount: number;
}> {
  const ai = getGeminiClient();
  const isScene = params.target === 'scene';
  const width = isScene ? 320 : 220;
  const height = isScene ? 200 : 220;
  const frameCount = Math.min(6, Math.max(3, params.frameCount ?? 5));
  const frameDelayMs = Math.min(800, Math.max(100, params.frameDelayMs ?? 240));

  const charContext = params.character
    ? `Reference Character: ${params.character.name} (${params.character.role || 'Character'}), accent color ${
        params.character.color
      }. Appearance/Traits: ${params.character.description || 'Expressive stylized portrait'}.`
    : '';

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Generate ${frameCount} sequential SVG animation frames that will be compiled directly into an animated looping GIF!
Subject Prompt: "${params.prompt.trim()}"
Target Type: ${params.target || 'character'}
${charContext}
Exact Frame Canvas: viewBox="0 0 ${width} ${height}" width="${width}" height="${height}".

CRITICAL SVG Frame Rules:
- Produce exactly ${frameCount} complete, self-contained <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">...</svg> strings.
- Do NOT rely on CSS @keyframes or SMIL <animate> (the server rasterizes each SVG frame independently into GIF pixels!). Instead, make visible frame-to-frame changes in coordinates, mouth shapes, blinking eyes, glowing runes/embers, drifting clouds, cape/hair wave, or camera motion across frames 1..${frameCount} so the loop animates smoothly!
- Use crisp shapes, gradients in <defs>, solid dark backdrop, high contrast silhouettes, and NO external URLs or scripts.`,
    config: {
      systemInstruction:
        'You are an expert 2D character sprite and cutscene GIF animator outputting clean multi-frame SVG sequences ready for pixel rasterization.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          frames: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: `Array of exactly ${frameCount} self-contained SVG frame strings.`,
          },
        },
        required: ['frames'],
      },
    },
  });

  const raw = (response.text ?? '').trim();
  if (!raw) {
    throw new Error('Gemini returned empty frames for GIF generation.');
  }

  const parsed = JSON.parse(raw) as { frames?: string[] };
  const validSvgs = (parsed.frames ?? []).filter(
    (f) => typeof f === 'string' && f.includes('<svg')
  );

  if (validSvgs.length === 0) {
    throw new Error('AI output did not contain valid SVG animation frames.');
  }

  const gif = GIFEncoder();
  let encodedWidth = width;
  let encodedHeight = height;

  for (let i = 0; i < validSvgs.length; i++) {
    const cleanSvg = sanitizeSvgFrame(validSvgs[i], width, height);
    const resvg = new Resvg(cleanSvg, {
      fitTo: { mode: 'width', value: width },
      font: { loadSystemFonts: false },
    });
    const rendered = resvg.render();
    if (i === 0) {
      encodedWidth = rendered.width;
      encodedHeight = rendered.height;
    }
    if (rendered.width !== encodedWidth || rendered.height !== encodedHeight) {
      // Normalize frame size safely if a frame deviated slightly
      continue;
    }
    const rgba = rendered.pixels;
    const palette = quantize(rgba, 128);
    const index = applyPalette(rgba, palette);
    gif.writeFrame(index, rendered.width, rendered.height, {
      palette,
      delay: frameDelayMs,
      repeat: 0,
    });
  }

  gif.finish();
  const base64Gif = Buffer.from(gif.bytes()).toString('base64');

  return {
    gifDataUrl: `data:image/gif;base64,${base64Gif}`,
    width: encodedWidth,
    height: encodedHeight,
    frameCount: validSvgs.length,
  };
}

export async function generateAiSpeechAudio(params: {
  text?: string;
  lines?: DialogueLine[];
  characters?: ReferenceCharacter[];
  voiceName?: CharacterVoiceName;
  style?: string;
}): Promise<{
  audioDataUrl: string;
  mimeType: string;
}> {
  const ttsAi = getTtsGeminiClient();
  const charMap = new Map((params.characters ?? []).map((c) => [c.id, c]));

  const hasMultiLines = params.lines && params.lines.length > 0;
  const distinctSpeakers = hasMultiLines
    ? Array.from(new Set(params.lines!.map((l) => l.speakerName.trim()).filter(Boolean)))
    : [];

  let base64Audio: string | undefined;

  if (hasMultiLines && distinctSpeakers.length === 2) {
    const [sp1, sp2] = distinctSpeakers;
    const findVoiceForSpeaker = (speakerName: string, fallback: CharacterVoiceName) => {
      const lineWithChar = params.lines!.find(
        (l) => l.speakerName.trim() === speakerName && l.characterId
      );
      const ch = lineWithChar?.characterId ? charMap.get(lineWithChar.characterId) : undefined;
      return ch?.voiceName || fallback;
    };

    const parts = params.lines!.map((line) => {
      const ch = line.characterId ? charMap.get(line.characterId) : undefined;
      const emotionStyle =
        [ch?.voiceStyle, line.emotion && line.emotion !== 'neutral' ? line.emotion : undefined, params.style]
          .filter(Boolean)
          .join(', ') || 'Expressive dramatic dialogue';
      return {
        text: `${line.speakerName}: ${line.text}`,
        speechMetadata: {
          speaker: line.speakerName.trim(),
          style: emotionStyle,
        },
      };
    });

    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-tts',
      contents: [{ role: 'user', parts }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              {
                speaker: sp1,
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: findVoiceForSpeaker(sp1, 'Puck') },
                },
              },
              {
                speaker: sp2,
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: findVoiceForSpeaker(sp2, 'Kore') },
                },
              },
            ],
          },
        },
      },
    });
    base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  } else {
    const scriptText =
      params.text?.trim() ||
      (params.lines ?? [])
        .map((l) => `${l.speakerName}: ${l.text}`)
        .join('\n')
        .trim();

    if (!scriptText) {
      throw new Error('Provide text or dialogue lines to synthesize audio.');
    }

    const firstChar =
      params.lines?.[0]?.characterId ? charMap.get(params.lines[0].characterId) : undefined;
    const chosenVoice = params.voiceName || firstChar?.voiceName || 'Kore';
    const chosenStyle =
      params.style?.trim() || firstChar?.voiceStyle || 'Clear dramatic tabletop storytelling voice';

    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: scriptText,
              speechMetadata: {
                style: chosenStyle,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: chosenVoice },
          },
        },
      },
    });
    base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  }

  if (!base64Audio) {
    throw new Error('Gemini TTS did not return audio bytes.');
  }

  return {
    audioDataUrl: `data:audio/wav;base64,${base64Audio}`,
    mimeType: 'audio/wav',
  };
}
