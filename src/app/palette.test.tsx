import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi } from '@/test/mockApi.ts';
import { card, renderApp, workspace } from '@/test/renderApp.tsx';

/** The palette asks for jobs (searched on the server), the person's datasets and models. */
function server() {
  const mock = mockApi();
  mock.on('GET', '/api/v1/jobs', (request) => {
    const search = new URL(request.url).searchParams.get('search') ?? '';
    const items = [
      card({ jobId: '1001', name: 'Street cars', videoFile: 'street.mp4' }),
      card({ jobId: '1002', name: 'Warehouse', videoFile: 'warehouse.mp4' }),
    ].filter((job) => job.videoFile.toLowerCase().includes(search.toLowerCase()));
    return { items, total: items.length, nextCursor: null };
  });
  mock.on('GET', '/api/v1/datasets', () => ({ items: [{ datasetId: 'ds_1', name: 'Street cars', newestVersion: { name: 'v1' } }] }));
  mock.on('GET', '/api/v1/models', () => [{ runId: 'run_1', modelId: 'street-cars-v1', datasetName: 'Street cars', versionName: 'v1' }]);
  return mock;
}

async function openPalette() {
  await renderApp('/', server());
  await userEvent.keyboard('{Control>}k{/Control}');
  return screen.findByRole('dialog');
}

describe('the search palette', () => {
  it('opens with Ctrl K, lists pages, jobs, datasets and models, and closes with Escape', async () => {
    const dialog = await openPalette();
    const list = within(dialog).getByRole('listbox', { name: 'Results' });
    // Home, where it said Overview, and Linked Resources, which has its own place in the panel.
    expect(within(list).getByRole('option', { name: /^Home$/ })).toBeInTheDocument();
    expect(within(list).queryByRole('option', { name: /Overview/ })).toBeNull();
    expect(within(list).getByRole('option', { name: /Linked Resources/ })).toBeInTheDocument();
    expect(within(list).getByRole('option', { name: /Street cars #1001/ })).toBeInTheDocument();
    expect(within(list).getByRole('option', { name: /^Street cars v1$/ })).toBeInTheDocument();
    expect(within(list).getByRole('option', { name: /Warehouse/ })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('narrows the list as the person types', async () => {
    const dialog = await openPalette();
    const input = within(dialog).getByRole('combobox', { name: 'Search' });
    await userEvent.type(input, 'warehouse');
    const list = within(dialog).getByRole('listbox', { name: 'Results' });
    expect(within(list).queryByRole('option', { name: /Street cars/ })).toBeNull();
    expect(within(list).getByRole('option', { name: /Warehouse/ })).toBeInTheDocument();
    // A page that matches the text stays in the list.
    await userEvent.clear(input);
    await userEvent.type(input, 'mod');
    expect(within(list).getByRole('option', { name: /Models/ })).toBeInTheDocument();
    expect(within(list).queryByRole('option', { name: /Warehouse/ })).toBeNull();
  });

  it('moves the selection with the arrow keys and opens the job with Enter', async () => {
    const mock = server();
    mock.on('GET', '/api/v1/jobs/:id', () => workspace({ job: { jobId: '1002' } }));
    const view = await renderApp('/', mock);
    await userEvent.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByRole('combobox', { name: 'Search' });
    await userEvent.type(input, 'warehouse');
    await userEvent.keyboard('{ArrowDown}');
    const list = within(dialog).getByRole('listbox', { name: 'Results' });
    const job = within(list).getByRole('option', { name: /Warehouse/ });
    expect(job).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Enter}');
    // The job's index address carries on at its first step.
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/jobs/1002/annotate'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens a page from the list with Enter', async () => {
    const view = await renderApp('/', server());
    await userEvent.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByRole('combobox', { name: 'Search' });
    await userEvent.type(input, 'datasets');
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/datasets'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lists the built tools under Tools and opens one with Enter', async () => {
    const view = await renderApp('/', server());
    await userEvent.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByRole('combobox', { name: 'Search' });
    await userEvent.type(input, 'train');
    const list = within(dialog).getByRole('listbox', { name: 'Results' });
    expect(within(list).getByRole('option', { name: /Train a model/ })).toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/tools/train'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
