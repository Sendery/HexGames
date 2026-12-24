import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapData, StoryFlowNode } from '../types';
import { EVENT_STATUS_META } from '../constants';
import { buildStoryFlow, NO_THREAD_ID, storyFlowToMermaid } from '../services/storyFlow';
import { t } from '../i18n';
import { AddIcon, CopyIcon, EyeOffIcon } from './icons';
import { CategorySeal, Glyph, STATUS_DYE, wool } from './rpg';

/**
 * Timeline › Story flow, drawn as a tapestry. Each woven band is a story thread, columns are turns
 * and cords are follow-up links, spun from the wool of the threads they join. A knot marks an event
 * where several cords meet; a crossroads marks a decision (each cord out carries its choice).
 */

/** Narrow screens get slimmer pennants, so the cards keep most of the width. */
const LANE_HEADER_W = typeof window !== 'undefined' && window.innerWidth < 640 ? 142 : 192;
const COL_W = 252;
const NODE_W = 170;
const NODE_H = 68;
const ROW_GAP = 16;
const LANE_PAD = 34;
const TURN_H = 46;
const PHASE_H = 24;
const INK = '#2a1a0e';
const UNDYED = '#8a7759';

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export interface NewEventPreset {
  thread?: string;
  turn?: number;
}

interface Props {
  mapData: MapData;
  currentTurn: number;
  turnLabel: string;
  onOpenEvent: (eventId: string) => void;
  onSelectTurn: (turn: number) => void;
  onCreateEvent: (preset: NewEventPreset) => void;
}

export const StoryFlow: React.FC<Props> = ({ mapData, currentTurn, turnLabel, onOpenEvent, onSelectTurn, onCreateEvent }) => {
  const [hovered, setHovered] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);

  const flow = useMemo(() => buildStoryFlow(mapData), [mapData]);
  const milestones = mapData.timeline?.milestones ?? [];
  const headerH = TURN_H + (milestones.length ? PHASE_H : 0);

  const layout = useMemo(() => {
    const columns = Array.from({ length: Math.max(1, flow.maxTurn) }, (_, i) => i + 1);
    if (flow.nodes.some((n) => n.turn === 0)) columns.unshift(0);
    const colIndex = new Map(columns.map((c, i) => [c, i]));

    const pos = new Map<string, { x: number; y: number; node: StoryFlowNode }>();
    const lanes: { id: string; name: string; color: string; y: number; h: number; count: number; taken: Set<number> }[] = [];
    let y = headerH;
    flow.lanes.forEach((lane, i) => {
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
      lanes.push({
        ...lane,
        color: lane.id === NO_THREAD_ID ? UNDYED : wool(i),
        y,
        h,
        count: laneNodes.length,
        taken: new Set(laneNodes.map((n) => n.turn)),
      });
      y += h;
    });
    // Few threads: let the bands grow so the tapestry covers its frame.
    const spare = Math.min(110, Math.max(0, (room - y - 16) / Math.max(1, lanes.length)));
    lanes.forEach((lane, i) => {
      lane.y += spare * i;
      lane.h += spare;
      flow.nodes.filter((n) => n.laneId === lane.id).forEach((n) => (pos.get(n.eventId)!.y += spare * i + spare / 2));
    });
    y += spare * lanes.length;
    return { columns, colIndex, pos, lanes, width: LANE_HEADER_W + columns.length * COL_W + 12, height: y + 14 };
  }, [flow, headerH, room]);

  const laneColor = (id: string) => layout.lanes.find((l) => l.id === id)?.color ?? UNDYED;

  const isEmpty = flow.nodes.length === 0;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setRoom(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, [isEmpty]);

  // Bring the current turn into view, with the turn before it still in sight.
  useEffect(() => {
    const col = layout.colIndex.get(currentTurn);
    const el = scrollRef.current;
    if (!el || col === undefined) return;
    const x = col * COL_W;
    if (x >= el.scrollLeft && x + COL_W + LANE_HEADER_W <= el.scrollLeft + el.clientWidth) return;
    const before = Math.min(COL_W, Math.max(0, el.clientWidth - LANE_HEADER_W - COL_W));
    el.scrollTo({ left: Math.max(0, x - before), behavior: 'smooth' });
    // Only when the turn changes, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTurn]);

  /**
   * Where each decision label goes: on its link, at the first point along the curve that covers
   * neither an event nor another label (above the link when the two events are side by side).
   */
  const edgeLabels = useMemo(() => {
    type Box = { x: number; y: number; w: number; h: number };
    const overlaps = (p: Box, q: Box) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
    const nodeBoxes: Box[] = [...layout.pos.values()].map(({ x, y }) => ({ x: x - 12, y: y - 4, w: NODE_W + 26, h: NODE_H + 8 }));
    const placed: Box[] = [];
    return flow.edges.flatMap((edge) => {
      const a = layout.pos.get(edge.from);
      const b = layout.pos.get(edge.to);
      if (!a || !b || !edge.label) return [];
      const text = truncate(edge.label, 24);
      const width = text.length * 7 + 26;
      const x1 = a.x + NODE_W;
      const y1 = a.y + NODE_H / 2;
      const x2 = b.x;
      const y2 = b.y + NODE_H / 2;
      const dx = Math.max(48, Math.abs(x2 - x1) / 2);
      // Same cubic Bézier as the cord.
      const at = (k: number) => {
        const u = 1 - k;
        return {
          x: u * u * u * x1 + 3 * u * u * k * (x1 + dx) + 3 * u * k * k * (x2 - dx) + k * k * k * x2,
          y: u * u * u * y1 + 3 * u * u * k * y1 + 3 * u * k * k * y2 + k * k * k * y2,
        };
      };
      const candidates = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82].map(at);
      const mid = (x1 + x2) / 2;
      candidates.push({ x: mid, y: Math.min(a.y, b.y) - 18 }, { x: mid, y: Math.max(a.y, b.y) + NODE_H + 18 });
      const boxOf = (c: { x: number; y: number }): Box => ({ x: c.x - width / 2, y: c.y - 12, w: width, h: 24 });
      const free = candidates.find((c) => {
        const box = boxOf(c);
        return !nodeBoxes.some((n) => overlaps(box, n)) && !placed.some((p) => overlaps(box, p));
      });
      const spot = free ?? candidates[0];
      placed.push(boxOf(spot));
      return [{ key: `${edge.from}->${edge.to}`, edge, text, width, x: spot.x, y: spot.y }];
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

  if (isEmpty) {
    return (
      <div className="linen h-full grid place-items-center p-8">
        <div className="max-w-xl text-center space-y-3">
          <Glyph name="tapestry" className="w-14 h-14 mx-auto text-rose-400" />
          <p className="font-display text-3xl">{t('No story flow yet')}</p>
          <p className="text-slate-300">
            {t('Give events a story thread and link follow-up events in the event dialog. Threads become lanes; several links into one event show threads merging, and several links out of one event show a decision.')}
          </p>
          <button type="button" onClick={() => onCreateEvent({ turn: currentTurn })} className="btn btn-primary">
            <AddIcon /> {t('Add event')}
          </button>
        </div>
      </div>
    );
  }

  const merges = flow.nodes.filter((n) => n.isMerge).length;
  const branches = flow.nodes.filter((n) => n.isBranch).length;

  return (
    <div className="h-full flex flex-col">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-2.5 text-sm text-slate-300">
        <span>{t('{lanes} threads · {nodes} events · {edges} links', { lanes: flow.lanes.length, nodes: flow.nodes.length, edges: flow.edges.length })}</span>
        <span className="flex items-center gap-1.5">
          <Glyph name="merge" className="w-5 h-5 text-sky-300" /> {t('Merge ({n})', { n: merges })}
        </span>
        <span className="flex items-center gap-1.5">
          <Glyph name="branch" className="w-5 h-5 text-sky-300" /> {t('Decision ({n})', { n: branches })}
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="34" height="8" aria-hidden="true">
            <path d="M1 4H33" stroke={WOOL_A} strokeWidth="5" />
            <path d="M1 4H33" stroke={WOOL_B} strokeWidth="5" strokeDasharray="5 5" />
          </svg>
          {t('Crosses threads')}
        </span>
        <span className="flex items-center gap-1.5">
          <EyeOffIcon className="w-4 h-4 text-violet-300" /> {t('Hidden from players')}
        </span>
        <span className="ml-auto flex gap-2">
          <button type="button" onClick={copyMermaid} className="btn btn-quiet">
            <CopyIcon /> {copied ? t('Copied') : t('Copy as Mermaid')}
          </button>
          <button type="button" onClick={() => onCreateEvent({ turn: currentTurn })} className="btn btn-primary">
            <AddIcon /> {t('Add event')}
          </button>
        </span>
      </div>

      <div ref={scrollRef} className="linen flex-grow min-h-0 overflow-auto relative" style={{ backgroundAttachment: 'local' }}>
        <div className="relative" style={{ width: layout.width, height: layout.height }}>
          <svg width={layout.width} height={layout.height} role="img" aria-label={t('Story flow')} className="absolute inset-0 select-none">
            <defs>
              <marker id="needle" viewBox="0 0 14 10" refX="11" refY="5" markerWidth="14" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto">
                <path d="M0 0 14 5 0 10 3.5 5Z" fill={INK} />
              </marker>
              <filter id="card-shadow" x="-10%" y="-10%" width="120%" height="135%">
                <feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#3a2208" floodOpacity="0.5" />
              </filter>
              {layout.lanes.map((lane, i) => (
                <pattern key={lane.id} id={`braid-${i}`} width="24" height="12" patternUnits="userSpaceOnUse" y={lane.y}>
                  <rect width="24" height="12" fill={lane.color} />
                  <path d="M0 6 6 1 12 6 6 11ZM12 6 18 1 24 6 18 11Z" fill="none" stroke="#f3e4bd" strokeWidth="1.5" />
                  <path d="M6 4 8 6 6 8 4 6ZM18 4 20 6 18 8 16 6Z" fill="#f3e4bd" />
                </pattern>
              ))}
            </defs>

            {/* Bands */}
            {layout.lanes.map((lane, i) => (
              <g key={lane.id}>
                <rect x={0} y={lane.y} width={layout.width} height={lane.h} fill={lane.color} opacity={0.13} />
                <g transform={`translate(0 ${lane.y})`}>
                  <rect x={0} y={0} width={layout.width} height={12} fill={`url(#braid-${i})`} />
                </g>
              </g>
            ))}
            <rect x={0} y={layout.height - 14} width={layout.width} height={3} fill={INK} opacity={0.5} />

            {/* Phases and turns */}
            {milestones.map((m) => {
              const from = layout.colIndex.get(Math.max(1, m.startTurn));
              const to = layout.colIndex.get(Math.min(flow.maxTurn, m.endTurn ?? m.startTurn));
              if (from === undefined || to === undefined) return null;
              const x = LANE_HEADER_W + from * COL_W + 3;
              const w = (to - from + 1) * COL_W - 6;
              return (
                <g key={m.id}>
                  <title>{m.notes ? `${m.title}: ${m.notes}` : m.title}</title>
                  <path d={`M${x} 3H${x + w}L${x + w - 9} ${PHASE_H / 2 + 1} ${x + w} ${PHASE_H}H${x}L${x + 9} ${PHASE_H / 2 + 1}Z`} fill={m.color} opacity={0.5} stroke={INK} strokeOpacity={0.45} />
                  <text x={x + 20} y={PHASE_H - 6} fontSize="14.5" fontWeight={700} fill={INK}>{m.title}</text>
                </g>
              );
            })}
            {layout.columns.map((turn, i) => {
              const x = LANE_HEADER_W + i * COL_W;
              const now = turn === currentTurn;
              const cy = headerH - TURN_H / 2;
              return (
                <g key={turn}>
                  {now && <rect className="candle-lit" x={x} y={headerH} width={COL_W} height={layout.height - headerH - 14} fill="#ffcf5c" fillOpacity={0.3} />}
                  <line x1={x} x2={x} y1={headerH} y2={layout.height - 14} stroke={INK} strokeOpacity={0.28} strokeDasharray="7 6" />
                  <g
                    role="button"
                    tabIndex={turn ? 0 : -1}
                    aria-label={turn ? `${turnLabel} ${turn}` : t('Always')}
                    className={turn ? 'cursor-pointer' : ''}
                    onClick={() => turn && onSelectTurn(turn)}
                    onKeyDown={(e) => turn && e.key === 'Enter' && onSelectTurn(turn)}
                  >
                    <rect x={x} y={cy - TURN_H / 2} width={COL_W} height={TURN_H} fill="transparent" />
                    {now && <path d={`M${x + COL_W / 2 - 62} ${cy - 17}h124l-10 17 10 17h-124l10-17z`} fill="#9c3325" stroke="#5c170f" />}
                    <text x={x + COL_W / 2} y={cy + 8} textAnchor="middle" fontSize="24" fontFamily="var(--font-display)" fontWeight={560} fill={now ? '#fff3d8' : INK}>
                      {turn === 0 ? t('Always') : `${turnLabel} ${turn}`}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Empty places: weave a new event into this thread and turn */}
            {layout.lanes.flatMap((lane) =>
              layout.columns
                .filter((turn) => turn > 0 && !lane.taken.has(turn))
                .map((turn) => {
                  const x = LANE_HEADER_W + layout.colIndex.get(turn)! * COL_W + (COL_W - NODE_W) / 2;
                  const y = lane.y + (lane.h - NODE_H) / 2;
                  const label = t('Add event to {thread}, {turn}', { thread: lane.name || t('No thread'), turn: `${turnLabel} ${turn}` });
                  const create = () => onCreateEvent({ thread: lane.name, turn });
                  return (
                    <g
                      key={`${lane.id}-${turn}`}
                      role="button"
                      tabIndex={0}
                      aria-label={label}
                      onClick={create}
                      onKeyDown={(e) => e.key === 'Enter' && create()}
                      className="cursor-pointer opacity-0 hover:opacity-100 focus:opacity-100 outline-none transition-opacity"
                    >
                      <title>{label}</title>
                      <rect x={x} y={y} width={NODE_W} height={NODE_H} rx={2} fill="#fff6dc" fillOpacity={0.55} stroke={lane.color} strokeWidth={2} strokeDasharray="7 5" />
                      <path d={`M${x + NODE_W / 2 - 9} ${y + NODE_H / 2}h18m-9-9v18`} stroke={lane.color} strokeWidth={3} />
                    </g>
                  );
                })
            )}

            {/* Cords */}
            {flow.edges.map((edge) => {
              const a = layout.pos.get(edge.from);
              const b = layout.pos.get(edge.to);
              if (!a || !b) return null;
              const x1 = a.x + NODE_W;
              const y1 = a.y + NODE_H / 2;
              const x2 = b.x - 4;
              const y2 = b.y + NODE_H / 2;
              const dx = Math.max(48, Math.abs(x2 - x1) / 2);
              const d = `M${x1} ${y1}C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`;
              const dim = connected && !(connected.has(edge.from) && connected.has(edge.to) && (edge.from === hovered || edge.to === hovered));
              return (
                <g key={`${edge.from}->${edge.to}`} opacity={dim ? 0.16 : 1} fill="none" pointerEvents="none">
                  <path d={d} stroke={INK} strokeOpacity={0.35} strokeWidth={6} transform="translate(0 2.5)" />
                  <path d={d} stroke={laneColor(a.node.laneId)} strokeWidth={5.5} />
                  <path
                    d={d}
                    stroke={edge.crossesLanes ? laneColor(b.node.laneId) : '#fff1cf'}
                    strokeOpacity={edge.crossesLanes ? 1 : 0.42}
                    strokeWidth={edge.crossesLanes ? 5.5 : 3}
                    strokeDasharray={edge.crossesLanes ? '6 6' : '2 5'}
                  />
                  <path d={d} stroke="none" markerEnd="url(#needle)" />
                </g>
              );
            })}

            {/* Events: parchment cards sealed with their category */}
            {[...layout.pos.values()].map(({ x, y, node }) => {
              const dim = connected && !connected.has(node.eventId);
              const status = EVENT_STATUS_META[node.status];
              const done = node.status === 'resolved' || node.status === 'cancelled';
              const color = laneColor(node.laneId);
              return (
                <g
                  key={node.eventId}
                  transform={`translate(${x} ${y})`}
                  opacity={dim ? 0.35 : 1}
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
                  <title>{`${node.title} · ${node.turn === 0 ? t('Always') : `${turnLabel} ${node.turn}`} · ${t(status.label)}`}</title>
                  <path
                    d={`M2 1 58 0 112 2 ${NODE_W - 1} 0 ${NODE_W} 24 ${NODE_W - 2} 45 ${NODE_W} ${NODE_H - 1} 120 ${NODE_H} 64 ${NODE_H - 2} 1 ${NODE_H} 0 40 2 20Z`}
                    fill={done ? '#e0cfa6' : '#fbf1d6'}
                    stroke={color}
                    strokeWidth={node.eventId === hovered ? 3 : 1.6}
                    filter="url(#card-shadow)"
                  />
                  <rect x={4} y={4} width={4} height={NODE_H - 8} fill={color} />
                  <foreignObject x={12} y={2} width={NODE_W - 16} height={NODE_H - 4} pointerEvents="none">
                    <div className="h-full flex items-center gap-2">
                      <CategorySeal category={node.category} className="!w-9 !h-9" off={done} />
                      <div className="min-w-0">
                        <p className={`font-serif font-bold text-[15px] leading-[1.05rem] line-clamp-2 ${node.status === 'cancelled' ? 'line-through' : ''}`}>{node.title}</p>
                        <p className="flex items-center gap-1 text-xs text-slate-300">
                          <span className="w-2 h-2 rotate-45" style={{ background: STATUS_DYE[node.status] }} />
                          {t(status.label)}
                          {node.hiddenFromPlayers && <EyeOffIcon className="w-3.5 h-3.5 text-violet-300" />}
                        </p>
                      </div>
                    </div>
                  </foreignObject>
                  {node.isMerge && <Badge x={-3} glyph="merge" title={t('Threads merge here')} />}
                  {node.isBranch && <Badge x={NODE_W + 3} glyph="branch" title={t('Decision')} />}
                </g>
              );
            })}

            {/* Choices, on luggage tags tied to the cords */}
            {edgeLabels.map(({ key, edge, text, width, x, y }) => {
              const dim = connected && !(edge.from === hovered || edge.to === hovered);
              const l = x - width / 2;
              const r = x + width / 2;
              return (
                <g key={key} opacity={dim ? 0.16 : 1} pointerEvents="none">
                  <path d={`M${l} ${y}l9-12H${r}v24H${l + 9}Z`} fill="#f6e3b4" stroke={INK} strokeWidth={1.2} filter="url(#card-shadow)" />
                  <circle cx={l + 10} cy={y} r={2.6} fill={INK} />
                  <text x={l + 18} y={y + 5} fontSize="14" fontStyle="italic" fontFamily="var(--font-serif)" fontWeight={600} fill={INK}>{text}</text>
                </g>
              );
            })}
          </svg>

          {/* Pennants with the thread names stay in place while the tapestry scrolls */}
          <div className="sticky left-0 w-0 h-0 z-10">
            {layout.lanes.map((lane) => (
              <div
                key={lane.id}
                className="absolute left-0 flex flex-col justify-center pl-2.5 sm:pl-4 pr-5 sm:pr-6 text-[#fff3d8]"
                style={{
                  top: lane.y + 20,
                  width: LANE_HEADER_W - 14,
                  height: lane.h - 28,
                  background: `linear-gradient(90deg, rgb(0 0 0 / .28), transparent 30%), ${lane.color}`,
                  clipPath: 'polygon(0 0, 100% 0, calc(100% - 20px) 50%, 100% 100%, 0 100%)',
                }}
              >
                <span className="font-display text-[0.95rem] sm:text-[1.35rem] leading-none line-clamp-3 break-words">{lane.name || t('No thread')}</span>
                <span className="text-xs opacity-85">{lane.count === 1 ? t('1 event') : t('{n} events', { n: lane.count })}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="px-5 py-2 text-sm text-slate-400">
        {t('Click an event to edit it, or an empty place in a band to add one there. Hover an event to see where it comes from and where it leads.')}
      </p>
    </div>
  );
};

const WOOL_A = '#2f5f80';
const WOOL_B = '#b57a14';

const Badge: React.FC<{ x: number; glyph: 'merge' | 'branch'; title: string }> = ({ x, glyph, title }) => (
  <g transform={`translate(${x} ${NODE_H / 2})`}>
    <title>{title}</title>
    <circle r={13} fill={INK} stroke="#e3b65c" strokeWidth={2} />
    <foreignObject x={-9} y={-9} width={18} height={18}>
      <Glyph name={glyph} className="w-[18px] h-[18px] text-[#f4d68c]" />
    </foreignObject>
  </g>
);
