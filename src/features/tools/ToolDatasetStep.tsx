import { Link, type LinkProps } from '@tanstack/react-router';
import { Image as ImageIcon, TriangleAlert } from 'lucide-react';
import { formatBytes } from '@/features/dataset/datasetQueries.ts';
import { Select } from '@/shared/ui/Select.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { DatasetPicker, type DatasetItem } from './DatasetPicker.tsx';
import './tools.css';

/** One version as the versions list carries it. */
export interface ToolVersion {
  versionId: string;
  name?: string | null;
  state: string;
  frameCount?: number;
  classCounts?: Record<string, number> | null;
  sizeBytes?: number | null;
}

interface Props {
  /** The dataset the address names, or null when none is chosen (or the address names one that is not there). */
  chosen: DatasetItem | null;
  /** The chosen dataset's ready versions, newest first. */
  versions: ToolVersion[];
  /** The version the address names, when it is one of `versions`. */
  versionId: string;
  onVersion: (versionId: string) => void;
  /** Clears the chosen dataset and version (keeping `from`) and shows the list again. */
  onChange: () => void;
  /** Where a ready row of the list goes when it is chosen. */
  linkFor: (d: DatasetItem) => LinkProps;
  /** The chosen version's health warnings, when the health report says; undefined when it does not. */
  warnings: number | undefined;
  /** The health report of the chosen version. */
  healthLink: LinkProps;
  /** The chosen dataset's versions are on their way: the select waits behind a skeleton. */
  versionsLoading?: boolean;
  /** The chosen dataset's versions could not be loaded: the select becomes an alert with Retry. */
  versionsError?: boolean;
  /** Asks for the versions again (the Retry of the error alert). */
  onRetryVersions?: () => void;
}

/** "<n> images, <k> classes, <size>", from the chosen version when there is one, else the dataset. */
function factLine(src: { frameCount?: number; classCounts?: Record<string, number> | null; sizeBytes?: number | null }): string {
  const classes = Object.keys(src.classCounts ?? {}).length;
  const base = `${src.frameCount ?? 0} images, ${classes} ${classes === 1 ? 'class' : 'classes'}`;
  return src.sizeBytes != null ? `${base}, ${formatBytes(src.sizeBytes)}` : base;
}

/**
 * The first step of a tool page: the searchable list while no dataset is chosen, and the chosen dataset with its
 * version select, its fact line, its health and a Change button once one is.
 */
export function ToolDatasetStep({ chosen, versions, versionId, onVersion, onChange, linkFor, warnings, healthLink, versionsLoading, versionsError, onRetryVersions }: Props) {
  if (!chosen) {
    return (
      <section className="train-step-card" aria-label="Dataset">
        <div className="train-step-head">
          <span className="train-step-num" aria-hidden="true">
            1
          </span>
          <h2>Dataset</h2>
        </div>
        <DatasetPicker linkFor={linkFor} />
      </section>
    );
  }
  const selected = versions.find((v) => v.versionId === versionId) ?? null;
  return (
    <section className="train-step-card" aria-label="Dataset">
      <div className="train-step-head">
        <span className="train-step-num" aria-hidden="true">
          1
        </span>
        <h2>Dataset</h2>
      </div>
      <div className="tool-ds-chosen">
        <span className="train-ds-pic tool-ds-chosen-pic" aria-hidden="true">
          <ImageIcon />
        </span>
        <div className="tool-ds-chosen-text">
          <div className="tool-ds-chosen-name">
            <span className="train-ds-name">{chosen.name}</span>
            {versionsLoading ? (
              <Skeleton shape="lines" count={2} label="Loading the versions" />
            ) : versionsError ? (
              <div className="train-step-error" role="alert">
                <p>The versions could not be loaded.</p>
                <button type="button" className="btn btn-sm" onClick={onRetryVersions}>
                  Retry
                </button>
              </div>
            ) : versions.length > 0 ? (
              <Select aria-label="Version" value={selected?.versionId ?? ''} onChange={onVersion} options={versions.map((v) => ({ value: v.versionId, label: v.name ?? v.versionId }))} />
            ) : (
              <span className="muted">No version is ready yet</span>
            )}
          </div>
          <p className="train-ds-sub tool-ds-fact">{factLine(selected ?? chosen)}</p>
          <div className="tool-ds-health">
            {warnings !== undefined ? (
              <span className="tool-ds-warnings">
                <TriangleAlert aria-hidden="true" />
                {warnings} {warnings === 1 ? 'warning' : 'warnings'}
              </span>
            ) : null}
            <Link {...healthLink} className="box-link">
              See health
            </Link>
          </div>
        </div>
        <button type="button" className="btn btn-sm" onClick={onChange}>
          Change
        </button>
      </div>
    </section>
  );
}
