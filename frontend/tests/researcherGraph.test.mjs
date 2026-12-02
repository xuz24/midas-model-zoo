import assert from 'node:assert/strict';
import test from 'node:test';
import { graphCommunities, graphEdgePaths, layoutGraph, projectGraph } from '../src/researcherGraph.ts';

const nodes = Array.from({ length: 35 }, (_, i) => ({ id: `person${i}`, name: `Person ${i}`, username: `user${i}`, url: `/user/person${i}`, matched: true }));
const edges = [{ source: 'person0', target: 'person1', count: 2 }];

test('graph keeps all nodes including isolated researchers within the viewport', () => {
  assert.deepEqual(layoutGraph([], []), []);
  for (const group of [nodes.slice(0, 1), nodes]) {
    const points = layoutGraph(group, edges);
    assert.deepEqual(points.map(p => p.id), group.map(n => n.id));
    assert.ok(points.every(p => Number.isFinite(p.x) && p.x >= 55 && p.x <= 905 && Number.isFinite(p.y) && p.y >= 40 && p.y <= 580));
  }
});

test('muting filtered nodes never changes the network layout', () => {
  const positions = points => points.map(({ id, x, y }) => ({ id, x, y }));
  assert.deepEqual(positions(layoutGraph(nodes, edges)), positions(layoutGraph(nodes.map(node => ({ ...node, matched: false })), edges)));
});

function clusteredNetwork() {
  const nodes = Array.from({ length: 122 }, (_, i) => ({ id: `researcher${String(i).padStart(3, '0')}`, name: `Researcher ${i}`, username: `user${i}`, url: `/user/researcher${i}`, matched: true }));
  const edges = [];
  for (let group = 0; group < 12; group++) {
    for (let a = 0; a < 10; a++) for (let b = a + 1; b < 10; b++) {
      edges.push({ source: nodes[group * 10 + a].id, target: nodes[group * 10 + b].id, count: 3 });
    }
    if (group) edges.push({ source: nodes[group * 10].id, target: nodes[(group - 1) * 10].id, count: 1 });
  }
  return { nodes, edges };
}

test('shared-record communities remain distinct despite connections between groups', () => {
  const { nodes, edges } = clusteredNetwork();
  const groups = graphCommunities(nodes, edges);
  const groupIds = new Set();
  for (let group = 0; group < 12; group++) {
    const ids = nodes.slice(group * 10, (group + 1) * 10).map(node => groups.get(node.id));
    assert.equal(new Set(ids).size, 1);
    groupIds.add(ids[0]);
  }
  assert.equal(groupIds.size, 12);
  const points = layoutGraph(nodes, edges);
  assert.equal(points.length, nodes.length);
  assert.equal(points.filter(point => point.isolated).length, 2);
  assert.equal(new Set(points.filter(point => !point.isolated).map(point => point.cluster)).size, 12);
});

test('batched drawing preserves all edges and dims precisely the nonmatching connections', () => {
  const { nodes, edges } = clusteredNetwork();
  const points = layoutGraph(nodes, edges);
  const matches = new Set(nodes.slice(0, 10).map(node => node.id));
  const paths = graphEdgePaths(points, edges, matches, null);
  assert.equal(paths.reduce((sum, path) => sum + path.count, 0), edges.length);
  assert.equal(paths.filter(path => !path.muted).reduce((sum, path) => sum + path.count, 0), 45);
  assert.ok(paths.length < 10);
  assert.ok(paths.some(path => path.bridge));
  const focused = graphEdgePaths(points, edges, matches, nodes[0].id);
  assert.equal(focused.filter(path => !path.muted).reduce((sum, path) => sum + path.count, 0), 9);
});

test('zoom changes positions and edge endpoints without changing community membership', () => {
  const { nodes, edges } = clusteredNetwork();
  const layout = layoutGraph(nodes, edges);
  const zoomed = projectGraph(layout, { x: 480, y: 320, zoom: 2 });
  layout.forEach((node, i) => {
    assert.equal(zoomed[i].cluster, node.cluster);
    assert.equal(zoomed[i].x - 480, (node.x - 480) * 2);
    assert.equal(zoomed[i].y - 320, (node.y - 320) * 2);
  });
  const visibleEdges = graphEdgePaths(zoomed, edges, new Set(nodes.map(node => node.id)), null);
  assert.equal(visibleEdges.reduce((sum, path) => sum + path.count, 0), edges.length);
});

test('force layouts respect shared-record weight and never mutate source graph data', () => {
  const nodes = ['a', 'b', 'c'].map(id => ({ id, name: id, url: `/user/${id}`, matched: true }));
  const edges = [{ source: 'a', target: 'b', count: 1 }, { source: 'a', target: 'c', count: 1 }, { source: 'b', target: 'c', count: 1 }];
  const original = JSON.stringify({ nodes, edges });
  const normal = layoutGraph(nodes, edges);
  const strong = layoutGraph(nodes, edges.map((edge, i) => ({ ...edge, count: i === 0 ? 100 : 1 })));
  const distance = points => Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  assert.ok(distance(strong) < distance(normal));
  assert.equal(JSON.stringify({ nodes, edges }), original);
});

test('cached final coordinates survive metadata, filter, and input-order changes', () => {
  const { nodes, edges } = clusteredNetwork();
  const points = new Map(layoutGraph(nodes, edges).map(point => [point.id, point]));
  const updated = layoutGraph(nodes.toReversed().map(node => ({ ...node, name: 'Renamed', matched: false })), edges.toReversed());
  for (const point of updated) {
    assert.equal(point.name, 'Renamed');
    assert.equal(point.matched, false);
    assert.equal(point.x, points.get(point.id).x);
    assert.equal(point.y, points.get(point.id).y);
    assert.equal(point.cluster, points.get(point.id).cluster);
  }
});

test('cross-community records bring connected community centers closer', () => {
  const nodes = Array.from({ length: 12 }, (_, i) => ({ id: `x${i}`, name: `Person ${i}`, username: `user${i}`, url: '/', matched: true }));
  const edges = [];
  for (let group = 0; group < 2; group++) for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) {
    edges.push({ source: nodes[group * 6 + a].id, target: nodes[group * 6 + b].id, count: 3 });
  }
  const centerDistance = points => {
    const centers = [points.slice(0, 6), points.slice(6)].map(group => ({ x: group.reduce((sum, node) => sum + node.x, 0) / group.length,
      y: group.reduce((sum, node) => sum + node.y, 0) / group.length }));
    return Math.hypot(centers[0].x - centers[1].x, centers[0].y - centers[1].y);
  };
  const disconnected = layoutGraph(nodes, edges);
  const connected = layoutGraph(nodes, [...edges, { source: 'x0', target: 'x6', count: 1 }]);
  assert.equal(new Set(connected.map(node => node.cluster)).size, 2);
  assert.ok(centerDistance(connected) < centerDistance(disconnected));
});
