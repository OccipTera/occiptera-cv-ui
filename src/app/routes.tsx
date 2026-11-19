import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  useNavigate,
  Link,
  type RouterHistory,
  redirect,
} from '@tanstack/react-router';
import { z } from 'zod';
import { JobsPage } from '@/features/jobs/JobsPage.tsx';
import { HomePage } from '@/features/jobs/HomePage.tsx';
import { STEPS, STEP_LABELS, type Step } from '@/features/jobs/paths.ts';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { AnnotatePage } from '@/features/annotate/AnnotatePage.tsx';
import { FixPage } from '@/features/fix/FixPage.tsx';
import { SettingsPanel } from '@/features/settings/SettingsPanel.tsx';
import { TrainPage } from '@/features/train/TrainPage.tsx';
import { ReviewPage } from '@/features/review/ReviewPage.tsx';
import { DatasetOptionPage } from '@/features/dataset/DatasetOptionPage.tsx';
import { UseDatasetPage } from '@/features/dataset/UseDatasetPage.tsx';
import { TrackPage } from '@/features/track/TrackPage.tsx';
import { JobLayout } from '@/features/workspace/JobLayout.tsx';
import { readLastStep } from '@/features/workspace/lastStep.ts';
import { furthestUnlocked, isUnlocked, parseWorkflow } from '@/features/workspace/workflow.ts';
import { isApiError } from '@/shared/api/problem.ts';
import type { Api } from '@/shared/api/client.ts';
import { toast } from '@/shared/ui/toast.ts';
import { PageLoader } from '@/shared/ui/PageLoader.tsx';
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
  pendingComponent: PageLoader,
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
  // Opening a job carries on from the step it was last on (when that is still open), else the furthest open one.
  beforeLoad: async ({ context, params }) => {
    const last = readLastStep(params.jobId);
    let target: Step = 'annotate';
    let useDataset: string | null = null;
    if (last) {
      try {
        const workspace = await context.queryClient.ensureQueryData(workspaceOptions(context.api, params.jobId));
        const workflow = parseWorkflow(workspace.workflow);
        // The Use dataset pages are open once Train is.
        if (last === 'dataset' || last.startsWith('option/')) {
          if (isUnlocked(workflow, 'train')) useDataset = last;
        } else if (isUnlocked(workflow, last as Step)) target = last as Step;
      } catch {
        // The step's own page reports a job that cannot be opened.
      }
    }
    if (useDataset === 'dataset') throw redirect({ to: '/jobs/$jobId/dataset', params: { jobId: params.jobId } });
    if (useDataset) throw redirect({ to: '/jobs/$jobId/option/$pathId', params: (prev) => ({ ...prev, jobId: params.jobId, pathId: useDataset.slice('option/'.length) }) });
    throw redirect({ to: `/jobs/$jobId/${target}` as const, params: { jobId: params.jobId } });
  },
});

function StepPlaceholder({ step }: { step: Step }) {
  return (
    <section style={{ padding: '16px 0' }}>
      <h2>{STEP_LABELS[step]}</h2>
      <p>This step moves over from the old client next.</p>
    </section>
  );
}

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

/** Step routes. */
const stepRoutes = STEPS.map((step) =>
  createRoute({
    getParentRoute: () => jobRoute,
    path: step,
    beforeLoad: unlockGuard(step, STEP_LABELS[step]),
    component: step === 'annotate' ? AnnotatePage : step === 'track' ? TrackPage : step === 'fix' ? FixPage : step === 'review' ? ReviewPage : step === 'train' ? TrainPage : () => <StepPlaceholder step={step} />,
  }),
);

/** Use dataset: the hub after Review, and a page for each path that has no workspace yet. Open once Train is. */
const datasetHubRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: 'dataset',
  beforeLoad: unlockGuard('train', 'Use dataset'),
  component: UseDatasetPage,
});

const datasetOptionGroup = createRoute({ getParentRoute: () => jobRoute, path: 'option' });
const datasetOptionRoute = createRoute({
  getParentRoute: () => datasetOptionGroup,
  path: '$pathId',
  beforeLoad: unlockGuard('train', 'Use dataset'),
  component: DatasetOptionPage,
});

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
  jobRoute.addChildren([jobIndexRoute, ...stepRoutes, datasetHubRoute, datasetOptionGroup.addChildren([datasetOptionRoute])]),
  settingsRoute,
  callbackRoute,
]);

export function createAppRouter(context: RouterContext, history?: RouterHistory) {
  return createRouter({ routeTree, context, ...(history ? { history } : {}), defaultPreload: 'intent', defaultPendingMs: 0, defaultPendingMinMs: 1500 });
}

type AppRouter = ReturnType<typeof createAppRouter>;

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}
