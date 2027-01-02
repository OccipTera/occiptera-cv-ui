import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { QueryFailed } from '@/features/jobs/RunsCard.tsx';
import { hexColor, relativeTime } from '@/shared/lib/format.ts';
import { Database, Image as ImageIcon } from 'lucide-react';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { SearchInput } from '@/shared/ui/Field.tsx';
import '@/shared/ui/Table.css';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { fromLine, samplePictures } from './datasetRows.ts';
import { DatasetPreview, HealthWords } from './DatasetPreview.tsx';
import { libraryDatasetsOptions } from './queries.ts';
import './library.css';

/** The fallback colours for classes the job has no colour of its own, in the order the bars take them. */
const MIX_COLORS = ['var(--accent)', 'var(--brand-orange)', 'var(--amber)', '#e2557a', '#4f8ef7', '#8bc34a'];

/** The Datasets library: one row per published dataset, newest first; selecting a row fills the preview beside the table. */
export function DatasetsPage() {
  const api = useApi();
  const navigate = useNavigate();
  const datasets = useQuery(libraryDatasetsOptions(api));
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const previewRef = useRef<HTMLElement>(null);
  const needle = search.trim().toLowerCase();
  const items = (datasets.data ?? []).filter((d) => !needle || [d.name, d.sourceVideo ?? ''].some((text) => text.toLowerCase().includes(needle)));
  // The newest dataset is selected at first; a selection that the search hides falls back to the first row shown.
  const selected = items.find((d) => d.datasetId === selectedId) ?? items[0] ?? null;

  const select = (datasetId: string) => {
    setSelectedId(datasetId);
    // Stacked under the table, the preview is below the fold: bring it into view when a row is chosen.
    if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1180px)').matches) {
      previewRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
  };
  const open = (datasetId: string) => void navigate({ to: '/datasets/$datasetId', params: { datasetId } });

  return (
    <section className="view library-view" aria-label="Datasets">
      <PageHeader title="Datasets" count={datasets.data?.length} />
      <div className="ds-search-row">
        <SearchInput className="datasets-search" aria-label="Search datasets" placeholder="Search by name or video" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {datasets.isPending ? (
        <Skeleton shape="lines" count={4} label="Loading datasets" />
      ) : datasets.isError ? (
        <QueryFailed text="The datasets could not be loaded." onRetry={() => void datasets.refetch()} />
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
        <div className="ds-side">
          <div className="box"><div className="dt-wrap">
            <table className="dt ds-table">
              <thead>
                <tr>
                  <th scope="col">Dataset</th>
                  <th scope="col">Classes</th>
                  <th scope="col" className="num">Images</th>
                  <th scope="col">Health</th>
                  <th scope="col" className="num">Runs</th>
                  <th scope="col" className="num">Updated</th>
                </tr>
              </thead>
              <tbody>
                {items.map((d) => {
                  const isSelected = selected?.datasetId === d.datasetId;
                  const thumb = samplePictures(d)[0]?.previewUrl ?? null;
                  return (
                    <tr
                      key={d.datasetId}
                      data-selected={isSelected ? 'true' : undefined}
                      onClick={(event) => {
                        if (!(event.target as HTMLElement).closest('a, button')) select(d.datasetId);
                      }}
                      onDoubleClick={(event) => {
                        if (!(event.target as HTMLElement).closest('a, button')) open(d.datasetId);
                      }}
                    >
                      <th scope="row">
                        <span className="dt-name">
                          <button
                            type="button"
                            className="ds-pick"
                            aria-pressed={isSelected}
                            aria-label={`Preview ${d.name}`}
                            onClick={() => select(d.datasetId)}
                          >
                            {thumb ? (
                              <AuthedImage className="dt-thumb" src={thumb} alt="" />
                            ) : (
                              <span className="dt-thumb">
                                <ImageIcon aria-hidden="true" />
                              </span>
                            )}
                          </button>
                          <span>
                            <Link to="/datasets/$datasetId" params={{ datasetId: d.datasetId }}>
                              {d.name}
                            </Link>
                            {d.newestVersion && d.newestVersion.state !== 'ready' ? (
                              <StatusBadge status={d.newestVersion.state === 'failed' ? 'failed' : d.newestVersion.state === 'queued' ? 'queued' : 'running'} label={d.newestVersion.state === 'failed' ? 'Failed' : d.newestVersion.state === 'queued' ? 'Queued' : 'Publishing'} />
                            ) : null}
                            <span className="muted ds-from">{fromLine(d)}</span>
                          </span>
                        </span>
                      </th>
                      <td>
                        <ClassMix counts={d.classCounts ?? {}} colors={d.classColors} />
                      </td>
                      <td className="num">{d.frameCount}</td>
                      <td>
                        <HealthWords health={d.health} />
                      </td>
                      <td className="num">{d.outputsCount}</td>
                      <td className="num muted">{relativeTime(d.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div></div>
          {selected ? <DatasetPreview dataset={selected} palette={MIX_COLORS} /> : null}
        </div>
      )}
    </section>
  );
}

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
