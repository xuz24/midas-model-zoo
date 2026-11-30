import { useEffect, useMemo, useRef, useState } from 'react';
import { layoutGraph, type GraphData } from '../researcherGraph';

export function ResearcherGraph({ nodes, edges, matches }: GraphData & { matches?: Set<string> }) {
  const layout = useMemo(() => layoutGraph(nodes, edges), [nodes, edges]);
  const [camera, setCamera] = useState({ zoom: 1, x: 480, y: 320 });
  const { zoom } = camera;
  // Project positions into a fixed viewport so glyphs and labels never scale.
  const points = useMemo(() => layout.map(node => ({ ...node,
    x: 480 + (node.x - camera.x) * camera.zoom,
    y: 320 + (node.y - camera.y) * camera.zoom,
  })), [layout, camera]);
  const byId = useMemo(() => new Map(points.map(node => [node.id, node])), [points]);
  const graphBox = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = graphBox.current;
    if (!box) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? box.clientHeight : 1);
      setCamera(current => {
        const nextZoom = Math.max(1, Math.min(4, current.zoom * Math.exp(-Math.max(-150, Math.min(150, delta)) * 0.002)));
        return nextZoom === 1 ? { zoom: 1, x: 480, y: 320 } : { ...current, zoom: nextZoom };
      });
    };
    // A native non-passive listener keeps wheel gestures inside the graph.
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, [nodes.length]);
  const [active, setActive] = useState<string | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelHover = () => {
    if (hoverTimer.current !== null) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };
  useEffect(() => () => cancelHover(), []);
  const enterNode = (id: string) => {
    cancelHover();
    hoverTimer.current = setTimeout(() => {
      setActive(id);
      hoverTimer.current = null;
    }, 200);
  };
  const leaveNode = () => { cancelHover(); setActive(null); };
  const neighbors = new Set(edges.flatMap(edge => edge.source === active ? [edge.target] : edge.target === active ? [edge.source] : []));
  const width = 960 / zoom, height = 640 / zoom;
  const isMatched = (id: string) => matches ? matches.has(id) : !!byId.get(id)?.matched;
  const matching = nodes.filter(node => isMatched(node.id)).length;
  if (!nodes.length) return <div className="empty-state"><h2>No researchers yet</h2><p>The graph will appear as researchers join.</p></div>;
  return <section ref={graphBox} className="researcher-network" aria-label="Researcher collaboration graph">
    <div className="researcher-graph-toolbar">
      <p role="status">{matching} of {nodes.length} researchers highlighted · {edges.length} connections</p>
      <div className="researcher-graph-controls" role="group" aria-label="Graph zoom">
        <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setCamera(current => current.zoom <= 1.5 ? { zoom: 1, x: 480, y: 320 } : { ...current, zoom: current.zoom - 0.5 })}>−</button>
        <button type="button" onClick={() => setCamera({ zoom: 1, x: 480, y: 320 })}>Reset</button>
        <button type="button" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setCamera(current => ({ ...current, zoom: Math.min(4, current.zoom + 0.5) }))}>+</button>
      </div>
    </div>
    <p className="researcher-graph-help" id="researcher-graph-help">Lines connect researchers credited on a shared record. Filters dim nonmatches. Select a researcher to open their profile. Scroll to zoom; drag to pan when zoomed in.</p>
    <svg className="researcher-network-svg" viewBox="0 0 960 640" aria-labelledby="network-title" aria-describedby="researcher-graph-help"
      onPointerDown={event => {
        if (zoom > 1 && !(event.target as Element).closest('a')) event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={event => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        const scale = Math.max(width / bounds.width, height / bounds.height);
        const dx = event.movementX * scale, dy = event.movementY * scale;
        setCamera(current => ({ ...current, x: current.x - dx, y: current.y - dy }));
      }} onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}>
      <title id="network-title">Researchers connected by shared research records</title>
      <g className="researcher-network-edges">
        {edges.map(edge => {
          const source = byId.get(edge.source), target = byId.get(edge.target);
          if (!source || !target) return null;
          const muted = !isMatched(source.id) || !isMatched(target.id) || (active !== null && edge.source !== active && edge.target !== active);
          return <line key={`${edge.source}-${edge.target}`} x1={source.x} y1={source.y} x2={target.x} y2={target.y}
            className={muted ? 'is-muted' : ''} strokeWidth={Math.min(5, 1 + Math.log2(edge.count))}>
            <title>{source.name} and {target.name}: {edge.count} shared record{edge.count === 1 ? '' : 's'}</title>
          </line>;
        })}
      </g>
      {points.map(node => <a key={node.id} href={node.url} aria-label={`${node.name} (@${node.id})${isMatched(node.id) ? '' : ', does not match filters'}`}
        className={`researcher-network-node${active === node.id ? ' is-active' : ''}${!isMatched(node.id) || (active !== null && active !== node.id && !neighbors.has(node.id)) ? ' is-muted' : ''}`}
        onMouseEnter={() => enterNode(node.id)} onMouseLeave={leaveNode}
        onFocus={() => { cancelHover(); setActive(node.id); }} onBlur={leaveNode}>
        <title>{node.name} (@{node.id})</title>
        <circle cx={node.x} cy={node.y} r="10"/>
        <text x={node.x} y={node.y + 25} textAnchor="middle">{node.name.length > 21 ? `${node.name.slice(0, 20)}…` : node.name}</text>
      </a>)}
    </svg>
    {!edges.length && <p className="researcher-graph-help">No shared records yet. All current researchers are shown.</p>}
  </section>;
}
