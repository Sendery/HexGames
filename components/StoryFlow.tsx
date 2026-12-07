import React, { useMemo, useState } from 'react';
import { MapData, StoryFlowNode } from '../types';
import { ANNOTATION_CATEGORY_STYLES, EVENT_STATUS_META } from '../constants';
import { buildStoryFlow, storyFlowToMermaid } from '../services/storyFlow';
import { t } from '../i18n';
import { CopyIcon, EyeOffIcon, GitBranchIcon } from './icons';

/**
 * Timeline › Story flow: a swimlane diagram. Each lane is a story thread, columns are turns,
 * arrows are follow-up links. Threads merge where several arrows enter one event and diverge
 * at decision points (several arrows leaving one event, each labelled with the choice).
 */

const LANE_HEADER_W = 168;
const COL_W = 176;
const NODE_W = 150;
const NODE_H = 54;
const ROW_GAP = 14;
const LANE_PAD = 18;
const HEADER_H = 34;

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

interface Props {
  mapData: MapData;
  currentTurn: number;
  turnLabel: string;
  onOpenEvent: (eventId: string) => void;
}

export const StoryFlow: React.FC<Props> = ({ mapData, currentTurn, turnLabel, onOpenEvent }) => {
  const [hovered, setHovered] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const flow = useMemo(() => buildStoryFlow(mapData), [mapData]);

  const layout = useMemo(() => {
    const turns = new Set<number>();
    const hasAlways = flow.nodes.some((n) => n.turn === 0);
    const lastTurn = Math.max(1, ...flow.nodes.map((n) => n.turn));
    if (hasAlways) turns.add(0);
    for (let tt = 1; tt <= lastTurn; tt++) turns.add(tt);
    const columns = [...turns].sort((a, b) => a - b);
    const colIndex = new Map(columns.map((c, i) => [c, i]));

    const pos = new Map<string, { x: number; y: number; node: StoryFlowNode }>();
    const lanes: { id: string; name: string; color: string; y: number; h: number }[] = [];
    let y = HEADER_H;
    for (const lane of flow.lanes) {
      const laneNodes = flow.nodes.filter((n) => n.laneId === lane.id);
      const stackByCol = new Map<number, number>();
      let maxStack = 1;
      for (const node of laneNodes) {
        const col = colIndex.get(node.turn) ?? 0;
        const row = stackByCol.get(col) ?? 0;
        stackByCol.set(col, row + 1);
        maxStack = Math.max(maxStack, row + 1);
        pos.set(node.eventId, {
          x: LANE_HEADER_W + col * COL_W + (COL_W - NODE_W) / 2,
          y: y + LANE_PAD + row * (NODE_H + ROW_GAP),
          node,
        });
      }
      const h = LANE_PAD * 2 + maxStack * NODE_H + (maxStack - 1) * ROW_GAP;
      lanes.push({ ...lane, y, h });
      y += h;
    }
    return { columns, pos, lanes, width: LANE_HEADER_W + columns.length * COL_W + 16, height: y + 8 };
  }, [flow]);

  /**
   * Where each decision label goes: on its link, at the first point along the curve that covers
   * neither an event nor another label (above the link when the two events are side by side).
   */
  const edgeLabels = useMemo(() => {
    type Box = { x: number; y: number; w: number; h: number };
    const overlaps = (p: Box, q: Box) =>
      p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
    const nodeBoxes: Box[] = [...layout.pos.values()].map(({ x, y }) => ({ x, y, w: NODE_W, h: NODE_H }));
    const placed: Box[] = [];
    return flow.edges.flatMap((edge) => {
      const a = layout.pos.get(edge.from);
      const b = layout.pos.get(edge.to);
      if (!a || !b || !edge.label) return [];
      const width = Math.min(150, edge.label.length * 6.2 + 14);
      const x1 = a.x + NODE_W;
      const y1 = a.y + NODE_H / 2;
      const x2 = b.x;
      const y2 = b.y + NODE_H / 2;
      const dx = Math.max(48, Math.abs(x2 - x1) / 2);
      // Same cubic Bézier as the link path.
      const at = (k: number) => {
        const u = 1 - k;
        return {
          x: u * u * u * x1 + 3 * u * u * k * (x1 + dx) + 3 * u * k * k * (x2 - dx) + k * k * k * x2,
          y: u * u * u * y1 + 3 * u * u * k * y1 + 3 * u * k * k * y2 + k * k * k * y2,
        };
      };
      const candidates = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].map(at);
      candidates.push({ x: (x1 + x2) / 2, y: Math.min(a.y, b.y) - 11 }, { x: (x1 + x2) / 2, y: Math.max(a.y, b.y) + NODE_H + 11 });
      const boxOf = (c: { x: number; y: number }): Box => ({ x: c.x - width / 2, y: c.y - 10, w: width, h: 20 });
      const free = candidates.find((c) => {
        const box = boxOf(c);
        return !nodeBoxes.some((n) => overlaps(box, n)) && !placed.some((p) => overlaps(box, p));
      });
      const spot = free ?? candidates[0];
      placed.push(boxOf(spot));
      return [{ key: `${edge.from}->${edge.to}`, edge, width, x: spot.x, y: spot.y }];
    });
  }, [flow, layout]);

  const connected = useMemo(() => {
    if (!hovered) return null;
    const set = new Set([hovered]);
    for (const e of flow.edges) {
      if (e.from === hovered) set.add(e.to);
      if (e.to === hovered) set.add(e.from);
    }
    return set;
  }, [hovered, flow.edges]);

  const copyMermaid = async () => {
    try {
      await navigator.clipboard.writeText(
        storyFlowToMermaid(flow, { noThread: t('No thread'), turn: turnLabel, always: t('Always') })
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  if (flow.nodes.length === 0) {
    return (
      <div className="max-w-xl mx-auto text-center py-16 space-y-3">
        <GitBranchIcon className="w-8 h-8 mx-auto text-slate-500" />
        <p className="text-base font-semibold text-white">{t('No story flow yet')}</p>
        <p className="text-sm text-slate-400">
          {t('Give events a story thread and link follow-up events in the event dialog. Threads become lanes; several links into one event show threads merging, and several links out of one event show a decision.')}
        </p>
      </div>
    );
  }

  const merges = flow.nodes.filter((n) => n.isMerge).length;
  const branches = flow.nodes.filter((n) => n.isBranch).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
          <span>
            {t('{lanes} threads · {nodes} events · {edges} links', {
              lanes: flow.lanes.length,
              nodes: flow.nodes.length,
              edges: flow.edges.length,
            })}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm border-2 border-violet-400" /> {t('Merge')} ({merges})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rotate-45 border-2 border-amber-400" /> {t('Decision')} ({branches})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-5 border-t-2 border-dashed border-amber-400" /> {t('Crosses threads')}
          </span>
          <span className="flex items-center gap-1.5">
            <EyeOffIcon className="w-3.5 h-3.5 text-violet-300" /> {t('Hidden from players')}
          </span>
        </div>
        <button
          type="button"
          onClick={copyMermaid}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
          title={t('Copy the diagram as Mermaid (paste it into Markdown, GitHub or docs)')}
        >
          <CopyIcon className="w-3.5 h-3.5" /> {copied ? t('Copied') : t('Copy as Mermaid')}
        </button>
      </div>

      <div className="overflow-auto border border-slate-800 rounded-lg bg-slate-950/60">
        <svg
          width={layout.width}
          height={layout.height}
          role="img"
          aria-label={t('Story flow diagram')}
          className="block"
          style={{ fontFamily: 'inherit' }}
        >
          <defs>
            <marker id="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#94a3b8" />
            </marker>
            <marker id="flow-arrow-cross" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#fbbf24" />
            </marker>
          </defs>

          {/* Turn columns */}
          {layout.columns.map((turn, i) => {
            const x = LANE_HEADER_W + i * COL_W;
            const isNow = turn === currentTurn;
            return (
              <g key={turn}>
                <rect x={x} y={0} width={COL_W} height={layout.height} fill={isNow ? 'rgba(14,165,233,0.08)' : i % 2 ? 'rgba(15,23,42,0.35)' : 'transparent'} />
                <text x={x + COL_W / 2} y={21} textAnchor="middle" fontSize="12" fontWeight={600} fill={isNow ? '#7dd3fc' : '#94a3b8'}>
                  {turn === 0 ? t('Always') : `${turnLabel} ${turn}`}
                </text>
              </g>
            );
          })}

          {/* Lanes */}
          {layout.lanes.map((lane) => (
            <g key={lane.id}>
              <rect x={0} y={lane.y} width={layout.width} height={lane.h} fill="none" stroke="#1e293b" />
              <rect x={0} y={lane.y} width={6} height={lane.h} fill={lane.color} />
              <text x={16} y={lane.y + lane.h / 2 + 4} fontSize="13" fontWeight={700} fill="#e2e8f0">
                {truncate(lane.name || t('No thread'), 18)}
              </text>
            </g>
          ))}

          {/* Links */}
          {flow.edges.map((edge) => {
            const a = layout.pos.get(edge.from);
            const b = layout.pos.get(edge.to);
            if (!a || !b) return null;
            const x1 = a.x + NODE_W;
            const y1 = a.y + NODE_H / 2;
            const x2 = b.x;
            const y2 = b.y + NODE_H / 2;
            const dx = Math.max(48, Math.abs(x2 - x1) / 2);
            const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2 - 2} ${y2}`;
            const dim = connected && !(connected.has(edge.from) && connected.has(edge.to));
            const color = edge.crossesLanes ? '#fbbf24' : '#94a3b8';
            return (
              <g key={`${edge.from}->${edge.to}`} opacity={dim ? 0.15 : 1}>
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={2}
                  strokeDasharray={edge.crossesLanes ? '6 4' : undefined}
                  markerEnd={`url(#${edge.crossesLanes ? 'flow-arrow-cross' : 'flow-arrow'})`}
                />
              </g>
            );
          })}

          {/* Events */}
          {[...layout.pos.values()].map(({ x, y, node }) => {
            const lane = layout.lanes.find((l) => l.id === node.laneId);
            const dim = connected && !connected.has(node.eventId);
            const style = ANNOTATION_CATEGORY_STYLES[node.category];
            const status = EVENT_STATUS_META[node.status];
            return (
              <g
                key={node.eventId}
                transform={`translate(${x}, ${y})`}
                opacity={dim ? 0.3 : 1}
                className="cursor-pointer"
                onMouseEnter={() => setHovered(node.eventId)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onOpenEvent(node.eventId)}
                role="button"
                tabIndex={0}
                aria-label={node.title}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onOpenEvent(node.eventId);
                }}
              >
                <title>
                  {`${node.title} · ${node.turn === 0 ? t('Always') : `${turnLabel} ${node.turn}`} · ${t(status.label)}`}
                </title>
                {node.isMerge && (
                  <rect x={-4} y={-4} width={NODE_W + 8} height={NODE_H + 8} rx={12} fill="none" stroke="#a78bfa" strokeWidth={2} />
                )}
                <rect width={NODE_W} height={NODE_H} rx={9} fill="#0f172a" stroke={lane?.color ?? '#475569'} strokeWidth={node.eventId === hovered ? 2.5 : 1.5} />
                <text x={10} y={21} fontSize="13">{style.icon}</text>
                <text x={30} y={21} fontSize="12.5" fontWeight={600} fill="#f1f5f9">
                  {truncate(node.title, node.hiddenFromPlayers ? 13 : 16)}
                </text>
                <circle cx={14} cy={38} r={3.5} fill={status.dotColor} />
                <text x={23} y={42} fontSize="10.5" fill="#94a3b8">
                  {t(status.label)}
                </text>
                {node.hiddenFromPlayers && (
                  <g transform={`translate(${NODE_W - 22}, 9)`}>
                    <rect width={16} height={16} rx={4} fill="#4c1d95" />
                    <text x={8} y={12} textAnchor="middle" fontSize="10" fontWeight={700} fill="#ddd6fe">
                      GM
                    </text>
                  </g>
                )}
                {node.isBranch && (
                  <g transform={`translate(${NODE_W - 8}, ${NODE_H - 8})`}>
                    <rect x={-7} y={-7} width={14} height={14} transform="rotate(45)" fill="#78350f" stroke="#fbbf24" strokeWidth={1.5} />
                    <text x={0} y={4} textAnchor="middle" fontSize="10" fontWeight={700} fill="#fde68a">
                      ?
                    </text>
                  </g>
                )}
              </g>
            );
          })}
          {/* Decision labels, on top of links and events */}
          {edgeLabels.map(({ key, edge, width, x, y }) => {
            const dim = connected && !(connected.has(edge.from) && connected.has(edge.to));
            const color = edge.crossesLanes ? '#fbbf24' : '#94a3b8';
            return (
              <g key={key} opacity={dim ? 0.15 : 1} pointerEvents="none">
                <rect x={x - width / 2} y={y - 10} width={width} height={20} rx={10} fill="#0f172a" stroke={color} />
                <text x={x} y={y + 4} textAnchor="middle" fontSize="11" fill="#f8fafc">
                  {truncate(edge.label ?? '', 22)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="text-xs text-slate-400">
        {t('Click an event to edit it. Hover an event to highlight where its thread comes from and where it can lead.')}
      </p>
    </div>
  );
};
