import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp, workspace } from '@/test/renderApp.tsx';
import { json, mockApi } from '@/test/mockApi.ts';
import { useToasts } from '@/shared/ui/toast.ts';
import { jobKeys } from '@/features/jobs/queries.ts';
import { JobBar } from './JobBar.tsx';
import { furthestUnlocked, isUnlocked, parseWorkflow } from './workflow.ts';

afterEach(() => useToasts.setState({ toasts: [] }));

function withWorkspace(body: unknown) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/jobs/:id', () => body);
  return mock;
}

const strip = () => screen.findByRole('navigation', { name: 'Workflow steps' });

const tracked = {
  steps: { annotate: 'done', track: 'done', review: 'available', publish: 'available' },
  unlockedUpTo: 'publish',
  objectsTotal: 2,
  objectsTracked: 2,
};

/** Review's own requests: the flagged list, the frames and the frames left out. */
function reviewRoutes(mock: ReturnType<typeof mockApi>) {
  mock.on('GET', '/api/v1/jobs/:id/quality-issues', () => ({ items: [], total: 0, nextCursor: null }));
  mock.on('GET', '/api/v1/jobs/:id/review/frames/:n', (_request, params) => ({
    frame: Number(params.n),
    imageUrl: `/api/v1/jobs/1001/dataset/files/content?path=previews/${String(params.n).padStart(6, '0')}.jpg`,
    boxes: [],
    overrides: {},
  }));
}

/** The Review step's page, with the dialog the job bar's Publish button opens. */
async function openReview(mock: ReturnType<typeof mockApi>) {
  reviewRoutes(mock);
  const view = await renderApp('/jobs/1001/review', mock);
  await screen.findByText(/Frame 0 of 20/);
  return view;
}

/** A workspace with a video, so Review can show its frames. */
const reviewed = (workflow: Record<string, unknown>) => ({
  ...workspace({ workflow }),
  video: { fileName: 'clip.mp4', width: 1280, height: 720, fps: 30, frameCount: 20 },
});

describe('the job workspace', () => {
  it('opens a job at the annotate step with the three-step strip from the server workflow', async () => {
    const { router } = await renderApp('/jobs/1001', withWorkspace(workspace()));
    const nav = await strip();
    expect(router.state.location.pathname).toBe('/jobs/1001/annotate');
    expect(within(nav).getAllByRole('button').map((b) => b.querySelector('.job-step-label')?.textContent)).toEqual([
      'Annotate', 'Track', 'Review',
    ]);
    expect(within(nav).queryByRole('button', { name: /Publish/ })).toBeNull(); // publishing is a dialog on Review, not a step
    expect(within(nav).getByRole('button', { name: /Track/ })).not.toHaveAttribute('aria-disabled');
    expect(within(nav).getByRole('button', { name: /Review/ })).toHaveAttribute('aria-disabled', 'true');
    expect(within(nav).getByRole('button', { name: /Annotate/ })).toHaveAttribute('aria-current', 'step');
    // The next-step button sits in the job bar, not in the strip.
    expect(screen.getByRole('button', { name: 'Continue to Tracking' })).toBeInTheDocument();
  });

  it('shows the counts the server reports on the steps', async () => {
    const ws = workspace({
      workflow: {
        steps: { annotate: 'done', track: 'available', review: 'attention', publish: 'attention' },
        unlockedUpTo: 'publish', objectsTotal: 5, objectsToTrack: 1, flaggedPending: 12, versions: 2,
        publishBlockers: [{ code: 'a', message: 'm', step: 'track' }, { code: 'b', message: 'n', step: 'review' }],
      },
    });
    await renderApp('/jobs/1001/annotate', withWorkspace(ws));
    const nav = await strip();
    expect(within(nav).getByText('5 objects')).toBeInTheDocument();
    expect(within(nav).getByText('1 to track')).toBeInTheDocument();
    expect(within(nav).getByText('12 flagged')).toBeInTheDocument();
  });

  it('opens a step from the strip, and does nothing for a locked one', async () => {
    const { router } = await renderApp('/jobs/1001/annotate', withWorkspace(workspace()));
    const nav = await strip();
    await userEvent.click(within(nav).getByRole('button', { name: /Review/ }));
    expect(router.state.location.pathname).toBe('/jobs/1001/annotate');
    await userEvent.click(within(nav).getByRole('button', { name: /Track/ }));
    expect(router.state.location.pathname).toBe('/jobs/1001/track');
    expect(within(nav).getByRole('button', { name: /Track/ })).toHaveAttribute('aria-current', 'step');
  });

  it('says why a locked step is locked: the reason is its accessible description and a tooltip on hover and focus', async () => {
    await renderApp('/jobs/1001/annotate', withWorkspace(workspace()));
    const nav = await strip();
    const review = within(nav).getByRole('button', { name: /Review/ });
    expect(review).toHaveAttribute('aria-disabled', 'true');
    expect(review).toHaveAccessibleDescription('Track the objects first.');
    // The description lives in a visually hidden span next to the button, out of the bar's flow.
    expect(screen.getByText('Track the objects first.')).toHaveClass('visually-hidden');
    // An open step keeps its title and gets no description of its own (no aria-describedby).
    const track = within(nav).getByRole('button', { name: /Track/ });
    expect(track).not.toHaveAttribute('aria-disabled');
    expect(track).toHaveAttribute('title', 'Track');
    expect(track).not.toHaveAttribute('aria-describedby');
    // Hovering a locked step shows the reason as a tooltip.
    await userEvent.hover(review);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Track the objects first.');
  });

  it('names the server reason for a step the server locks, even with unsaved edits', async () => {
    const noBoxes = { steps: { annotate: 'done', track: 'locked', review: 'locked', publish: 'locked' }, unlockedUpTo: 'annotate' };
    await renderApp('/jobs/1001/annotate', withWorkspace(workspace({ workflow: noBoxes })));
    const nav = await strip();
    expect(within(nav).getByRole('button', { name: /Track/ })).toHaveAccessibleDescription('Box at least one object first.');
    expect(within(nav).getByRole('button', { name: /Review/ })).toHaveAccessibleDescription('Track the objects first.');
  });

  it('blames unsaved edits on the later steps when the annotate page has changes to save', async () => {
    // The unsaved prop comes from the editor store, which an app test can only dirty by drawing a box,
    // so the bar is rendered on its own here (the way the registry test renders its links).
    const workflow = parseWorkflow({ steps: { annotate: 'done', track: 'available', review: 'locked', publish: 'locked' }, unlockedUpTo: 'track' });
    const root = createRootRoute({ component: () => <JobBar jobId="1001" workflow={workflow} place="annotate" unsaved name="traffic" hasVideo={false} /> });
    const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ['/jobs/1001/annotate'] }) });
    await router.load();
    render(<RouterProvider router={router} />);
    const nav = await strip();
    expect(within(nav).getByRole('button', { name: /Track/ })).toHaveAccessibleDescription('Saving your changes first.');
    expect(within(nav).getByRole('button', { name: /Review/ })).toHaveAccessibleDescription('Track the objects first.');
    expect(within(nav).getByRole('button', { name: /Annotate/ })).not.toHaveAttribute('aria-describedby');
  });

  it('marks a finished step with a check and keeps Review lit on the Fix page too', async () => {
    await renderApp('/jobs/1001/fix', withWorkspace(workspace({ workflow: tracked })));
    const nav = await strip();
    expect(within(nav).getByRole('button', { name: /Review/ })).toHaveAttribute('aria-current', 'step');
    expect(within(nav).getByRole('button', { name: /Annotate/ }).className).toContain('done');
  });

  it('sends the old Dataset and Train addresses to the job\'s dataset, or to the Review\'s Publish dialog when it has none', async () => {
    const mock = withWorkspace(workspace({ workflow: tracked }));
    mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: [{ versionId: 'dsv_1', datasetId: 'ds_1' }], draftChangedSince: false }));
    mock.on('GET', '/api/v1/datasets/:id', () => json({ code: 'dataset.not_found' }, 404));
    mock.on('GET', '/api/v1/datasets/:id/versions', () => ({ items: [] }));
    const first = await renderApp('/jobs/1001/train', mock);
    await strip().catch(() => undefined);
    await vi.waitFor(() => expect(first.router.state.location.pathname).toBe('/datasets/ds_1'));
    await first.router.navigate({ to: '/jobs/$jobId/dataset', params: { jobId: '1001' }, search: { version: 'dsv_1' } });
    expect(first.router.state.location.pathname).toBe('/datasets/ds_1');
    expect(first.router.state.location.search).toEqual({ version: 'dsv_1' });

    const none = withWorkspace(workspace({ workflow: tracked }));
    none.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: [], draftChangedSince: true }));
    reviewRoutes(none);
    const second = await renderApp('/jobs/1001/dataset', none);
    // The job has no dataset yet: the old address lands on Review with the Publish dialog open.
    expect(second.router.state.location.pathname).toBe('/jobs/1001/review');
    expect(second.router.state.location.search).toMatchObject({ publish: true });
    expect(await screen.findByRole('heading', { name: 'Publish a version' })).toBeInTheDocument();
  });

  it('sends someone who opens the old Publish address to Review with the dialog open', async () => {
    const { router } = await renderApp('/jobs/1001/publish', withWorkspace(reviewed(tracked)));
    expect(router.state.location.pathname).toBe('/jobs/1001/review');
    expect(router.state.location.search).toMatchObject({ publish: true });
    expect(await screen.findByRole('heading', { name: 'Publish a version' })).toBeInTheDocument();
  });

  it('sends someone who opens a locked step to the furthest one they can use, and says why', async () => {
    const { router } = await renderApp('/jobs/1001/review', withWorkspace(workspace()));
    expect(router.state.location.pathname).toBe('/jobs/1001/track');
    expect(await screen.findByText(/Review is locked/)).toBeInTheDocument();
  });

  it('shows a clear page for a job that is missing or not yours', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs/:id', () => json({ code: 'job.not_found', detail: 'Job not found' }, 404));
    await renderApp('/jobs/9999/annotate', mock);
    expect(await screen.findByRole('heading', { name: 'Job not found' })).toBeInTheDocument();
  });

  it('while the workspace loads, the step area shows the loader and the output dock is already there', async () => {
    const mock = withWorkspace(workspace());
    const { queryClient } = await renderApp('/jobs/1001/annotate', mock);
    await strip(); // the job is open
    // Make the next workspace read hang, then drop the cached one: the step area goes to the loader, the dock stays.
    let release!: (response: Response) => void;
    const gate = new Promise<Response>((resolve) => {
      release = resolve;
    });
    mock.on('GET', '/api/v1/jobs/:id', () => gate);
    queryClient.resetQueries({ queryKey: jobKeys.workspace('1001') });
    expect(await screen.findByRole('status', { name: 'Loading job' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Output' })).toBeInTheDocument();
    // The loader sits in the step area, not over the whole page: the dock is a sibling of it, not covered.
    expect(screen.getByRole('region', { name: 'Output' }).closest('.view-slot')).toBeNull();
    release(json(workspace()));
    expect(await strip()).toBeInTheDocument();
  });

  it('keeps jobs apart: moving to another job shows that job, never the previous one', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs/:id', (_request, params) =>
      ({
        ...workspace({ job: { jobId: params.id, videoFile: `clip-${params.id}.mp4` } }),
        classes: [{ id: 0, name: `car-${params.id}`, color: '#ef4444' }],
      }),
    );
    const { router } = await renderApp('/jobs/1/annotate', mock);
    await screen.findByRole('button', { name: /^car-1/ });
    await router.navigate({ to: '/jobs/$jobId/annotate', params: { jobId: '2' } });
    await screen.findByRole('button', { name: /^car-2/ });
    expect(screen.queryByText('car-1')).toBeNull();
  });
});

describe('the Review step\'s job bar', () => {
  it('names the next step Publish and opens the dialog titled "Publish a version"', async () => {
    await openReview(withWorkspace(reviewed(tracked)));
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('dialog', { name: 'Publish a version' })).toBeInTheDocument();
  });

  it('counts what still blocks a publish on the button while it is blocked', async () => {
    const blocked = { ...tracked, publishBlockers: [{ code: 'a', message: 'm', step: 'track' }, { code: 'b', message: 'n', step: 'review' }] };
    await openReview(withWorkspace(reviewed(blocked)));
    expect(screen.getByRole('button', { name: 'Publish · 2 left' })).toBeInTheDocument();
  });
});

describe('workflow rules', () => {
  it('reads the server projection and tolerates a missing or odd one', () => {
    expect(parseWorkflow(undefined).unlockedUpTo).toBe('annotate');
    expect(parseWorkflow({ steps: { track: 'bogus' }, unlockedUpTo: 7 }).steps.track).toBe('locked');
    expect(parseWorkflow({ publishBlockers: 'x', versions: 'y' })).toMatchObject({ publishBlockers: [], versions: 0 });
    const workflow = parseWorkflow({ steps: { annotate: 'done', track: 'done', review: 'available' }, unlockedUpTo: 'review' });
    expect(isUnlocked(workflow, 'review')).toBe(true);
    expect(isUnlocked(workflow, 'publish')).toBe(false);
    expect(furthestUnlocked(workflow)).toBe('review');
  });
});
