import React, { useState, useRef, useEffect, useMemo } from 'react';
import { generateMapWithAI } from '../services/geminiService';
import { generateProceduralMap } from '../services/proceduralMapService';
import {
  drawHexGridPreview,
  generateHexGrid,
  imageElementToDataUrl,
} from '../services/mapService';
import { HexOrientation, MapConfig, MapData, ProceduralTheme } from '../types';
import {
  UploadIcon,
  SparklesIcon,
  FileJsonIcon,
  DiceIcon,
  ResetIcon,
  MapPinIcon,
} from './icons';
import {
  DEFAULT_MAP_IMAGE_URL,
  DEFAULT_HEX_SIZE,
  DEFAULT_GRID_COLOR,
  DEFAULT_GRID_OPACITY,
  DEFAULT_HEX_ORIENTATION,
  PROCEDURAL_THEMES,
  MAP_ASPECT_OPTIONS,
} from '../constants';
import { t } from '../i18n';
import { TileBoardPreview, TileBoardSetup } from './board/TileBoardSetup';


export interface SetupConfigPayload {
  name: string;
  imageSrc: string;
  imageElement: HTMLImageElement;
  config: Omit<MapConfig, 'imageWidth' | 'imageHeight'>;
}

interface ImageSetupProps {
  onMapCreate: (payload: SetupConfigPayload) => void;
  onBoardCreate: (map: MapData) => void;
  onRehydrate: (data: MapData) => void;
  savedDraft: MapData | null;
  onDiscardDraft: () => void;
}

type SourceTab = 'tiles' | 'procedural' | 'ai' | 'files';

const AI_PROMPT_PRESETS = [
  {
    label: 'Fantasy Realm',
    style: 'fantasy',
    prompt:
      'A vibrant fantasy kingdom map with jagged mountain ranges, winding rivers, dense pine forests, and coastal islands.',
  },
  {
    label: 'Pirate Archipelago',
    style: 'nautical',
    prompt:
      'A sunlit tropical archipelago with volcanic islands, coral lagoons, sea trenches, and hidden coves.',
  },
  {
    label: 'Sci-Fi Sector',
    style: 'scifi',
    prompt:
      'A deep-space tactical sector chart with glowing nebulae, asteroid belts, orbital stations, and hyperspace lanes.',
  },
  {
    label: 'Desert Frontier',
    style: 'arid',
    prompt:
      'An ancient arid canyonlands map with sandstone plateaus, dry riverbeds, oasis basins, and dune seas.',
  },
];

const ASPECT_OPTIONS = MAP_ASPECT_OPTIONS;

const GRID_COLOR_SWATCHES = ['#ffffff', '#0f172a', '#38bdf8', '#f59e0b'];

const ImageSetup: React.FC<ImageSetupProps> = ({
  onMapCreate,
  onBoardCreate,
  onRehydrate,
  savedDraft,
  onDiscardDraft,
}) => {
  const [activeTab, setActiveTab] = useState<SourceTab>('tiles');
  const [boardMap, setBoardMap] = useState<MapData | null>(null);
  const [mapName, setMapName] = useState<string>('Untitled Realm');
  const [imageSrc, setImageSrc] = useState<string>(DEFAULT_MAP_IMAGE_URL);
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  // Procedural generator state
  const [theme, setTheme] = useState<ProceduralTheme>('realm');
  const [seed, setSeed] = useState<number>(() => Math.floor(Math.random() * 90000) + 10000);
  const [aspectRatio, setAspectRatio] = useState<string>('4:3');

  // AI generator state
  const [prompt, setPrompt] = useState<string>(AI_PROMPT_PRESETS[0].prompt);
  const [aiStyle, setAiStyle] = useState<string>('fantasy');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  // Grid config state
  const [hexSize, setHexSize] = useState<number>(DEFAULT_HEX_SIZE);
  const [orientation, setOrientation] = useState<HexOrientation>(DEFAULT_HEX_ORIENTATION);
  const [gridColor, setGridColor] = useState<string>(DEFAULT_GRID_COLOR);
  const [gridOpacity, setGridOpacity] = useState<number>(0.45);

  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLImageElement>(new Image());
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewWrapperRef = useRef<HTMLDivElement>(null);

  const estimatedHexCount = useMemo(() => {
    if (!imageDimensions.width || !imageDimensions.height) return 0;
    return generateHexGrid(imageDimensions.width, imageDimensions.height, hexSize, orientation).length;
  }, [imageDimensions, hexSize, orientation]);

  // Draw crisp HiDPI preview when image or grid settings change
  useEffect(() => {
    const image = imageRef.current;
    const canvas = previewCanvasRef.current;
    const wrapper = previewWrapperRef.current;
    if (!imageSrc || !canvas || !wrapper) return;

    const renderPreview = () => {
      if (!image.complete || image.naturalWidth === 0) return;
      setImageDimensions({ width: image.naturalWidth, height: image.naturalHeight });

      const dpr = window.devicePixelRatio || 1;
      const cssWidth = wrapper.clientWidth || 720;
      const cssHeight = Math.max(360, Math.min(540, Math.round(cssWidth * 0.68)));

      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawHexGridPreview(
        ctx,
        image,
        cssWidth,
        cssHeight,
        hexSize,
        orientation,
        gridColor,
        gridOpacity
      );
    };

    image.crossOrigin = 'anonymous';
    const handleLoad = () => renderPreview();
    image.addEventListener('load', handleLoad);

    if (image.src !== imageSrc) {
      image.src = imageSrc;
    } else if (image.complete) {
      renderPreview();
    }

    const observer = new ResizeObserver(() => renderPreview());
    observer.observe(wrapper);

    return () => {
      image.removeEventListener('load', handleLoad);
      observer.disconnect();
    };
  }, [imageSrc, hexSize, orientation, gridColor, gridOpacity]);

  const handleGenerateProcedural = (overrideTheme?: ProceduralTheme, overrideSeed?: number) => {
    setError(null);
    const activeTheme = overrideTheme ?? theme;
    const activeSeed = overrideSeed ?? seed;
    const aspect = ASPECT_OPTIONS.find((a) => a.id === aspectRatio) ?? ASPECT_OPTIONS[0];
    const dataUrl = generateProceduralMap(activeTheme, activeSeed, aspect.width, aspect.height);
    setImageSrc(dataUrl);
    const themeMeta = PROCEDURAL_THEMES.find((t) => t.id === activeTheme);
    if (themeMeta && mapName === 'Untitled Realm') {
      setMapName(`${t(themeMeta.label)} #${activeSeed % 1000}`);
    }
  };

  const handleGenerateAI = async () => {
    if (!prompt.trim()) {
      setError(t('Enter a description for the map you want to generate.'));
      return;
    }
    setIsGenerating(true);
    setError(null);
    try {
      const result = await generateMapWithAI(prompt, aspectRatio, aiStyle);
      setImageSrc(result.imageDataUrl);
      if (result.title) {
        setMapName(result.title);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t('Failed to generate AI map.');
      setError(message);
    } finally {
      setIsGenerating(false);
    }
  };

  const processFile = (file: File) => {
    setError(null);
    if (file.name.toLowerCase().endsWith('.json') || file.type === 'application/json') {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const content = e.target?.result as string;
          const data = JSON.parse(content);
          if (data.image && data.hexes && data.config) {
            onRehydrate(data as MapData);
          } else {
            throw new Error(t('This JSON file is missing required map fields (image, hexes, config).'));
          }
        } catch (err: unknown) {
          setError(err instanceof Error ? err.message : t('Failed to parse the JSON map file.'));
        }
      };
      reader.readAsText(file);
      return;
    }

    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const result = e.target?.result as string;
        setImageSrc(result);
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ');
        if (cleanName) setMapName(cleanName);
      };
      reader.readAsDataURL(file);
      return;
    }

    setError(t('Unsupported file type. Upload an image (.png, .jpg, .webp) or a saved .json project.'));
  };

  const handleImageUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) processFile(file);
    event.target.value = '';
  };

  const handleJsonUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) processFile(file);
    event.target.value = '';
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDraggingOver(false);
    const file = event.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const handleCreateMap = () => {
    if (activeTab === 'tiles') {
      const name = mapName.trim();
      if (boardMap) onBoardCreate({ ...boardMap, name: name && name !== 'Untitled Realm' ? name : t(boardMap.name ?? '') });
      return;
    }
    const image = imageRef.current;
    if (!imageSrc) return;

    const finalize = () => {
      // Embed relative paths (like /map.png) as data URLs so exported JSON is always portable
      const portableSrc = imageSrc.startsWith('data:')
        ? imageSrc
        : imageElementToDataUrl(image);

      onMapCreate({
        name: mapName.trim() || 'Untitled Realm',
        imageSrc: portableSrc,
        imageElement: image,
        config: {
          hexSize,
          orientation,
          gridColor,
          gridOpacity,
          showGrid: true,
          showCoordinates: false,
          showRegionFills: true,
        },
      });
    };

    if (image.complete && image.naturalWidth > 0) {
      finalize();
    } else {
      image.onload = finalize;
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-4 lg:p-5">
      {savedDraft && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4 px-6 py-4 paper sheet">
          <div className="flex items-center gap-3 min-w-0">
            <MapPinIcon className="w-5 h-5 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-100 truncate">
                {t('Resume your last map: {name}', { name: savedDraft.name || t('Untitled Realm') })}
              </p>
              <p className="text-xs text-slate-400 tabular-nums">
                {t('{hexes} hexes · {events} events · {regions} regions', {
                  hexes: savedDraft.hexes.length,
                  events: savedDraft.annotations.length,
                  regions: savedDraft.regions.length,
                })}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onDiscardDraft}
              className="px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap"
            >
              {t('Discard')}</button>
            <button
              type="button"
              onClick={() => onRehydrate(savedDraft)}
              className="px-4 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap"
            >
              {t('Resume map')}</button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Column: Map Source & Grid Configuration */}
        <section className="lg:col-span-5 panel p-7 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div>
              <h2 className="text-2xl font-bold text-white tracking-tight text-balance">
                {t('Create a hex map')}</h2>
              <p className="text-sm text-slate-400 mt-1">
                {activeTab === 'tiles'
                  ? t('Pick a theme for a board made of tiles, or use an image (generated, AI or your own) in the other tabs.')
                  : t('1. Pick a map image (generate, AI or upload) · 2. Adjust the hex grid · 3. Build the map.')}</p>
            </div>

            <div>
              <label htmlFor="map-name-input" className="block text-xs font-medium text-slate-400 mb-1.5">
                {t('Map Name')}</label>
              <input
                id="map-name-input"
                type="text"
                value={mapName}
                onChange={(e) => setMapName(e.target.value)}
                placeholder={t('e.g., Northern Reach')}
                className="w-full px-3.5 py-2 text-sm bg-slate-950/70 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/60 focus:border-sky-500"
              />
            </div>

            {/* Source Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-slate-950/80 border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveTab('tiles')}
                className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  activeTab === 'tiles'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('Tiles')}</button>
              <button
                type="button"
                onClick={() => setActiveTab('procedural')}
                className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  activeTab === 'procedural'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('Procedural')}</button>
              <button
                type="button"
                onClick={() => setActiveTab('ai')}
                className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  activeTab === 'ai'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('AI Cartography')}</button>
              <button
                type="button"
                onClick={() => setActiveTab('files')}
                className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  activeTab === 'files'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('Upload / Load')}</button>
            </div>

            {activeTab === 'tiles' && <TileBoardSetup onChange={setBoardMap} />}

            {activeTab === 'procedural' && (
              <div className="space-y-4">
                <div>
                  <span className="block text-xs font-medium text-slate-400 mb-2">
                    {t('Biome & Terrain Style')}</span>
                  <div className="grid grid-cols-2 gap-2">
                    {PROCEDURAL_THEMES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setTheme(item.id);
                          handleGenerateProcedural(item.id, seed);
                        }}
                        className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-left transition-colors ${
                          theme === item.id
                            ? 'bg-slate-800/90 border-sky-500/70 text-white'
                            : 'bg-slate-950/50 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-sm shrink-0 border border-white/20"
                          style={{ backgroundColor: item.swatch }}
                        />
                        <span className="text-xs font-medium truncate">{t(item.label)}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="seed-input" className="block text-xs font-medium text-slate-400 mb-1.5">
                      {t('World Seed')}</label>
                    <div className="flex gap-1.5">
                      <input
                        id="seed-input"
                        type="number"
                        value={seed}
                        onChange={(e) => setSeed(Number(e.target.value) || 1)}
                        className="w-full px-3 py-1.5 text-xs font-mono bg-slate-950/70 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/60"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const nextSeed = Math.floor(Math.random() * 90000) + 10000;
                          setSeed(nextSeed);
                          handleGenerateProcedural(theme, nextSeed);
                        }}
                        title={t('Randomize seed')}
                        className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 transition-colors"
                      >
                        <DiceIcon />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="aspect-select" className="block text-xs font-medium text-slate-400 mb-1.5">
                      {t('Aspect Ratio')}</label>
                    <select
                      id="aspect-select"
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-slate-950/70 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/60"
                    >
                      {ASPECT_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {t(opt.label)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleGenerateProcedural()}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-sky-300 bg-sky-950/60 hover:bg-sky-900/60 border border-sky-800/80 rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                  <DiceIcon /> {t('Render Procedural Terrain')}</button>
              </div>
            )}

            {activeTab === 'ai' && (
              <div className="space-y-3.5">
                <div>
                  <span className="block text-xs font-medium text-slate-400 mb-1.5">
                    {t('Quick Prompts')}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {AI_PROMPT_PRESETS.map((preset) => (
                      <button
                        key={t(preset.label)}
                        type="button"
                        onClick={() => {
                          setPrompt(preset.prompt);
                          setAiStyle(preset.style);
                        }}
                        className="px-2.5 py-1 text-xs font-medium text-slate-300 bg-slate-950/70 hover:bg-slate-800 border border-slate-800 rounded-md transition-colors whitespace-nowrap"
                      >
                        {t(preset.label)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor="ai-prompt" className="block text-xs font-medium text-slate-400 mb-1.5">
                    {t('Map Description')}</label>
                  <textarea
                    id="ai-prompt"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    rows={3}
                    placeholder={t('Describe coastlines, mountains, biomes, or starlanes...')}
                    className="w-full p-3 text-sm bg-slate-950/70 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/60"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ai-aspect" className="block text-xs font-medium text-slate-400 mb-1.5">
                      {t('Aspect Ratio')}</label>
                    <select
                      id="ai-aspect"
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-slate-950/70 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/60"
                    >
                      {ASPECT_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {t(opt.label)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={handleGenerateAI}
                      disabled={isGenerating}
                      className="w-full py-2 px-4 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      {isGenerating ? t('Generating...') : (
                        <>
                          <SparklesIcon /> {t('Generate SVG Map')}</>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'files' && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(true);
                }}
                onDragLeave={() => setIsDraggingOver(false)}
                onDrop={handleDrop}
                className={`p-5 rounded-xl border-2 border-dashed transition-colors text-center space-y-4 ${
                  isDraggingOver
                    ? 'border-sky-400 bg-sky-950/30'
                    : 'border-slate-700 bg-slate-950/40'
                }`}
              >
                <p className="text-sm text-slate-300">
                  {t('Drag & drop an image or saved')}{' '}<span className="font-mono text-sky-400">.json</span> {t('map here')}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                    ref={fileInputRef}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-sky-300 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <UploadIcon /> {t('Upload Image')}</button>

                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleJsonUpload}
                    className="hidden"
                    ref={jsonInputRef}
                  />
                  <button
                    type="button"
                    onClick={() => jsonInputRef.current?.click()}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-emerald-300 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <FileJsonIcon /> {t('Load .json Map')}</button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setImageSrc(DEFAULT_MAP_IMAGE_URL);
                    setMapName('Default Realm');
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors"
                >
                  <ResetIcon className="w-3.5 h-3.5" /> {t('Reset to default fantasy map')}</button>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="px-3.5 py-2.5 text-xs text-rose-200 bg-rose-950/60 border border-rose-800/70 rounded-lg"
              >
                {error}
              </div>
            )}

            {/* Grid Settings (a tile board brings its own grid) */}
            {activeTab !== 'tiles' && <div className="pt-4 border-t border-slate-800 space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-medium">
                  <label htmlFor="hex-size-slider" className="text-slate-300">
                    {t('Hexagon Radius')}</label>
                  <span className="font-mono text-sky-400 tabular-nums">
                    {t('{size}px · {count} tiles', { size: hexSize, count: estimatedHexCount })}</span>
                </div>
                <input
                  id="hex-size-slider"
                  type="range"
                  min="14"
                  max="140"
                  step="1"
                  value={hexSize}
                  onChange={(e) => setHexSize(parseInt(e.target.value, 10))}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="block text-xs font-medium text-slate-400 mb-1.5">
                    {t('Orientation')}</span>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-950/80 border border-slate-800 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setOrientation('pointy')}
                      className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                        orientation === 'pointy'
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {t('Pointy')}</button>
                    <button
                      type="button"
                      onClick={() => setOrientation('flat')}
                      className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                        orientation === 'flat'
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {t('Flat')}</button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-medium text-slate-400 mb-1.5">
                    <span>{t('Grid Style')}</span>
                    <span className="font-mono tabular-nums">{Math.round(gridOpacity * 100)}%</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1">
                      {GRID_COLOR_SWATCHES.map((swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          onClick={() => setGridColor(swatch)}
                          aria-label={t('Set grid color {color}', { color: swatch })}
                          className={`w-5 h-5 rounded-full border transition-transform ${
                            gridColor === swatch
                              ? 'border-sky-400 scale-110'
                              : 'border-slate-600'
                          }`}
                          style={{ backgroundColor: swatch }}
                        />
                      ))}
                    </div>
                    <input
                      type="range"
                      min="0.1"
                      max="0.9"
                      step="0.05"
                      value={gridOpacity}
                      onChange={(e) => setGridOpacity(parseFloat(e.target.value))}
                      aria-label={t('Grid opacity')}
                      className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            </div>}
          </div>

          <button
            type="button"
            disabled={activeTab === 'tiles' && !boardMap}
            onClick={handleCreateMap}
            className="w-full py-3.5 px-6 text-base font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {t('Build Hex Map')}</button>
        </section>

        {/* Right Column: Live Hex Grid Preview */}
        <section className="lg:col-span-7 panel p-7 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-base font-semibold text-white">{t('Live Grid Preview')}</h3>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {activeTab === 'tiles'
                ? boardMap && t('{count} tiles', { count: boardMap.hexes.length })
                : imageDimensions.width > 0
                ? `${imageDimensions.width} × ${imageDimensions.height} px · ${estimatedHexCount} hexes`
                : t('Loading artwork...')}
            </span>
          </div>

          {activeTab === 'tiles' && boardMap && <div className="flex-grow overflow-hidden rounded-lg"><TileBoardPreview map={boardMap} /></div>}
          <div
            ref={previewWrapperRef}
            hidden={activeTab === 'tiles'}
            className="flex-grow [&:not([hidden])]:flex items-center justify-center bg-slate-950/70 border border-slate-800/80 rounded-lg p-3 overflow-hidden min-h-[360px]"
          >
            <canvas ref={previewCanvasRef} className="rounded-md max-w-full" />
          </div>

          <p className="text-xs text-slate-400">
            {activeTab === 'tiles' ? t('Light, weather, effects, objects and overlays are in the Board tab once the board is built.') : t('Adjust the hexagon radius and orientation on the left to match the scale of your world before entering the editor.')}</p>
        </section>
      </div>
    </div>
  );
};

export default ImageSetup;
