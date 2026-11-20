import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  useNavigate,
  Link,
  type RouterHistory,
  type RouteComponent,
  redirect,
} from '@tanstack/react-router';
import { z } from 'zod';
import { JobsPage } from '@/features/jobs/JobsPage.tsx';
import { HomePage } from '@/features/jobs/HomePage.tsx';
import { STEPS, STEP_LABELS, type Step } from '@/features/jobs/paths.ts';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { AnnotatePage } from '@/features/annotate/AnnotatePage.tsx';
import { SettingsPanel } from '@/features/settings/SettingsPanel.tsx';
import { TrainPage } from '@/features/train/TrainPage.tsx';
import { ReviewPage } from '@/features/review/ReviewStep.tsx';
import { DatasetPage } from '@/features/dataset/DatasetPage.tsx';
import { DatasetsPage } from '@/features/library/DatasetsPage.tsx';
import { ModelsPage } from '@/features/library/ModelsPage.tsx';
import { ToolRoutePage } from '@/features/dataset/toolRoutes.tsx';
import { PublishPage } from '@/features/publish/PublishPage.tsx';
import { TrackPage } from '@/features/track/TrackPage.tsx';
import { JobLayout } from '@/features/workspace/JobLayout.tsx';
import { readLastStep } from '@/features/workspace/lastStep.ts';
import { furthestUnlocked, isUnlocked, parseWorkflow } from '@/features/workspace/workflow.ts';
import { isApiError } from '@/shared/api/problem.ts';
import type { Api } from '@/shared/api/client.ts';
import { toast } from '@/shared/ui/toast.ts';
import { ViewSlot } from '@/shared/ui/ViewSlot.tsx';
import { AppShell } from './AppShell.tsx';

interface RouterContext {
  queryClient: QueryClient;
  api: Api;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: AppShell,
  notFoundComponent: () => (
    <div style={{ padding: 24 }}>
      <h2>Page not found</h2>
      <Link to="/">Back to Home</Link>
    </div>
  ),
});

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: () => <ViewSlot><HomePage /></ViewSlot> });

// Both are optional so a plain link to /jobs is valid; the page applies the defaults.
const jobsSearch = z.object({
  status: z.string().optional().catch(undefined),
  q: z.string().optional().catch(undefined),
});

const jobsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'jobs',
  validateSearch: (search) => jobsSearch.parse(search),
  component: () => (
    <ViewSlot>
      <JobsPage />
    </ViewSlot>
  ),
});

/**
 * The job layout owns the job: its loader fetches the single workspace aggregate, and every
 * child reads that cache entry. Navigating to another job changes the route param, so the
 * previous job's data and editors cannot leak into the next (plan 11 section 3.3).
 */
const jobRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'jobs/$jobId',
  loader: ({ context, params }) => context.queryClient.ensureQueryData(workspaceOptions(context.api, params.jobId)),
  errorComponent: JobError,
  component: JobLayout,
});

function JobError({ error }: { error: unknown }) {
  const missing = isApiError(error) && (error.status === 404 || error.status === 403);
  return (
    <div role="alert" style={{ padding: 24 }}>
      <h2>{missing ? 'Job not found' : 'This job could not be opened'}</h2>
      <p>{missing ? 'It does not exist, or it is not yours.' : error instanceof Error ? error.message : ''}</p>
      <Link to="/jobs">All jobs</Link>
    </div>
  );
}

const jobIndexRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: '/',
  // Opening a job carries on from the step it was last on (when that is still open), else the first one.
  beforeLoad: async ({ context, params }) => {
    const last = readLastStep(params.jobId);
    let target: Step = 'annotate';
    if (last) {
      try {
        const workspace = await context.queryClient.ensureQueryData(workspaceOptions(context.api, params.jobId));
        if (isUnlocked(parseWorkflow(workspace.workflow), last)) target = last;
      } catch {
        // The step's own page reports a job that cannot be opened.
      }
    }
    throw redirect({ to: `/jobs/$jobId/${target}` as const, params: { jobId: params.jobId } });
  },
});

/** Opening a locked page redirects to the furthest one the job has unlocked. */
function unlockGuard(step: Step, label: string) {
  return async ({ context, params }: { context: RouterContext; params: { jobId: string } }) => {
    const { jobId } = params;
    const workspace = await context.queryClient.ensureQueryData(workspaceOptions(context.api, jobId));
    const workflow = parseWorkflow(workspace.workflow);
    if (!isUnlocked(workflow, step)) {
      const target = furthestUnlocked(workflow);
      toast.info(`${label} is locked until the earlier steps are done.`, `locked-${step}`);
      throw redirect({ to: `/jobs/$jobId/${target}` as const, params: { jobId } });
    }
  };
}

const STEP_PAGES: Record<Step, RouteComponent> = {
  annotate: AnnotatePage,
  track: TrackPage,
  review: ReviewPage,
  publish: PublishPage,
  dataset: DatasetPage,
};

/** Step routes. Review and Dataset have a search parameter each, so they are written out. */
const stepRoutes = STEPS.filter((step) => step !== 'review' && step !== 'dataset').map((step) =>
  createRoute({
    getParentRoute: () => jobRoute,
    path: step,
    beforeLoad: unlockGuard(step, STEP_LABELS[step]),
    component: STEP_PAGES[step],
  }),
);

/** Review opens on its Flagged or All frames view. */
const reviewRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: 'review',
  beforeLoad: unlockGuard('review', STEP_LABELS.review),
  validateSearch: (search: Record<string, unknown>): { filter?: 'flagged' | 'all' } =>
    search.filter === 'flagged' || search.filter === 'all' ? { filter: search.filter } : {},
  component: ReviewPage,
});

/** Dataset opens on the version in ?version=. */
const datasetRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: 'dataset',
  beforeLoad: unlockGuard('dataset', STEP_LABELS.dataset),
  validateSearch: (search: Record<string, unknown>): { version?: string } =>
    typeof search.version === 'string' && search.version ? { version: search.version } : {},
  component: DatasetPage,
});

/** Fix is part of Review now (its Flagged view); the old address still works. */
const fixRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: 'fix',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/jobs/$jobId/review', params: { jobId: params.jobId }, search: { filter: 'flagged' } });
  },
});

/** A tool run on a published version: /dataset/<version>/<tool>. Opens once there is a version. */
const toolRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: 'dataset/$versionId/$toolId',
  beforeLoad: unlockGuard('dataset', STEP_LABELS.dataset),
  // ?from=<output id> opens the tool with the settings of an earlier output (Run again).
  validateSearch: (search: Record<string, unknown>): { from?: string } =>
    typeof search.from === 'string' && search.from ? { from: search.from } : {},
  component: ToolRoutePage,
});

/** Train is a tool on a published version; it opens once there is one. */
const trainRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: 'train',
  beforeLoad: unlockGuard('dataset', STEP_LABELS.dataset),
  component: TrainPage,
});

const datasetsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'datasets', component: () => <ViewSlot><DatasetsPage /></ViewSlot> });
const modelsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'models', component: () => <ViewSlot><ModelsPage /></ViewSlot> });

/** MSAL finishes the sign-in on this address and then returns the user to the page they asked for. */
const callbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'auth/callback',
  component: () => <p>Signing you in…</p>,
});

function SettingsRoute() {
  const navigate = useNavigate();
  return (
    <ViewSlot>
      <SettingsPanel onClose={() => void navigate({ to: '/' })} />
    </ViewSlot>
  );
}

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'settings',
  component: SettingsRoute,
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  jobsRoute,
  jobRoute.addChildren([jobIndexRoute, ...stepRoutes, reviewRoute, datasetRoute, toolRoute, fixRoute, trainRoute]),
  datasetsRoute,
  modelsRoute,
  settingsRoute,
  callbackRoute,
]);

export function createAppRouter(context: RouterContext, history?: RouterHistory) {
  return createRouter({ routeTree, context, ...(history ? { history } : {}), defaultPreload: 'intent', defaultPendingMs: 300, defaultPendingMinMs: 0 });
}

type AppRouter = ReturnType<typeof createAppRouter>;

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}
