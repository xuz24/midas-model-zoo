import type { GraphPoint } from '../researcherGraph.ts';
import { cameraScale, hitCommunity, hitNode, toScreen, toWorld } from './scene.ts';
import type { GraphCanvasRenderer } from './canvas.ts';

export function attachGraphInteractions(canvas: HTMLCanvasElement, renderer: GraphCanvasRenderer) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let candidate: string | null = null;
  let focused: GraphPoint | undefined;
  let drag: { pointer: number; x: number; y: number; startX: number; startY: number; moved: boolean } | null = null;
  const cancelHover = () => { if (timer !== null) clearTimeout(timer); timer = null; };
  const position = (event: { clientX: number; clientY: number }) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const find = (event: { clientX: number; clientY: number }) => hitNode(renderer.scene, position(event), renderer.camera.current, renderer.view);
  const community = (event: { clientX: number; clientY: number }) => hitCommunity(renderer.scene, position(event), renderer.camera.current, renderer.view);
  const hover = (node?: GraphPoint) => {
    const id = node?.id || null;
    if (candidate === id) return;
    candidate = id; cancelHover(); renderer.setHover(null);
    canvas.style.cursor = node ? 'pointer' : 'grab';
    if (id) timer = setTimeout(() => { renderer.setHover(id); timer = null; }, 200);
  };
  const choose = (node: GraphPoint | undefined, multiple: boolean) => {
    if (!node) { renderer.setSelected([]); return; }
    const selected = multiple ? new Set(renderer.selected) : new Set<string>();
    if (renderer.selected.has(node.id)) selected.delete(node.id); else selected.add(node.id);
    focused = node; renderer.setSelected(selected);
  };
  const wheel = (event: WheelEvent) => {
    event.preventDefault(); cancelHover(); candidate = null; renderer.setHover(null);
    const at = position(event);
    const world = toWorld(at, renderer.camera.current, renderer.view);
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? renderer.view.height : 1);
    renderer.updateCamera(current => {
      const zoom = Math.max(1, Math.min(4, current.zoom * Math.exp(-Math.max(-150, Math.min(150, delta)) * 0.002)));
      if (zoom === 1) return { x: 480, y: 320, zoom: 1 };
      const scale = cameraScale({ ...current, zoom }, renderer.view);
      return { zoom, x: world.x - (at.x - renderer.view.width / 2) / scale, y: world.y - (at.y - renderer.view.height / 2) / scale };
    });
  };
  const down = (event: PointerEvent) => {
    if (event.button !== 0 || drag) return;
    cancelHover(); candidate = null;
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false };
    canvas.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    if (!drag || drag.pointer !== event.pointerId) {
      hover(find(event));
      const group = community(event);
      canvas.title = group ? `${group.isolated ? 'Unconnected' : `Group ${group.id + 1}`} · ${group.size} researchers. Click to expand.` : '';
      if (group) canvas.style.cursor = 'pointer';
      return;
    }
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return;
    drag.moved = true; renderer.setHover(null); canvas.style.cursor = 'grabbing';
    const scale = cameraScale(renderer.camera.current, renderer.view);
    const dx = (event.clientX - drag.x) / scale, dy = (event.clientY - drag.y) / scale;
    drag.x = event.clientX; drag.y = event.clientY;
    renderer.updateCamera(current => ({ ...current, x: current.x - dx, y: current.y - dy }));
  };
  const up = (event: PointerEvent) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    const moved = drag.moved; drag = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (!moved) {
      const group = community(event);
      if (group) renderer.updateCamera(() => ({ zoom: 2, x: group.x, y: group.y }));
      else choose(find(event), event.shiftKey || event.metaKey || event.ctrlKey);
      canvas.focus({ preventScroll: true });
    }
    hover(find(event));
  };
  const cancel = () => { canvas.title = ''; drag = null; candidate = null; cancelHover(); renderer.setHover(null); canvas.style.cursor = 'grab'; };
  const leave = () => { if (!drag) cancel(); };
  const key = (event: KeyboardEvent) => {
    if (['+', '=', '-', '0'].includes(event.key)) {
      event.preventDefault();
      renderer.updateCamera(current => event.key === '0' ? { zoom: 1, x: 480, y: 320 } : { ...current, zoom: Math.max(1, Math.min(4, current.zoom + (event.key === '-' ? -0.5 : 0.5))) });
      return;
    }
    if (event.key === 'Escape') { event.preventDefault(); cancel(); renderer.setSelected([]); return; }
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (focused) choose(focused, event.shiftKey); return; }
    if (!event.key.startsWith('Arrow')) return;
    event.preventDefault(); cancelHover();
    if (!focused) focused = renderer.scene.points.find(node => renderer.matches.has(node.id)) || renderer.scene.points[0];
    else {
      const origin = focused, horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
      const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
      let best = Infinity;
      for (const node of renderer.scene.points) {
        const primary = (horizontal ? node.x - origin.x : node.y - origin.y) * direction;
        if (primary <= 0) continue;
        const secondary = horizontal ? node.y - origin.y : node.x - origin.x;
        const score = primary * primary + secondary * secondary * 3;
        if (score < best) { best = score; focused = node; }
      }
    }
    if (focused) {
      if (renderer.scene.points.length > 400 && renderer.camera.current.zoom < 1.6) {
        const node = focused; renderer.updateCamera(() => ({ zoom: 2, x: node.x, y: node.y }));
      }
      const point = toScreen(focused, renderer.camera.current, renderer.view);
      if (point.x < 20 || point.y < 20 || point.x > renderer.view.width - 20 || point.y > renderer.view.height - 20) {
        const node = focused; renderer.updateCamera(current => ({ ...current, x: node.x, y: node.y }));
      }
      renderer.setHover(focused.id);
    }
  };
  const blur = () => { cancelHover(); candidate = null; renderer.setHover(null); };
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', cancel);
  const lostCapture = () => { drag = null; };
  canvas.addEventListener('lostpointercapture', lostCapture);
  canvas.addEventListener('pointerleave', leave); canvas.addEventListener('keydown', key); canvas.addEventListener('blur', blur);
  return () => {
    cancelHover();
    canvas.removeEventListener('wheel', wheel); canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', cancel); canvas.removeEventListener('pointerleave', leave);
    canvas.removeEventListener('lostpointercapture', lostCapture);
    canvas.removeEventListener('keydown', key); canvas.removeEventListener('blur', blur);
  };
}
