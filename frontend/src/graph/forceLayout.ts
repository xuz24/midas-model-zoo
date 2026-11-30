import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force';
import type { GraphEdge, GraphNode } from '../researcherGraph.ts';

type LocalNode = SimulationNodeDatum & { id: string; x: number; y: number; cluster: number; isolated: boolean; anchorX: number; anchorY: number };
type Group = SimulationNodeDatum & { id: string; x: number; y: number; radius: number; isolated: boolean; members: LocalNode[] };
type Link<T extends SimulationNodeDatum> = SimulationLinkDatum<T> & { weight: number };
export type LayoutCoordinate = { x: number; y: number; cluster: number; isolated: boolean };

// Simulations are stopped immediately and ticked synchronously: only final,
// deterministic coordinates escape this function. No simulation runs during UI work.
export function forceCommunityLayout(nodes: GraphNode[], edges: GraphEdge[], communities: Map<string, string>, neighbors: Map<string, Map<string, number>>) {
  const grouped = new Map<string, GraphNode[]>();
  for (const node of nodes) {
    const key = neighbors.get(node.id)!.size ? communities.get(node.id)! : '__isolated__';
    const members = grouped.get(key) || []; members.push(node); grouped.set(key, members);
  }
  const ordered = [...grouped].sort(([a, membersA], [b, membersB]) => Number(a === '__isolated__') - Number(b === '__isolated__') || membersB.length - membersA.length || a.localeCompare(b));
  const clusterById = new Map<string, number>();
  ordered.forEach(([, members], cluster) => members.forEach(node => clusterById.set(node.id, cluster)));
  const internal = ordered.map(() => [] as Link<LocalNode>[]);
  const cross: Link<LocalNode>[] = [];
  const aggregate = new Map<string, Link<Group>>();
  const validEdges = edges.filter(edge => edge.source !== edge.target && edge.count > 0 && clusterById.has(edge.source) && clusterById.has(edge.target))
    .sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target) || a.count - b.count);
  for (const edge of validEdges) {
    const a = clusterById.get(edge.source)!, b = clusterById.get(edge.target)!;
    const link = { source: edge.source, target: edge.target, weight: edge.count };
    if (a === b) internal[a].push(link);
    else {
      cross.push(link);
      const source = Math.min(a, b), target = Math.max(a, b), key = `${source}-${target}`;
      const combined = aggregate.get(key) || { source: String(source), target: String(target), weight: 0 };
      combined.weight += edge.count; aggregate.set(key, combined);
    }
  }
  const groups: Group[] = ordered.map(([key, members], cluster) => {
    const local: LocalNode[] = members.sort((a, b) => a.id.localeCompare(b.id)).map((node, i) => {
      const angle = i * Math.PI * (3 - Math.sqrt(5)), radius = Math.sqrt(i) * 13;
      return { id: node.id, x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, cluster, isolated: key === '__isolated__', anchorX: 0, anchorY: 0 };
    });
    const simulation = forceSimulation(local).stop()
      .force('links', forceLink<LocalNode, Link<LocalNode>>(internal[cluster]).id(node => node.id)
        .distance(link => 38 / (1 + Math.log2(link.weight) * 0.12)).strength(link => Math.min(0.7, 0.18 + Math.log2(link.weight) * 0.08)))
      .force('charge', forceManyBody<LocalNode>().strength(-45))
      .force('collision', forceCollide<LocalNode>(11).iterations(2))
      .force('center', forceCenter(0, 0))
      .force('x', forceX<LocalNode>(0).strength(0.025)).force('y', forceY<LocalNode>(0).strength(0.025));
    simulation.tick(Math.min(120, 60 + Math.ceil(Math.sqrt(local.length) * 6)));
    const cx = local.reduce((sum, node) => sum + node.x, 0) / local.length;
    const cy = local.reduce((sum, node) => sum + node.y, 0) / local.length;
    local.forEach(node => { node.x -= cx; node.y -= cy; node.vx = 0; node.vy = 0; });
    const radius = Math.max(18, ...local.map(node => Math.hypot(node.x, node.y))) + 18;
    const angle = cluster * Math.PI * (3 - Math.sqrt(5));
    const distance = Math.sqrt(cluster) * 150;
    return { id: String(cluster), x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, radius, isolated: key === '__isolated__', members: local };
  });
  const supernodes = forceSimulation(groups).stop()
    .force('links', forceLink<Group, Link<Group>>([...aggregate.values()]).id(group => group.id)
      .distance(link => (link.source as Group).radius + (link.target as Group).radius + 60)
      .strength(link => Math.min(0.35, 0.04 + Math.log2(1 + link.weight) * 0.025)))
    .force('charge', forceManyBody<Group>().strength(group => -group.radius * 7))
    .force('collision', forceCollide<Group>(group => group.radius + 25).iterations(3))
    .force('x', forceX<Group>(group => group.isolated && groups.length > 1 ? Math.sqrt(groups.length) * 140 : 0).strength(group => group.isolated ? 0.035 : 0.012))
    .force('y', forceY<Group>(0).strength(0.025));
  supernodes.tick(180);
  const all = groups.flatMap(group => group.members.map(node => {
    node.x += group.x; node.y += group.y; node.anchorX = node.x; node.anchorY = node.y;
    return node;
  }));
  if (cross.length) {
    // A weak, bounded refinement moves bridge endpoints without dissolving communities.
    forceSimulation(all).stop().alpha(0.3).alphaDecay(0.08)
      .force('bridges', forceLink<LocalNode, Link<LocalNode>>(cross).id(node => node.id).distance(100).strength(0.012))
      .force('anchorX', forceX<LocalNode>(node => node.anchorX).strength(0.2))
      .force('anchorY', forceY<LocalNode>(node => node.anchorY).strength(0.2))
      .force('collision', forceCollide<LocalNode>(10).iterations(1)).tick(24);
  }
  if (!all.length) return new Map<string, LayoutCoordinate>();
  const left = Math.min(...all.map(node => node.x)), right = Math.max(...all.map(node => node.x));
  const top = Math.min(...all.map(node => node.y)), bottom = Math.max(...all.map(node => node.y));
  const scale = Math.min(1, 850 / Math.max(1, right - left), 500 / Math.max(1, bottom - top));
  return new Map(all.map(node => [node.id, { x: 480 + (node.x - (left + right) / 2) * scale,
    y: 320 + (node.y - (top + bottom) / 2) * scale, cluster: node.cluster, isolated: node.isolated }]));
}
