import assert from 'node:assert/strict';
import test from 'node:test';
import { getGraphScene, visibleNodes, viewportBounds, toScreen, toWorld, hitNode, hitCommunity, edgeInBounds } from '../src/graph/scene.ts';
import { drawBase, GraphCanvasRenderer } from '../src/graph/canvas.ts';
import { semanticZoom } from '../src/graph/detail.ts';

const nodes = Array.from({ length: 180 }, (_, i) => ({ id: `node${i}`, name: `Person ${i}`, username: `user${i}`, url: `/user/node${i}`, matched: true }));
const edges = nodes.slice(1).map((node, i) => ({ source: nodes[i].id, target: node.id, count: i % 4 + 1 }));
const scene = getGraphScene(nodes, edges);
const view = { width: 960, height: 640 };
const camera = { zoom: 1, x: 480, y: 320 };
function context() {
  const radii = [];
  return { radii, globalAlpha: 1, clearRect() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {}, fillText() {}, strokeText() {}, moveTo() {}, lineTo() {},
    arc(x, y, radius) { radii.push(radius); }, fillRect() {}, save() {}, restore() {}, setTransform() {} };
}

test('scene cache survives new object identities and filter changes', () => {
  assert.equal(getGraphScene(nodes.map(node => ({ ...node, matched: false })), edges.map(edge => ({ ...edge }))), scene);
  assert.notEqual(getGraphScene(nodes, [...edges, { source: 'node0', target: 'node4', count: 3 }]), scene);
});

test('stable account IDs preserve graph geometry when usernames change', () => {
  const users = [
    { id: '101', username: 'alice', name: 'Alice', url: '/user/alice', matched: true },
    { id: '102', username: 'bob', name: 'Bob', url: '/user/bob', matched: true },
  ];
  const links = [{ source: '101', target: '102', count: 3 }];
  const original = getGraphScene(users, links);
  const renamed = getGraphScene(users.map(user => user.id === '101'
    ? { ...user, username: 'alice_new', url: '/user/alice_new' } : user), links);
  assert.equal(renamed.edges.length, 1);
  assert.equal(renamed.byId.get('101').username, 'alice_new');
  assert.equal(renamed.byId.get('101').url, '/user/alice_new');
  const geometry = scene => scene.points.map(({ id, x, y }) => ({ id, x, y }));
  assert.deepEqual(geometry(renamed), geometry(original));
  const updatedLabel = getGraphScene(users.map(user => ({ ...user, username: 'updated' })), links);
  assert.equal(updatedLabel.byId.get('101').username, 'updated');
});

test('quadtree culling agrees with a full scan and hit radii remain fixed at every zoom', () => {
  for (const zoom of [1, 2, 4]) {
    const camera = { zoom, x: 300, y: 250 };
    const bounds = viewportBounds(camera, view, 10);
    const expected = scene.points.filter(node => node.x >= bounds.left && node.x <= bounds.right && node.y >= bounds.top && node.y <= bounds.bottom);
    assert.deepEqual(visibleNodes(scene, bounds).map(node => node.id).sort(), expected.map(node => node.id).sort());
    const one = getGraphScene([nodes[0]], []), point = toScreen(one.points[0], camera, view);
    assert.equal(hitNode(one, { x: point.x + 11, y: point.y }, camera, view)?.id, 'node0');
    assert.equal(hitNode(one, { x: point.x + 13, y: point.y }, camera, view), undefined);
    const back = toWorld(point, camera, view);
    assert.ok(Math.abs(back.x - one.points[0].x) < 1e-8 && Math.abs(back.y - one.points[0].y) < 1e-8);
  }
});

test('edge culling includes crossing segments with both endpoints offscreen', () => {
  const bounds = { left: 0, right: 10, top: 0, bottom: 10 };
  const edge = (x1, y1, x2, y2) => ({ source: { x: x1, y: y1 }, target: { x: x2, y: y2 }, bounds: { left: Math.min(x1, x2), right: Math.max(x1, x2), top: Math.min(y1, y2), bottom: Math.max(y1, y2) } });
  assert.equal(edgeInBounds(edge(-5, 5, 15, 5), bounds), true);
  assert.equal(edgeInBounds(edge(5, -5, 5, 15), bounds), true);
  assert.equal(edgeInBounds(edge(-5, -5, 15, 15), bounds), true);
  assert.equal(edgeInBounds(edge(-10, 5, 5, 20), bounds), false);
  assert.equal(edgeInBounds(edge(-5, -5, -1, -1), bounds), false);
  assert.equal(edgeInBounds(edge(-5, 0, 15, 0), bounds), true);
});

test('canvas nodes keep their pixel size as camera spacing changes', () => {
  const matches = new Set(nodes.map(node => node.id));
  for (const zoom of [1, 2, 4]) {
    const ctx = context();
    drawBase(ctx, scene, { ...camera, zoom }, view, matches);
    assert.ok(ctx.radii.length > 0);
    assert.ok(ctx.radii.every(radius => radius === 7));
  }
});

test('hover redraws only the interaction layer and the frame loop stops when idle', t => {
  const frames = new Map(); let next = 0;
  const originalRAF = globalThis.requestAnimationFrame, originalCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = callback => { frames.set(++next, callback); return next; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  t.after(() => {
    if (originalRAF) globalThis.requestAnimationFrame = originalRAF; else delete globalThis.requestAnimationFrame;
    if (originalCancel) globalThis.cancelAnimationFrame = originalCancel; else delete globalThis.cancelAnimationFrame;
  });
  const originalWindow = globalThis.window;
  globalThis.window = { devicePixelRatio: 1 };
  t.after(() => { if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow; });
  const ctx = context();
  const canvas = () => ({ width: 960, height: 640, getContext: () => ctx });
  const engine = new GraphCanvasRenderer(scene, canvas(), canvas(), { current: camera }, { hover() {}, select() {}, zoom() {} }, true);
  const flush = () => { const batch = [...frames.values()]; frames.clear(); batch.forEach(callback => callback(performance.now() + 300)); };
  engine.invalidate(true); flush();
  assert.equal(engine.stats.baseDraws, 1);
  engine.setHover('node0'); flush();
  assert.equal(engine.stats.baseDraws, 1);
  assert.equal(engine.stats.interactionDraws, 2);
  assert.equal(frames.size, 0);
  engine.setSelected(['node0']); flush();
  assert.equal(engine.stats.baseDraws, 1);
  engine.setMatches(new Set(['node0'])); flush();
  assert.equal(engine.stats.baseDraws, 2);
  engine.resize(0, 0);
  engine.setMatches(new Set(['node1']));
  assert.equal(frames.size, 0);
  engine.resize(960, 640, 1); flush();
  assert.equal(engine.stats.baseDraws, 3);
  engine.dispose();
});

test('large-network overview expands communities before revealing names without changing coordinates', () => {
  const nodes = Array.from({ length: 420 }, (_, i) => ({ id: `large${i}`, name: `Researcher ${i}`, username: `user${i}`, url: `/user/large${i}`, matched: true }));
  const edges = [];
  for (let group = 0; group < 28; group++) for (let a = 0; a < 15; a++) for (let b = a + 1; b < 15; b++) {
    edges.push({ source: nodes[group * 15 + a].id, target: nodes[group * 15 + b].id, count: 1 });
  }
  const scene = getGraphScene(nodes, edges), matches = new Set(nodes.map(node => node.id));
  assert.equal(semanticZoom(nodes.length, 1).communitiesOnly, true);
  assert.equal(semanticZoom(nodes.length, 2).communitiesOnly, false);
  assert.equal(semanticZoom(nodes.length, 3.5).labels, true);
  const ctx = context();
  ctx.roundRect = () => assert.fail('Community boundaries must not be drawn');
  const overview = drawBase(ctx, scene, camera, view, matches);
  assert.equal(overview.nodes, scene.clusters.length);
  assert.ok(ctx.radii.every(radius => radius === 14));
  const group = scene.clusters[0];
  assert.equal(hitCommunity(scene, toScreen(group, camera, view), camera, view)?.id, group.id);
  const node = scene.points[0];
  assert.equal(hitNode(scene, toScreen(node, camera, view), camera, view), undefined);
  const close = { zoom: 2, x: group.x, y: group.y };
  assert.equal(hitCommunity(scene, toScreen(group, close, view), close, view), undefined);
  assert.equal(hitNode(scene, toScreen(node, close, view), close, view)?.id, node.id);
  const detailed = context(); detailed.roundRect = ctx.roundRect;
  drawBase(detailed, scene, close, view, matches);
  assert.ok(detailed.radii.every(radius => radius === 7));
  assert.equal(getGraphScene(nodes, edges), scene);
});
