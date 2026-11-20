import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { versionsOptions } from './versions.ts';

/**
 * The Dataset step: the job's published versions and what can be done with them. The workspace with every tool
 * and the outputs made from a version replaces this page; until then it lists the versions and opens Train.
 */
export function DatasetPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const navigate = useNavigate();
  const versions = useQuery(versionsOptions(api, jobId));

  if (versions.isPending) return <Skeleton shape="lines" count={4} label="Loading versions" />;
  const items = versions.data?.items ?? [];
  return (
    <section className="panel" aria-label="Dataset versions">
      <h2 className="panel-heading">Dataset</h2>
      {items.length === 0 ? (
        <p className="empty-hint">
          Nothing is published yet. <Link to="/jobs/$jobId/publish" params={{ jobId }}>Publish a version</Link> to train a model on it.
        </p>
      ) : (
        <ul className="dataset-version-list">
          {items.map((version) => (
            <li key={version.versionId}>
              <strong>{version.name}</strong>{' '}
              <span className="muted">
                {version.state === 'ready' ? `${version.frameCount} frames` : version.state === 'publishing' ? 'publishing…' : (version.error ?? 'failed')}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="trackfix-run-actions">
        <Button variant="primary" disabled={!items.some((v) => v.state === 'ready')} onClick={() => void navigate({ to: '/jobs/$jobId/train', params: { jobId } })}>
          Train a model
        </Button>
        <Button onClick={() => void navigate({ to: '/jobs/$jobId/publish', params: { jobId } })}>Publish a new version</Button>
      </div>
    </section>
  );
}
