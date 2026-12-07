import { MapData, StoryFlow, StoryFlowEdge, StoryFlowLane, StoryFlowNode, TurnActivationType } from '../types';
import { REGION_COLOR_PALETTE } from '../constants';
import { getAnnotationLabel } from './hexCore';

/**
 * Story flow: events as nodes laid out by turn (columns) and story thread (lanes),
 * follow-up links as edges. Several links into one event = threads merging;
 * several links out of one event = a decision point where the story diverges.
 * DOM-free: used by the Timeline › Story flow tab and by the `get_story_flow` MCP tool.
 */

export const NO_THREAD_ID = '__none';

export function buildStoryFlow(mapData: MapData, options: { includeHidden?: boolean } = {}): StoryFlow {
  const includeHidden = options.includeHidden ?? true;
  const events = mapData.annotations.filter((a) => includeHidden || !a.hiddenFromPlayers);
  const ids = new Set(events.map((e) => e.id));

  const edges: StoryFlowEdge[] = [];
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  const byId = new Map(events.map((e) => [e.id, e]));
  for (const ev of events) {
    for (const target of ev.linkedEventIds ?? []) {
      if (!ids.has(target) || target === ev.id) continue;
      const label = ev.linkLabels?.[target]?.trim();
      edges.push({
        from: ev.id,
        to: target,
        ...(label ? { label } : {}),
        crossesLanes: (ev.thread?.trim() || NO_THREAD_ID) !== (byId.get(target)?.thread?.trim() || NO_THREAD_ID),
      });
      outDegree.set(ev.id, (outDegree.get(ev.id) ?? 0) + 1);
      inDegree.set(target, (inDegree.get(target) ?? 0) + 1);
    }
  }

  // Events with no thread and no links are not part of any story line: leave them out.
  const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
  const storyEvents = events.filter((ev) => ev.thread?.trim() || linked.has(ev.id));

  const turnOf = (ev: (typeof events)[number]) =>
    ev.turnActivation?.type === TurnActivationType.Permanent ? 0 : Math.max(1, ev.turnActivation?.startTurn ?? 1);

  // Lanes ordered by the first turn they appear in, unthreaded events last.
  const laneFirstTurn = new Map<string, number>();
  for (const ev of storyEvents) {
    const lane = ev.thread?.trim() || NO_THREAD_ID;
    laneFirstTurn.set(lane, Math.min(laneFirstTurn.get(lane) ?? Infinity, turnOf(ev)));
  }
  const laneIds = [...laneFirstTurn.keys()].sort((a, b) => {
    if (a === NO_THREAD_ID) return 1;
    if (b === NO_THREAD_ID) return -1;
    return (laneFirstTurn.get(a)! - laneFirstTurn.get(b)!) || a.localeCompare(b);
  });
  const lanes: StoryFlowLane[] = laneIds.map((id, i) => ({
    id,
    name: id === NO_THREAD_ID ? '' : id,
    color: id === NO_THREAD_ID ? '#64748b' : REGION_COLOR_PALETTE[i % REGION_COLOR_PALETTE.length],
  }));

  const nodes: StoryFlowNode[] = storyEvents
    .map((ev) => ({
      eventId: ev.id,
      hexId: ev.hexId,
      title: getAnnotationLabel(ev),
      laneId: ev.thread?.trim() || NO_THREAD_ID,
      turn: turnOf(ev),
      category: ev.category,
      status: ev.status ?? 'scheduled',
      hiddenFromPlayers: Boolean(ev.hiddenFromPlayers),
      isMerge: (inDegree.get(ev.id) ?? 0) > 1,
      isBranch: (outDegree.get(ev.id) ?? 0) > 1,
    }))
    .sort((a, b) => a.turn - b.turn || a.title.localeCompare(b.title));

  const maxTurn = Math.max(mapData.timeline?.maxTurn ?? 1, ...nodes.map((n) => n.turn));
  return { lanes, nodes, edges, maxTurn };
}

const mermaidText = (s: string) => s.replace(/"/g, "'").replace(/[\r\n]+/g, ' ');

/** Mermaid `flowchart LR` source of the story flow (one subgraph per thread). */
export function storyFlowToMermaid(flow: StoryFlow, labels = { noThread: 'No thread', turn: 'Turn', always: 'Always' }): string {
  const idOf = new Map(flow.nodes.map((n, i) => [n.eventId, `e${i}`]));
  const out = ['flowchart LR'];
  flow.lanes.forEach((lane, li) => {
    out.push(`  subgraph lane${li}["${mermaidText(lane.name || labels.noThread)}"]`);
    for (const node of flow.nodes.filter((n) => n.laneId === lane.id)) {
      const when = node.turn === 0 ? labels.always : `${labels.turn} ${node.turn}`;
      const open = node.isBranch ? '{{' : '[';
      const close = node.isBranch ? '}}' : ']';
      out.push(`    ${idOf.get(node.eventId)}${open}"${mermaidText(node.title)}<br/><small>${when}</small>"${close}`);
    }
    out.push('  end');
  });
  for (const edge of flow.edges) {
    const from = idOf.get(edge.from);
    const to = idOf.get(edge.to);
    if (!from || !to) continue;
    out.push(edge.label ? `  ${from} -- "${mermaidText(edge.label)}" --> ${to}` : `  ${from} --> ${to}`);
  }
  for (const node of flow.nodes.filter((n) => n.isMerge)) {
    out.push(`  style ${idOf.get(node.eventId)} stroke-width:3px`);
  }
  return out.join('\n');
}
