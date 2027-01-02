import type { QueryClient } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  useNavigate,
  Link,
  Navigate,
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
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { SettingsPanel } from '@/features/settings/SettingsPanel.tsx';
import { MyMachinesPage } from '@/features/compute/MyMachinesPage.tsx';
import { ReviewPage } from '@/features/review/ReviewStep.tsx';
import { markJobOpening } from '@/features/workspace/jobLoading.ts';
import { DatasetPage } from '@/features/published/DatasetPage.tsx';
import { parseDatasetSearch } from '@/features/published/images/search.ts';
import { frameParam } from '@/features/review/frameParam.ts';
import { ModelPage } from '@/features/published/models/ModelPage.tsx';
import { TryModelPage } from '@/features/published/models/try/TryModelPage.tsx';
import { OptionRoutePage } from '@/features/published/OptionRoutePage.tsx';
import { ExportToolPage } from '@/features/published/export/ExportToolPage.tsx';
import { EvaluateToolPage } from '@/features/published/evaluate/EvaluateToolPage.tsx';
import { DatasetsPage } from '@/features/library/DatasetsPage.tsx';
import { ModelsPage } from '@/features/library/ModelsPage.tsx';
import { RunsPage } from '@/features/runs/RunsPage.tsx';
import { parseRunsSearch } from '@/features/runs/runsList.ts';
import { TrainingRunPage } from '@/features/train/run/TrainingRunPage.tsx';
import { ToolsPage } from '@/features/tools/ToolsPage.tsx';
import { TrainToolPage } from '@/features/train/page/TrainToolPage.tsx';
import { TrackPage } from '@/features/track/TrackPage.tsx';
import { JobLayout, JobLoading } from '@/features/workspace/JobLayout.tsx';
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
  // An unknown URL replaces itself with Home, so Back does not return to the bad address.
  notFoundComponent: () => <Navigate to="/" replace />,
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
 * previous job's data and editors cannot leak into the next.
 */
const jobRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'jobs/$jobId',
  loader: ({ context, params }) => {
    markJobOpening(params.jobId);
    return context.queryClient.ensureQueryData(workspaceOptions(context.api, params.jobId));
  },
  // While the job's data loads the OccipTera logo covers the page; the job layout keeps it up for at least the loader time.
  pendingMs: 0,
  pendingMinMs: 0,
  pendingComponent: JobPending,
  errorComponent: JobError,
  component: JobLayout,
});

function JobPending() {
  const { jobId } = jobRoute.useParams();
  return <JobLoading jobId={jobId} />;
}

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
  publish: ReviewPage,
};

/** Step routes. Review has a search parameter, so it is written out. */
const stepRoutes = STEPS.filter((step) => step !== 'review' && step !== 'publish').map((step) =>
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
  validateSearch: (search: Record<string, unknown>): { filter?: 'flagged' | 'all'; frame?: number; publish?: boolean } => ({
    ...(search.filter === 'flagged' || search.filter === 'all' ? { filter: search.filter } : {}),
    // The frame to open on (a link from the health report): a whole number, 0 or more; anything else is dropped.
    ...(frameParam(search.frame) !== undefined ? { frame: frameParam(search.frame) } : {}),
    ...(search.publish === true || search.publish === 'true' ? { publish: true } : {}),
  }),
  component: ReviewPage,
});

/** Publishing is a dialog on Review now; the old Publish address opens Review with it open. */
const publishRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: 'publish',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/jobs/$jobId/review', params: { jobId: params.jobId }, search: { publish: true } });
  },
});

/** Fix is part of Review now (its Flagged view); the old address still works. */
const fixRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: 'fix',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/jobs/$jobId/review', params: { jobId: params.jobId }, search: { filter: 'flagged' } });
  },
});

/**
 * A job ends at Publish. The addresses it used to have for the Dataset step and Train still work: they lead to the
 * job's dataset (the version or option asked for, when there is one), or to Publish when the job has not published yet.
 */
async function toPublished(
  context: RouterContext,
  jobId: string,
  where: (datasetId: string) => { to: string; params: Record<string, string>; search?: Record<string, string> },
): Promise<never> {
  const { data } = await context.api.GET('/api/v1/jobs/{job_id}/versions', { params: { path: { job_id: jobId } } });
  const datasetId = data?.items.find((v) => v.datasetId)?.datasetId;
  if (!datasetId) throw redirect({ to: '/jobs/$jobId/review', params: { jobId }, search: { publish: true } });
  throw redirect(where(datasetId) as never);
}

const oldDatasetRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: 'dataset',
  validateSearch: (search: Record<string, unknown>): { version?: string } =>
    typeof search.version === 'string' && search.version ? { version: search.version } : {},
  beforeLoad: ({ context, params, search }) =>
    toPublished(context, params.jobId, (datasetId) => ({ to: '/datasets/$datasetId', params: { datasetId }, ...(search.version ? { search: { version: search.version } } : {}) })),
});

const oldToolRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: 'dataset/$versionId/$toolId',
  beforeLoad: ({ context, params }) =>
    toPublished(context, params.jobId, (datasetId) => ({ to: '/datasets/$datasetId/$versionId/$optionId', params: { datasetId, versionId: params.versionId, optionId: params.toolId } })),
});

const oldTrainRoute = createRoute({
  getParentRoute: () => jobRoute,
  path: 'train',
  beforeLoad: ({ context, params }) => toPublished(context, params.jobId, (datasetId) => ({ to: '/datasets/$datasetId', params: { datasetId } })),
});

const datasetsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'datasets', component: () => <ViewSlot><DatasetsPage /></ViewSlot> });
const modelsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'models', component: () => <ViewSlot><ModelsPage /></ViewSlot> });

// The comparison page pulls in the chart chunk, so it stays out of the entry chunk.
const RunsComparePage = lazy(() => import('@/features/runs/RunsComparePage.tsx').then((module) => ({ default: module.RunsComparePage })));

/** The Tools page: the one list of tools, its pins, its search. */
const toolsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'tools',
  component: () => <ViewSlot><ToolsPage /></ViewSlot>,
});

/** The Train tool: the dataset chooser, the dataset card, the earlier runs and the settings panel; the old dataset step is replaced by this page. */
const toolsTrainRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'tools/train',
  validateSearch: (search: Record<string, unknown>): { dataset?: string; version?: string; from?: string } => {
    const out: { dataset?: string; version?: string; from?: string } = {};
    // The router parses an all-digit value as a number; ids are text, so it is turned back into one.
    const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
    if (text(search.dataset)) out.dataset = text(search.dataset);
    if (text(search.version)) out.version = text(search.version);
    if (text(search.from)) out.from = text(search.from);
    return out;
  },
  component: () => <ViewSlot><TrainToolPage /></ViewSlot>,
});

/** The Export tool: the dataset step, the format step, the summary and the recent exports; the old dataset-page address redirects here. */
const toolsExportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'tools/export',
  validateSearch: (search: Record<string, unknown>): { dataset?: string; version?: string; from?: string } => {
    const out: { dataset?: string; version?: string; from?: string } = {};
    // The router parses an all-digit value as a number; ids are text, so it is turned back into one.
    const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
    if (text(search.dataset)) out.dataset = text(search.dataset);
    if (text(search.version)) out.version = text(search.version);
    if (text(search.from)) out.from = text(search.from);
    return out;
  },
  component: () => <ViewSlot><ExportToolPage /></ViewSlot>,
});

/** The Evaluate tool: the dataset step, the model and image-set step, the summary and the recent evaluations; the old dataset-page start address redirects here. */
const toolsEvaluateRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'tools/evaluate',
  validateSearch: (search: Record<string, unknown>): { dataset?: string; version?: string; from?: string } => {
    const out: { dataset?: string; version?: string; from?: string } = {};
    // The router parses an all-digit value as a number; ids are text, so it is turned back into one.
    const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
    if (text(search.dataset)) out.dataset = text(search.dataset);
    if (text(search.version)) out.version = text(search.version);
    if (text(search.from)) out.from = text(search.from);
    return out;
  },
  component: () => <ViewSlot><EvaluateToolPage /></ViewSlot>,
});

/** Every run in one table; the filters (kind, dataset, status) and the ticked runs (pick) live in the address. */
const runsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'runs',
  validateSearch: (search: Record<string, unknown>) => parseRunsSearch(search),
  component: () => <ViewSlot><RunsPage /></ViewSlot>,
});

/** The comparison of the address's runs: `/runs/compare?dataset=&version=&runs=`. */
const runsCompareRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'runs/compare',
  validateSearch: (search: Record<string, unknown>): { dataset?: string; version?: string; runs?: string } => {
    const out: { dataset?: string; version?: string; runs?: string } = {};
    // The router parses an all-digit value as a number; ids are text, so it is turned back into one.
    const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
    if (text(search.dataset)) out.dataset = text(search.dataset);
    if (text(search.version)) out.version = text(search.version);
    if (text(search.runs)) out.runs = text(search.runs);
    return out;
  },
  component: () => (
    <ViewSlot>
      <Suspense fallback={null}>
        <RunsComparePage />
      </Suspense>
    </ViewSlot>
  ),
});

/** One training run: `/runs/$runId`. The static `/runs/compare` above stays ahead of it. */
const trainingRunRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'runs/$runId',
  component: () => <ViewSlot><TrainingRunPage /></ViewSlot>,
});

/** The old Compare runs address: with `runs` it opens the comparison, otherwise the finished training runs, `pick` ticked. */
const experimentRedirectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'datasets/$datasetId/$versionId/experiment',
  validateSearch: (search: Record<string, unknown>): { runs?: string; pick?: string } => {
    const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
    const out: { runs?: string; pick?: string } = {};
    if (text(search.runs)) out.runs = text(search.runs);
    if (text(search.pick)) out.pick = text(search.pick);
    return out;
  },
  beforeLoad: ({ params, search }) => {
    if (search.runs) throw redirect({ to: '/runs/compare', search: { dataset: params.datasetId, version: params.versionId, runs: search.runs } });
    throw redirect({ to: '/runs', search: { kind: 'training', status: 'finished', dataset: params.datasetId, ...(search.pick ? { pick: search.pick } : {}) } });
  },
});

/** One published dataset, opened on the version in ?version= (else its newest ready one); the tab and the Images filters live in the address too. */
const datasetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'datasets/$datasetId',
  validateSearch: (search: Record<string, unknown>) => parseDatasetSearch(search),
  component: () => <ViewSlot><DatasetPage /></ViewSlot>,
});

/** The health report of one version is a tab of the dataset page now; the old address opens it on that tab. */
const healthRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'datasets/$datasetId/$versionId/health',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/datasets/$datasetId', params: { datasetId: params.datasetId }, search: { version: params.versionId, tab: 'health' } });
  },
});

/** The options are on the dataset page now; this old address opens it on that version. */
const useRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'datasets/$datasetId/$versionId/use',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/datasets/$datasetId', params: { datasetId: params.datasetId }, search: { version: params.versionId } });
  },
});

/** One option on a version. Train and Export redirect to their tools (/tools/train, /tools/export); Evaluate a model, and the preview of an option that is not built yet, render here. ?from=<output id> repeats an earlier run's settings; ?run=<output id> opens that training session's run page; ?evaluation=<evaluation id> shows that evaluation; ?runs=<id>,<id> and ?pick=<id>,<id> are the Compare runs page's choice. */
const optionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'datasets/$datasetId/$versionId/$optionId',
  validateSearch: (search: Record<string, unknown>): { from?: string; run?: string; evaluation?: string; runs?: string; pick?: string } => {
    const out: { from?: string; run?: string; evaluation?: string; runs?: string; pick?: string } = {};
    // The router parses an all-digit value as a number; ids are text, so it is turned back into one.
    const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
    if (text(search.from)) out.from = text(search.from);
    if (text(search.run)) out.run = text(search.run);
    if (text(search.evaluation)) out.evaluation = text(search.evaluation);
    if (text(search.runs)) out.runs = text(search.runs);
    if (text(search.pick)) out.pick = text(search.pick);
    return out;
  },
  // The Train tool moved to /tools/train (and a run to /runs/$runId), the Export tool to /tools/export and the Evaluate start part to /tools/evaluate; the old addresses keep their dataset, version and from.
  beforeLoad: ({ params, search }) => {
    if (params.optionId === 'train') {
      if (search.run) throw redirect({ to: '/runs/$runId', params: { runId: search.run } });
      throw redirect({ to: '/tools/train', search: { dataset: params.datasetId, version: params.versionId, ...(search.from ? { from: search.from } : {}) } });
    }
    if (params.optionId === 'export') throw redirect({ to: '/tools/export', search: { dataset: params.datasetId, version: params.versionId, ...(search.from ? { from: search.from } : {}) } });
    if (params.optionId === 'evaluate-model' && !search.evaluation) throw redirect({ to: '/tools/evaluate', search: { dataset: params.datasetId, version: params.versionId, ...(search.from ? { from: search.from } : {}) } });
  },
  component: OptionRoutePage,
});

/** One trained model. */
const modelRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'models/$runId',
  component: () => <ViewSlot><ModelPage /></ViewSlot>,
});

/** One model's try page (#267): the start part, or the run in ?prediction= (its progress, its reason, or its result). */
const tryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'models/$runId/try',
  validateSearch: (search: Record<string, unknown>): { prediction?: string } => {
    // The router parses an all-digit value as a number; ids are text, so it is turned back into one.
    const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
    const prediction = text(search.prediction);
    return prediction ? { prediction } : {};
  },
  component: () => <ViewSlot><TryModelPage /></ViewSlot>,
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
      <PageHeader title="Settings" />
      <SettingsPanel onClose={() => void navigate({ to: '/' })} />
    </ViewSlot>
  );
}

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'settings',
  component: SettingsRoute,
});

/** The paired machines (local compute): their own page under Settings. */
const machinesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'settings/machines',
  component: () => (
    <ViewSlot>
      <MyMachinesPage />
    </ViewSlot>
  ),
});

/** A page of every shared control, only in the dev build. The dynamic import keeps it out of production bundles. */
const UiGallery = lazy(() => import('@/dev/UiGallery.tsx').then((m) => ({ default: m.UiGallery })));
const devUiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'dev/ui',
  component: () => (
    <ViewSlot>
      <Suspense fallback={null}>
        <UiGallery />
      </Suspense>
    </ViewSlot>
  ),
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  jobsRoute,
  jobRoute.addChildren([jobIndexRoute, ...stepRoutes, reviewRoute, publishRoute, fixRoute, oldDatasetRoute, oldToolRoute, oldTrainRoute]),
  datasetsRoute,
  datasetRoute,
  useRoute,
  healthRoute,
  experimentRedirectRoute,
  optionRoute,
  modelsRoute,
  toolsRoute,
  toolsTrainRoute,
  toolsExportRoute,
  toolsEvaluateRoute,
  runsRoute,
  runsCompareRoute,
  trainingRunRoute,
  modelRoute,
  tryRoute,
  settingsRoute,
  machinesRoute,
  callbackRoute,
  ...(import.meta.env.DEV ? [devUiRoute] : []),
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
