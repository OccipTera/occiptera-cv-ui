import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { Badge } from '@/shared/ui/Badge.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { Breadcrumb } from '../Breadcrumb.tsx';
import { datasetOptions, datasetVersionOptions } from '../queries.ts';
import { OPTIONS } from './registry.ts';

/**
 * "Use this dataset": one card per thing you can do with the version, in registry order. A card for an option that is
 * not built yet says so; its page is a preview that cannot start anything.
 */
export function OptionsPage() {
  const { datasetId, versionId } = useParams({ strict: false }) as { datasetId: string; versionId: string };
  const api = useApi();
  const dataset = useQuery(datasetOptions(api, datasetId));
  const version = useQuery(datasetVersionOptions(api, datasetId, versionId));

  if (dataset.isPending || version.isPending) return <Skeleton shape="lines" count={3} label="Loading options" />;
  if (!dataset.data) return <p className="empty-hint">This dataset could not be opened.</p>;

  return (
    <section className="view" aria-label="Use this dataset">
      <Breadcrumb datasetId={datasetId} versionId={versionId} />
      <div className="dataset-path-toolbar">
        <div>
          <p className="dataset-path-eyebrow">USE DATASET</p>
          <h2 className="dataset-path-title">
            Use {dataset.data.name} {version.data?.name ?? versionId}
          </h2>
        </div>
      </div>
      <ul className="opt-cards" aria-label="Options">
        {OPTIONS.map((option) => (
          <li key={option.id}>
            <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId, versionId, optionId: option.id }} className="opt-card">
              <span className="opt-card-title">{option.title}</span>
              <span className="muted opt-card-description">{option.description}</span>
              {option.status === 'soon' ? <Badge tone="neutral">Coming soon</Badge> : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
