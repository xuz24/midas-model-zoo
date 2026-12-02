import assert from 'node:assert/strict';
import test from 'node:test';
import { directorySearch, filterResearchers, readDirectoryState, researcherFacets, toggleFacet } from '../src/researchers.ts';

const users = [
  { id: '101', username: 'alice', name: 'Alice', institution: 'Michigan', role: 'Professor', bio: 'Studies archives', tags: ['Climate', 'History'], created_at: '2026-01-01', url: '/user/alice', avatar_url: null },
  { id: '102', username: 'bob', name: 'Bob', institution: 'Michigan', role: 'Student', bio: 'Health research', tags: ['Health'], created_at: '2026-02-01', url: '/user/bob', avatar_url: null },
  { id: '103', username: 'carol', name: 'Carol', institution: 'Stanford', role: 'Professor', bio: 'Climate science', tags: ['Climate'], created_at: '2026-03-01', url: '/user/carol', avatar_url: null },
];
const ids = state => filterResearchers(users, state).map(user => user.username);

test('multiple facet selections match any selected value and combine across groups', () => {
  const state = readDirectoryState('?tag=Climate&tag=Health');
  assert.deepEqual(ids(state), ['alice', 'bob', 'carol']);
  assert.deepEqual(ids({ ...state, institution: ['Michigan'] }), ['alice', 'bob']);
  assert.deepEqual(ids({ ...state, institution: ['Michigan'], role: ['Professor'] }), ['alice']);
  assert.deepEqual(ids({ ...state, tag: ['Clim'] }), []);
  assert.deepEqual(toggleFacet(['Climate', 'Health'], 'climate'), ['Health']);
  assert.deepEqual(toggleFacet(['Health'], 'Climate'), ['Health', 'Climate']);
});

test('text search combines with tags in graph view and clearing search preserves filters', () => {
  const state = readDirectoryState('?view=graph&tag=Climate&q=archives');
  assert.deepEqual(ids(state), ['alice']);
  assert.deepEqual(ids({ ...state, query: '  CAROL ' }), ['carol']);
  assert.deepEqual(ids({ ...state, query: '' }), ['alice', 'carol']);
  assert.deepEqual(ids({ ...state, query: 'Health' }), []);
  assert.deepEqual(ids({ ...state, query: '%' }), []);
  assert.deepEqual(ids({ ...state, view: 'cards' }), ids(state));
});

test('URL state preserves repeated tags, search, view, sorting, and pagination for restoration', () => {
  const state = readDirectoryState('?tag=Climate&tag=Health&tag=CLIMATE&institution=Michigan&q=research&view=graph&sort=joined');
  assert.equal(state.tag.length, 2);
  assert.deepEqual(readDirectoryState(directorySearch(state)), state);
  const cards = { ...state, view: 'cards', page: 2 };
  assert.deepEqual(readDirectoryState(directorySearch(cards)), cards);
  assert.deepEqual(ids(readDirectoryState('?sort=joined')), ['carol', 'bob', 'alice']);
});

test('facet counts reflect whole values and keep selected unknown tags removable', () => {
  assert.deepEqual(researcherFacets(users, 'tag', ['Missing']), [
    { value: 'Climate', count: 2 }, { value: 'Health', count: 1 }, { value: 'History', count: 1 }, { value: 'Missing', count: 0 },
  ]);
});
