import { useParams } from '@tanstack/react-router';
import type { ComponentType } from 'react';
import { TrainPage } from '@/features/train/TrainPage.tsx';
import { getTool, type ToolId } from './tools.ts';
import { ExportToolPage } from './tools/export/ExportToolPage.tsx';

/** The page of each tool. Add a tool to `tools.ts` and its page here. */
const PAGES: Record<ToolId, ComponentType> = {
  train: TrainPage,
  export: ExportToolPage,
};

/** What `/jobs/$jobId/dataset/$versionId/$toolId` shows: the page of that tool, or a message for a name that is not a tool. */
export function ToolRoutePage() {
  const { toolId } = useParams({ strict: false }) as { toolId: string };
  const tool = getTool(toolId);
  if (!tool) return <p className="empty-hint">There is no tool called &ldquo;{toolId}&rdquo;.</p>;
  const Page = PAGES[tool.id];
  return <Page />;
}
