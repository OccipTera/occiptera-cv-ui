import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobDisplayName, relativeTime } from '@/shared/lib/format.ts';
import { Badge } from '@/shared/ui/Badge.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { libraryVersionsOptions } from './queries.ts';

/** The Datasets library: every published version across your jobs, newest first, each opening in its job's Dataset step. */
export function DatasetsPage() {
  const api = useApi();
  const versions = useQuery(libraryVersionsOptions(api));
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const items = (versions.data ?? []).filter(
    (v) => !needle || [v.videoFile ?? '', v.jobId, v.name].some((text) => text.toLowerCase().includes(needle)),
  );

  return (
    <section className="view library-view" aria-label="Datasets">
      <div className="library-head">
        <h2 className="panel-heading">Datasets</h2>
        <input type="search" aria-label="Search datasets" placeholder="Search by video, job or version" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {versions.isPending ? (
        <Skeleton shape="lines" count={4} label="Loading datasets" />
      ) : items.length === 0 ? (
        <p className="empty-hint">
          {versions.data?.length ? 'No dataset matches that search.' : 'No dataset has been published yet. Track a video, review it, then publish a version from its job.'}
        </p>
      ) : (
        <div className="library-table-wrap">
          <table className="library-table">
            <thead>
              <tr>
                <th scope="col">Version</th>
                <th scope="col">Job</th>
                <th scope="col">Published</th>
                <th scope="col">Frames</th>
                <th scope="col">Classes</th>
                <th scope="col">Made from it</th>
              </tr>
            </thead>
            <tbody>
              {items.map((v) => (
                <tr key={v.versionId}>
                  <th scope="row">
                    <Link to="/jobs/$jobId/dataset" params={{ jobId: v.jobId }} search={{ version: v.versionId }}>
                      {v.name}
                    </Link>{' '}
                    {v.state !== 'ready' ? <Badge tone={v.state === 'failed' ? 'danger' : 'info'}>{v.state === 'failed' ? 'Failed' : 'Publishing'}</Badge> : null}
                  </th>
                  <td>
                    <Link to="/jobs/$jobId" params={{ jobId: v.jobId }}>
                      {jobDisplayName({ jobId: v.jobId, videoFile: v.videoFile })}
                    </Link>
                  </td>
                  <td>{relativeTime(v.createdAt)}</td>
                  <td>{v.frameCount}</td>
                  <td>{Object.keys(v.classCounts ?? {}).length}</td>
                  <td>{v.outputsCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
