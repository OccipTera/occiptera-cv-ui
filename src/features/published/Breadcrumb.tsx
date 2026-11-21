import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { datasetOptions, datasetVersionOptions } from './queries.ts';

/**
 * Datasets › <dataset> › <version> › <page>: where this page sits, with a way back up. `versionId` and `label` are optional, so the
 * same trail serves the dataset page, the options page and each option's page.
 */
export function Breadcrumb({ datasetId, versionId, label }: { datasetId: string; versionId?: string; label?: string }) {
  const api = useApi();
  const dataset = useQuery(datasetOptions(api, datasetId)).data;
  const version = useQuery(datasetVersionOptions(api, datasetId, versionId ?? '')).data;
  return (
    <nav className="tool-breadcrumb" aria-label="You are here">
      <Link to="/datasets">Datasets</Link>
      <span aria-hidden="true"> › </span>
      {versionId || label ? (
        <Link to="/datasets/$datasetId" params={{ datasetId }}>
          {dataset?.name ?? datasetId}
        </Link>
      ) : (
        <span aria-current="page">{dataset?.name ?? datasetId}</span>
      )}
      {versionId ? (
        <>
          <span aria-hidden="true"> › </span>
          {label ? (
            <Link to="/datasets/$datasetId" params={{ datasetId }} search={{ version: versionId }}>
              {version?.name ?? versionId}
            </Link>
          ) : (
            <span aria-current="page">{version?.name ?? versionId}</span>
          )}
        </>
      ) : null}
      {label ? (
        <>
          <span aria-hidden="true"> › </span>
          <span aria-current="page">{label}</span>
        </>
      ) : null}
    </nav>
  );
}
