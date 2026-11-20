import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { relativeTime } from '@/shared/lib/format.ts';
import { Badge } from '@/shared/ui/Badge.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { libraryDatasetsOptions } from './queries.ts';

/** The Datasets library: one row per published dataset, newest first, each opening its own page. */
export function DatasetsPage() {
  const api = useApi();
  const datasets = useQuery(libraryDatasetsOptions(api));
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const items = (datasets.data ?? []).filter((d) => !needle || [d.name, d.sourceVideo ?? ''].some((text) => text.toLowerCase().includes(needle)));

  return (
    <section className="view library-view" aria-label="Datasets">
      <div className="library-head">
        <h2 className="panel-heading">Datasets</h2>
        <input type="search" aria-label="Search datasets" placeholder="Search by name or video" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {datasets.isPending ? (
        <Skeleton shape="lines" count={4} label="Loading datasets" />
      ) : items.length === 0 ? (
        <p className="empty-hint">
          {datasets.data?.length ? 'No dataset matches that search.' : 'Nothing published yet. Track a video, review it, then publish it from its job to make a dataset.'}
        </p>
      ) : (
        <div className="library-table-wrap">
          <table className="library-table">
            <thead>
              <tr>
                <th scope="col">Dataset</th>
                <th scope="col">Newest version</th>
                <th scope="col">From</th>
                <th scope="col">Updated</th>
                <th scope="col">Frames</th>
                <th scope="col">Classes</th>
                <th scope="col">Made from it</th>
              </tr>
            </thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.datasetId}>
                  <th scope="row">
                    <Link to="/datasets/$datasetId" params={{ datasetId: d.datasetId }}>
                      {d.name}
                    </Link>{' '}
                    {d.newestVersion && d.newestVersion.state !== 'ready' ? (
                      <Badge tone={d.newestVersion.state === 'failed' ? 'danger' : 'info'}>{d.newestVersion.state === 'failed' ? 'Failed' : 'Publishing'}</Badge>
                    ) : null}
                  </th>
                  <td>{d.newestVersion?.name ?? '—'}</td>
                  <td>
                    {d.jobDeleted ? (
                      <span className="muted">job deleted</span>
                    ) : d.sourceJobIds[0] ? (
                      <Link to="/jobs/$jobId" params={{ jobId: d.sourceJobIds[0] }}>
                        {d.sourceVideo ?? d.sourceJobIds[0]}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{relativeTime(d.updatedAt)}</td>
                  <td>{d.frameCount}</td>
                  <td>{Object.keys(d.classCounts ?? {}).length}</td>
                  <td>{d.outputsCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
