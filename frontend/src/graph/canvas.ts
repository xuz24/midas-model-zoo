import type { GraphCamera, GraphPoint } from '../researcherGraph.ts';
import { semanticZoom } from './detail.ts';
import { edgeInBounds, nodeColor, toScreen, viewportBounds, visibleNodes, type GraphScene, type SceneEdge, type Viewport } from './scene.ts';

export function drawEdges(ctx: CanvasRenderingContext2D, edges: SceneEdge[], camera: GraphCamera, view: Viewport, matches: Set<string>, emphasis = false, nodeCount = 0) {
  const opacity = ctx.globalAlpha;
  const bounds = viewportBounds(camera, view, 6);
  const batches = new Map<string, { width: number; alpha: number; edges: SceneEdge[] }>();
  let visible = 0;
  for (const edge of edges) {
    if (!edgeInBounds(edge, bounds)) continue;
    visible++;
    const matched = matches.has(edge.source.id) && matches.has(edge.target.id);
    const detail = semanticZoom(nodeCount, camera.zoom).edgeOpacity;
    const alpha = emphasis ? (matched ? 0.85 : 0.25) : !matched ? 0.035 : (edge.bridge ? 0.18 : 0.45) * detail;
    const key = `${edge.width}-${alpha}`;
    const batch = batches.get(key) || { width: 0.7 + (edge.width - 1) * 0.4, alpha, edges: [] };
    batch.edges.push(edge); batches.set(key, batch);
  }
  for (const batch of batches.values()) {
    ctx.beginPath(); ctx.strokeStyle = emphasis ? '#246798' : '#779cb6'; ctx.lineWidth = batch.width; ctx.globalAlpha = batch.alpha * opacity;
    for (const edge of batch.edges) {
      const a = toScreen(edge.source, camera, view), b = toScreen(edge.target, camera, view);
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = opacity;
  return visible;
}
function drawNodes(ctx: CanvasRenderingContext2D, nodes: GraphPoint[], camera: GraphCamera, view: Viewport, matches: Set<string>, emphasis = false, forced?: Set<string>) {
  const opacity = ctx.globalAlpha;
  const batches = new Map<string, { color: string; alpha: number; nodes: GraphPoint[] }>();
  for (const node of nodes) {
    const color = nodeColor(node), alpha = matches.has(node.id) || forced?.has(node.id) ? 1 : 0.18;
    const key = `${color}-${alpha}`;
    const batch = batches.get(key) || { color, alpha, nodes: [] };
    batch.nodes.push(node); batches.set(key, batch);
  }
  for (const batch of batches.values()) {
    ctx.beginPath(); ctx.fillStyle = batch.color; ctx.strokeStyle = emphasis ? '#ffcb05' : '#fff'; ctx.lineWidth = emphasis ? 2.5 : 2; ctx.globalAlpha = batch.alpha * opacity;
    for (const node of batch.nodes) {
      const p = toScreen(node, camera, view);
      ctx.moveTo(p.x + 7, p.y); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
    }
    ctx.fill(); ctx.stroke();
  }
  ctx.globalAlpha = opacity;
}
function drawLabel(ctx: CanvasRenderingContext2D, node: GraphPoint, camera: GraphCamera, view: Viewport) {
  const p = toScreen(node, camera, view);
  const label = node.name.length > 25 ? `${node.name.slice(0, 24)}…` : node.name;
  ctx.font = '12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineWidth = 3;
  ctx.strokeStyle = '#fbfcfe'; ctx.fillStyle = '#00274c';
  ctx.strokeText(label, p.x, p.y + 12); ctx.fillText(label, p.x, p.y + 12);
}
export function drawBase(ctx: CanvasRenderingContext2D, scene: GraphScene, camera: GraphCamera, view: Viewport, matches: Set<string>) {
  ctx.clearRect(0, 0, view.width, view.height);
  const bounds = viewportBounds(camera, view, 10);
  const detail = semanticZoom(scene.points.length, camera.zoom);
  if (detail.communitiesOnly) {
    const matchedGroups = new Set(scene.clusters.filter(group => group.members.some(id => matches.has(id))).map(group => `community:${group.id}`));
    const edgeCount = drawEdges(ctx, scene.communityEdges, camera, view, matchedGroups);
    let count = 0;
    for (const group of scene.clusters) {
      const p = toScreen(group, camera, view);
      if (p.x < -100 || p.y < -40 || p.x > view.width + 100 || p.y > view.height + 40) continue;
      const matching = group.members.filter(id => matches.has(id)).length;
      ctx.globalAlpha = matching ? 1 : 0.18;
      ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.fillStyle = group.color; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(group.size), p.x, p.y);
      ctx.fillStyle = group.color; ctx.font = '600 11px system-ui, sans-serif'; ctx.textBaseline = 'top';
      ctx.fillText(`${group.isolated ? 'Unconnected' : `Group ${group.id + 1}`}${matches.size < scene.points.length ? ` · ${matching} matching` : ''}`, p.x, p.y + 19);
      count++;
    }
    ctx.globalAlpha = 1;
    return { nodes: count, edges: edgeCount };
  }
  // Community labels float above the nodes; no geometric boundaries are drawn.
  if (!detail.labels) for (const group of scene.clusters) {
    const p = toScreen({ x: group.x, y: group.top }, camera, view);
    if (p.x < -100 || p.x > view.width + 100 || p.y < -20 || p.y > view.height + 20) continue;
    ctx.globalAlpha = group.members.some(id => matches.has(id)) ? 1 : 0.18;
    ctx.fillStyle = group.color; ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(`${group.isolated ? 'Unconnected' : `Group ${group.id + 1}`} · ${group.size}`, p.x, p.y - 6);
  }
  ctx.globalAlpha = 1;
  const edgeCount = drawEdges(ctx, scene.edges, camera, view, matches, false, scene.points.length);
  const nodes = visibleNodes(scene, bounds);
  drawNodes(ctx, nodes, camera, view, matches);
  // Labels whose nodes lie just outside the viewport can still extend into it.
  const labeled = visibleNodes(scene, viewportBounds(camera, view, 100));
  for (const node of labeled) {
    if (detail.labels || (matches.size < scene.points.length && matches.size <= 30 && matches.has(node.id))) {
      ctx.globalAlpha = matches.has(node.id) ? 1 : 0.18;
      drawLabel(ctx, node, camera, view);
    }
  }
  ctx.globalAlpha = 1;
  return { nodes: nodes.length, edges: edgeCount };
}
export function drawInteraction(ctx: CanvasRenderingContext2D, scene: GraphScene, camera: GraphCamera, view: Viewport, matches: Set<string>, hover: string | null, selected: Set<string>, fade: number) {
  ctx.clearRect(0, 0, view.width, view.height);
  const ids = new Set(selected);
  if (hover && fade > 0) ids.add(hover);
  if (!ids.size) return;
  // Dimming is composited here; hover never invalidates the base canvas.
  ctx.fillStyle = '#fbfcfe'; ctx.globalAlpha = selected.size ? 0.65 : 0.65 * fade;
  ctx.fillRect(0, 0, view.width, view.height); ctx.globalAlpha = 1;
  const related = new Set(ids), links = new Set<SceneEdge>();
  for (const id of ids) {
    for (const other of scene.adjacency.get(id)?.keys() || []) related.add(other);
    for (const edge of scene.incident.get(id) || []) links.add(edge);
  }
  const nodes = visibleNodes(scene, viewportBounds(camera, view, 100)).filter(node => related.has(node.id));
  ctx.save();
  // Keep the whole temporary drawing on the same ease-in curve.
  ctx.globalAlpha = selected.size ? 1 : fade;
  drawEdges(ctx, [...links], camera, view, matches, true);
  drawNodes(ctx, nodes, camera, view, matches, true, ids);
  for (const node of nodes) {
    ctx.globalAlpha = (selected.size ? 1 : fade) * (matches.has(node.id) || ids.has(node.id) ? 1 : 0.18);
    drawLabel(ctx, node, camera, view);
  }
  ctx.restore();
}

export type GraphCallbacks = { hover: (id: string | null) => void; select: (ids: string[]) => void; zoom: (zoom: number) => void };
export class GraphCanvasRenderer {
  view: Viewport = { width: 960, height: 640 };
  matches: Set<string>;
  selected = new Set<string>();
  hoverId: string | null = null;
  private frame: number | null = null;
  private baseDirty = true;
  private overlayDirty = true;
  private fadeFrom = 0;
  private fadeTo = 0;
  private fadeAt = 0;
  private fade = 0;
  private dpr = 1;
  private disposed = false;
  private visible = true;
  readonly stats = { baseDraws: 0, interactionDraws: 0, visibleNodes: 0, visibleEdges: 0 };
  readonly scene: GraphScene;
  readonly base: HTMLCanvasElement;
  readonly overlay: HTMLCanvasElement;
  readonly camera: { current: GraphCamera };
  readonly callbacks: GraphCallbacks;
  readonly reducedMotion: boolean;
  constructor(scene: GraphScene, base: HTMLCanvasElement, overlay: HTMLCanvasElement,
    camera: { current: GraphCamera }, callbacks: GraphCallbacks, reducedMotion = false) {
    this.scene = scene; this.base = base; this.overlay = overlay;
    this.camera = camera; this.callbacks = callbacks; this.reducedMotion = reducedMotion;
    this.matches = new Set(scene.points.map(node => node.id));
  }
  resize(width: number, height: number, dpr = window.devicePixelRatio || 1) {
    if (width <= 0 || height <= 0) {
      this.visible = false;
      if (this.frame !== null) { cancelAnimationFrame(this.frame); this.frame = null; }
      return;
    }
    const wasVisible = this.visible;
    this.visible = true; dpr = Math.min(dpr, 3);
    if (wasVisible && this.view.width === width && this.view.height === height && this.dpr === dpr && this.base.width === Math.round(width * dpr)) return;
    this.view = { width, height }; this.dpr = dpr;
    for (const canvas of [this.base, this.overlay]) { canvas.width = Math.round(width * this.dpr); canvas.height = Math.round(height * this.dpr); }
    this.invalidate(true);
  }
  setMatches(matches: Set<string>) { this.matches = matches; this.invalidate(true); }
  updateCamera(update: (current: GraphCamera) => GraphCamera) {
    this.camera.current = update(this.camera.current);
    this.callbacks.zoom(this.camera.current.zoom);
    this.invalidate(true);
  }
  setHover(id: string | null) {
    if (id === this.hoverId && this.fadeTo === (id ? 1 : 0)) return;
    if (id) this.hoverId = id;
    this.fadeFrom = this.fade; this.fadeTo = id ? 1 : 0; this.fadeAt = performance.now();
    this.callbacks.hover(id); this.invalidate(false);
  }
  setSelected(ids: Iterable<string>) {
    this.selected = new Set(ids); this.callbacks.select([...this.selected]); this.invalidate(false);
  }
  invalidate(base: boolean) {
    if (this.disposed) return;
    this.baseDirty ||= base; this.overlayDirty = true;
    if (!this.visible) return;
    if (this.frame === null) this.frame = requestAnimationFrame(this.draw);
  }
  private draw = (time: number) => {
    this.frame = null;
    if (this.disposed) return;
    const dpr = window.devicePixelRatio || 1;
    if (Math.min(dpr, 3) !== this.dpr) this.resize(this.view.width, this.view.height, dpr);
    const base = this.base.getContext('2d'), overlay = this.overlay.getContext('2d');
    if (!base || !overlay) return;
    base.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); overlay.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const progress = this.reducedMotion ? 1 : Math.min(1, Math.max(0, (time - this.fadeAt) / 180));
    this.fade = this.fadeFrom + (this.fadeTo - this.fadeFrom) * progress * progress;
    if (this.baseDirty) {
      const counts = drawBase(base, this.scene, this.camera.current, this.view, this.matches);
      this.stats.baseDraws++; this.stats.visibleNodes = counts.nodes; this.stats.visibleEdges = counts.edges;
      this.baseDirty = false;
    }
    if (this.overlayDirty) {
      drawInteraction(overlay, this.scene, this.camera.current, this.view, this.matches, this.hoverId, this.selected, this.fade);
      this.stats.interactionDraws++; this.overlayDirty = false;
    }
    if (progress < 1 && this.fadeFrom !== this.fadeTo) this.invalidate(false);
    else if (!this.fadeTo) this.hoverId = null;
  };
  dispose() { this.disposed = true; if (this.frame !== null) cancelAnimationFrame(this.frame); }
}
