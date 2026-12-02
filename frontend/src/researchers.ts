export type Researcher = {
  id: string; username: string; name: string; institution: string; role: string; bio: string;
  tags: string[]; avatar_url: string | null; created_at: string; url: string;
};
export type DirectoryState = {
  query: string; tag: string[]; institution: string[]; role: string[];
  sort: 'name' | 'joined'; view: 'cards' | 'graph'; page: number;
};
export const facetKeys = ['tag', 'institution', 'role'] as const;
const normalize = (value: string) => value.trim().toLowerCase();
export function readDirectoryState(search: string): DirectoryState {
  const params = new URLSearchParams(search);
  const values = (key: string) => [...new Map(params.getAll(key).filter(value => value.trim()).map(value => [normalize(value), value.trim().slice(0, 255)])).values()];
  return { query: (params.get('q') || '').slice(0, 200), tag: values('tag'), institution: values('institution'), role: values('role'),
    sort: params.get('sort') === 'joined' ? 'joined' : 'name', view: params.get('view') === 'graph' ? 'graph' : 'cards',
    page: Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1) };
}
export function directorySearch(state: DirectoryState) {
  const params = new URLSearchParams();
  if (state.query) params.set('q', state.query);
  for (const key of facetKeys) for (const value of state[key]) params.append(key, value);
  if (state.sort !== 'name') params.set('sort', state.sort);
  if (state.view === 'graph') params.set('view', 'graph');
  if (state.page > 1 && state.view !== 'graph') params.set('page', String(state.page));
  return params.toString();
}
export function toggleFacet(values: string[], value: string) {
  return values.some(item => normalize(item) === normalize(value))
    ? values.filter(item => normalize(item) !== normalize(value)) : [...values, value];
}
export function filterResearchers(researchers: Researcher[], state: DirectoryState) {
  const query = normalize(state.query);
  return researchers.filter(user => {
    if (query && ![user.name, user.username, user.institution, user.role, user.bio, user.tags.join(', ')].some(value => normalize(value).includes(query))) return false;
    return facetKeys.every(key => !state[key].length || state[key].some(value =>
      (key === 'tag' ? user.tags : [user[key]]).some(item => normalize(item) === normalize(value))));
  }).sort((a, b) => {
    if (state.sort === 'joined' && a.created_at !== b.created_at) return b.created_at.localeCompare(a.created_at);
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.username.localeCompare(b.username);
  });
}
export function researcherFacets(researchers: Researcher[], key: typeof facetKeys[number], selected: string[]) {
  const options = new Map<string, { value: string; count: number }>();
  for (const user of researchers) {
    const values = key === 'tag' ? user.tags : [user[key]];
    for (const [normalized, value] of new Map(values.filter(value => value.trim()).map(value => [normalize(value), value.trim()]))) {
      const option = options.get(normalized) || { value, count: 0 };
      option.count++;
      options.set(normalized, option);
    }
  }
  for (const value of selected) if (!options.has(normalize(value))) options.set(normalize(value), { value, count: 0 });
  return [...options.values()].sort((a, b) => a.value.localeCompare(b.value));
}
