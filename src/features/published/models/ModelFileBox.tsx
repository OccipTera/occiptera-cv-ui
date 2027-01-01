import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Copy, Download, FileCheck, Info, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import type { TrainingContract } from '@/features/train/contract.ts';
import { packageOptions, savePackageFile } from '../queries.ts';

/** "21.5 MB" for a byte count; nothing for a size that is not a positive number. */
function sizeText(bytes: number): string {
  if (!(bytes > 0)) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The line under the checksum: what it was compared with, in words that promise no more than that. */
function StatusLine({ checksum }: { checksum: string }) {
  if (checksum === 'verified')
    return (
      <span className="mf-status ok">
        <Check aria-hidden="true" />
        <span>Matches the checksum recorded when training finished.</span>
      </span>
    );
  if (checksum === 'mismatch')
    return (
      <span className="mf-status warn">
        <TriangleAlert aria-hidden="true" />
        <span>The file has changed since training finished: its checksum no longer matches the one recorded then.</span>
      </span>
    );
  return (
    <span className="mf-status">
      <Info aria-hidden="true" />
      <span>Worked out from the stored file; this model was trained before checksums were recorded.</span>
    </span>
  );
}

/**
 * The "Model file" box of the model page: what the model is (family, weights format and size, licence), the SHA-256 of the weights
 * with a copy button and what it was compared with, and two downloads (the licence text and model.json). Everything is text.
 * Shown only for a model that has weights; a missing or failed package hides it, and a package without a manifest reads as unavailable.
 */
export function ModelFileBox({ runId, enabled, contract, family }: { runId: string; enabled: boolean; contract: TrainingContract | undefined; family: string | undefined }) {
  const api = useApi();
  const query = useQuery(packageOptions(api, runId, enabled));
  const [copied, setCopied] = useState(false);
  const save = useMutation({ mutationFn: (name: string) => savePackageFile(api, runId, name) });

  if (!enabled || query.isError) return null;
  if (query.isPending)
    return (
      <section className="box" aria-label="Model file">
        <div className="box-head">
          <h2 className="box-title">
            <FileCheck aria-hidden="true" /> Model file
          </h2>
        </div>
        <div className="mf-skel">
          <Skeleton shape="lines" count={3} label="Loading model file" />
        </div>
      </section>
    );
  const pack = query.data;
  if (!pack) return null;

  const manifestFamily = pack.manifest?.family || family;
  const familyLabel = contract?.families.find((entry) => entry.id === manifestFamily)?.label ?? manifestFamily ?? '–';
  const { weights, licence } = pack;
  // A package with no manifest cannot vouch for the checksum, even if a value came with it.
  const checksum = pack.manifest == null ? 'unavailable' : weights.checksum;
  const sha = checksum === 'unavailable' ? null : weights.sha256;
  const hosted = licence ? (contract?.hostedUse.find((entry) => entry.id === licence.commercialHostedUse)?.label ?? licence.commercialHostedUse) : '';
  const licenceFile = pack.files.find((file) => file.name.startsWith('licence/') && !file.name.endsWith('.json'));
  const hasManifest = pack.files.some((file) => file.name === 'model.json');
  const formatNote = [weights.file ? weights.file.split('/').pop() : '', sizeText(weights.size)].filter(Boolean).join(' · ');

  const copy = async () => {
    if (!sha) return;
    try {
      await navigator.clipboard.writeText(sha);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="box" aria-label="Model file">
      <div className="box-head">
        <h2 className="box-title">
          <FileCheck aria-hidden="true" /> Model file
        </h2>
      </div>
      <dl className="model-facts">
        <dt>Family</dt>
        <dd>{familyLabel}</dd>
        <dt>Format</dt>
        <dd className="mf-wrap">
          {weights.formatLabel || '–'}
          {formatNote ? <span className="mf-note mono">{formatNote}</span> : null}
        </dd>
        <dt>Licence</dt>
        {licence ? (
          <dd className="mf-wrap">
            {licence.code}
            {hosted ? <span className="mf-note">{hosted}</span> : null}
          </dd>
        ) : (
          <dd className="mf-wrap">
            <span className="muted">Not recorded</span>
          </dd>
        )}
        <dt>SHA-256</dt>
        {sha ? (
          <dd className="mf-wrap">
            <span className="mf-sum">
              <span className="mono" title={sha} aria-label={`SHA-256 ${sha}`}>
                {sha.slice(0, 16)}…
              </span>
              <button type="button" className="mf-copy" aria-label="Copy the full checksum" title="Copy the full checksum" onClick={() => void copy()}>
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              </button>
            </span>
            <StatusLine checksum={checksum} />
          </dd>
        ) : (
          <dd className="mf-wrap">
            <span className="muted">Not available right now</span>
          </dd>
        )}
      </dl>
      {licence?.warning ? (
        <p className="ex-agpl">
          <TriangleAlert aria-hidden="true" />
          <span>{licence.warning}</span>
        </p>
      ) : null}
      <div className="mf-links">
        {licenceFile ? (
          <button type="button" className="mf-link" disabled={save.isPending} onClick={() => save.mutate(licenceFile.name)}>
            <Download aria-hidden="true" />
            Licence text
          </button>
        ) : null}
        {hasManifest ? (
          <button type="button" className="mf-link" disabled={save.isPending} onClick={() => save.mutate('model.json')}>
            <Download aria-hidden="true" />
            model.json
          </button>
        ) : null}
      </div>
      {save.isError ? <p className="mf-status warn mf-error" role="alert">That file could not be downloaded. Try again.</p> : null}
    </section>
  );
}
