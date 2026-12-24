import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { formatBytes } from '@/features/dataset/datasetQueries.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { Boxes, Download, ExternalLink } from 'lucide-react';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { SearchInput } from '@/shared/ui/Field.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import '@/shared/ui/Table.css';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { libraryModelsOptions } from './queries.ts';

function openLink(url: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.rel = 'noopener';
  anchor.download = '';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

/** The main number of a finished run, if it reported one. */
function metricText(metrics: Record<string, unknown> | null | undefined): string {
  const value = metrics?.map50 ?? metrics?.val_mAP50 ?? metrics?.map5095 ?? metrics?.['metrics/mAP50(B)'] ?? metrics?.['metrics/mAP50-95(B)'];
  return typeof value === 'number' ? value.toFixed(2) : '–';
}

/** The Models library: every trained model on your datasets, each opening its own page. */
export function ModelsPage() {
  const api = useApi();
  const models = useQuery(libraryModelsOptions(api));
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const items = (models.data ?? []).filter(
    (m) => !needle || [m.datasetName, m.modelId ?? '', m.versionName].some((text) => text.toLowerCase().includes(needle)),
  );

  const download = useMutation({
    mutationFn: async (runId: string) => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/artifacts/model', {
        params: { path: { run_id: runId }, query: { redirect: false } },
        parseAs: 'json',
      });
      const url = (data as { url?: string } | undefined)?.url;
      if (!url) throw new Error('No download link came back.');
      return url;
    },
    onSuccess: openLink,
  });

  return (
    <section className="view library-view" aria-label="Models">
      <PageHeader title="Models" count={models.data?.length}>
        <SearchInput aria-label="Search models" placeholder="Search by dataset, base model or version" value={search} onChange={(event) => setSearch(event.target.value)} />
      </PageHeader>
      {models.isPending ? (
        <Skeleton shape="lines" count={4} label="Loading models" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Boxes />}
          {...(models.data?.length ? {} : { action: <Link to="/datasets" className="btn btn-primary">Open Datasets</Link> })}
        >
          {models.data?.length ? 'No model matches that search.' : 'Train a model from a dataset to see it here.'}
        </EmptyState>
      ) : (
        <div className="box"><div className="dt-wrap">
          <table className="dt">
            <thead>
              <tr>
                <th scope="col">Model</th>
                <th scope="col">Trained on</th>
                <th scope="col">mAP50</th>
                <th scope="col" className="num">Size</th>
                <th scope="col" className="num">Finished</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((m) => (
                <tr key={m.runId}>
                  <th scope="row">
                    <Link to="/models/$runId" params={{ runId: m.runId }}>
                      {m.modelId ?? 'model'}
                    </Link>
                  </th>
                  <td>
                    <Link to="/datasets/$datasetId" params={{ datasetId: m.datasetId }} search={{ version: m.versionId }}>
                      {m.datasetName} {m.versionName}
                    </Link>
                  </td>
                  <td style={{ width: 180 }}>
                    <div className="dt-bar">
                      <span className="dt-bar-track">
                        <i style={{ width: `${(Number(metricText(m.finalMetrics)) || 0) * 100}%` }} />
                      </span>
                      <span className="mono">{metricText(m.finalMetrics)}</span>
                    </div>
                  </td>
                  <td className="num">{typeof m.sizeBytes === 'number' ? formatBytes(m.sizeBytes) : '—'}</td>
                  <td className="num muted">{relativeTime(m.finishedAt ?? m.startedAt)}</td>
                  <td className="actions">
                    <Tooltip content="Open">
                      <Link to="/models/$runId" params={{ runId: m.runId }} aria-label="Open" className="icon-btn icon-btn-sm">
                        <ExternalLink />
                      </Link>
                    </Tooltip>
                    <IconButton label="Download" size="sm" disabled={download.isPending && download.variables === m.runId} onClick={() => download.mutate(m.runId)}>
                      <Download />
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></div>
      )}
    </section>
  );
}
