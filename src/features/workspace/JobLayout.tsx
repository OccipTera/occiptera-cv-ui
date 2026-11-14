import { useQuery } from '@tanstack/react-query';
import { Outlet, useMatches, useParams } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { STEPS, type Step } from '@/features/jobs/paths.ts';
import { jobDisplayName } from '@/shared/lib/format.ts';
import { EditorProvider } from '@/features/annotate/EditorProvider.tsx';
import { TerminalDock } from '@/features/terminal/TerminalDock.tsx';
import { StepStrip } from './StepStrip.tsx';
import { parseWorkflow } from './workflow.ts';
import styles from './JobLayout.module.css';

/**
 * The page around one job: its name, the step strip, and the step in view. The data
 * is the workspace aggregate the route loader already fetched; nothing else about
 * the job is kept anywhere else.
 */
export function JobLayout() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const { data: workspace } = useQuery(workspaceOptions(api, jobId));
  const matches = useMatches();
  const last = matches[matches.length - 1]?.routeId ?? '';
  const current = STEPS.find((step) => last.endsWith(`/${step}`)) ?? null;

  if (!workspace) return null;
  const job = workspace.job as { jobId?: string; videoFile?: string | null; video_file?: string | null };
  const name = jobDisplayName({ jobId, videoFile: job.videoFile ?? job.video_file ?? null });

  return (
    <div className={styles.layout}>
      <h1 className={styles.title}>{name}</h1>
      <StepStrip jobId={jobId} workflow={parseWorkflow(workspace.workflow)} current={current as Step | null} />
      <div className={styles.step}>
        {/* A new editor (boxes, undo history, selection) for every job; nothing carries over. */}
        <EditorProvider key={jobId} objects={workspace.objects} classes={workspace.classes}>
          <Outlet />
        </EditorProvider>
      </div>
      <TerminalDock key={jobId} jobId={jobId} />
    </div>
  );
}
