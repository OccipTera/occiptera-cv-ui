import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { type DatasetItem } from './DatasetPicker.tsx';
import { ToolDatasetStep } from './ToolDatasetStep.tsx';

/** The preferences endpoint, stateful: GET returns what the last PATCH stored. */
interface Server {
  mock: MockApi;
  prefs: Record<string, unknown>;
  patches: Array<Record<string, unknown>>;
}

function server(prefs: Record<string, unknown> = {}, refuse = false): Server {
  const mock = mockApi();
  const s: Server = { mock, prefs, patches: [] };
  mock.on('GET', '/api/v1/me/preferences', () => s.prefs);
  mock.on('PATCH', '/api/v1/me/preferences', async (request) => {
    const body = (await request.json()) as Record<string, unknown>;
    s.patches.push(body);
    if (refuse) return json({ code: 'validation.failed', detail: 'No.' }, 422);
    s.prefs = { ...s.prefs, ...body };
    return s.prefs;
  });
  return s;
}

const panel = () => screen.getByRole('complementary', { name: 'Navigation' });

describe('the Tools page', () => {
  it('lists the five live tools and the three coming-soon ones; the soon ones open nothing and cannot be pinned', async () => {
    await renderApp('/tools', server().mock);
    expect(screen.getAllByRole('link', { name: /^Open / })).toHaveLength(5);
    expect(screen.getAllByRole('button', { name: /^(Pin|Unpin) / })).toHaveLength(5);
    const soon = document.querySelectorAll('.tool-card-soon');
    expect(soon).toHaveLength(3);
    for (const card of soon) {
      expect(card.querySelector('a')).toBeNull();
      expect(card.querySelector('button')).toBeNull();
    }
    for (const heading of ['From a dataset', 'From a model', 'From finished runs', 'Coming soon']) {
      expect(screen.getByRole('heading', { level: 2, name: heading })).toBeInTheDocument();
    }
  });

  it('pins Train at first, and the panel shows the pin under Tools', async () => {
    const s = server();
    await renderApp('/tools', s.mock);
    expect(screen.getByRole('button', { name: 'Unpin Train a model' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Pin Evaluate a model to the side panel' })).toHaveAttribute('aria-pressed', 'false');
    const pins = panel().querySelector('.side-pins');
    expect(pins).not.toBeNull();
    // The mock's panel names the Train and Evaluate pins with their short names.
    expect(within(pins as HTMLElement).getByRole('link', { name: 'Train' })).toBeInTheDocument();
    // Nothing was saved: the default is not a choice yet.
    expect(s.patches).toHaveLength(0);
  });

  it('refuses the fourth pin with the reason and saves nothing; unpinning one makes room', async () => {
    const s = server();
    await renderApp('/tools', s.mock);
    await userEvent.click(screen.getByRole('button', { name: 'Pin Evaluate a model to the side panel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Pin Export to the side panel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Pin Try a model to the side panel' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Three tools are pinned. Unpin one to pin another.');
    expect(s.patches).toHaveLength(2);
    expect(s.patches.at(-1)).toEqual({ pinnedTools: ['train', 'evaluate', 'export'] });
    // Unpin Export and Try pins.
    await userEvent.click(screen.getByRole('button', { name: 'Unpin Export' }));
    await userEvent.click(screen.getByRole('button', { name: 'Pin Try a model to the side panel' }));
    await waitFor(() => expect(s.patches.at(-1)).toEqual({ pinnedTools: ['train', 'evaluate', 'try'] }));
  });

  it('unpinning everything saves an empty list and the panel shows no pins', async () => {
    const s = server();
    await renderApp('/tools', s.mock);
    await userEvent.click(screen.getByRole('button', { name: 'Unpin Train a model' }));
    await waitFor(() => expect(s.patches).toEqual([{ pinnedTools: [] }]));
    expect(panel().querySelector('.side-pins')).toBeNull();
  });

  it('search filters the cards, and a nonsense search shows the empty state with Clear search', async () => {
    await renderApp('/tools', server().mock);
    const search = screen.getByRole('searchbox', { name: 'Search tools' });
    await userEvent.type(search, 'notebook');
    expect(screen.getAllByRole('heading', { level: 3, name: 'Open in a notebook' })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Open Train a model' })).toBeNull();
    expect(screen.queryByRole('heading', { level: 2, name: 'From a dataset' })).toBeNull();
    await userEvent.clear(search);
    await userEvent.type(search, 'zzz');
    expect(screen.getByText('No tool matches “zzz”.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getAllByRole('link', { name: /^Open / })).toHaveLength(5);
  });

  it('a failed save rolls the pins back and says so', async () => {
    const s = server({}, true);
    await renderApp('/tools', s.mock);
    await userEvent.click(screen.getByRole('button', { name: 'Pin Evaluate a model to the side panel' }));
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((alert) => alert.textContent === 'Could not save the pins.')).toBe(true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pin Evaluate a model to the side panel' })).toHaveAttribute('aria-pressed', 'false'));
  });
});

describe('the tool dataset step', () => {
  type StepProps = ComponentProps<typeof ToolDatasetStep>;
  const chosen: DatasetItem = {
    datasetId: 'ds_1', name: 'Street', createdAt: '2026-11-18T10:00:00+00:00', updatedAt: '2026-11-18T10:00:00+00:00',
    sourceJobIds: ['1001'], sourceVideo: null, jobDeleted: false, jobName: null, versionCount: 1,
    frameCount: 120, classCounts: { '0': 50 }, classColors: {}, outputsCount: 0, sizeBytes: null, newestVersion: undefined,
  };

  /** The step on its own, on a router of one (the links need one); `over` picks the state under test. */
  function renderStep(over: Partial<StepProps> = {}) {
    const props: StepProps = { chosen: null, versions: [], versionId: '', onVersion: () => undefined, onChange: () => undefined, linkFor: () => ({ to: '/' }), warnings: undefined, healthLink: { to: '/' }, ...over };
    const root = createRootRoute({ component: () => <ToolDatasetStep {...props} /> });
    const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ['/'] }) });
    return render(<RouterProvider router={router} />);
  }

  it('waits behind a skeleton while the versions load', async () => {
    renderStep({ chosen, versionsLoading: true });
    expect(await screen.findByRole('status', { name: 'Loading the versions' })).toBeInTheDocument();
    expect(screen.queryByText('No version is ready yet')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Version' })).not.toBeInTheDocument();
  });

  it('shows the alert when the versions fail, and Retry calls the handler', async () => {
    const retry = vi.fn();
    renderStep({ chosen, versionsError: true, onRetryVersions: retry });
    expect(await screen.findByRole('alert')).toHaveTextContent('The versions could not be loaded.');
    expect(screen.queryByText('No version is ready yet')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('shows the version select and the fact line as before', async () => {
    renderStep({ chosen, versions: [{ versionId: 'dsv_1', name: 'v1', state: 'ready', frameCount: 120, classCounts: { '0': 50 } }], versionId: 'dsv_1' });
    expect(await screen.findByRole('combobox', { name: 'Version' })).toBeInTheDocument();
    expect(screen.queryByText('No version is ready yet')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('120 images, 1 class')).toBeInTheDocument();
  });
});
