import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutGraph } from '../src/researcherGraph.ts';

const nodes = Array.from({ length: 35 }, (_, i) => ({ id: `person${i}`, name: `Person ${i}`, url: `/user/person${i}`, matched: true }));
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
