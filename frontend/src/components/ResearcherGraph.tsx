import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GraphCamera, GraphData } from '../researcherGraph';
import { getGraphScene } from '../graph/scene';
import { GraphCanvasRenderer } from '../graph/canvas';
import { attachGraphInteractions } from '../graph/interactions';

export const ResearcherGraph = memo(function ResearcherGraph({ nodes, edges, matches }: GraphData & { matches?: Set<string> }) {
  const scene = useMemo(() => getGraphScene(nodes, edges), [nodes, edges]);
  const highlighted = useMemo(() => matches || new Set(nodes.filter(node => node.matched).map(node => node.id)), [nodes, matches]);
  const matchesRef = useRef(highlighted);
  matchesRef.current = highlighted;
  const camera = useRef<GraphCamera>({ zoom: 1, x: 480, y: 320 });
  const stage = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<GraphCanvasRenderer | null>(null);
  const zoomOut = useRef<HTMLButtonElement>(null), zoomIn = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  useLayoutEffect(() => {
    if (!stage.current || !base.current || !overlay.current) return;
    const engine = new GraphCanvasRenderer(scene, base.current, overlay.current, camera, {
      hover: setHovered, select: setSelected,
      zoom: zoom => { if (zoomOut.current) zoomOut.current.disabled = zoom <= 1; if (zoomIn.current) zoomIn.current.disabled = zoom >= 4; },
    }, window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    renderer.current = engine;
    engine.setMatches(matchesRef.current);
    const detach = attachGraphInteractions(overlay.current, engine);
    const box = stage.current;
    const resize = () => { const rect = box.getBoundingClientRect(); engine.resize(rect.width, rect.height); };
    const observer = new ResizeObserver(resize);
    observer.observe(box); window.addEventListener('resize', resize); resize();
    return () => { observer.disconnect(); window.removeEventListener('resize', resize); detach(); engine.dispose(); renderer.current = null; };
  }, [scene]);
  useEffect(() => { renderer.current?.setMatches(highlighted); }, [highlighted]);
  const focus = hovered ? scene.byId.get(hovered) : undefined;
  const groups = scene.clusters.filter(cluster => !cluster.isolated).length;
  if (!nodes.length) return <div className="empty-state"><h2>No researchers yet</h2><p>The graph will appear as researchers join.</p></div>;
  return <section className="researcher-network" aria-label="Researcher collaboration graph">
    <div className="researcher-graph-toolbar">
      <p role="status">{highlighted.size} of {nodes.length} researchers highlighted · {scene.edges.length} connections · {groups} groups</p>
      <div className="researcher-graph-controls" role="group" aria-label="Graph zoom">
        <button ref={zoomOut} type="button" aria-label="Zoom out" disabled={camera.current.zoom <= 1} onClick={() => renderer.current?.updateCamera(current => current.zoom <= 1.5 ? { zoom: 1, x: 480, y: 320 } : { ...current, zoom: current.zoom - 0.5 })}>−</button>
        <button type="button" onClick={() => renderer.current?.updateCamera(() => ({ zoom: 1, x: 480, y: 320 }))}>Reset</button>
        <button ref={zoomIn} type="button" aria-label="Zoom in" disabled={camera.current.zoom >= 4} onClick={() => renderer.current?.updateCamera(current => ({ ...current, zoom: Math.min(4, current.zoom + 0.5) }))}>+</button>
      </div>
    </div>
    <p className="researcher-graph-help" id="researcher-graph-help">Groups share research records. Filters dim nonmatches. Scroll to zoom; drag to pan. Click to select, or Shift-click to select several researchers.{nodes.length > 400 && ' Large networks start with community summaries; click a group to expand it.'}</p>
    <span className="sr-only" id="researcher-graph-keyboard">Use arrow keys to explore researchers, Enter or Space to select, Escape to clear, plus and minus to zoom, and zero to reset. Open profiles using the links below the graph.</span>
    <div ref={stage} className="researcher-network-stage">
      <canvas ref={base} className="researcher-network-canvas" aria-hidden="true"/>
      <canvas ref={overlay} className="researcher-network-canvas researcher-network-interaction" tabIndex={0} role="img" aria-label="Researchers connected and grouped by shared records" aria-describedby="researcher-graph-help researcher-graph-keyboard">
        Your browser needs Canvas support to display the network. Use the card view to browse researchers.
      </canvas>
    </div>
    <div className="researcher-graph-details">
      <p className="researcher-graph-focus" role="status" aria-live="polite">{focus ? `${focus.name} (@${focus.id}) · ${scene.adjacency.get(focus.id)?.size || 0} collaborators` : 'Hover or zoom in to see researcher names.'}</p>
      {!!selected.length && <div className="researcher-graph-selection" aria-label="Selected researchers">
        {selected.slice(0, 20).map(id => { const node = scene.byId.get(id); return node && <a key={id} href={node.url}>{node.name} — View profile</a>; })}
        {selected.length > 20 && <span>and {selected.length - 20} more selected</span>}
        <button type="button" className="catalog-filter-reset" onClick={() => renderer.current?.setSelected([])}>Clear selection</button>
      </div>}
    </div>
    {!edges.length && <p className="researcher-graph-help">No shared records yet. All current researchers are shown.</p>}
  </section>;
});
