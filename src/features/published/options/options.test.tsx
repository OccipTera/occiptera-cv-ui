import { screen, waitFor } from '@testing-library/react';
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

  it('redirects the old train address to the Train tool, keeping the dataset and version', async () => {
    const view = await renderApp('/datasets/ds_1/dsv_2/train', server());
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/tools/train'));
    expect(view.router.state.location.search).toEqual({ dataset: 'ds_1', version: 'dsv_2' });
  });

  it('redirects the old train address with from to the Train tool, keeping the session', async () => {
    const view = await renderApp('/datasets/ds_1/dsv_2/train?from=out_1', server());
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/tools/train'));
    expect(view.router.state.location.search).toEqual({ dataset: 'ds_1', version: 'dsv_2', from: 'out_1' });
  });

  it('redirects the old train address with run to the run page', async () => {
    const view = await renderApp('/datasets/ds_1/dsv_2/train?run=R7', server());
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/runs/R7'));
  });
});

describe('the options registry', () => {
  it('has unique ids, and train, export and evaluate-model are the live ones', () => {
    expect(new Set(OPTIONS.map((option) => option.id)).size).toBe(OPTIONS.length);
    expect(OPTIONS.filter((option) => option.status === 'live').map((option) => option.id)).toEqual(['train', 'export', 'evaluate-model']);
  });
});
