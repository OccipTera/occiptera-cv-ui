import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Box, Check, Copy, Download, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { isApiError } from '@/shared/api/problem.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { RunProgress } from '@/shared/ui/RunProgress.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { exportActive, exportsOptions, openLink, packageOptions, publishedKeys, savePackageFile, type ExportFormatView, type ModelExportView } from '../queries.ts';

function sizeText(bytes: number): string {
  if (!(bytes > 0)) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A measured number as written (0.0004, 0.03), never rounded to a tolerance it did not meet; no exponent notation. */
function num(value: number): string {
  if (!Number.isFinite(value)) return '–';
  if (value === 0) return '0';
  const text = Number(value.toPrecision(2)).toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
  return text;
}

/** The parity line: the measured largest difference and the tolerance it was held to, with where the check ran. */
export function parityText(parity: NonNullable<ModelExportView['parity']>, placement: string): string {
  const what = parity.source === 'generated' ? `${parity.images} generated test images` : `${parity.images} sample images`;
  // A difference above the absolute tolerance passed on the relative part (values of a large scale); say so.
  const allowed =
    parity.maxAbsDiff > parity.atol && parity.rtol > 0 ? `${num(parity.atol)} plus ${num(parity.rtol * 100)}% of each value` : num(parity.atol);
  return `Matches the trained model on ${what} (largest difference ${num(parity.maxAbsDiff)}, allowed ${allowed})${placement === 'machine' ? ', checked on your machine' : ''}`;
}

const RATE_LIMITED = 'You have started the most exports allowed for today. Try again tomorrow.';

/**
 * The "Export" box of the model page: one row per format the model's family can be exported to. It starts an export, shows it
 * waiting, running, ready (with the file, its checksum and the parity check) or failed, and downloads the file. Hidden for a model
 * without weights or when the exports route answers an error (older API); a family with no format says so in one line.
 */
export function ExportBox({ runId, enabled }: { runId: string; enabled: boolean }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const query = useQuery(exportsOptions(api, runId, enabled));
  const pack = useQuery(packageOptions(api, runId, enabled)).data;
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
  // The start error belongs to the list it was shown against: a new list (a refetch or a poll) retires it.
  const [startFailure, setStartFailure] = useState<{ message: string; list: unknown } | null>(null);
  const startError = startFailure && startFailure.list === query.data ? startFailure.message : null;
  // One key per attempt, so retrying a request that may have arrived cannot start a second export.
  const attemptKey = useRef<string | null>(null);

  const start = useMutation({
    meta: { inlineStatuses: [409, 429, 503] },
    mutationFn: async (format: string) => {
      attemptKey.current ??= crypto.randomUUID();
      return (
        await api.POST('/api/v1/training-runs/{run_id}/exports', {
          params: { path: { run_id: runId }, header: { 'Idempotency-Key': attemptKey.current } },
          body: { format: format as 'onnx' },
        })
      ).data;
    },
    onMutate: () => setStartFailure(null),
    onSuccess: () => {
      attemptKey.current = null;
      void queryClient.invalidateQueries({ queryKey: publishedKeys.exports(runId) });
    },
    onError: (error) => {
      // Keep the key when no answer came (a network error): the request may have arrived, and a retry must not start a second export.
      if (isApiError(error)) attemptKey.current = null;
      setStartFailure({ list: query.data, message: isApiError(error) && error.status === 429 ? RATE_LIMITED : isApiError(error) && error.message ? error.message : 'The export could not be started. Try again.' });
    },
  });
  const download = useMutation({
    mutationFn: async (exportId: string) => {
      const { data } = await api.GET('/api/v1/training-runs/{run_id}/exports/{export_id}/download', {
        params: { path: { run_id: runId, export_id: exportId }, query: { redirect: false } },
        parseAs: 'json',
      });
      const url = (data as { url?: string } | undefined)?.url;
      if (!url) throw new Error('No download link came back.');
      return url;
    },
    onSuccess: openLink,
  });
  const saveLicence = useMutation({ mutationFn: (name: string) => savePackageFile(api, runId, name) });

  // Hidden with no data to show (a first read that failed) or when the route answers 404; a failed poll keeps what is on screen.
  if (!enabled || (query.isError && (!query.data || (isApiError(query.error) && query.error.status === 404)))) return null;
  const head = (
    <div className="box-head">
      <h2 className="box-title">
        <Box aria-hidden="true" /> Export
      </h2>
    </div>
  );
  if (query.isPending)
    return (
      <section className="box" aria-label="Export">
        {head}
        <div className="mf-skel">
          <Skeleton shape="lines" count={2} label="Loading exports" />
        </div>
      </section>
    );
  const { formats, exports } = query.data;

  const licence = pack?.licence;
  const licenceFile = pack?.files.find((file) => file.name.startsWith('licence/') && !file.name.endsWith('.json'));
  const agpl = licence?.warning ? (
    <p className="ex-agpl">
      <TriangleAlert aria-hidden="true" />
      <span>
        Converted from {licence.code} weights: the same licence applies to this file.{' '}
        {licenceFile ? (
          <button type="button" className="mf-link" disabled={saveLicence.isPending} onClick={() => saveLicence.mutate(licenceFile.name)}>
            Licence text
          </button>
        ) : null}
      </span>
    </p>
  ) : null;
  const mismatch = pack?.manifest != null && pack.weights.checksum === 'mismatch';

  const copy = async (sha: string) => {
    try {
      await navigator.clipboard.writeText(sha);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const row = (format: ExportFormatView) => {
    const latest = exports.find((e) => e.format === format.format);
    const active = latest != null && exportActive(latest);
    const ready = latest?.state === 'COMPLETED' && latest.downloadPath != null && latest.file != null && latest.checksum === 'verified';
    const failed = latest != null && !active && !ready;
    const sha = ready ? latest.file?.sha256 : null;
    const waitingText = latest?.placement === 'machine' ? 'Waiting for your machine' : 'Waiting for a GPU worker';
    const help = format.machineOnly ? `${format.help} Runs on one of your Windows machines with the connector.` : format.help;
    const startButton = (label: string) => (
      <Button icon={<Box aria-hidden="true" />} disabled={active || mismatch || start.isPending} busy={start.isPending} onClick={() => start.mutate(format.format)}>
        {label}
      </Button>
    );
    return (
      <div key={format.format} className="ex-body">
        <div className="ex-row">
          <span className="ex-fmt">{format.label}</span>
          {ready && latest ? (
            <Button icon={<Download aria-hidden="true" />} busy={download.isPending} onClick={() => download.mutate(latest.exportId)}>
              Download {format.label}
            </Button>
          ) : (
            startButton(failed ? 'Export again' : `Export as ${format.label}`)
          )}
        </div>
        <p className="ex-help">{help}</p>
        {active && latest ? <RunProgress run={latest} title="Export" queuedLabel={waitingText} /> : null}
        {ready && latest?.file ? (
          <div className="ex-file">
            <span>
              <span className="mono">{latest.file.name}</span>
              {sizeText(latest.file.size) ? ` · ${sizeText(latest.file.size)}` : ''}
            </span>
            {sha ? (
              <span className="mf-sum">
                <span className="mono" title={sha} aria-label={`SHA-256 ${sha}`}>
                  SHA-256 {sha.slice(0, 16)}…
                </span>
                <button type="button" className="mf-copy" aria-label="Copy the full checksum" title="Copy the full checksum" onClick={() => void copy(sha)}>
                  {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                </button>
                <span className="visually-hidden" role="status">{copied ? 'Copied' : ''}</span>
              </span>
            ) : null}
            {latest.parity ? (
              <span className="mf-status ok">
                <Check aria-hidden="true" />
                <span>{parityText(latest.parity, latest.placement)}</span>
              </span>
            ) : null}
          </div>
        ) : null}
        {failed && latest ? (
          <p className="ex-error" role="alert">
            {latest.state === 'COMPLETED' ? 'The export file could not be checked, so it is not offered.' : latest.error || 'The model could not be exported.'}
          </p>
        ) : null}
        {mismatch ? (
          <span className="mf-status warn">
            <TriangleAlert aria-hidden="true" />
            <span>The weights no longer match the checksum recorded at the end of training, so they cannot be exported.</span>
          </span>
        ) : null}
        {startError ? (
          <p className="ex-error" role="alert">
            {startError}
          </p>
        ) : null}
        {download.isError ? (
          <p className="ex-error" role="alert">
            That file could not be downloaded. Try again.
          </p>
        ) : null}
        {agpl}
      </div>
    );
  };

  return (
    <section className="box" aria-label="Export">
      {head}
      {formats.length === 0 ? (
        <div className="ex-body">
          <p className="ex-help">This model family cannot be exported yet.</p>
        </div>
      ) : (
        formats.map(row)
      )}
    </section>
  );
}
