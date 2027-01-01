import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import contractFixture from '@/test/fixtures/training-contract.json';
import modelsFixture from '@/test/fixtures/training-models.json';
import { mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { OPTIONS } from './registry.ts';

function server() {
  const mock = mockApi();
  const v2 = { versionId: 'dsv_2', jobId: '1001', datasetId: 'ds_1', number: 2, name: 'v2', state: 'ready', createdAt: '2026-11-18T10:00:00+00:00', frameCount: 10, classCounts: { car: 1 }, split: { train: 8, val: 2 } };
  mock.on('GET', '/api/v1/datasets/:id', () => ({ datasetId: 'ds_1', name: 'Street', sourceJobIds: ['1001'], jobDeleted: false, versionCount: 1, newestVersion: v2 }));
  mock.on('GET', '/api/v1/datasets/:id/versions', () => ({ items: [v2] }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid', () => v2);
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', () => ({ items: [] }));
  mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
  mock.on('GET', '/api/v1/catalog/training-models', () => modelsFixture);
  return mock;
}

describe('the options on the dataset page', () => {
  it('links Train and Export to their pages for the chosen version', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server());
    expect(await screen.findByRole('link', { name: 'Train a model on v2' })).toHaveAttribute('href', '/datasets/ds_1/dsv_2/train');
    expect(screen.getByRole('link', { name: 'Export on v2' })).toHaveAttribute('href', '/datasets/ds_1/dsv_2/export');
    expect(screen.getByRole('link', { name: 'Evaluate a model on v2' })).toHaveAttribute('href', '/datasets/ds_1/dsv_2/evaluate-model');
  });

  it('lists the live tools and the two previews as cards, the previews disabled with Coming soon', async () => {
    await renderApp('/datasets/ds_1?tab=overview', server());
    const use = await screen.findByRole('region', { name: 'Use v2' });
    const work = within(use).getByRole('list', { name: 'Put this version to work' });
    expect(within(work).getAllByRole('link').map((link) => link.textContent)).toEqual(['Start', 'Export', 'Start']);
    const tryList = within(use).getByRole('list', { name: 'Try and measure' });
    const previews = within(tryList).getAllByRole('listitem');
    expect(previews.map((card) => card.querySelector('.opt-card-title')?.textContent)).toEqual(['Run a custom script', 'Reinforcement learning']);
    for (const card of previews) {
      expect(within(card).getByText('Coming soon')).toBeInTheDocument();
      const start = within(card).getByText('Start');
      expect(start).toHaveAttribute('aria-disabled', 'true');
      expect(start).toHaveAttribute('title', 'Coming soon');
    }
  });

  it('always offers a fresh Start on the Train card, and marks a used Export with Used on the version', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/datasets/:id/versions/:vid/outputs', () => ({
      items: [
        { outputId: 'train-a', tool: 'train', kind: 'training', jobId: '1001', versionId: 'dsv_2', settings: { modelId: 'yolov8n', epochs: 50, imageSize: 640 }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-19T10:00:00+00:00', endedAt: '2026-11-19T11:00:00+00:00', error: null, result: { modelRunId: 'train-a', downloadPath: null } },
        { outputId: 'exp-a', tool: 'export', kind: 'export', jobId: '1001', versionId: 'dsv_2', settings: { format: 'yolo', includeFrames: false }, state: 'COMPLETED', percent: 100, createdAt: '2026-11-19T09:00:00+00:00', endedAt: '2026-11-19T09:30:00+00:00', error: null, result: { downloadPath: '/x' } },
      ],
    }));
    await renderApp('/datasets/ds_1?tab=overview', mock);
    const use = await screen.findByRole('region', { name: 'Use v2' });
    const work = within(use).getByRole('list', { name: 'Put this version to work' });
    // The Train card always starts a fresh session: no "Used on" badge, and the link says Start.
    const trainCard = within(work).getByRole('link', { name: 'Train a model on v2' });
    expect(trainCard).toHaveTextContent('Start');
    expect(trainCard).toHaveClass('btn-primary');
    expect(trainCard.closest('li')?.textContent).not.toContain('Used on');
    // Export keeps its used state: the badge and "Export again".
    const exportCard = within(work).getByRole('link', { name: 'Export on v2' });
    expect(exportCard).toHaveTextContent('Export again');
    expect(exportCard.closest('li')?.textContent).toContain('Used on v2');
  });

  it('opens the dataset on that version when the old Use address is visited', async () => {
    const { router } = await renderApp('/datasets/ds_1/dsv_2/use', server());
    await screen.findByRole('tab', { name: /Images/ });
    expect(router.state.location.pathname).toBe('/datasets/ds_1');
    expect(router.state.location.search).toEqual({ version: 'dsv_2' });
  });

  it('redirects the old experiment address to the finished training runs, keeping pick', async () => {
    const mock = server();
    const view = await renderApp('/datasets/ds_1/dsv_2/experiment?pick=train-a', mock);
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/runs'));
    expect(view.router.state.location.search).toEqual({ kind: 'training', status: 'finished', dataset: 'ds_1', pick: 'train-a' });
  });

  it('redirects the old experiment address with runs to the comparison', async () => {
    const mock = server();
    const view = await renderApp('/datasets/ds_1/dsv_2/experiment?runs=train-a,train-b', mock);
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/runs/compare'));
    expect(view.router.state.location.search).toEqual({ dataset: 'ds_1', version: 'dsv_2', runs: 'train-a,train-b' });
  });

  it('says there is nothing for a name that is not an option', async () => {
    await renderApp('/datasets/ds_1/dsv_2/nonsense', server());
    expect(await screen.findByText(/There is nothing called/)).toBeInTheDocument();
  });
});

describe('the options registry', () => {
  it('has unique ids, and train, export and evaluate-model are the live ones', () => {
    expect(new Set(OPTIONS.map((option) => option.id)).size).toBe(OPTIONS.length);
    expect(OPTIONS.filter((option) => option.status === 'live').map((option) => option.id)).toEqual(['train', 'export', 'evaluate-model']);
  });
});
