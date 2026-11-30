import { catalogLabels, type CatalogEntry, type CatalogKind } from '../catalog';
import { formatDate } from '../dates';

export function CatalogCard({ entry, kind }: { entry: CatalogEntry; kind: CatalogKind }) {
  const labels = catalogLabels[kind];
  return <article className="model-card">
    <h3><a href={entry.detail_url}>{entry.title}</a></h3>
    <p className="model-description">{entry.description}</p>
    <div className="model-specs"><span>{entry.category}</span><span>{entry.format}</span></div>
    <ul className="tags" aria-label={`${kind === 'models' ? labels.singular : labels.singular.toLowerCase()} tags`}>{entry.tags.map(tag => <li key={tag}>{tag}</li>)}</ul>
    <p className="model-updated">Updated <time dateTime={entry.updated}>{formatDate(entry.updated)}</time></p>
  </article>;
}
