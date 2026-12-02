import { useEffect, useMemo, useState } from 'react';
import { CatalogHeading } from './CatalogHeading';
import { SearchBar } from './SearchBar';
import { Pagination } from './Pagination';
import { ResearcherGraph } from './ResearcherGraph';
import { paginate } from '../pagination';
import type { GraphEdge } from '../researcherGraph';
import { directorySearch, facetKeys, filterResearchers, readDirectoryState, researcherFacets, toggleFacet, type DirectoryState, type Researcher } from '../researchers';

function ResearcherCard({ user }: { user: Researcher }) {
  return <article className="model-card researcher-card">
    <div className="researcher-card-identity">
      <div className="profile-avatar" aria-hidden="true"><span>{user.name.slice(0, 1).toUpperCase()}</span>
        {user.avatar_url && <img src={user.avatar_url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
          onLoad={event => event.currentTarget.classList.add('is-loaded')} onError={event => event.currentTarget.classList.remove('is-loaded')}/>}
      </div>
      <div><h2><a href={user.url}>{user.name}</a></h2><p>@{user.username}</p></div>
    </div>
    {user.role && <p className="researcher-card-role">{user.role}</p>}
    {user.institution && <p className="researcher-card-affiliation">{user.institution}</p>}
    {user.bio && <p className="researcher-card-bio">{user.bio.length > 180 ? `${user.bio.slice(0, 177)}…` : user.bio}</p>}
    {!!user.tags.length && <ul className="profile-tags" aria-label="Research interests">{user.tags.slice(0, 4).map(tag => <li key={tag}>{tag}</li>)}{user.tags.length > 4 && <li>+{user.tags.length - 4} more</li>}</ul>}
  </article>;
}

export function ResearcherDirectory({ researchers, edges }: { researchers: Researcher[]; edges: GraphEdge[] }) {
  const [state, setState] = useState(() => readDirectoryState(window.location.search));
  const [graphVisited, setGraphVisited] = useState(state.view === 'graph');
  useEffect(() => { if (state.view === 'graph') setGraphVisited(true); }, [state.view]);
  useEffect(() => {
    const restore = () => setState(readDirectoryState(window.location.search));
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);
  const update = (changes: Partial<DirectoryState>, replace = false) => {
    const next = { ...state, page: 1, ...changes };
    const search = directorySearch(next);
    const url = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`;
    if (replace) window.history.replaceState(null, '', url); else window.history.pushState(null, '', url);
    setState(next);
  };
  const filtered = useMemo(() => filterResearchers(researchers, state), [researchers, state]);
  const matches = useMemo(() => new Set(filtered.map(user => user.id)), [filtered]);
  const nodes = useMemo(() => researchers.map(user => ({ id: user.id, username: user.username, name: user.name, url: user.url, matched: true })), [researchers]);
  const pagination = paginate(filtered, state.page);
  const hasFilters = !!(state.query || facetKeys.some(key => state[key].length));
  const clear = () => update({ query: '', tag: [], institution: [], role: [] });
  return <>
    <header className="model-results-heading">
      <form role="search" onSubmit={event => event.preventDefault()}>
        <CatalogHeading title="Researchers" titleId="researchers-title" count={`${filtered.length} of ${researchers.length}`}
          countLabel={`${filtered.length} researchers${hasFilters ? ' matching filters' : ''}`}
          search={<SearchBar value={state.query} onChange={query => update({ query }, true)} name="q" maxLength={200}
            label="Search researchers by name, username, university, or research interest" placeholder="Search researchers…" helpId="researcher-search-help"/>}
          sort={<label className="catalog-sort">Sort by <select value={state.sort} onChange={event => update({ sort: event.target.value === 'joined' ? 'joined' : 'name' })}><option value="name">Name (A–Z)</option><option value="joined">Recently joined</option></select></label>}/>
      </form>
      <span className="sr-only" id="researcher-search-help">Search names, affiliations, roles, biographies, and interest tags. Results update as you type.</span>
    </header>
    <aside className="catalog-filter-sidebar" aria-label="Filter researchers">
      <div className="researcher-filter-heading"><h2>Filters</h2>
        <button className="researcher-view-toggle" type="button" role="switch" aria-checked={state.view === 'graph'} aria-label="Graph view"
          onClick={() => update({ view: state.view === 'graph' ? 'cards' : 'graph' })}><span>Graph</span><span className="researcher-toggle-track" aria-hidden="true"/></button>
      </div>
      {facetKeys.map(key => {
        const label = { tag: 'Tags', institution: 'Institutions', role: 'Roles' }[key];
        return <div className="catalog-filter-group" role="group" aria-label={`Filter by ${label.toLowerCase()}`} key={key}>
          <h3>{label}</h3><div className="catalog-filter-tags">
            <button type="button" aria-pressed={!state[key].length} onClick={() => update({ [key]: [] })}>All <span>{researchers.length}</span></button>
            {researcherFacets(researchers, key, state[key]).map(option => <button key={option.value} type="button"
              aria-pressed={state[key].some(value => value.toLowerCase() === option.value.toLowerCase())}
              onClick={() => update({ [key]: toggleFacet(state[key], option.value) })}>{option.value} <span>{option.count}</span></button>)}
          </div>
        </div>;
      })}
      {hasFilters && <button type="button" className="catalog-filter-reset" onClick={clear}>Clear filters</button>}
    </aside>
    <div className="catalog-results">
      {(graphVisited || state.view === 'graph') && <div hidden={state.view !== 'graph'}><ResearcherGraph nodes={nodes} edges={edges} matches={matches}/></div>}
      {state.view === 'cards' && <>
        <div className="model-grid">{pagination.items.map(user => <ResearcherCard user={user} key={user.id}/>)}</div>
        <Pagination {...pagination} onChange={page => update({ page })}/>
        {!filtered.length && <div className="empty-state"><h2>{hasFilters ? 'No researchers found' : 'The community is growing'}</h2>
          <p>{hasFilters ? 'Try a different name or clear your filters.' : 'Researcher profiles will appear here as people join.'}</p>
          {hasFilters && <button type="button" className="button button-secondary" onClick={clear}>Browse all researchers</button>}
        </div>}
      </>}
    </div>
  </>;
}
