import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { formatBytes } from '@/features/dataset/datasetQueries.ts';
import { hexColor, relativeTime } from '@/shared/lib/format.ts';
import { Database } from 'lucide-react';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { SearchInput } from '@/shared/ui/Field.tsx';
import '@/shared/ui/Table.css';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { libraryDatasetsOptions } from './queries.ts';
import './library.css';

const MIX_COLORS = ['var(--accent)', 'var(--brand-orange)', 'var(--amber)', '#e2557a', '#4f8ef7', '#8bc34a'];

/** The classes of a dataset as one stacked bar (largest first), with the count beside it. Segments use the job's class colours. */
function ClassMix({ counts, colors }: { counts: Record<string, number>; colors?: Record<string, string> }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((sum, [, n]) => sum + n, 0);
  if (rows.length === 0 || total === 0) return <span className="muted">—</span>;
  return (
    <span className="class-mix" title={rows.map(([name, n]) => `${name}: ${n}`).join(', ')}>
      <span className="class-mix-bar" aria-hidden="true">
        {rows.map(([name, n], index) => (
          <i key={name} style={{ width: `${(n / total) * 100}%`, background: hexColor(colors?.[name]) ?? MIX_COLORS[index % MIX_COLORS.length] }} />
        ))}
      </span>
      <span className="mono">{rows.length}</span>
    </span>
  );
}

/** The Datasets library: one row per published dataset, newest first, each opening its own page. */
export function DatasetsPage() {
  const api = useApi();
  const datasets = useQuery(libraryDatasetsOptions(api));
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const items = (datasets.data ?? []).filter((d) => !needle || [d.name, d.sourceVideo ?? ''].some((text) => text.toLowerCase().includes(needle)));

  return (
    <section className="view library-view" aria-label="Datasets">
      <PageHeader title="Datasets" count={datasets.data?.length}>
        <SearchInput className="datasets-search" aria-label="Search datasets" placeholder="Search by name or video" value={search} onChange={(event) => setSearch(event.target.value)} />
      </PageHeader>
      {datasets.isPending ? (
        <Skeleton shape="lines" count={4} label="Loading datasets" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Database />}
          {...(datasets.data?.length
            ? {}
            : { action: <Link to="/jobs" search={{ status: 'all', q: '' }} className="btn btn-primary">Open Jobs</Link> })}
        >
          {datasets.data?.length ? 'No dataset matches that search.' : 'Publish a job to make your first dataset.'}
        </EmptyState>
      ) : (
        <div className="box"><div className="dt-wrap">
          <table className="dt">
            <thead>
              <tr>
                <th scope="col">Dataset</th>
                <th scope="col">Newest version</th>
                <th scope="col">From</th>
                <th scope="col">Classes</th>
                <th scope="col" className="num">Frames</th>
                <th scope="col" className="num">Size</th>
                <th scope="col" className="num">Made from it</th>
                <th scope="col" className="num">Updated</th>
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
                      <StatusBadge status={d.newestVersion.state === 'failed' ? 'failed' : d.newestVersion.state === 'queued' ? 'queued' : 'running'} label={d.newestVersion.state === 'failed' ? 'Failed' : d.newestVersion.state === 'queued' ? 'Queued' : 'Publishing'} />
                    ) : null}
                  </th>
                  <td className="mono">{d.newestVersion?.name ?? '—'}</td>
                  <td>
                    {d.jobDeleted ? (
                      <span className="muted">job deleted</span>
                    ) : d.sourceJobIds[0] ? (
                      <Link to="/jobs/$jobId" params={{ jobId: d.sourceJobIds[0] }}>
                        {d.jobName?.trim() ? d.jobName : (d.sourceVideo ?? d.sourceJobIds[0])}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    <ClassMix counts={d.classCounts ?? {}} colors={d.classColors} />
                  </td>
                  <td className="num">{d.frameCount}</td>
                  <td className="num">{typeof d.sizeBytes === 'number' ? formatBytes(d.sizeBytes) : '—'}</td>
                  <td className="num">{d.outputsCount}</td>
                  <td className="num muted">{relativeTime(d.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></div>
      )}
    </section>
  );
}
