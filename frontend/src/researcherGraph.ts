import { forceCommunityLayout, type LayoutCoordinate } from './graph/forceLayout.ts';

export type GraphNode = { id: string; username: string; name: string; url: string; matched: boolean };
export type GraphEdge = { source: string; target: string; count: number };
export type GraphData = { nodes: GraphNode[]; edges: GraphEdge[] };
export const clusterColors = ['#246798', '#9c557b', '#39816c', '#a16a25', '#7162a7', '#277d87', '#9a654f', '#596e3c'];

export function graphNeighbors(nodes: GraphNode[], edges: GraphEdge[]) {
  const neighbors = new Map(nodes.map(node => [node.id, new Map<string, number>()]));
  for (const edge of edges) {
    if (edge.source === edge.target || !neighbors.has(edge.source) || !neighbors.has(edge.target) || edge.count <= 0) continue;
    for (const [source, target] of [[edge.source, edge.target], [edge.target, edge.source]]) {
      const adjacent = neighbors.get(source)!;
      adjacent.set(target, (adjacent.get(target) || 0) + edge.count);
    }
  }
  return neighbors;
}

// Weighted community detection visits adjacent nodes only; it never builds an N² matrix.
// Removing a node's degree before scoring a move gives the modularity gain.
export function graphCommunities(nodes: GraphNode[], edges: GraphEdge[]) {
  const neighbors = graphNeighbors(nodes, edges);
  const ids = [...neighbors.keys()].sort();
  const communities = new Map(ids.map(id => [id, id]));
  const degrees = new Map(ids.map(id => [id, [...neighbors.get(id)!.values()].reduce((sum, weight) => sum + weight, 0)]));
  const totals = new Map(degrees);
  const totalWeight = [...degrees.values()].reduce((sum, degree) => sum + degree, 0);
  if (!totalWeight) return communities;
  for (let pass = 0; pass < 20; pass++) {
    let changed = false;
    for (const id of ids) {
      const degree = degrees.get(id)!;
      if (!degree) continue;
      const original = communities.get(id)!;
      const weights = new Map<string, number>();
      for (const [other, weight] of neighbors.get(id)!) {
        const community = communities.get(other)!;
        weights.set(community, (weights.get(community) || 0) + weight);
      }
      totals.set(original, totals.get(original)! - degree);
      let best = original;
      let bestGain = (weights.get(original) || 0) - degree * (totals.get(original) || 0) / totalWeight;
      for (const [candidate, weight] of weights) {
        const gain = weight - degree * (totals.get(candidate) || 0) / totalWeight;
        if (gain > bestGain + 1e-9) { best = candidate; bestGain = gain; }
      }
      communities.set(id, best);
      totals.set(best, (totals.get(best) || 0) + degree);
      changed ||= best !== original;
    }
    if (!changed) break;
  }
  return communities;
}

const coordinateCache = new Map<string, Map<string, LayoutCoordinate>>();
// Coordinates are keyed only by topology and record weights, not filters or labels.
export function layoutGraph(nodes: GraphNode[], edges: GraphEdge[]) {
  const key = JSON.stringify([nodes.map(node => node.id).sort(),
    edges.map(edge => [edge.source, edge.target, edge.count]).sort((a, b) => String(a).localeCompare(String(b)))]);
  let positions = coordinateCache.get(key);
  if (!positions) {
    positions = forceCommunityLayout(nodes, edges, graphCommunities(nodes, edges), graphNeighbors(nodes, edges));
    coordinateCache.set(key, positions);
    if (coordinateCache.size > 4) coordinateCache.delete(coordinateCache.keys().next().value!);
  }
  return nodes.map(node => ({ ...node, ...positions.get(node.id)! }));
}

export type GraphPoint = ReturnType<typeof layoutGraph>[number];
export type GraphCamera = { zoom: number; x: number; y: number };
export function projectGraph(points: GraphPoint[], camera: GraphCamera) {
  return points.map(node => ({ ...node, x: 480 + (node.x - camera.x) * camera.zoom, y: 320 + (node.y - camera.y) * camera.zoom }));
}

// A path can contain many disconnected line segments. Grouping equal styles keeps
// all connections while avoiding a separate DOM element for every shared pair.
export function graphEdgePaths(points: GraphPoint[], edges: GraphEdge[], matches: Set<string>, active: string | null) {
  const byId = new Map(points.map(point => [point.id, point]));
  const batches = new Map<string, { d: string; width: number; muted: boolean; bridge: boolean; count: number }>();
  for (const edge of edges) {
    const source = byId.get(edge.source), target = byId.get(edge.target);
    if (!source || !target) continue;
    const muted = !matches.has(source.id) || !matches.has(target.id) || (active !== null && edge.source !== active && edge.target !== active);
    const bridge = source.cluster !== target.cluster;
    const width = Math.min(5, 1 + Math.floor(Math.log2(Math.max(1, edge.count))));
    const key = `${width}-${muted}-${bridge}`;
    const batch = batches.get(key) || { d: '', width, muted, bridge, count: 0 };
    batch.d += `M${source.x.toFixed(1)},${source.y.toFixed(1)}L${target.x.toFixed(1)},${target.y.toFixed(1)}`;
    batch.count++;
    batches.set(key, batch);
  }
  return [...batches.entries()].map(([key, batch]) => ({ key, ...batch }));
}
