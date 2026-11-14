import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import annotated from '@/test/fixtures/job-workspace-annotated.json';
import { mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { useDatasetPaths, MAX_LOCKED_DATASET_PATHS } from './datasetPaths.ts';

function server(trainOpen = true) {
  const mock = mockApi();
  mock.on('GET', '/api/v1/jobs/:id', () => ({
    ...annotated,
    workflow: {
      steps: { annotate: 'done', track: 'done', fix: 'done', review: 'done', train: trainOpen ? 'available' : 'locked' },
      unlockedUpTo: trainOpen ? 'train' : 'review',
      trackingOutOfDate: false,
    },
    video: { fileName: 'clip.mp4', width: 1280, height: 720, fps: 30, frameCount: 300 },
  }));
  mock.on('GET', '/api/v1/jobs/:id/quality-issues', () => ({
    items: [{ frameId: '000003', fileName: '000003.jpg', errors: [], warnings: [], status: 'ignored' }],
    total: 1,
    nextCursor: null,
  }));
  mock.on('GET', '/api/v1/catalog/training-models', () => []);
  mock.on('GET', '/api/v1/training-runs', () => []);
  return mock;
}

afterEach(() => {
  useDatasetPaths.setState({ locked: {} });
  window.localStorage.clear();
});

describe('Use dataset', () => {
  it('says the dataset is ready and shows its size, labels and left-out frames', async () => {
    await renderApp('/jobs/1001/dataset', server());
    expect(await screen.findByRole('heading', { name: 'Your dataset is ready' })).toBeInTheDocument();
    expect(screen.getByText('300')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Excluded').previousSibling).toHaveTextContent('1'));
    expect(screen.getByText('Ready')).toBeInTheDocument();
  });

  it('offers every path as a card; Train is the recommended one and opens its page', async () => {
    const { router } = await renderApp('/jobs/1001/dataset', server());
    const train = (await screen.findByRole('heading', { name: 'Train a model' })).closest('.use-dataset-card') as HTMLElement;
    expect(within(train).getByText('Recommended')).toBeInTheDocument();
    expect(within(train).getByText(/on 300 frames/)).toBeInTheDocument();
    for (const title of ['Export dataset', 'Reinforcement learning', 'Auto-label more videos', 'Augment dataset', 'Dataset health check', 'Evaluate a model', 'Test on a new video', 'Version and share']) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    }
    await userEvent.click(within(train).getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/train'));
  });

  it('is locked until the review is done', async () => {
    const { router } = await renderApp('/jobs/1001/dataset', server(false));
    await screen.findByRole('navigation', { name: 'Workflow steps' });
    expect(router.state.location.pathname).not.toBe('/jobs/1001/dataset');
    expect(await screen.findByText(/Use dataset is locked/)).toBeInTheDocument();
  });

  it('opens a path that has no workspace yet, and goes back', async () => {
    const { router } = await renderApp('/jobs/1001/dataset', server());
    const card = (await screen.findByRole('heading', { name: 'Export dataset' })).closest('.use-dataset-card') as HTMLElement;
    await userEvent.click(within(card).getByRole('button', { name: 'Export' }));
    expect(await screen.findByText(/workspace will be added in a future update/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/jobs/1001/option/export');
    await userEvent.click(screen.getByRole('button', { name: 'Back to Use dataset' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/dataset'));
  });

  it('keeps a locked path in the step strip, up to three, and removes it again', async () => {
    const { router } = await renderApp('/jobs/1001/option/export', server());
    await userEvent.click(await screen.findByRole('button', { name: 'Lock Export dataset' }));
    const nav = screen.getByRole('navigation', { name: 'Workflow steps' });
    expect(within(nav).getByRole('button', { name: 'Export dataset, locked' })).toBeInTheDocument();
    expect(screen.getByText(`1 of ${MAX_LOCKED_DATASET_PATHS} steps locked`)).toBeInTheDocument();
    // Still there after going back to the hub.
    await userEvent.click(screen.getByRole('button', { name: 'Back to Use dataset' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/1001/dataset'));
    expect(within(screen.getByRole('navigation', { name: 'Workflow steps' })).getByRole('button', { name: 'Export dataset, locked' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Unlock and remove Export dataset' }));
    expect(within(screen.getByRole('navigation', { name: 'Workflow steps' })).queryByRole('button', { name: /Export dataset/ })).toBeNull();
  });

  it('allows at most three locked paths', () => {
    const { toggle } = useDatasetPaths.getState();
    expect(toggle('1', 'export')).toBe(true);
    expect(toggle('1', 'augment')).toBe(true);
    expect(toggle('1', 'evaluate')).toBe(true);
    expect(toggle('1', 'pipeline')).toBe(false);
    expect(toggle('1', 'export')).toBe(true); // unlocking is always allowed
    expect(useDatasetPaths.getState().locked['1']).toEqual(['augment', 'evaluate']);
    expect(useDatasetPaths.getState().locked['2'] ?? []).toEqual([]); // another job is untouched
  });
});
