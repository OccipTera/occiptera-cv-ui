import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { OPTIONS } from './registry.ts';

function server() {
  const mock = mockApi();
  mock.on('GET', '/api/v1/datasets/:id', () => ({ datasetId: 'ds_1', name: 'Street', sourceJobIds: ['1001'], jobDeleted: false }));
  mock.on('GET', '/api/v1/datasets/:id/versions/:vid', () => ({ versionId: 'dsv_2', jobId: '1001', datasetId: 'ds_1', number: 2, name: 'v2', state: 'ready' }));
  return mock;
}

describe('the options page', () => {
  it('lists the six options in registry order, with a Coming soon badge on the four that are not built yet', async () => {
    await renderApp('/datasets/ds_1/dsv_2/use', server());
    const cards = await screen.findByRole('list', { name: 'Options' });
    const links = within(cards).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(OPTIONS.map((option) => option.title + option.description + (option.status === 'soon' ? 'Coming soon' : '')));
    const soon = links.filter((link) => link.textContent?.includes('Coming soon'));
    expect(soon).toHaveLength(4);
  });

  it('titles the page with the dataset and version names', async () => {
    await renderApp('/datasets/ds_1/dsv_2/use', server());
    expect(await screen.findByRole('heading', { name: 'Use Street v2' })).toBeInTheDocument();
  });

  it('links each card to its option page, so Train opens the train page', async () => {
    await renderApp('/datasets/ds_1/dsv_2/use', server());
    const cards = await screen.findByRole('list', { name: 'Options' });
    const links = within(cards).getAllByRole('link');
    expect(links[0]).toHaveAttribute('href', '/datasets/ds_1/dsv_2/train');
    expect(links[1]).toHaveAttribute('href', '/datasets/ds_1/dsv_2/export');
    expect(links[2]).toHaveAttribute('href', '/datasets/ds_1/dsv_2/custom-script');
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
