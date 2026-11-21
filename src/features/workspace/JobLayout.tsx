import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useMatches, useParams } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { EditorProvider, useEditor } from '@/features/annotate/EditorProvider.tsx';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { STEPS, type Step } from '@/features/jobs/paths.ts';
import { jobDisplayName } from '@/shared/lib/format.ts';
import { PageLoader } from '@/shared/ui/PageLoader.tsx';
import { TerminalDock } from '@/features/terminal/TerminalDock.tsx';
import { type Place } from './displaySteps.ts';
import { JobBar } from './JobBar.tsx';
import { NextActionProvider } from './nextAction.tsx';
import { writeLastStep } from './lastStep.ts';
import { parseWorkflow } from './workflow.ts';

/** Which page of the job is in view, from the route. */
function placeOf(routeId: string): Place | null {
  if (routeId.endsWith('/fix')) return 'fix';
  return STEPS.find((step) => routeId.endsWith(`/${step}`)) ?? null;
}

/** The step a page belongs to, for remembering where the person was. */
const STEP_OF_PLACE: Record<Place, Step> = {
  annotate: 'annotate', track: 'track', review: 'review', publish: 'publish', fix: 'review',
};

/** The strip lives inside the editor so it can tell that the boxes have unsaved edits. */
function Bar({ jobId, name, frames, workflow }: { jobId: string; name: string; frames: number | null | undefined; workflow: ReturnType<typeof parseWorkflow> }) {
  const matches = useMatches();
  const last = matches[matches.length - 1];
  const place = placeOf(last?.routeId ?? '');
  // The page in view is remembered, so coming back to the job lands on the same step.
  useEffect(() => {
    if (place) writeLastStep(jobId, STEP_OF_PLACE[place]);
  }, [jobId, place]);
  const unsaved = useEditor((s) => s.isDirty());
  return <JobBar jobId={jobId} name={name} frames={frames} workflow={workflow} place={place} unsaved={unsaved && place === 'annotate'} />;
}

/** What one job shows: the step strip, the step in view (scrolls), and the output dock. */
function JobFrame({ jobId, name, frames, workflow }: { jobId: string; name: string; frames: number | null | undefined; workflow: ReturnType<typeof parseWorkflow> }) {
  const matches = useMatches();
  const place = placeOf(matches[matches.length - 1]?.routeId ?? '');
  return (
    <div className="job-frame">
      <Bar jobId={jobId} name={name} frames={frames} workflow={workflow} />
      <div className="view-slot">
        <Outlet />
      </div>
      {place === 'publish' ? null : <TerminalDock key={jobId} jobId={jobId} />}
    </div>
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

  if (!workspace) return <PageLoader />;
  return (
    // A new editor (boxes, undo history, selection) for every job; nothing carries over.
    <EditorProvider key={jobId} objects={workspace.objects} classes={workspace.classes}>
      <NextActionProvider>
        <JobFrame
          jobId={jobId}
          name={jobDisplayName({ jobId, name: (workspace.job as { name?: string }).name, videoFile: (workspace.job as { video_file?: string }).video_file })}
          frames={(workspace.video as { frameCount?: number | null } | undefined)?.frameCount}
          workflow={parseWorkflow(workspace.workflow)}
        />
      </NextActionProvider>
    </EditorProvider>
  );
}
