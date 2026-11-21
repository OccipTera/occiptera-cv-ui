import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { Download, ExternalLink, GitCommitVertical, Pencil, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Field, TextInput } from '@/shared/ui/Field.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { Breadcrumb } from './Breadcrumb.tsx';
import { OptionCards } from './options/OptionCards.tsx';
import { findOption } from './options/registry.ts';
import { datasetOptions, datasetOutputsOptions, datasetVersionsOptions, openLink } from './queries.ts';

const STATE_STATUS = { COMPLETED: 'ready', FAILED: 'failed', CANCELLED: 'stopped' } as const;
const STATE_LABEL: Record<string, string> = { COMPLETED: 'Done', FAILED: 'Failed', CANCELLED: 'Stopped' };


/** A short line about the settings an output used, for its row. */
function settingsLine(tool: string, settings: Record<string, unknown>): string {
  if (tool === 'train') {
    const parts = [settings.modelId, settings.epochs ? `${settings.epochs} epochs` : null, settings.imageSize ? `${settings.imageSize} px` : null];
    return parts.filter(Boolean).join(', ');
  }
  if (tool === 'export') {
    const format = { yolo: 'YOLO', coco: 'COCO JSON', voc: 'Pascal VOC', masks: 'Mask PNGs' }[String(settings.format)] ?? String(settings.format ?? '');
    return settings.includeFrames ? `${format}, with frames` : format;
  }
  return '';
}


function splitText(split: Record<string, unknown>): string {
  const train = Number(split.train ?? 0);
  const val = Number(split.val ?? 0);
  return train + val > 0 ? `${train} train / ${val} validation` : 'split fixed';
}

/** One row per class, its bar as long as its share of the largest class. */
function ClassBalance({ counts }: { counts: Record<string, number> }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(([, n]) => n));
  if (rows.length === 0) return <p className="empty-hint">No classes were counted for this version.</p>;
  return (
    <ul className="pd-balance" aria-label="Class balance">
      {rows.map(([name, n]) => (
        <li key={name} className="pd-balance-row">
          <span className="pd-balance-name">{name}</span>
          <span className="pd-balance-bar" aria-hidden="true">
            <span style={{ width: `${Math.max(2, Math.round((n / max) * 100))}%` }} />
          </span>
          <span className="muted pd-balance-count">{n}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * A published dataset: its versions, what is in the chosen one, everything made from it, and where it came from.
 * The things to do with the chosen version are cards on this page and change with the version. Labels are not edited here: they are fixed in the
 * job the dataset came from, and publishing again makes the next version.
 */
export function DatasetPage() {
  const { datasetId } = useParams({ strict: false }) as { datasetId: string };
  const search = useSearch({ strict: false }) as { version?: string };
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const dataset = useQuery(datasetOptions(api, datasetId));
  const versions = useQuery(datasetVersionsOptions(api, datasetId));
  const items = versions.data?.items ?? [];
  const selected = items.find((v) => v.versionId === search.version) ?? items.find((v) => v.state === 'ready') ?? items[0] ?? null;

  // Everything made from the dataset: the outputs of every ready version, newest first.
  const outputQueries = useQueries({ queries: items.filter((v) => v.state === 'ready').map((v) => datasetOutputsOptions(api, datasetId, v.versionId)) });
  const versionName = new Map(items.map((v) => [v.versionId, v.name]));
  const outputs = outputQueries
    .flatMap((q) => q.data?.items ?? [])
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  // The options already used on the chosen version: it has a run or an export that did not fail or get stopped.
  const usedOptions = new Set(outputs.filter((o) => o.versionId === selected?.versionId && !['FAILED', 'CANCELLED'].includes(o.state.toUpperCase())).map((o) => o.tool));
  const outputsLoading = outputQueries.some((q) => q.isPending);

  const [renaming, setRenaming] = useState<string | null>(null);
  const rename = useMutation({
    mutationFn: async (name: string) =>
      (await api.PATCH('/api/v1/datasets/{dataset_id}', { params: { path: { dataset_id: datasetId } }, body: { name } })).data!,
    onSuccess: () => {
      setRenaming(null);
      void queryClient.invalidateQueries({ queryKey: ['datasets'] });
      void queryClient.invalidateQueries({ queryKey: ['library'] });
    },
  });

  const download = useMutation({
    mutationFn: async (exportId: string) => {
      const { data } = await api.GET('/api/v1/datasets/{dataset_id}/exports/{export_id}/download', {
        params: { path: { dataset_id: datasetId, export_id: exportId }, query: { redirect: false } },
        parseAs: 'json',
      });
      const url = (data as { url?: string } | undefined)?.url;
      if (!url) throw new Error('No download link came back.');
      return url;
    },
    onSuccess: openLink,
  });

  if (dataset.isPending || versions.isPending) return <Skeleton shape="lines" count={6} label="Loading dataset" />;
  if (!dataset.data) return <p className="empty-hint">This dataset could not be opened.</p>;
  const d = dataset.data;
  const ready = selected?.state === 'ready';
  const jobId = d.sourceJobIds[0];
  const pick = (versionId: string) => void navigate({ to: '/datasets/$datasetId', params: { datasetId }, search: { version: versionId } });

  return (
    <section className="view dataset-ws" aria-label="Dataset">
      <aside className="dataset-ws-side" aria-label="Versions">
        <span className="dataset-ws-label">Versions</span>
        {items.map((version) => (
          <button
            key={version.versionId}
            type="button"
            className={`dataset-ws-version${version.versionId === selected?.versionId ? ' selected' : ''}`}
            aria-current={version.versionId === selected?.versionId ? 'true' : undefined}
            onClick={() => pick(version.versionId)}
          >
            <GitCommitVertical aria-hidden="true" />
            <strong>{version.name}</strong>
            <span className="muted">{version.state === 'publishing' ? 'publishing…' : version.state === 'failed' ? 'failed' : relativeTime(version.createdAt)}</span>
          </button>
        ))}
      </aside>

      <div className="dataset-ws-main">
        <Breadcrumb datasetId={datasetId} />
        <div className="dataset-ws-head">
          {renaming === null ? (
            <h2 className="dataset-path-title">
              {d.name}{' '}
              <IconButton label="Rename" size="sm" onClick={() => setRenaming(d.name)}>
                <Pencil />
              </IconButton>
            </h2>
          ) : (
            <form
              className="pd-rename"
              onSubmit={(event) => {
                event.preventDefault();
                if (renaming.trim()) rename.mutate(renaming.trim());
              }}
            >
              <Field label="Dataset name">
                <TextInput value={renaming} maxLength={80} autoFocus onChange={(event) => setRenaming(event.target.value)} />
              </Field>
              <Button size="sm" variant="primary" type="submit" busy={rename.isPending} disabled={!renaming.trim()}>
                Save
              </Button>
              <Button size="sm" type="button" onClick={() => setRenaming(null)}>
                Cancel
              </Button>
            </form>
          )}
        </div>

        <div className="pd-top">
          <section aria-label="Contents">
        {selected ? (
            <>
              <span className="dataset-ws-label">What is in {selected.name}</span>
              {ready ? (
                <div className="panel pd-contents" aria-label={`Contents of ${selected.name}`}>
                  <p className="pd-figures">
                    <span>
                      <b>{selected.frameCount}</b> frames
                    </span>
                    <span>
                      <b>{Object.keys(selected.classCounts ?? {}).length}</b> {Object.keys(selected.classCounts ?? {}).length === 1 ? 'class' : 'classes'}
                    </span>
                    <span>{splitText(selected.split ?? {})}</span>
                  </p>
                  <ClassBalance counts={selected.classCounts ?? {}} />
                </div>
              ) : (
                <p className="empty-hint">{selected.state === 'publishing' ? 'Publishing…' : (selected.error ?? 'This version could not be built.')}</p>
              )}
            </>
          ) : (
            <p className="empty-hint">Nothing is published in this dataset yet.</p>
          )}

          </section>
          <section aria-label="Origin">
        <span className="dataset-ws-label">Where it came from</span>
          <div className="panel pd-origin" aria-label="Where it came from">
            {d.jobDeleted || !jobId ? (
              <p className="muted">The job this dataset was made in has been deleted. The dataset and its models are kept.</p>
            ) : (
              <p>
                Made in{' '}
                <Link to="/jobs/$jobId" params={{ jobId }}>
                  {d.sourceVideo ? `the job for ${d.sourceVideo}` : `job ${jobId}`}
                </Link>
                . To change labels, <Link to="/jobs/$jobId/review" params={{ jobId }}>fix them in the job</Link> and publish again: that makes the next version.
              </p>
            )}
          </div>
          </section>
        </div>

        <span className="dataset-ws-label">Made from {d.name}</span>
        {outputsLoading ? (
          <Skeleton shape="lines" count={2} label="Loading outputs" />
        ) : outputs.length === 0 ? (
          <p className="empty-hint">Nothing has been made from this dataset yet. Pick Train or Export above.</p>
        ) : (
          <ul className="dataset-ws-outputs" aria-label={`Made from ${d.name}`}>
            {outputs.map((output) => {
              const state = output.state.toUpperCase();
              const option = findOption(output.tool);
              const active = !(state in STATE_STATUS);
              return (
                <li key={output.outputId} className="dataset-ws-output">
                  {active ? <RunProgress run={{ state, percent: output.percent }} variant="compact" /> : <StatusBadge status={STATE_STATUS[state as keyof typeof STATE_STATUS] ?? 'draft'} label={STATE_LABEL[state] ?? state} />}
                  <span className="dataset-ws-output-title">
                    <strong>{option?.title ?? output.tool}</strong> <span className="muted">on {versionName.get(output.versionId) ?? output.versionId}</span>{' '}
                    <span className="muted">{settingsLine(output.tool, output.settings ?? {})}</span>
                    {output.error ? <span role="alert" className="dataset-ws-error"> {output.error}</span> : null}
                  </span>
                  <span className="dataset-ws-output-actions">
                    {output.tool === 'train' && state === 'COMPLETED' ? (
                      <Tooltip content="Open">
                        <Link to="/models/$runId" params={{ runId: output.outputId }} aria-label="Open" className="icon-btn icon-btn-sm">
                          <ExternalLink />
                        </Link>
                      </Tooltip>
                    ) : null}
                    {output.tool === 'export' && output.result?.downloadPath ? (
                      <IconButton label="Download" size="sm" disabled={download.isPending} onClick={() => download.mutate(output.outputId)}>
                        <Download />
                      </IconButton>
                    ) : null}
                    {option ? (
                      <Tooltip content="Run again">
                        <Link
                          to="/datasets/$datasetId/$versionId/$optionId"
                          params={{ datasetId, versionId: output.versionId, optionId: option.id }}
                          search={{ from: output.outputId }}
                          aria-label="Run again"
                          className="icon-btn icon-btn-sm"
                        >
                          <RotateCw />
                        </Link>
                      </Tooltip>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}


        {selected && ready ? <OptionCards datasetId={datasetId} versionId={selected.versionId} versionName={selected.name} used={usedOptions} /> : null}
      </div>
    </section>
  );
}
