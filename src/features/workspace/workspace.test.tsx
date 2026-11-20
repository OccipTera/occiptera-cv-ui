import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp, workspace } from '@/test/renderApp.tsx';
import { json, mockApi } from '@/test/mockApi.ts';
import { useToasts } from '@/shared/ui/toast.ts';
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

describe('the job workspace', () => {
  it('opens a job at the annotate step with the four-step strip from the server workflow', async () => {
    const { router } = await renderApp('/jobs/1001', withWorkspace(workspace()));
    const nav = await strip();
    expect(router.state.location.pathname).toBe('/jobs/1001/annotate');
    expect(screen.getByText('Job#1001')).toBeInTheDocument(); // the top bar names the job
    expect(within(nav).getAllByRole('button').map((b) => b.querySelector('.step-strip-label')?.textContent)).toEqual([
      'Annotate', 'Track', 'Review', 'Publish',
    ]);
    expect(within(nav).getByRole('button', { name: /Track/ })).not.toHaveAttribute('aria-disabled');
    for (const name of [/Review/, /Publish/]) {
      expect(within(nav).getByRole('button', { name })).toHaveAttribute('aria-disabled', 'true');
    }
    expect(within(nav).getByRole('button', { name: /Annotate/ })).toHaveAttribute('aria-current', 'step');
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
    expect(within(nav).getByText('2 things left')).toBeInTheDocument();
  });

  it('shows how many versions are published on Publish once nothing is left to do', async () => {
    const ws = workspace({ workflow: { ...tracked, steps: { ...tracked.steps, publish: 'done' }, versions: 2, publishBlockers: [] } });
    await renderApp('/jobs/1001/annotate', withWorkspace(ws));
    expect(within(await strip()).getByText('2 versions')).toBeInTheDocument();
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

  it('marks a finished step with a check and keeps Review lit on the Fix page too', async () => {
    await renderApp('/jobs/1001/fix', withWorkspace(workspace({ workflow: tracked })));
    const nav = await strip();
    expect(within(nav).getByRole('button', { name: /Review/ })).toHaveAttribute('aria-current', 'step');
    expect(within(nav).getByRole('button', { name: /Annotate/ }).className).toContain('completed');
  });

  it('sends the old Dataset and Train addresses to the job\'s dataset, or to Publish when it has none', async () => {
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
    const second = await renderApp('/jobs/1001/dataset', none);
    expect(second.router.state.location.pathname).toBe('/jobs/1001/publish');
  });

  it('sends someone who opens a locked step to the furthest one they can use, and says why', async () => {
    const { router } = await renderApp('/jobs/1001/publish', withWorkspace(workspace()));
    await strip();
    expect(router.state.location.pathname).toBe('/jobs/1001/track');
    expect(await screen.findByText(/Publish is locked/)).toBeInTheDocument();
  });

  it('lets an unlocked step open', async () => {
    const { router } = await renderApp('/jobs/1001/publish', withWorkspace(workspace({ workflow: tracked })));
    expect(await screen.findByRole('heading', { name: 'Publish a version' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/jobs/1001/publish');
  });

  it('shows a clear page for a job that is missing or not yours', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs/:id', () => json({ code: 'job.not_found', detail: 'Job not found' }, 404));
    await renderApp('/jobs/9999/annotate', mock);
    expect(await screen.findByRole('heading', { name: 'Job not found' })).toBeInTheDocument();
  });

  it('keeps jobs apart: moving to another job shows that job, never the previous one', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs/:id', (_request, params) =>
      workspace({ job: { jobId: params.id, videoFile: `clip-${params.id}.mp4` } }),
    );
    const { router } = await renderApp('/jobs/1/annotate', mock);
    await screen.findByText('Job#1');
    await router.navigate({ to: '/jobs/$jobId/annotate', params: { jobId: '2' } });
    await screen.findByText('Job#2');
    expect(screen.queryByText('Job#1')).toBeNull();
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
