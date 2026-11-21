import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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
  return mock;
}

describe('the options on the dataset page', () => {
  it('shows the six options in two groups, with Coming soon on the four that are not built yet and no way to start them', async () => {
    await renderApp('/datasets/ds_1/dsv_2/use', server());
    const work = await screen.findByRole('list', { name: 'Put this version to work' });
    const rest = screen.getByRole('list', { name: 'Try and measure' });
    expect(within(work).getAllByRole('listitem').map((li) => li.querySelector('.opt-card-title')?.textContent)).toEqual(['Train a model', 'Export']);
    expect(within(rest).getAllByRole('listitem')).toHaveLength(4);
    expect(within(rest).getAllByText('Coming soon')).toHaveLength(4);
    for (const button of within(rest).getAllByRole('button', { name: 'Start' })) expect(button).toBeDisabled();
  });

  it('links Train and Export to their pages for the chosen version', async () => {
    await renderApp('/datasets/ds_1', server());
    expect(await screen.findByRole('link', { name: 'Train a model on v2' })).toHaveAttribute('href', '/datasets/ds_1/dsv_2/train');
    expect(screen.getByRole('link', { name: 'Export on v2' })).toHaveAttribute('href', '/datasets/ds_1/dsv_2/export');
  });

  it('opens the dataset on that version when the old Use address is visited', async () => {
    const { router } = await renderApp('/datasets/ds_1/dsv_2/use', server());
    await screen.findByRole('list', { name: 'Put this version to work' });
    expect(router.state.location.pathname).toBe('/datasets/ds_1');
    expect(router.state.location.search).toEqual({ version: 'dsv_2' });
  });

  it('shows the preview of a mocked option: heading, what it will need, and a Start that cannot start anything', async () => {
    const mock = server();
    await renderApp('/datasets/ds_1/dsv_2/experiment', mock);
    expect(await screen.findByRole('heading', { name: /Experiment/ })).toBeInTheDocument();
    const panel = screen.getByLabelText('Experiment');
    const needs = within(panel).getByRole('list');
    expect(within(needs).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['A recipe', 'One or more settings to vary']);
    const start = within(panel).getByRole('button', { name: 'Start' });
    expect(start).toBeDisabled();
    expect(start).toHaveAttribute('title', 'Coming soon');
    // A disabled button cannot be clicked, so the only way a POST could appear is if the page started something on its own.
    await waitFor(() => expect(mock.calls.filter((call) => call.method === 'POST')).toHaveLength(0));
  });

  it('says there is nothing for a name that is not an option', async () => {
    await renderApp('/datasets/ds_1/dsv_2/nonsense', server());
    expect(await screen.findByText(/There is nothing called/)).toBeInTheDocument();
  });
});

describe('the options registry', () => {
  it('has unique ids, and train and export are the live ones', () => {
    expect(new Set(OPTIONS.map((option) => option.id)).size).toBe(OPTIONS.length);
    expect(OPTIONS.filter((option) => option.status === 'live').map((option) => option.id)).toEqual(['train', 'export']);
  });
});
