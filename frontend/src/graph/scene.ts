import { quadtree } from 'd3-quadtree';
import { semanticZoom } from './detail.ts';
import { clusterColors, graphNeighbors, layoutGraph, type GraphCamera, type GraphData, type GraphPoint } from '../researcherGraph.ts';

export type Bounds = { left: number; right: number; top: number; bottom: number };
export type Viewport = { width: number; height: number };
export type SceneEdge = { source: GraphPoint; target: GraphPoint; width: number; bridge: boolean; count: number; bounds: Bounds };
export type SceneCluster = Bounds & { id: number; size: number; isolated: boolean; color: string; x: number; y: number; members: string[] };
export const nodeColor = (node: Pick<GraphPoint, 'cluster' | 'isolated'>) => node.isolated ? '#718797' : clusterColors[node.cluster % clusterColors.length];

function createScene(nodes: GraphData['nodes'], edges: GraphData['edges']) {
  const points = layoutGraph(nodes, edges);
  const byId = new Map(points.map(node => [node.id, node]));
  const adjacency = graphNeighbors(nodes, edges);
  const incident = new Map(points.map(node => [node.id, [] as SceneEdge[]]));
  const links: SceneEdge[] = [];
  for (const edge of edges) {
    const source = byId.get(edge.source), target = byId.get(edge.target);
    if (!source || !target || source === target || edge.count <= 0) continue;
    const link = { source, target, count: edge.count, width: Math.min(5, 1 + Math.floor(Math.log2(edge.count))), bridge: source.cluster !== target.cluster,
      bounds: { left: Math.min(source.x, target.x), right: Math.max(source.x, target.x), top: Math.min(source.y, target.y), bottom: Math.max(source.y, target.y) } };
    links.push(link);
    incident.get(source.id)!.push(link);
    incident.get(target.id)!.push(link);
  }
  const groups = new Map<number, SceneCluster>();
  for (const node of points) {
    const group = groups.get(node.cluster) || { id: node.cluster, size: 0, isolated: node.isolated, color: nodeColor(node), x: 0, y: 0, members: [] as string[], left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    group.size++; group.x += node.x; group.y += node.y; group.members.push(node.id);
    group.left = Math.min(group.left, node.x - 22); group.right = Math.max(group.right, node.x + 22);
    group.top = Math.min(group.top, node.y - 22); group.bottom = Math.max(group.bottom, node.y + 22);
    groups.set(node.cluster, group);
  }
  const clusters = [...groups.values()];
  for (const group of clusters) { group.x /= group.size; group.y /= group.size; }
  const communityPoints = new Map(clusters.map(group => [group.id, { id: `community:${group.id}`, name: group.isolated ? 'Unconnected' : `Group ${group.id + 1}`,
    username: '', url: '', matched: true, x: group.x, y: group.y, cluster: group.id, isolated: group.isolated }]));
  const aggregate = new Map<string, SceneEdge>();
  for (const link of links) {
    if (!link.bridge) continue;
    const a = Math.min(link.source.cluster, link.target.cluster), b = Math.max(link.source.cluster, link.target.cluster), key = `${a}-${b}`;
    const source = communityPoints.get(a)!, target = communityPoints.get(b)!;
    const edge = aggregate.get(key) || { source, target, count: 0, width: 1, bridge: true,
      bounds: { left: Math.min(source.x, target.x), right: Math.max(source.x, target.x), top: Math.min(source.y, target.y), bottom: Math.max(source.y, target.y) } };
    edge.count += link.count; edge.width = Math.min(5, 1 + Math.floor(Math.log2(edge.count))); aggregate.set(key, edge);
  }
  return { points, byId, adjacency, incident, edges: links, clusters, communityEdges: [...aggregate.values()],
    communityIndex: quadtree<SceneCluster>().x(group => group.x).y(group => group.y).addAll(clusters),
    index: quadtree<GraphPoint>().x(node => node.x).y(node => node.y).addAll(points) };

}
export type GraphScene = ReturnType<typeof createScene>;
const sceneCache = new Map<string, GraphScene>();
export function getGraphScene(nodes: GraphData['nodes'], edges: GraphData['edges']) {
  // Match flags are deliberately excluded: filtering cannot invalidate geometry.
  const key = JSON.stringify([nodes.map(({ id, username, name, url }) => [id, username, name, url]).sort((a, b) => a[0].localeCompare(b[0])),
    edges.map(edge => [edge.source, edge.target, edge.count]).sort((a, b) => String(a).localeCompare(String(b)))]);
  let scene = sceneCache.get(key);
  if (!scene) { scene = createScene(nodes, edges); sceneCache.set(key, scene); }
  else { sceneCache.delete(key); sceneCache.set(key, scene); }
  if (sceneCache.size > 4) sceneCache.delete(sceneCache.keys().next().value!);
  return scene;
}
export const cameraScale = (camera: GraphCamera, view: Viewport) => Math.min(view.width / 960, view.height / 640) * camera.zoom;
export function toScreen(point: { x: number; y: number }, camera: GraphCamera, view: Viewport) {
  const scale = cameraScale(camera, view);
  return { x: view.width / 2 + (point.x - camera.x) * scale, y: view.height / 2 + (point.y - camera.y) * scale };
}
export function toWorld(point: { x: number; y: number }, camera: GraphCamera, view: Viewport) {
  const scale = cameraScale(camera, view);
  return { x: camera.x + (point.x - view.width / 2) / scale, y: camera.y + (point.y - view.height / 2) / scale };
}
export function viewportBounds(camera: GraphCamera, view: Viewport, padding = 0): Bounds {
  const min = toWorld({ x: -padding, y: -padding }, camera, view);
  const max = toWorld({ x: view.width + padding, y: view.height + padding }, camera, view);
  return { left: min.x, top: min.y, right: max.x, bottom: max.y };
}
export function intersects(a: Bounds, b: Bounds) {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}
export function visibleNodes(scene: GraphScene, bounds: Bounds) {
  const visible: GraphPoint[] = [];
  scene.index.visit((node, x0, y0, x1, y1) => {
    if (x0 > bounds.right || y0 > bounds.bottom || x1 < bounds.left || y1 < bounds.top) return true;
    if (!node.length) {
      let leaf = node;
      do {
        const point = leaf.data;
        if (point.x >= bounds.left && point.x <= bounds.right && point.y >= bounds.top && point.y <= bounds.bottom) visible.push(point);
      } while ((leaf = leaf.next!));
    }
    return false;
  });
  return visible;
}
export function hitNode(scene: GraphScene, position: { x: number; y: number }, camera: GraphCamera, view: Viewport) {
  if (semanticZoom(scene.points.length, camera.zoom).communitiesOnly) return undefined;
  const world = toWorld(position, camera, view);
  return scene.index.find(world.x, world.y, 12 / cameraScale(camera, view));
}
export function hitCommunity(scene: GraphScene, position: { x: number; y: number }, camera: GraphCamera, view: Viewport) {
  if (!semanticZoom(scene.points.length, camera.zoom).communitiesOnly) return undefined;
  const world = toWorld(position, camera, view);
  return scene.communityIndex.find(world.x, world.y, 18 / cameraScale(camera, view));
}
// Liang–Barsky clipping retains crossing edges even when both endpoints are offscreen.
export function edgeInBounds(edge: SceneEdge, bounds: Bounds) {
  if (!intersects(edge.bounds, bounds)) return false;
  const dx = edge.target.x - edge.source.x, dy = edge.target.y - edge.source.y;
  let start = 0, end = 1;
  for (const [p, q] of [[-dx, edge.source.x - bounds.left], [dx, bounds.right - edge.source.x], [-dy, edge.source.y - bounds.top], [dy, bounds.bottom - edge.source.y]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const ratio = q / p;
    if (p < 0) start = Math.max(start, ratio); else end = Math.min(end, ratio);
    if (start > end) return false;
  }
  return true;
}
