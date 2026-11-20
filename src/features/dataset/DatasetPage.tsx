import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import type { components } from '@/shared/api/schema';
import { relativeTime } from '@/shared/lib/format.ts';
import { Badge, type Tone } from '@/shared/ui/Badge.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { outputsOptions } from './outputs.ts';
import { getTool, TOOL_GROUPS, toolsInGroup, type DatasetTool } from './tools.ts';
import { versionsOptions } from './versions.ts';

type VersionRow = components['schemas']['DatasetVersion'];

const STATE_TONE: Record<string, Tone> = { COMPLETED: 'success', FAILED: 'danger', CANCELLED: 'warn' };
const STATE_LABEL: Record<string, string> = { COMPLETED: 'Done', FAILED: 'Failed', CANCELLED: 'Stopped' };

/** A link to a tool page of a version, optionally repeating an earlier output (`from`). */
function ToolLink({ jobId, versionId, toolId, from, className, children }: { jobId: string; versionId: string; toolId: string; from?: string; className?: string; children: ReactNode }) {
  return (
    <Link
      to="/jobs/$jobId/dataset/$versionId/$toolId"
      params={(prev) => ({ ...prev, jobId, versionId, toolId })}
      search={from ? { from } : {}}
      {...(className ? { className } : {})}
    >
      {children}
    </Link>
  );
}

function openLink(url: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.rel = 'noopener';
  anchor.download = '';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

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

/**
 * The Dataset step: pick a published version, run any tool on it, and see everything that has been made from it.
 * Every tool starts from a version and leaves an output listed here, so nothing has to be pinned or remembered:
 * what was run, with which settings, and how it went is on the page, with Run again beside it.
 */
export function DatasetPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const search = useSearch({ strict: false }) as { version?: string };
  const api = useApi();
  const navigate = useNavigate();
  const versions = useQuery(versionsOptions(api, jobId));
  const items = versions.data?.items ?? [];
  const selected = items.find((v) => v.versionId === search.version) ?? items.find((v) => v.state === 'ready') ?? items[0] ?? null;
  const outputs = useQuery({ ...outputsOptions(api, jobId, selected?.versionId ?? ''), enabled: Boolean(selected) });

  const download = useMutation({
    mutationFn: async (exportId: string) => {
      const { data } = await api.GET('/api/v1/jobs/{job_id}/exports/{export_id}/download', {
        params: { path: { job_id: jobId, export_id: exportId }, query: { redirect: false } },
        parseAs: 'json',
      });
      const url = (data as { url?: string } | undefined)?.url;
      if (!url) throw new Error('No download link came back.');
      return url;
    },
    onSuccess: openLink,
  });

  if (versions.isPending) return <Skeleton shape="lines" count={5} label="Loading versions" />;
  if (items.length === 0) {
    return (
      <section className="panel" aria-label="Dataset">
        <h2 className="panel-heading">Dataset</h2>
        <p className="empty-hint">
          Nothing is published yet. <Link to="/jobs/$jobId/publish" params={{ jobId }}>Publish a version</Link> to train a model or export it.
        </p>
      </section>
    );
  }

  const ready = selected?.state === 'ready';
  const changed = versions.data?.draftChangedSince ?? false;
  const newest = items[0];
  const nextNumber = (newest?.number ?? 0) + 1;
  const pick = (versionId: string) => void navigate({ to: '/jobs/$jobId/dataset', params: { jobId }, search: { version: versionId } });

  return (
    <section className="view dataset-ws" aria-label="Dataset">
      <aside className="dataset-ws-side" aria-label="Versions">
        <span className="dataset-ws-label">Versions</span>
        {items.map((version: VersionRow) => (
          <button
            key={version.versionId}
            type="button"
            className={`dataset-ws-version${version.versionId === selected?.versionId ? ' selected' : ''}`}
            aria-current={version.versionId === selected?.versionId ? 'true' : undefined}
            onClick={() => pick(version.versionId)}
          >
            <strong>{version.name}</strong>
            <span className="muted">
              {version.state === 'publishing' ? 'publishing…' : version.state === 'failed' ? 'failed' : relativeTime(version.createdAt)}
            </span>
          </button>
        ))}
        <Link to="/jobs/$jobId/publish" params={{ jobId }} className={`dataset-ws-draft${changed ? ' changed' : ''}`}>
          <strong>Draft</strong>
          <span className="muted">{changed ? `Changed since ${newest?.name ?? 'the last version'}` : `No changes since ${newest?.name ?? 'the last version'}`}</span>
          {changed ? <span className="dataset-ws-link">Publish v{nextNumber} →</span> : null}
        </Link>
      </aside>

      {selected ? (
        <div className="dataset-ws-main">
          <div className="dataset-ws-head">
            <h2 className="panel-heading">{selected.name}</h2>
            <span className="muted">
              {selected.state === 'ready'
                ? `${selected.frameCount} frames · ${classCount(selected.classCounts ?? {})} · ${splitText(selected.split ?? {})}`
                : selected.state === 'publishing'
                  ? 'Publishing…'
                  : (selected.error ?? 'This version could not be built.')}
            </span>
          </div>

          {ready ? (
            <div className="dataset-ws-tools">
              {TOOL_GROUPS.map((group) => {
                const tools = toolsInGroup(group.id);
                if (tools.length === 0) return null;
                return (
                  <div key={group.id} className="dataset-ws-group">
                    <span className="dataset-ws-label">{group.title}</span>
                    {tools.map((tool) => (
                      <ToolLink key={tool.id} jobId={jobId} versionId={selected.versionId} toolId={tool.id} className="dataset-ws-tool">
                        <strong>{tool.title}</strong>
                        <span className="muted">{tool.description}</span>
                      </ToolLink>
                    ))}
                  </div>
                );
              })}
            </div>
          ) : null}

          <span className="dataset-ws-label">Made from {selected.name}</span>
          {outputs.isPending && ready ? (
            <Skeleton shape="lines" count={2} label="Loading outputs" />
          ) : (outputs.data?.items ?? []).length === 0 ? (
            <p className="empty-hint">Nothing has been made from {selected.name} yet. Start with Train or Export above.</p>
          ) : (
            <ul className="dataset-ws-outputs" aria-label={`Made from ${selected.name}`}>
              {(outputs.data?.items ?? []).map((output) => {
                const state = output.state.toUpperCase();
                const tool: DatasetTool | undefined = getTool(output.tool);
                const active = !STATE_TONE[state] && state !== 'COMPLETED';
                return (
                  <li key={output.outputId} className="dataset-ws-output">
                    {active ? (
                      <RunProgress run={{ state, percent: output.percent }} variant="compact" />
                    ) : (
                      <Badge tone={STATE_TONE[state] ?? 'info'}>{STATE_LABEL[state] ?? state}</Badge>
                    )}
                    <span className="dataset-ws-output-title">
                      <strong>{tool?.title ?? output.tool}</strong> <span className="muted">{settingsLine(output.tool, output.settings ?? {})}</span>
                      {output.error ? <span role="alert" className="dataset-ws-error"> {output.error}</span> : null}
                    </span>
                    <span className="dataset-ws-output-actions">
                      {tool ? (
                        <>
                          {output.tool === 'train' && state === 'COMPLETED' ? (
                            <ToolLink jobId={jobId} versionId={selected.versionId} toolId={tool.id} from={output.outputId}>
                              Open
                            </ToolLink>
                          ) : null}
                          {output.tool === 'export' && output.result?.downloadPath ? (
                            <button type="button" className="dataset-ws-link" disabled={download.isPending} onClick={() => download.mutate(output.outputId)}>
                              Download
                            </button>
                          ) : null}
                          <ToolLink jobId={jobId} versionId={selected.versionId} toolId={tool.id} from={output.outputId}>
                            Run again
                          </ToolLink>
                        </>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}

function splitText(split: Record<string, unknown>): string {
  const train = Number(split.train ?? 0);
  const val = Number(split.val ?? 0);
  return train + val > 0 ? `${train} train / ${val} validation` : 'split fixed';
}

function classCount(counts: Record<string, number>): string {
  const n = Object.keys(counts).length;
  return `${n} ${n === 1 ? 'class' : 'classes'}`;
}
