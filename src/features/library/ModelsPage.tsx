import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobDisplayName, relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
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
  const value = metrics?.map50 ?? metrics?.map5095 ?? metrics?.['metrics/mAP50(B)'] ?? metrics?.['metrics/mAP50-95(B)'];
  return typeof value === 'number' ? value.toFixed(2) : '–';
}

/** The Models library: every trained model across your jobs, each with the version it was trained on. */
export function ModelsPage() {
  const api = useApi();
  const models = useQuery(libraryModelsOptions(api));
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const items = (models.data ?? []).filter(
    (m) => !needle || [m.videoFile ?? '', m.jobId, m.modelId ?? '', m.versionName ?? ''].some((text) => text.toLowerCase().includes(needle)),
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
      <div className="library-head">
        <h2 className="panel-heading">Models</h2>
        <input type="search" aria-label="Search models" placeholder="Search by video, base model or version" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {models.isPending ? (
        <Skeleton shape="lines" count={4} label="Loading models" />
      ) : items.length === 0 ? (
        <p className="empty-hint">{models.data?.length ? 'No model matches that search.' : 'No model has been trained yet. Open a published version and choose Train.'}</p>
      ) : (
        <div className="library-table-wrap">
          <table className="library-table">
            <thead>
              <tr>
                <th scope="col">Model</th>
                <th scope="col">Trained on</th>
                <th scope="col">Job</th>
                <th scope="col">Finished</th>
                <th scope="col">mAP50</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((m) => (
                <tr key={m.runId}>
                  <th scope="row">{m.modelId ?? 'model'}</th>
                  <td>
                    {m.versionId ? (
                      <Link to="/jobs/$jobId/dataset" params={{ jobId: m.jobId }} search={{ version: m.versionId }}>
                        {m.versionName ?? 'version'}
                      </Link>
                    ) : (
                      <span className="muted">before versions</span>
                    )}
                  </td>
                  <td>
                    <Link to="/jobs/$jobId" params={{ jobId: m.jobId }}>
                      {jobDisplayName({ jobId: m.jobId, videoFile: m.videoFile })}
                    </Link>
                  </td>
                  <td>{relativeTime(m.finishedAt ?? m.startedAt)}</td>
                  <td>{metricText(m.finalMetrics)}</td>
                  <td className="library-actions">
                    {m.versionId ? (
                      <Link to="/jobs/$jobId/dataset" params={{ jobId: m.jobId }} search={{ version: m.versionId }}>
                        Open
                      </Link>
                    ) : null}
                    <Button size="sm" busy={download.isPending && download.variables === m.runId} onClick={() => download.mutate(m.runId)}>
                      Download
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
