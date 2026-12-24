import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useSearch } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { relativeTime } from '@/shared/lib/format.ts';
import { useRovingFocus } from '@/shared/a11y/rovingFocus.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { datasetOptions, datasetOutputsOptions, datasetVersionOptions, openLink, publishedKeys } from '../queries.ts';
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
 * The Export tool: choose a format, start an export of the version, watch it, and download the file.
 * The form opens with the settings of the output named by `?from=`, else the newest export of the
 * version, else YOLO without frames. The latest export is always shown below the form.
 */
export function ExportToolPage() {
  const { datasetId, versionId } = useParams({ strict: false }) as { datasetId: string; versionId: string };
  const search = useSearch({ strict: false }) as { from?: string };
  const api = useApi();
  const queryClient = useQueryClient();

  const dataset = useQuery(datasetOptions(api, datasetId)).data;
  const version = useQuery(datasetVersionOptions(api, datasetId, versionId)).data;
  const outputs = useQuery(datasetOutputsOptions(api, datasetId, versionId));
  const items = outputs.data?.items ?? [];
  // This version's exports, newest first (the list is already newest first).
  const exports = items.filter((o) => o.tool === 'export');
  const latest = exports[0] ?? null;
  const latestState = latest?.state.toUpperCase() ?? '';
  const exportRunning = Boolean(latest) && !DONE.has(latestState);

  // The settings the form should open with: the `?from=` output if it is an export of this
  // version, else the newest export, else YOLO without frames. Until the user picks something the
  // values are derived from that output (which loads after mount); once they do, the picks win.
  const [picked, setPicked] = useState<{ format: ExportFormat; includeFrames: boolean } | null>(null);
  const seed = (search.from ? exports.find((o) => o.outputId === search.from) : undefined) ?? latest;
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
      // The new output is listed on this page; read it back so it shows as running.
      void queryClient.invalidateQueries({ queryKey: publishedKeys.outputs(datasetId, versionId) });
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

  return (
    <section className="view export-tool-view" aria-label="Export">
      <PageHeader title={`Export ${[dataset?.name, version?.name].filter(Boolean).join(' ')}`.trim()} />

      <div className="export-tool-body">
        <div className="panel publish-card" aria-label="Format">
          <div className="train-card-title">Format</div>
          <div className="export-tool-formats" role="radiogroup" aria-label="Format" onKeyDown={onFormatKeyDown}>
            {FORMATS.map((choice, index) => (
              <button
                key={choice.value}
                ref={setFormatRef(index)}
                type="button"
                role="radio"
                aria-checked={format === choice.value}
                tabIndex={index === formatIndex ? 0 : -1}
                disabled={busy}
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
              disabled={busy}
              aria-label="Include the frames"
              onChange={(event) => setIncludeFrames(event.target.checked)}
            />
            <span>Include the frames (images cut from the video)</span>
          </label>
          <div className="train-run-actions">
            <Button variant="primary" busy={busy} onClick={() => start.mutate()}>
              Export
            </Button>
          </div>
        </div>

        <section className="panel publish-card" aria-label="Latest export">
          <div className="train-card-title">Latest export</div>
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
        </section>
      </div>
    </section>
  );
}
