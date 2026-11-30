export type GraphNode = { id: string; name: string; url: string; matched: boolean };
export type GraphEdge = { source: string; target: string; count: number };
export type GraphData = { nodes: GraphNode[]; edges: GraphEdge[] };

// Layout depends on identities and connections, never on the active filters.
export function layoutGraph(nodes: GraphNode[], edges: GraphEdge[]) {
  const points = nodes.map((node, i) => {
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    const radius = Math.sqrt((i + 0.5) / Math.max(nodes.length, 1));
    return { ...node, x: 480 + Math.cos(angle) * radius * 390, y: 320 + Math.sin(angle) * radius * 240 };
  });
  const indices = new Map(points.map((node, i) => [node.id, i]));
  const links = edges.flatMap(edge => {
    const source = indices.get(edge.source), target = indices.get(edge.target);
    return source === undefined || target === undefined ? [] : [{ source, target }];
  });
  // Bound the iteration budget for larger directories while retaining every node.
  const iterations = Math.max(12, Math.min(160, Math.floor(40000 / Math.max(points.length, 1))));
  for (let step = 0; step < iterations; step++) {
    const forces = points.map(node => ({ x: (480 - node.x) * 0.012, y: (320 - node.y) * 0.012 }));
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const dx = points[i].x - points[j].x, dy = points[i].y - points[j].y;
        const distance = Math.max(Math.hypot(dx, dy), 1);
        const force = 1600 / (distance * distance);
        const fx = dx / distance * force, fy = dy / distance * force;
        forces[i].x += fx; forces[i].y += fy;
        forces[j].x -= fx; forces[j].y -= fy;
      }
    }
    for (const { source, target } of links) {
      const dx = points[target].x - points[source].x, dy = points[target].y - points[source].y;
      const distance = Math.max(Math.hypot(dx, dy), 1);
      const force = (distance - 100) * 0.025;
      const fx = dx / distance * force, fy = dy / distance * force;
      forces[source].x += fx; forces[source].y += fy;
      forces[target].x -= fx; forces[target].y -= fy;
    }
    const cooling = 1 - step / iterations * 0.8;
    points.forEach((node, i) => {
      node.x = Math.max(55, Math.min(905, node.x + Math.max(-8, Math.min(8, forces[i].x)) * cooling));
      node.y = Math.max(40, Math.min(580, node.y + Math.max(-8, Math.min(8, forces[i].y)) * cooling));
    });
  }
  return points;
}
