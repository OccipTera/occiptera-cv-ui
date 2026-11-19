import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useMatches, useParams } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { EditorProvider, useEditor } from '@/features/annotate/EditorProvider.tsx';
import type { DatasetPathId } from '@/features/dataset/datasetPaths.ts';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { STEPS } from '@/features/jobs/paths.ts';
import { TerminalDock } from '@/features/terminal/TerminalDock.tsx';
import { type Place } from './displaySteps.ts';
import { StepStrip } from './StepStrip.tsx';
import { writeLastStep } from './lastStep.ts';
import { parseWorkflow } from './workflow.ts';

/** Which page of the job is in view, from the route. */
function placeOf(routeId: string): Place | null {
  if (routeId.endsWith('/dataset')) return 'dataset';
  if (routeId.includes('/option/')) return 'option';
  return STEPS.find((step) => routeId.endsWith(`/${step}`)) ?? null;
}

/** The strip lives inside the editor so it can tell that the boxes have unsaved edits. */
function Strip({ jobId, workflow }: { jobId: string; workflow: ReturnType<typeof parseWorkflow> }) {
  const matches = useMatches();
  const last = matches[matches.length - 1];
  const routeId = last?.routeId ?? '';
  const place = placeOf(routeId);
  const pathId = (last?.params as { pathId?: string } | undefined)?.pathId;
  // The page in view is remembered, the Use dataset pages included, so coming back to the job lands on the same page.
  useEffect(() => {
    const step = STEPS.find((s) => s === place);
    if (step) writeLastStep(jobId, step);
    else if (place === 'dataset') writeLastStep(jobId, 'dataset');
    else if (place === 'option' && pathId) writeLastStep(jobId, `option/${pathId}`);
  }, [jobId, place, pathId]);
  const unsaved = useEditor((s) => s.isDirty());
  const activePath: DatasetPathId | null = place === 'train' ? 'train' : place === 'option' ? ((pathId as DatasetPathId | undefined) ?? null) : null;
  return <StepStrip jobId={jobId} workflow={workflow} place={place} activePath={activePath} unsaved={unsaved && place === 'annotate'} />;
}

/** What one job shows: the step strip, the step in view (scrolls), and the output dock. */
function JobFrame({ jobId, workflow }: { jobId: string; workflow: ReturnType<typeof parseWorkflow> }) {
  const matches = useMatches();
  const place = placeOf(matches[matches.length - 1]?.routeId ?? '');
  return (
    <>
      <Strip jobId={jobId} workflow={workflow} />
      <div className="view-slot">
        <Outlet />
      </div>
      {place === 'dataset' ? null : <TerminalDock key={jobId} jobId={jobId} />}
    </>
  );
}

/**
 * The page around one job. The data is the workspace aggregate the route loader already fetched;
 * nothing else about the job is kept anywhere else.
 */
export function JobLayout() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const { data: workspace } = useQuery(workspaceOptions(api, jobId));

  if (!workspace) return null;
  return (
    // A new editor (boxes, undo history, selection) for every job; nothing carries over.
    <EditorProvider key={jobId} objects={workspace.objects} classes={workspace.classes}>
      <JobFrame jobId={jobId} workflow={parseWorkflow(workspace.workflow)} />
    </EditorProvider>
  );
}
