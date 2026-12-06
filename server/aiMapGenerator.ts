import { GoogleGenAI, Type } from '@google/genai';

export const ASPECT_DIMENSIONS: Record<string, { width: number; height: number }> = {
  '4:3': { width: 1200, height: 900 },
  '16:9': { width: 1280, height: 720 },
  '1:1': { width: 1024, height: 1024 },
  '3:4': { width: 900, height: 1200 },
};

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'PLACEHOLDER_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your API key in Settings > Secrets to use AI map generation.'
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

function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

export async function generateAiCartographicMap(params: {
  prompt: string;
  aspectRatio?: string;
  style?: string;
}): Promise<{
  svg: string;
  imageDataUrl: string;
  title: string;
  width: number;
  height: number;
}> {
  const prompt = params.prompt.trim();
  if (!prompt) {
    throw new Error('Please provide a map description prompt.');
  }

  const aspectRatio = params.aspectRatio && ASPECT_DIMENSIONS[params.aspectRatio]
    ? params.aspectRatio
    : '4:3';
  const style = (params.style || 'fantasy').trim();
  const dims = ASPECT_DIMENSIONS[aspectRatio];
  const ai = getGeminiClient();

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Create a richly detailed top-down cartographic SVG map illustration for a tabletop hex map.
User prompt: "${prompt}"
Visual style: ${style}
Canvas dimensions: viewBox="0 0 ${dims.width} ${dims.height}" width="${dims.width}" height="${dims.height}".

Requirements for the SVG:
- Output valid, self-contained SVG markup starting with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dims.width} ${dims.height}" width="${dims.width}" height="${dims.height}">.
- Include <defs> with subtle linear/radial gradients and organic filters/patterns for rich water, terrain elevation, deserts, forests, or sci-fi grids depending on the prompt.
- Layer geometry cleanly from back to front: background ocean/void/terrain base, bathymetry/contour rings, large organic landmasses or structures (using smooth cubic Bezier curves), rivers/roads, mountain ridges/craters, tree clusters/landmarks, and a subtle compass rose in one corner.
- Do NOT draw a hex grid on top (the app overlays its own interactive hex grid).
- Do NOT include large text titles across the middle of the map.
- Use rich, cohesive cartographic colors with high visual contrast and organic detail.`,
    config: {
      systemInstruction:
        'You are an expert cartographer and SVG illustrator. Produce clean, valid, richly layered top-down SVG map artwork without external image links or scripts.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          svg: {
            type: Type.STRING,
            description: 'Complete self-contained <svg>...</svg> markup.',
          },
          title: {
            type: Type.STRING,
            description: 'Short evocative title for the generated map.',
          },
        },
        required: ['svg', 'title'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response.');
  }

  const parsed = JSON.parse(rawText) as { svg?: string; title?: string };
  if (!parsed.svg || !parsed.svg.includes('<svg')) {
    throw new Error('Generated output did not contain valid SVG map artwork.');
  }

  const cleanSvg = sanitizeSvg(parsed.svg);
  const imageDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(cleanSvg)}`;

  return {
    svg: cleanSvg,
    imageDataUrl,
    title: parsed.title?.trim() || 'Generated Map',
    width: dims.width,
    height: dims.height,
  };
}
