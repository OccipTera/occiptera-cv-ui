import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { formatBytes } from '@/features/dataset/datasetQueries.ts';
import { relativeTime } from '@/shared/lib/format.ts';
import { Boxes, Download, ExternalLink, GitCompare } from 'lucide-react';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { SearchInput } from '@/shared/ui/Field.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import '@/shared/ui/Table.css';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { modelScore } from './modelScore.ts';
import { trainingContractOptions } from '@/features/train/contract.ts';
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

/** The Models library: every trained model on your datasets, each opening its own page. */
export function ModelsPage() {
  const api = useApi();
  const models = useQuery(libraryModelsOptions(api));
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const contract = useQuery(trainingContractOptions(api)).data;
  // The family's label from the training contract; an id the contract does not list shows as it is, and no family shows nothing.
  const familyLabel = (family: string | null | undefined) =>
    family ? (contract?.families.find((entry) => entry.id === family)?.label ?? family) : '';
  const items = (models.data ?? []).filter(
    (m) => !needle || [m.datasetName, m.modelId ?? '', m.versionName, familyLabel(m.family)].some((text) => text.toLowerCase().includes(needle)),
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
        <SearchInput aria-label="Search models" placeholder="Search by dataset, base model, family or version" value={search} onChange={(event) => setSearch(event.target.value)} />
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
                <th scope="col">Family</th>
                <th scope="col">Trained on</th>
                <th scope="col">Score</th>
                <th scope="col" className="num">Size</th>
                <th scope="col" className="num">Finished</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((m) => {
                const score = modelScore(m.finalMetrics);
                return (
                <tr key={m.runId}>
                  <th scope="row">
                    <Link to="/models/$runId" params={{ runId: m.runId }}>
                      {m.modelId ?? 'model'}
                    </Link>
                  </th>
                  <td>{familyLabel(m.family) || '—'}</td>
                  <td>
                    <Link to="/datasets/$datasetId" params={{ datasetId: m.datasetId }} search={{ version: m.versionId }}>
                      {m.datasetName} {m.versionName}
                    </Link>
                  </td>
                  <td style={{ width: 180 }} title={score ? `${score.label} ${score.value.toFixed(2)}` : undefined} aria-label={score ? `${score.label} ${score.value.toFixed(2)}` : undefined}>
                    <div className="dt-bar">
                      <span className="dt-bar-track">
                        <i style={{ width: `${(score?.value ?? 0) * 100}%` }} />
                      </span>
                      <span className="mono">{score ? score.value.toFixed(2) : '–'}</span>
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
                    <Tooltip content="Compare runs">
                      <Link
                        to="/datasets/$datasetId/$versionId/$optionId"
                        params={{ datasetId: m.datasetId, versionId: m.versionId, optionId: 'experiment' }}
                        search={{ pick: m.runId }}
                        aria-label={`Compare runs of ${m.modelId ?? 'model'} on ${m.datasetName} ${m.versionName}`}
                        className="icon-btn icon-btn-sm"
                      >
                        <GitCompare />
                      </Link>
                    </Tooltip>
                    <IconButton label="Download" size="sm" disabled={download.isPending && download.variables === m.runId} onClick={() => download.mutate(m.runId)}>
                      <Download />
                    </IconButton>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div></div>
      )}
    </section>
  );
}
