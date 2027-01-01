import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { Boxes, ChartBar, ChevronLeft, ChevronRight, Clapperboard, Download, Ellipsis, ExternalLink, Eye, GitCommitVertical, Pencil, RotateCw, TriangleAlert } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import { useApi } from '@/app/services.tsx';
import { hexColor, relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Field, TextInput } from '@/shared/ui/Field.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Menu } from '@/shared/ui/Menu.tsx';
import '@/shared/ui/Table.css';
import './DatasetPage.css';
import { Select } from '@/shared/ui/Select.tsx';
import { StatusBadge } from '@/shared/ui/StatusBadge.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { Breadcrumb } from './Breadcrumb.tsx';
import { HealthBox } from './health/HealthBox.tsx';
import { versionHealthOptions } from './health/queries.ts';
import { ImagesTab, versionStateText } from './images/ImagesTab.tsx';
import type { DatasetSearch } from './images/search.ts';
import { Readiness } from './readiness/Readiness.tsx';
import { OptionCards } from './options/OptionCards.tsx';
import { findOption, OPTIONS } from './options/registry.ts';
import { datasetOptions, datasetOutputsOptions, datasetVersionsOptions, openLink } from './queries.ts';

const STATE_STATUS = {
  COMPLETED: 'ready',
  FAILED: 'failed',
  CANCELLED: 'stopped',
} as const;
const STATE_LABEL: Record<string, string> = {
  COMPLETED: 'Done',
  FAILED: 'Failed',
  CANCELLED: 'Stopped',
};

/** Rows of the "Made from" card on one page. The filters and the pager show only when there are more outputs than this. */
const OUTPUTS_PAGE_SIZE = 10;
type KindFilter = 'all' | 'train' | 'export' | 'evaluate';

/** The option an output's tool belongs to: the tool is the option's id, except for evaluations (tool `evaluate`, option `evaluate-model`). */
const optionIdOf = (tool: string) => (tool === 'evaluate' ? 'evaluate-model' : tool);
const SPLIT_NAME: Record<string, string> = { val: 'Validation', train: 'Training', all: 'All frames' };
type StatusFilter = 'all' | 'running' | 'completed' | 'failed' | 'stopped';

/** A short line about the settings an output used, for its row. */
function settingsLine(tool: string, settings: Record<string, unknown>): string {
  if (tool === 'train') {
    const parts = [settings.modelId, settings.epochs ? `${settings.epochs} epochs` : null, settings.imageSize ? `${settings.imageSize} px` : null];
    return parts.filter(Boolean).join(', ');
  }
  if (tool === 'export') {
    const format =
      {
        yolo: 'YOLO',
        coco: 'COCO JSON',
        voc: 'Pascal VOC',
        masks: 'Mask PNGs',
      }[String(settings.format)] ?? String(settings.format ?? '');
    return settings.includeFrames ? `${format}, with frames` : format;
  }
  if (tool === 'evaluate') {
    return [settings.baseModel, SPLIT_NAME[String(settings.split)]].filter((part) => typeof part === 'string' && part).join(', ');
  }
  return '';
}

function splitText(split: Record<string, unknown>): string {
  const train = Number(split.train ?? 0);
  const val = Number(split.val ?? 0);
  return train + val > 0 ? `${train} train / ${val} validation` : 'split fixed';
}

/** One row per class, its bar as long as its share of the largest class. Rows named by a rare-class warning are marked. */
function ClassBalance({ counts, names, colors, rareIds }: { counts: Record<string, number>; names?: Record<string, string | null> | null; colors?: Record<string, string> | null; rareIds: Set<string> }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(([, n]) => n));
  if (rows.length === 0) return <p className="empty-hint">No classes were counted for this version.</p>;
  return (
    <ul className="pd-balance" aria-label="Class balance">
      {rows.map(([id, n]) => {
        const rare = rareIds.has(id);
        const color = hexColor(colors?.[id]);
        return (
          <li key={id} className="pd-balance-row">
            <span className="pd-balance-name">
              {color ? <i className="pd-balance-swatch" style={{ background: color }} aria-hidden="true" /> : null}
              {names?.[id] ?? id}
              {rare ? <TriangleAlert className="warn-icon" role="img" aria-label="Too few boxes" /> : null}
            </span>
            <span className="pd-balance-bar" aria-hidden="true">
              <span style={{ width: `${Math.max(2, Math.round((n / max) * 100))}%`, ...(color ? { background: color } : {}) }} />
            </span>
            <span className={`muted pd-balance-count${rare ? ' is-warn' : ''}`}>{n}</span>
          </li>
        );
      })}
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
  const search = useSearch({ strict: false }) as DatasetSearch;
  // Without `tab` the page opens on Images.
  const tab = search.tab ?? 'images';
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const dataset = useQuery(datasetOptions(api, datasetId));
  const versions = useQuery(datasetVersionsOptions(api, datasetId));
  const items = versions.data?.items ?? [];
  const selected = items.find((v) => v.versionId === search.version) ?? items.find((v) => v.state === 'ready') ?? items[0] ?? null;
  // The selected version's health, for the readiness line: the same key as the Health box, so the query is shared.
  const health = useQuery(versionHealthOptions(api, datasetId, selected?.state === 'ready' ? selected.versionId : ''));

  // Everything made from the dataset: the outputs of every ready version, newest first.
  const outputQueries = useQueries({
    queries: items.filter((v) => v.state === 'ready').map((v) => datasetOutputsOptions(api, datasetId, v.versionId)),
  });
  const versionName = new Map(items.map((v) => [v.versionId, v.name]));
  const outputs = outputQueries.flatMap((q) => q.data?.items ?? []).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const outputsLoading = outputQueries.some((q) => q.isPending);

  // The "Made from" card pages client-side: the outputs are merged from one query per version, so a server page would not match what it shows.
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [outputPage, setOutputPage] = useState(0);
  const paged = outputs.length > OUTPUTS_PAGE_SIZE;
  const filtered = outputs.filter((o) => {
    if (!paged) return true; // the filters are shown only above one page, so none apply below it
    if (kindFilter !== 'all' && o.tool !== kindFilter) return false;
    const state = o.state.toUpperCase();
    if (statusFilter === 'running') return !(state in STATE_STATUS);
    if (statusFilter === 'completed') return state === 'COMPLETED';
    if (statusFilter === 'failed') return state === 'FAILED';
    if (statusFilter === 'stopped') return state === 'CANCELLED';
    return true;
  });
  const outputPages = Math.max(1, Math.ceil(filtered.length / OUTPUTS_PAGE_SIZE));
  const pageAt = Math.min(outputPage, outputPages - 1);
  const pageRows = filtered.slice(pageAt * OUTPUTS_PAGE_SIZE, (pageAt + 1) * OUTPUTS_PAGE_SIZE);
  const filtering = paged && (kindFilter !== 'all' || statusFilter !== 'all');

  const [renaming, setRenaming] = useState<string | null>(null);
  const imagesTabRef = useRef<HTMLButtonElement>(null);
  const overviewTabRef = useRef<HTMLButtonElement>(null);
  const rename = useMutation({
    mutationFn: async (name: string) =>
      (
        await api.PATCH('/api/v1/datasets/{dataset_id}', {
          params: { path: { dataset_id: datasetId } },
          body: { name },
        })
      ).data!,
    onSuccess: () => {
      setRenaming(null);
      void queryClient.invalidateQueries({ queryKey: ['datasets'] });
      void queryClient.invalidateQueries({ queryKey: ['library'] });
    },
  });

  const download = useMutation({
    mutationFn: async (exportId: string) => {
      const { data } = await api.GET('/api/v1/datasets/{dataset_id}/exports/{export_id}/download', {
        params: {
          path: { dataset_id: datasetId, export_id: exportId },
          query: { redirect: false },
        },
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
  const healthWarnings = health.data?.state === 'ready' && health.data.report ? health.data.report.summary.warnings : undefined;
  const jobId = d.sourceJobIds[0];
  // Choosing another version drops the Images filters (class ids differ per version) and keeps the tab, the step and the labels.
  const pick = (versionId: string) =>
    void navigate({
      to: '/datasets/$datasetId',
      params: { datasetId },
      search: (prev: DatasetSearch) => ({
        version: versionId,
        ...(prev.tab ? { tab: prev.tab } : {}),
        ...(prev.every ? { every: prev.every } : {}),
        ...(prev.labels ? { labels: prev.labels } : {}),
      }),
    });

  // Selecting a tab navigates with the search merged, replacing nothing else; the arrow keys move and select.
  const selectTab = (next: 'images' | 'overview') => {
    if (next === tab) return;
    void navigate({ to: '/datasets/$datasetId', params: { datasetId }, search: (prev: DatasetSearch) => ({ ...prev, tab: next }) });
  };
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const next: 'images' | 'overview' = event.key === 'Home' ? 'images' : event.key === 'End' ? 'overview' : tab === 'images' ? 'overview' : 'images';
    selectTab(next);
    (next === 'images' ? imagesTabRef : overviewTabRef).current?.focus();
  };

  const versionOutputs = outputs.filter((o) => o.versionId === selected?.versionId);
  const classCount = Object.keys(selected?.classCounts ?? {}).length;
  // Whether Train or Export was already used on this version (a run that did not fail or got stopped).
  const used = (optionId: string) => versionOutputs.some((o) => optionIdOf(o.tool) === optionId && !['FAILED', 'CANCELLED'].includes(o.state.toUpperCase()));
  const usedOptions = new Set(OPTIONS.filter((option) => used(option.id)).map((option) => option.id));
  const split = (selected?.split ?? {}) as Record<string, unknown>;
  const rareIds = new Set((selected?.readiness ?? []).filter((item) => item.code === 'class_rare').flatMap((item) => item.classIds ?? []));

  return (
    <section className="view ds" aria-label="Dataset">
      <Breadcrumb datasetId={datasetId} />
      <header className="ds-head">
        <div className="ds-title">
          {renaming === null ? (
            <h1 className="ds-name">{d.name}</h1>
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
          {selected ? (
            <span className="ds-version-pick">
              <Select
                aria-label="Version"
                value={selected.versionId}
                onChange={pick}
                options={items.map((v) => ({
                  value: v.versionId,
                  label: v.name,
                  description: `${v.state === 'ready' ? relativeTime(v.createdAt) : v.state}${v.notes ? ` — ${v.notes}` : ''}`,
                }))}
              />
            </span>
          ) : null}
          {selected ? (
            <StatusBadge
              status={ready ? 'ready' : selected.state === 'failed' ? 'failed' : selected.state === 'queued' ? 'queued' : 'running'}
              label={ready ? 'Ready' : selected.state === 'failed' ? 'Failed' : selected.state === 'queued' ? 'Queued' : 'Publishing'}
            />
          ) : null}
        </div>
        <div className="ds-actions">
          {ready && selected ? (
            <>
              <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId, versionId: selected.versionId, optionId: 'evaluate-model' }} className="btn">
                Evaluate
              </Link>
              <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId, versionId: selected.versionId, optionId: 'export' }} className="btn">
                Export
              </Link>
              <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId, versionId: selected.versionId, optionId: 'train' }} className="btn btn-primary">
                Train
              </Link>
            </>
          ) : (
            <>
              <button type="button" className="btn" disabled title={selected ? `The version is ${selected.state}.` : 'There is no version yet.'}>
                Evaluate
              </button>
              <button type="button" className="btn" disabled title={selected ? `The version is ${selected.state}.` : 'There is no version yet.'}>
                Export
              </button>
              <button type="button" className="btn btn-primary" disabled title={selected ? `The version is ${selected.state}.` : 'There is no version yet.'}>
                Train
              </button>
            </>
          )}
          <Menu
            trigger={
              <IconButton label="More actions" size="sm">
                <Ellipsis />
              </IconButton>
            }
            items={[{ label: 'Rename', icon: <Pencil />, onSelect: () => setRenaming(d.name) }]}
          />
        </div>
        {d.jobDeleted ? (
          <p className="ds-deleted">
            <TriangleAlert aria-hidden="true" /> The job this dataset was made in has been deleted. The dataset and its models are kept.
          </p>
        ) : null}
      </header>
      {ready ? null : <p className="muted ds-reason">{selected ? `The version is ${selected.state}.` : 'There is no version yet.'}</p>}

      <div className="ds-tabs" role="tablist" aria-label="Dataset sections">
        <button
          type="button"
          role="tab"
          className="ds-tab"
          id="ds-tab-images"
          aria-selected={tab === 'images'}
          aria-controls="ds-panel"
          tabIndex={tab === 'images' ? 0 : -1}
          ref={imagesTabRef}
          onClick={() => selectTab('images')}
          onKeyDown={onTabKey}
        >
          Images{ready && selected ? <span className="num">{selected.frameCount}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          className="ds-tab"
          id="ds-tab-overview"
          aria-selected={tab === 'overview'}
          aria-controls="ds-panel"
          tabIndex={tab === 'overview' ? 0 : -1}
          ref={overviewTabRef}
          onClick={() => selectTab('overview')}
          onKeyDown={onTabKey}
        >
          Overview
        </button>
      </div>
      <div className="ds-panel" role="tabpanel" id="ds-panel" aria-labelledby={tab === 'images' ? 'ds-tab-images' : 'ds-tab-overview'}>
        {tab === 'images' ? (
          selected && ready ? (
            <ImagesTab datasetId={datasetId} versionId={selected.versionId} version={selected} dataset={d} search={search} />
          ) : (
            <p className="box-empty">{versionStateText(selected)}</p>
          )
        ) : (
          <>
            {selected ? (
              ready ? (
                <div className="kpis" role="list" aria-label={`Contents of ${selected.name}`}>
                  <div className="kpi" role="listitem">
                    <span className="kpi-label">Frames</span>
                    <span className="kpi-value">{selected.frameCount}</span>
                  </div>
                  <div className="kpi" role="listitem">
                    <span className="kpi-label">Classes</span>
                    <span className="kpi-value">{classCount}</span>
                  </div>
                  <div className="kpi" role="listitem">
                    <span className="kpi-label">Train / validation</span>
                    <span className="kpi-value">{splitText(split)}</span>
                  </div>
                  <div className="kpi" role="listitem">
                    <span className="kpi-label">Made from it</span>
                    <span className="kpi-value">{versionOutputs.length}</span>
                    <span className="kpi-note">on {selected.name}</span>
                  </div>
                  <div className="kpi" role="listitem">
                    <span className="kpi-label">Published</span>
                    <span className="kpi-value ds-when">{relativeTime(selected.createdAt)}</span>
                    {selected.notes ? <span className="kpi-note">{selected.notes}</span> : null}
                  </div>
                </div>
              ) : (
                <p className="box-empty">{versionStateText(selected)}</p>
              )
            ) : (
              <p className="box-empty">Nothing is published in this dataset yet.</p>
            )}

            {selected && ready && Array.isArray(selected.readiness) ? <Readiness variant="panel" items={selected.readiness} jobId={d.jobDeleted ? null : jobId} healthWarnings={healthWarnings} /> : null}

            {selected && ready ? <OptionCards datasetId={datasetId} versionId={selected.versionId} versionName={selected.name} used={usedOptions} /> : null}

            <div className="ds-grid">
              <div className="ds-main">
                {selected && ready ? <HealthBox key={selected.versionId} datasetId={datasetId} versionId={selected.versionId} versionName={selected.name} /> : null}
                <section className="box" aria-label="Class balance of the version">
                  <div className="box-head">
                    <h2 className="box-title">
                      <ChartBar aria-hidden="true" /> Class balance
                    </h2>
                    <span className="box-count">{selected?.name}</span>
                  </div>
                  <div className="box-body">{ready ? <ClassBalance counts={selected?.classCounts ?? {}} names={selected?.classNames} colors={selected?.classColors} rareIds={rareIds} /> : <p className="muted">Shown once the version is ready.</p>}</div>
                </section>

                <section className="box" aria-label={`Made from ${d.name}`}>
                  <div className="box-head">
                    <h2 className="box-title">
                      <Boxes aria-hidden="true" /> Made from {d.name}
                    </h2>
                    <span className="box-count">{filtering ? `${filtered.length} of ${outputs.length}` : outputs.length}</span>
                    {paged ? (
                      <div className="ds-out-filters">
                        <Segmented
                          label="Filter by kind"
                          value={kindFilter}
                          onChange={(v) => {
                            setKindFilter(v);
                            setOutputPage(0);
                          }}
                          segments={[
                            { value: 'all', label: 'All' },
                            { value: 'train', label: 'Train' },
                            { value: 'export', label: 'Export' },
                            { value: 'evaluate', label: 'Evaluate' },
                          ]}
                        />
                        <Segmented
                          label="Filter by status"
                          value={statusFilter}
                          onChange={(v) => {
                            setStatusFilter(v);
                            setOutputPage(0);
                          }}
                          segments={[
                            { value: 'all', label: 'Any status' },
                            { value: 'running', label: 'Running' },
                            { value: 'completed', label: 'Done' },
                            { value: 'failed', label: 'Failed' },
                            { value: 'stopped', label: 'Stopped' },
                          ]}
                        />
                      </div>
                    ) : null}
                  </div>
                  {outputsLoading ? (
                    <div className="box-body">
                      <Skeleton shape="lines" count={2} label="Loading outputs" />
                    </div>
                  ) : outputs.length === 0 ? (
                    <p className="box-empty">Nothing has been made from this dataset yet. Use Train a model or Export above.</p>
                  ) : filtered.length === 0 ? (
                    <p className="box-empty">
                      Nothing matches these filters.{' '}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setKindFilter('all');
                          setStatusFilter('all');
                          setOutputPage(0);
                        }}
                      >
                        Clear filters
                      </Button>
                    </p>
                  ) : (
                    <>
                    <div className="dt-wrap">
                      <table className="dt">
                        <thead>
                          <tr>
                            <th>Status</th>
                            <th>What</th>
                            <th>Version</th>
                            <th>Settings</th>
                            <th className="num">Started</th>
                            <th className="actions">
                              <span className="visually-hidden">Actions</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {pageRows.map((output) => {
                            const state = output.state.toUpperCase();
                            const option = findOption(optionIdOf(output.tool));
                            const active = !(state in STATE_STATUS);
                            return (
                              <tr key={output.outputId}>
                                <td className="shrink">
                                  {active ? (
                                    <RunProgress run={{ state, percent: output.percent, error: output.error }} variant="compact" />
                                  ) : (
                                    <StatusBadge status={STATE_STATUS[state as keyof typeof STATE_STATUS] ?? 'draft'} label={STATE_LABEL[state] ?? state} />
                                  )}
                                </td>
                                <td>
                                  <span className="dt-strong">{option?.title ?? output.tool}</span>
                                  {output.error ? (
                                    <span role="alert" className="ds-error">
                                      {' '}
                                      {output.error}
                                    </span>
                                  ) : null}
                                </td>
                                <td className="mono">{versionName.get(output.versionId) ?? output.versionId}</td>
                                <td className="muted">{settingsLine(output.tool, output.settings ?? {})}</td>
                                <td className="num muted">{relativeTime(output.createdAt)}</td>
                                <td className="actions">
                                  {output.tool === 'train' ? (
                                    <Tooltip content="Open the run">
                                      <Link
                                        to="/datasets/$datasetId/$versionId/$optionId"
                                        params={{ datasetId, versionId: output.versionId, optionId: 'train' }}
                                        search={{ run: output.outputId }}
                                        aria-label="Open the run"
                                        className="icon-btn icon-btn-sm"
                                      >
                                        <Eye />
                                      </Link>
                                    </Tooltip>
                                  ) : null}
                                  {output.tool === 'evaluate' ? (
                                    <Tooltip content="Open the evaluation">
                                      <Link
                                        to="/datasets/$datasetId/$versionId/$optionId"
                                        params={{ datasetId, versionId: output.versionId, optionId: 'evaluate-model' }}
                                        search={{ evaluation: (output.result as { evaluationId?: string } | undefined)?.evaluationId ?? output.outputId }}
                                        aria-label="Open the evaluation"
                                        className="icon-btn icon-btn-sm"
                                      >
                                        <Eye />
                                      </Link>
                                    </Tooltip>
                                  ) : null}
                                  {output.tool === 'train' && state === 'COMPLETED' ? (
                                    <Tooltip content="Open the model">
                                      <Link to="/models/$runId" params={{ runId: output.outputId }} aria-label="Open the model" className="icon-btn icon-btn-sm">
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
                                        params={{
                                          datasetId,
                                          versionId: output.versionId,
                                          optionId: option.id,
                                        }}
                                        search={{ from: output.outputId }}
                                        aria-label="Run again"
                                        className="icon-btn icon-btn-sm"
                                      >
                                        <RotateCw />
                                      </Link>
                                    </Tooltip>
                                  ) : null}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {paged ? (
                      <div className="ds-out-pager">
                        <span>
                          {pageAt * OUTPUTS_PAGE_SIZE + 1}-{pageAt * OUTPUTS_PAGE_SIZE + pageRows.length} of {filtered.length}
                        </span>
                        <span className="spacer" />
                        <button type="button" className="icon-btn icon-btn-sm" disabled={pageAt === 0} aria-label="Previous page" onClick={() => setOutputPage(pageAt - 1)}>
                          <ChevronLeft />
                        </button>
                        <button type="button" className="icon-btn icon-btn-sm" disabled={pageAt >= outputPages - 1} aria-label="Next page" onClick={() => setOutputPage(pageAt + 1)}>
                          <ChevronRight />
                        </button>
                      </div>
                    ) : null}
                    </>
                  )}
                </section>
              </div>
              <div className="ds-side">
                <section className="box" aria-label="Versions">
                  <div className="box-head">
                    <h2 className="box-title">
                      <GitCommitVertical aria-hidden="true" /> Versions
                    </h2>
                    <span className="box-count">{items.length}</span>
                  </div>
                  <ul className="ds-versions">
                    {items.map((version) => (
                      <li key={version.versionId}>
                        <button
                          type="button"
                          className={`ds-version${version.versionId === selected?.versionId ? ' selected' : ''}`}
                          aria-current={version.versionId === selected?.versionId ? 'true' : undefined}
                          onClick={() => pick(version.versionId)}
                        >
                          <strong>{version.name}</strong>
                          <span className="mono">{version.frameCount} fr</span>
                          <span className="muted">
                            {version.state === 'queued' ? 'queued' : version.state === 'publishing' ? 'publishing…' : version.state === 'failed' ? 'failed' : relativeTime(version.createdAt)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>

                {/* The header's job-deleted notice is on every tab, so the deleted case shows nothing here rather than a second copy. */}
                {d.jobDeleted ? null : (
                  <section className="box" aria-label="Where it came from">
                    <div className="box-head">
                      <h2 className="box-title">
                        <Clapperboard aria-hidden="true" /> Source
                      </h2>
                    </div>
                    <div className="box-body">
                      {!jobId ? (
                        <p className="muted">The job this dataset was made in has been deleted. The dataset and its models are kept.</p>
                      ) : (
                        <>
                          <p className="ds-source">
                            Made in{' '}
                            <Link to="/jobs/$jobId" params={{ jobId }}>
                              {d.jobName?.trim() ? d.jobName : (d.sourceVideo ? `the job for ${d.sourceVideo}` : `job ${jobId}`)}
                            </Link>
                          </p>
                          <p className="muted ds-small">
                            Labels are changed in the job:{' '}
                            <Link to="/jobs/$jobId/review" params={{ jobId }}>
                              fix them in the job
                            </Link>{' '}
                            and publish again to make the next version.
                          </p>
                        </>
                      )}
                    </div>
                  </section>
                )}
              </div>
            </div>
          </>
        )}
      </div>

    </section>
  );
}
