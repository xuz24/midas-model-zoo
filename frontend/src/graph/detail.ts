// Large networks start with communities; individual researchers and then names
// are revealed as the camera moves closer. Hover/selection labels remain immediate.
export function semanticZoom(nodeCount: number, zoom: number) {
  const labelZoom = nodeCount <= 50 ? 1 : Math.min(3.5, 2 + Math.max(0, Math.log2(nodeCount / 250)) * 0.3);
  return {
    communitiesOnly: nodeCount > 400 && zoom < 1.6,
    labels: zoom >= labelZoom,
    edgeOpacity: Math.min(1, 0.35 + (zoom - 1) * 0.3) / Math.sqrt(Math.max(1, nodeCount / 400)),
  };
}
