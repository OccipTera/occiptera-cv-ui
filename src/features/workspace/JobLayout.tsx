import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useMatches, useParams } from '@tanstack/react-router';
import { HeaderTitle } from '@/app/frame.tsx';
import { useApi } from '@/app/services.tsx';
import { EditorProvider, useEditor } from '@/features/annotate/EditorProvider.tsx';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { STEPS, type Step } from '@/features/jobs/paths.ts';
import { isActiveRun, useJobRuns } from '@/features/runs/jobRuns.ts';
import { Output } from '@/features/train/run/output/Output.tsx';
import { jobDisplayName } from '@/shared/lib/format.ts';
import { PageLoader } from '@/shared/ui/PageLoader.tsx';
import { type Place } from './displaySteps.ts';
import { JobBar } from './JobBar.tsx';
import { useLoaderHold } from './jobLoading.ts';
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
function Bar({ jobId, workflow, name, hasVideo }: { jobId: string; workflow: ReturnType<typeof parseWorkflow>; name: string; hasVideo: boolean }) {
  const matches = useMatches();
  const last = matches[matches.length - 1];
  const place = placeOf(last?.routeId ?? '');
  // The page in view is remembered, so coming back to the job lands on the same step.
  useEffect(() => {
    if (place) writeLastStep(jobId, STEP_OF_PLACE[place]);
  }, [jobId, place]);
  const unsaved = useEditor((s) => s.isDirty());
  return <JobBar jobId={jobId} workflow={workflow} place={place} unsaved={unsaved && place === 'annotate'} name={name} hasVideo={hasVideo} />;
}

/** The dock's run: the job's newest tracking run, or none (the job-level lines) while there is no run. */
function useJobOutputRun(jobId: string): { runId: string; failed: boolean; running: boolean } {
  const { latestOf } = useJobRuns(jobId);
  const tracking = latestOf('tracking');
  if (!tracking) return { runId: '', failed: false, running: false };
  return { runId: tracking.runId, failed: tracking.state.toUpperCase() === 'FAILED', running: isActiveRun(tracking) };
}

/** What one job shows: the step strip, the step in view (scrolls), and the output dock. */
function JobFrame({ jobId, workflow, name, hasVideo }: { jobId: string; workflow: ReturnType<typeof parseWorkflow>; name: string; hasVideo: boolean }) {
  const matches = useMatches();
  const place = placeOf(matches[matches.length - 1]?.routeId ?? '');
  const run = useJobOutputRun(jobId);
  return (
    <div className="job-frame">
      <Bar jobId={jobId} workflow={workflow} name={name} hasVideo={hasVideo} />
      <div className="view-slot">
        <Outlet />
      </div>
      {place === 'publish' ? null : <Output key={jobId} jobId={jobId} run={run} defaultSize="line" />}
    </div>
  );
}

/**
 * The page around one job. The data is the workspace aggregate the route loader already fetched;
 * nothing else about the job is kept anywhere else.
 */
export function JobLayout() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  return <OpenJob key={jobId} jobId={jobId} />;
}

/** What shows while a job opens: the logo in the middle of the step area. Only that area waits; the page around it (the output dock) is already there. */
export function JobLoading({ jobId }: { jobId: string }) {
  return (
    <div className="job-frame">
      <div className="view-slot">
        <PageLoader overlay delayMs={0} />
      </div>
      <Output key={jobId} jobId={jobId} run={{ runId: '', failed: false, running: false }} defaultSize="line" />
    </div>
  );
}

/** One job, from the moment it starts opening: the loader holds for its minimum time, then the job shows. */
function OpenJob({ jobId }: { jobId: string }) {
  const api = useApi();
  const { data: workspace } = useQuery(workspaceOptions(api, jobId));
  const holding = useLoaderHold(jobId);
  if (!workspace || holding) return <JobLoading jobId={jobId} />;
  const name = jobDisplayName({ jobId, ...(workspace.job as { name?: string; videoFile?: string | null }) });
  const hasVideo = Boolean((workspace.job as { video_file?: string | null; videoFile?: string | null }).video_file ?? (workspace.job as { videoFile?: string | null }).videoFile);
  return (
    // A new editor (boxes, undo history, selection) for every job; nothing carries over.
    <EditorProvider key={jobId} objects={workspace.objects} classes={workspace.classes}>
      <NextActionProvider>
        {/* The job's name is the page's h1, in the header, with the way back to the list. */}
        <HeaderTitle title={name} trail={{ label: 'Jobs', link: { to: '/jobs' } }} />
        <JobFrame jobId={jobId} workflow={parseWorkflow(workspace.workflow)} name={name} hasVideo={hasVideo} />
      </NextActionProvider>
    </EditorProvider>
  );
}
