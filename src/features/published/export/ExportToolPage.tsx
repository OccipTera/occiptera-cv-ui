import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { libraryDatasetsOptions } from '@/features/library/queries.ts';
import { RunsTable } from '@/features/runs/RunsTable.tsx';
import { versionHealthOptions } from '@/features/published/health/queries.ts';
import { datasetOutputsOptions, datasetVersionsOptions, openLink, publishedKeys } from '@/features/published/queries.ts';
import { ToolDatasetStep } from '@/features/tools/ToolDatasetStep.tsx';
import { ToolLayout } from '@/features/tools/ToolLayout.tsx';
import { ToolSummary } from '@/features/tools/ToolSummary.tsx';
import { useRovingFocus } from '@/shared/a11y/rovingFocus.tsx';
import { relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { toast } from '@/shared/ui/toast.ts';
import type { components } from '@/shared/api/schema';

type ExportFormat = components['schemas']['StartExport']['format'];

/** The four formats, in the order the form shows them. */
const FORMATS: Array<{ value: ExportFormat; label: string; hint: string }> = [
  { value: 'yolo', label: 'YOLO', hint: 'labels and data.yaml' },
  { value: 'coco', label: 'COCO JSON', hint: 'one JSON file' },
  { value: 'voc', label: 'Pascal VOC', hint: 'XML per image' },
  { value: 'masks', label: 'Mask PNGs', hint: 'one PNG per frame' },
];

const FORMAT_LABEL: Record<ExportFormat, string> = { yolo: 'YOLO', coco: 'COCO JSON', voc: 'Pascal VOC', masks: 'Mask PNGs' };

/** The states in which an export is over. */
const DONE = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

/**
 * The Export tool at /tools/export: the dataset step, the format step, the summary with the start button, and the
 * recent exports. The form opens with the settings of the output named by `?from=`, else the newest export of the
 * version, else YOLO without frames. One export of a version at a time, as the dataset page's was.
 */
export function ExportToolPage() {
  const search = useSearch({ strict: false }) as { dataset?: string; version?: string; from?: string };
  const datasetId = search.dataset ?? '';
  const versionId = search.version ?? '';
  const from = search.from ?? '';
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const datasets = useQuery(libraryDatasetsOptions(api));
  const chosen = datasetId ? (datasets.data ?? []).find((d) => d.datasetId === datasetId) ?? null : null;
  const versions = useQuery({ ...datasetVersionsOptions(api, datasetId), enabled: Boolean(datasetId) });
  const versionsLoading = versions.isPending && Boolean(datasetId);
  const versionsError = versions.isError;
  const readyVersions = (versions.data?.items ?? []).filter((v) => v.state === 'ready');
  const selected = readyVersions.find((v) => v.versionId === versionId) ?? null;

  // A dataset in the address without a ready version chosen gets the newest one, written to the address.
  useEffect(() => {
    const ready = (versions.data?.items ?? []).filter((v) => v.state === 'ready');
    if (datasetId && ready.length > 0 && !ready.some((v) => v.versionId === versionId)) {
      void navigate({ to: '/tools/export', search: { dataset: datasetId, version: ready[0]!.versionId, ...(from ? { from } : {}) }, replace: true });
    }
  }, [datasetId, versions.data, versionId, from, navigate]);

  const outputs = useQuery(datasetOutputsOptions(api, datasetId, versionId));
  const items = outputs.data?.items ?? [];
  // This version's exports, newest first (the list is already newest first).
  const exports = items.filter((o) => o.tool === 'export');
  const latest = exports[0] ?? null;
  const latestState = latest?.state.toUpperCase() ?? '';
  const exportRunning = Boolean(latest) && !DONE.has(latestState);

  const health = useQuery(versionHealthOptions(api, datasetId, versionId));
  const warnings = health.data?.state === 'ready' && health.data.report ? health.data.report.summary.warnings : undefined;

  // The settings the form should open with: the `?from=` output if it is an export of this
  // version, else the newest export, else YOLO without frames. Until the user picks something the
  // values are derived from that output (which loads after mount); once they do, the picks win.
  const [picked, setPicked] = useState<{ format: ExportFormat; includeFrames: boolean } | null>(null);
  const seed = (from ? exports.find((o) => o.outputId === from) : undefined) ?? latest;
  const seedFormat = seed?.settings?.format;
  const format = picked?.format ?? (seedFormat === 'coco' || seedFormat === 'voc' || seedFormat === 'masks' ? seedFormat : 'yolo');
  const includeFrames = picked?.includeFrames ?? Boolean(seed?.settings?.includeFrames);
  const setFormat = (value: ExportFormat) => setPicked({ format: value, includeFrames });
  const setIncludeFrames = (value: boolean) => setPicked({ format, includeFrames: value });

  // One key per attempt, so retrying a request that may have arrived cannot start a second export.
  const attemptKey = useRef<string | null>(null);
  const start = useMutation({
    mutationFn: async () => {
      attemptKey.current ??= crypto.randomUUID();
      return (
        await api.POST('/api/v1/datasets/{dataset_id}/versions/{version_id}/exports', {
          params: { path: { dataset_id: datasetId, version_id: versionId }, header: { 'Idempotency-Key': attemptKey.current } },
          body: { format, includeFrames },
        })
      ).data!;
    },
    onSuccess: (output) => {
      attemptKey.current = null;
      toast.success('Export started.', `export-${output.outputId}`);
      // The new output is listed on the Runs page; read both lists again so it shows as running on top.
      void queryClient.invalidateQueries({ queryKey: publishedKeys.outputs(datasetId, versionId) });
      void queryClient.invalidateQueries({ queryKey: ['activity', 'runs'] });
      void navigate({ to: '/runs', search: { kind: 'export', dataset: datasetId } });
    },
    onError: () => {
      // The app-wide handler toasts the server message (e.g. the 409 when one is already running);
      // here we only reset the key so a later attempt can send a fresh one.
      attemptKey.current = null;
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

  // Radio pattern: one tab stop on the checked choice; the arrows move the checked state.
  const formatIndex = Math.max(0, FORMATS.findIndex((f) => f.value === format));
  const { setItemRef: setFormatRef, onKeyDown: onFormatKeyDown } = useRovingFocus({
    direction: 'vertical',
    count: FORMATS.length,
    activeIndex: formatIndex,
    onMove: (index) => setFormat(FORMATS[index]!.value),
  });

  const busy = start.isPending || exportRunning;
  // Step 2 is inert until a ready version is chosen: the formats and the checkbox cannot be picked yet.
  const inert = !selected;

  const setVersion = (value: string) => void navigate({ to: '/tools/export', search: { dataset: datasetId, version: value, ...(from ? { from } : {}) }, replace: true });
  const change = () => void navigate({ to: '/tools/export', search: from ? { from } : {} });

  const rows = [
    { k: 'Dataset', v: chosen && selected ? [chosen.name, selected.name].filter(Boolean).join(' ') : 'Choose a dataset' },
    { k: 'Format', v: FORMAT_LABEL[format] },
    { k: 'Images', v: includeFrames ? 'Included' : 'Labels only' },
    { k: 'Runs on', v: 'Cloud' },
  ];

  return (
    <ToolLayout
      title="Export"
      steps={
        <>
          <ToolDatasetStep
            chosen={chosen}
            versions={readyVersions}
            versionId={selected?.versionId ?? ''}
            onVersion={setVersion}
            onChange={change}
            linkFor={(d) => ({ to: '/tools/export', search: { dataset: d.datasetId, version: d.newestVersion?.versionId ?? '', ...(from ? { from } : {}) } })}
            warnings={warnings}
            healthLink={selected ? { to: '/datasets/$datasetId', params: { datasetId }, search: { version: selected.versionId, tab: 'health' } } : { to: '/datasets/$datasetId', params: { datasetId } }}
            versionsLoading={versions.isPending && Boolean(datasetId)}
            versionsError={versions.isError}
            onRetryVersions={() => void versions.refetch()}
          />
          {versionsLoading || versionsError ? null : (
          <section className="train-step-card" aria-label="Format">
            <div className="train-step-head">
              <span className="train-step-num" aria-hidden="true">
                2
              </span>
              <h2>Format</h2>
            </div>
            <div className="tool-format-body">
              <div className="export-tool-formats" role="radiogroup" aria-label="Format" onKeyDown={onFormatKeyDown}>
                {FORMATS.map((choice, index) => (
                  <button
                    key={choice.value}
                    ref={setFormatRef(index)}
                    type="button"
                    role="radio"
                    aria-checked={format === choice.value}
                    tabIndex={index === formatIndex ? 0 : -1}
                    disabled={busy || inert}
                    className={`export-tool-format${format === choice.value ? ' selected' : ''}`}
                    onClick={() => setFormat(choice.value)}
                  >
                    <span className="export-tool-format-label">{choice.label}</span>
                    <span className="muted">{choice.hint}</span>
                  </button>
                ))}
              </div>
              <label className="export-tool-frames">
                <input
                  type="checkbox"
                  checked={includeFrames}
                  disabled={busy || inert}
                  aria-label="Include the images cut from the video"
                  onChange={(event) => setIncludeFrames(event.target.checked)}
                />
                <span>Include the images cut from the video</span>
              </label>
            </div>
          </section>
          )}
          {versionId ? (
            <section className="train-step-card" aria-label="Latest export">
              <div className="train-step-head">
                <h2>Latest export</h2>
              </div>
              <div className="export-tool-body tool-latest-body">
                {outputs.isPending ? (
                  <Skeleton shape="lines" count={2} label="Loading exports" />
                ) : !latest ? (
                  <p className="empty-hint">Nothing has been exported from this version yet.</p>
                ) : exportRunning ? (
                  <>
                    <RunProgress run={{ state: latest.state, percent: latest.percent, error: latest.error }} variant="full" title="Export" />
                    {latest.error ? (
                      <p className="muted">
                        The last attempt failed: {latest.error} It is tried again by itself in a few minutes.
                      </p>
                    ) : null}
                  </>
                ) : latestState === 'COMPLETED' ? (
                  <div className="export-tool-result">
                    <span className="muted">
                      {FORMAT_LABEL[(latest.settings?.format as ExportFormat) ?? 'yolo']}
                      {latest.settings?.includeFrames ? ', with frames' : ''} · {relativeTime(latest.endedAt ?? latest.createdAt)}
                    </span>
                    <div className="export-tool-result-actions">
                      <Button size="sm" busy={download.isPending} disabled={!latest.result?.downloadPath} onClick={() => download.mutate(latest.outputId)}>
                        Download
                      </Button>
                    </div>
                  </div>
                ) : latestState === 'FAILED' ? (
                  <p role="alert" className="export-tool-error">
                    {latest.error ?? 'The export failed.'}
                  </p>
                ) : (
                  <p className="empty-hint">The last export was stopped.</p>
                )}
              </div>
            </section>
          ) : null}
        </>
      }
      summary={
        <ToolSummary
          rows={rows}
          startLabel="Export"
          startHint={selected ? 'The file appears in Runs when it is ready.' : 'Choose a dataset first.'}
          startDisabled={busy || inert}
          busy={start.isPending}
          onStart={() => start.mutate()}
        />
      }
      recent={{ title: 'Recent exports', link: { to: '/runs', search: { kind: 'export' } }, body: <RunsTable api={api} filters={{ kind: ['export'], dataset: '', status: '' }} limit={5} /> }}
    />
  );
}
