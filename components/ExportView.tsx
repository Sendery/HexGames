import React, { useRef, useEffect, useState } from 'react';
import AdventureQr from './AdventureQr';
import ProjectionControl from './ProjectionControl';
import PlayPair from './PlayPair';
import { AnnotationCategory, MapData } from '../types';
import {
  downloadCsvSchedule,
  downloadDialoguesMarkdown,
  downloadJson,
  downloadMarkdownLegend,
  downloadPng,
  getLinearDialogueEvents,
  renderMapToCanvas,
  sanitizeFilename,
} from '../services/mapService';
import { DEFAULT_GRID_COLOR, DEFAULT_GRID_OPACITY } from '../constants';
import {
  BackIcon,
  FileJsonIcon,
  FileImageIcon,
  FileTextIcon,
  MessageSquareIcon,
  TableIcon,
} from './icons';
import { t } from '../i18n';
import { generateStoryMarkdown } from '../services/storyChapters';
import { generateCompendiumMarkdown } from '../services/compendium';
import { BookMarkedIcon, PackageIcon } from './icons';

const downloadMarkdown = (markdown: string, filename: string) => {
  const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};


interface ExportViewProps {
  mapData: MapData;
  gmKey: string | null;
  onBackToEditor: () => void;
}

const ExportView: React.FC<ExportViewProps> = ({ mapData, gmKey, onBackToEditor }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [filename, setFilename] = useState<string>(() =>
    sanitizeFilename(mapData.name || 'hex-map')
  );

  const [includeGrid, setIncludeGrid] = useState<boolean>(mapData.config.showGrid ?? true);
  const [includeCoordinates, setIncludeCoordinates] = useState<boolean>(
    mapData.config.showCoordinates ?? false
  );
  const [includeRegions, setIncludeRegions] = useState<boolean>(true);
  const [includeRegionFills, setIncludeRegionFills] = useState<boolean>(
    mapData.config.showRegionFills ?? true
  );
  const [includeAnnotations, setIncludeAnnotations] = useState<boolean>(true);
  const [includeEventLinks, setIncludeEventLinks] = useState<boolean>(true);
  const [includeDialoguePaths, setIncludeDialoguePaths] = useState<boolean>(true);
  const [useTurnFilter, setUseTurnFilter] = useState<boolean>(false);
  const [exportTurn, setExportTurn] = useState<number>(1);
  const dialogueCount = getLinearDialogueEvents(mapData).length;
  const characterCount = mapData.characters?.length ?? 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      const { imageWidth, imageHeight } = mapData.config;
      const maxPreviewW = 640;
      const maxPreviewH = 440;
      const scale = Math.min(maxPreviewW / imageWidth, maxPreviewH / imageHeight);
      const previewW = Math.max(120, Math.round(imageWidth * scale));
      const previewH = Math.max(120, Math.round(imageHeight * scale));

      const dpr = window.devicePixelRatio || 1;
      canvas.style.width = `${previewW}px`;
      canvas.style.height = `${previewH}px`;
      canvas.width = Math.round(previewW * dpr);
      canvas.height = Math.round(previewH * dpr);

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);

      const categories = Object.fromEntries(
        Object.values(AnnotationCategory).map((cat) => [cat, includeAnnotations])
      ) as Record<AnnotationCategory, boolean>;

      renderMapToCanvas(canvas, mapData, image, {
        visibleCategories: categories,
        currentTurn: useTurnFilter ? exportTurn : null,
        showGrid: includeGrid,
        showCoordinates: includeCoordinates,
        showRegions: includeRegions,
        showRegionFills: includeRegionFills,
        showEventLinks: includeEventLinks,
        showDialoguePaths: includeDialoguePaths,
        gridColor: mapData.config.gridColor ?? DEFAULT_GRID_COLOR,
        gridOpacity: mapData.config.gridOpacity ?? DEFAULT_GRID_OPACITY,
      });
    };
    image.src = mapData.image;
  }, [
    mapData,
    includeGrid,
    includeCoordinates,
    includeRegions,
    includeRegionFills,
    includeAnnotations,
    includeEventLinks,
    includeDialoguePaths,
    useTurnFilter,
    exportTurn,
  ]);

  const baseName = sanitizeFilename(filename, 'hex-map');

  const handleDownloadJson = () => {
    downloadJson(mapData, `${baseName}.json`);
  };

  const handleDownloadPng = () => {
    const categories = Object.fromEntries(
      Object.values(AnnotationCategory).map((cat) => [cat, includeAnnotations])
    ) as Record<AnnotationCategory, boolean>;

    downloadPng(mapData, `${baseName}.png`, {
      visibleCategories: categories,
      currentTurn: useTurnFilter ? exportTurn : null,
      showGrid: includeGrid,
      showCoordinates: includeCoordinates,
      showRegions: includeRegions,
      showRegionFills: includeRegionFills,
      showEventLinks: includeEventLinks,
      showDialoguePaths: includeDialoguePaths,
      gridColor: mapData.config.gridColor ?? DEFAULT_GRID_COLOR,
      gridOpacity: mapData.config.gridOpacity ?? DEFAULT_GRID_OPACITY,
    });
  };

  const handleDownloadLegend = () => {
    downloadMarkdownLegend(mapData, `${baseName}-legend.md`);
  };

  const handleDownloadCsv = () => {
    downloadCsvSchedule(mapData, `${baseName}-schedule.csv`);
  };

  const handleDownloadDialogues = () => {
    downloadDialoguesMarkdown(mapData, `${baseName}-dialogues.md`);
  };

  return (
    <div className="w-full max-w-6xl mx-auto px-4 pb-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 bg-slate-900/80 border border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-white">{t('Export preview')}</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('Live preview reflects your exact PNG layer and timeline settings.')}</p>
            </div>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {mapData.config.imageWidth} × {mapData.config.imageHeight} px</span>
          </div>

          <div className="flex-grow flex items-center justify-center bg-slate-950/70 border border-slate-800 rounded-lg p-4 min-h-[320px]">
            <canvas ref={canvasRef} className="rounded-md max-w-full shadow-lg" />
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
            <span>
              {t('{hexes} hexes · {regions} regions · {events} events · {characters} characters · {dialogues} dialogues', {
                hexes: mapData.hexes.length,
                regions: mapData.regions.length,
                events: mapData.annotations.length,
                characters: characterCount,
                dialogues: dialogueCount,
              })}</span>
            <button
              type="button"
              onClick={onBackToEditor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 font-sans font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors"
            >
              <BackIcon /> {t('Back to map')}</button>
          </div>
        </section>

        <section className="lg:col-span-5 bg-slate-900/80 border border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div>
              <label htmlFor="export-filename" className="block text-xs font-medium text-slate-400 mb-1.5">
                {t('File Name')}</label>
              <input
                id="export-filename"
                type="text"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                placeholder="hex-map"
                className="w-full px-3.5 py-2 text-sm font-mono bg-slate-950/70 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div className="pt-4 border-t border-slate-800 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-400">{t('PNG Render Layers')}</h3>
              <label className="flex items-center justify-between py-1 text-sm text-slate-200 cursor-pointer">
                <span>{t('Hex Grid Overlay')}</span>
                <input
                  type="checkbox"
                  checked={includeGrid}
                  onChange={(e) => setIncludeGrid(e.target.checked)}
                  className="accent-sky-500 w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between py-1 text-sm text-slate-200 cursor-pointer">
                <span>{t('Coordinate Labels (q, r)')}</span>
                <input
                  type="checkbox"
                  checked={includeCoordinates}
                  onChange={(e) => setIncludeCoordinates(e.target.checked)}
                  className="accent-sky-500 w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between py-1 text-sm text-slate-200 cursor-pointer">
                <span>{t('Region Outlines & Labels')}</span>
                <input
                  type="checkbox"
                  checked={includeRegions}
                  onChange={(e) => setIncludeRegions(e.target.checked)}
                  className="accent-sky-500 w-4 h-4"
                />
              </label>
              {includeRegions && (
                <label className="flex items-center justify-between py-1 pl-4 text-xs text-slate-300 cursor-pointer">
                  <span>{t('Region Interior Tint')}</span>
                  <input
                    type="checkbox"
                    checked={includeRegionFills}
                    onChange={(e) => setIncludeRegionFills(e.target.checked)}
                    className="accent-sky-500 w-3.5 h-3.5"
                  />
                </label>
              )}
              <label className="flex items-center justify-between py-1 text-sm text-slate-200 cursor-pointer">
                <span>{t('Event Markers')}</span>
                <input
                  type="checkbox"
                  checked={includeAnnotations}
                  onChange={(e) => setIncludeAnnotations(e.target.checked)}
                  className="accent-sky-500 w-4 h-4"
                />
              </label>
              {includeAnnotations && (
                <>
                  <label className="flex items-center justify-between py-1 pl-4 text-xs text-slate-300 cursor-pointer">
                    <span>{t('Event Dependency Links')}</span>
                    <input
                      type="checkbox"
                      checked={includeEventLinks}
                      onChange={(e) => setIncludeEventLinks(e.target.checked)}
                      className="accent-sky-500 w-3.5 h-3.5"
                    />
                  </label>
                  <label className="flex items-center justify-between py-1 pl-4 text-xs text-slate-300 cursor-pointer">
                    <span>{t('Linear Story Path')}</span>
                    <input
                      type="checkbox"
                      checked={includeDialoguePaths}
                      onChange={(e) => setIncludeDialoguePaths(e.target.checked)}
                      className="accent-sky-500 w-3.5 h-3.5"
                    />
                  </label>
                  <div className="pt-1 pl-4 flex items-center justify-between gap-2 text-xs text-slate-300">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useTurnFilter}
                        onChange={(e) => setUseTurnFilter(e.target.checked)}
                        className="accent-sky-500 w-3.5 h-3.5"
                      />
                      <span>{t('Filter by {label}', { label: t(mapData.timeline?.turnLabel || 'Turn') })}</span>
                    </label>
                    {useTurnFilter && (
                      <input
                        type="number"
                        min={1}
                        value={exportTurn}
                        onChange={(e) =>
                          setExportTurn(Math.max(1, parseInt(e.target.value, 10) || 1))
                        }
                        className="w-16 px-2 py-1 font-mono bg-slate-950 border border-slate-800 rounded text-slate-100 text-center"
                      />
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          <AdventureQr mapData={mapData} gmKey={gmKey} />
          <ProjectionControl mapData={mapData} gmKey={gmKey} />
          <PlayPair gmKey={gmKey} />
          <div className="space-y-2.5 pt-4 border-t border-slate-800">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="w-full py-2.5 px-4 bg-sky-600 hover:bg-sky-500 text-white rounded-xl transition-colors flex items-center justify-between gap-3"
            >
              <span className="flex items-center gap-2.5 font-semibold text-sm">
                <FileImageIcon className="w-4 h-4" /> {t('Download High-Res .png')}</span>
              <span className="text-xs font-mono text-sky-100">{baseName}.png</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadJson}
              className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl transition-colors flex items-center justify-between gap-3"
            >
              <span className="flex items-center gap-2.5 font-semibold text-sm">
                <FileJsonIcon className="w-4 h-4" /> {t('Save Project .json')}</span>
              <span className="text-xs font-mono text-emerald-100">{baseName}.json</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadLegend}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-xl transition-colors flex items-center justify-between gap-3"
            >
              <span className="flex items-center gap-2.5 font-semibold text-sm">
                <FileTextIcon className="w-4 h-4 text-slate-300" /> {t('Export Campaign Legend .md')}</span>
              <span className="text-xs font-mono text-slate-400">{baseName}-legend.md</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadCsv}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-xl transition-colors flex items-center justify-between gap-3"
            >
              <span className="flex items-center gap-2.5 font-semibold text-sm">
                <TableIcon className="w-4 h-4 text-slate-300" /> {t('Export Event Schedule .csv')}</span>
              <span className="text-xs font-mono text-slate-400">{baseName}-schedule.csv</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadDialogues}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-xl transition-colors flex items-center justify-between gap-3"
            >
              <span className="flex items-center gap-2.5 font-semibold text-sm">
                <MessageSquareIcon className="w-4 h-4 text-violet-400" /> {t('Export Cast & Dialogues .md')}</span>
              <span className="text-xs font-mono text-slate-400">{baseName}-dialogues.md</span>
            </button>

            <button
              type="button"
              onClick={() => downloadMarkdown(generateStoryMarkdown(mapData), `${baseName}-story.md`)}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-xl transition-colors flex items-center justify-between gap-3"
            >
              <span className="flex items-center gap-2.5 font-semibold text-sm">
                <BookMarkedIcon className="w-4 h-4 text-sky-300" /> {t('Export Story chapters .md')}
              </span>
              <span className="text-xs font-mono text-slate-400">{baseName}-story.md</span>
            </button>

            <button
              type="button"
              onClick={() => downloadMarkdown(generateCompendiumMarkdown(mapData), `${baseName}-compendium.md`)}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-xl transition-colors flex items-center justify-between gap-3"
            >
              <span className="flex items-center gap-2.5 font-semibold text-sm">
                <PackageIcon className="w-4 h-4 text-amber-300" /> {t('Export Compendium .md')}
              </span>
              <span className="text-xs font-mono text-slate-400">{baseName}-compendium.md</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};

export default ExportView;
