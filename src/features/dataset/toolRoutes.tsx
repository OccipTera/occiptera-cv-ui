import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import type { ComponentType } from 'react';
import { useApi } from '@/app/services.tsx';
import { TrainPage } from '@/features/train/TrainPage.tsx';
import { getTool, type ToolId } from './tools.ts';
import { ExportToolPage } from './tools/export/ExportToolPage.tsx';
import { versionsOptions } from './versions.ts';

/** The page of each tool. Add a tool to `tools.ts` and its page here. */
const PAGES: Record<ToolId, ComponentType> = {
  train: TrainPage,
  export: ExportToolPage,
};

/** Dataset > v2 > Train: where this tool run sits, with a way back to the version. */
function Breadcrumb({ jobId, versionId, toolTitle }: { jobId: string; versionId: string; toolTitle: string }) {
  const api = useApi();
  const versions = useQuery(versionsOptions(api, jobId)).data?.items;
  const name = versions?.find((v) => v.versionId === versionId)?.name ?? versionId;
  return (
    <nav className="tool-breadcrumb" aria-label="You are here">
      <Link to="/jobs/$jobId/dataset" params={{ jobId }}>
        Dataset
      </Link>
      <span aria-hidden="true"> › </span>
      <Link to="/jobs/$jobId/dataset" params={{ jobId }} search={{ version: versionId }}>
        {name}
      </Link>
      <span aria-hidden="true"> › </span>
      <span aria-current="page">{toolTitle}</span>
    </nav>
  );
}

/** What `/jobs/$jobId/dataset/$versionId/$toolId` shows: the page of that tool under a breadcrumb, or a message for a name that is not a tool. */
export function ToolRoutePage() {
  const { jobId, versionId, toolId } = useParams({ strict: false }) as { jobId: string; versionId: string; toolId: string };
  const tool = getTool(toolId);
  if (!tool) return <p className="empty-hint">There is no tool called &ldquo;{toolId}&rdquo;.</p>;
  const Page = PAGES[tool.id];
  return (
    <>
      <Breadcrumb jobId={jobId} versionId={versionId} toolTitle={tool.title} />
      <Page />
    </>
  );
}
