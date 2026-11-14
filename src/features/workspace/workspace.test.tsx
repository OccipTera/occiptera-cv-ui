import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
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

describe('the job workspace', () => {
  it('opens a job at the annotate step with the strip from the server workflow', async () => {
    const { router } = await renderApp('/jobs/1001', withWorkspace(workspace()));
    await screen.findByRole('heading', { name: 'street' });
    expect(router.state.location.pathname).toBe('/jobs/1001/annotate');
    const strip = screen.getByRole('navigation', { name: 'Workflow steps' });
    expect(within(strip).getByRole('link', { name: /Track/ })).toBeInTheDocument();
    // Fix, Review and Train are locked: shown, but not links.
    for (const name of [/Fix/, /Review/, /Train/]) {
      expect(within(strip).queryByRole('link', { name })).toBeNull();
    }
    expect(within(strip).getByText('Annotate').closest('li')).toHaveAttribute('aria-current', 'step');
  });

  it('sends someone who opens a locked step to the furthest one they can use, and says why', async () => {
    const { router } = await renderApp('/jobs/1001/train', withWorkspace(workspace()));
    await screen.findByRole('heading', { name: 'street' });
    expect(router.state.location.pathname).toBe('/jobs/1001/track');
    expect(await screen.findByText(/Train is locked/)).toBeInTheDocument();
  });

  it('lets an unlocked step open', async () => {
    const open = workspace({
      workflow: { steps: { annotate: 'done', track: 'done', fix: 'available', review: 'locked', train: 'locked' }, unlockedUpTo: 'fix' },
    });
    const { router } = await renderApp('/jobs/1001/fix', withWorkspace(open));
    await screen.findByRole('heading', { name: 'Fix' });
    expect(router.state.location.pathname).toBe('/jobs/1001/fix');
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
    await screen.findByRole('heading', { name: 'clip-1' });
    await router.navigate({ to: '/jobs/$jobId/annotate', params: { jobId: '2' } });
    await screen.findByRole('heading', { name: 'clip-2' });
    expect(screen.queryByRole('heading', { name: 'clip-1' })).toBeNull();
  });
});

describe('workflow rules', () => {
  it('reads the server projection and tolerates a missing or odd one', () => {
    expect(parseWorkflow(undefined).unlockedUpTo).toBe('annotate');
    expect(parseWorkflow({ steps: { track: 'bogus' }, unlockedUpTo: 7 }).steps.track).toBe('locked');
    const workflow = parseWorkflow({ steps: { annotate: 'done', track: 'done', fix: 'available' }, unlockedUpTo: 'fix' });
    expect(isUnlocked(workflow, 'fix')).toBe(true);
    expect(isUnlocked(workflow, 'review')).toBe(false);
    expect(furthestUnlocked(workflow)).toBe('fix');
  });
});
