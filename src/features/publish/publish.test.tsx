import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { renderApp, workspace } from '@/test/renderApp.tsx';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { useToasts } from '@/shared/ui/toast.ts';

afterEach(() => useToasts.setState({ toasts: [] }));

/** A workflow that has opened the Publish step. */
const openWorkflow = {
  steps: { annotate: 'done', track: 'done', review: 'done', publish: 'available' },
  unlockedUpTo: 'publish',
  objectsTotal: 2,
  objectsTracked: 2,
  versions: 0,
  draftChangedSinceVersion: true,
  publishBlockers: [],
};

interface Server {
  mock: MockApi;
  check: { ready: boolean; blockers: Array<{ code: string; message: string; step: string }> };
  versions: Array<Record<string, unknown>>;
  publishes: Array<{ key: string | null; body: Record<string, unknown> }>;
}

function server(over: Partial<Pick<Server, 'check' | 'versions'>> = {}): Server {
  const mock = mockApi();
  const s: Server = {
    mock,
    check: over.check ?? { ready: true, blockers: [] },
    versions: over.versions ?? [],
    publishes: [],
  };
  mock.on('GET', '/api/v1/jobs/:id', () => workspace({ workflow: openWorkflow }));
  mock.on('GET', '/api/v1/jobs/:id/publish-check', () => s.check);
  mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: s.versions, draftChangedSince: s.versions.length > 0 }));
  mock.on('GET', '/api/v1/jobs/:id/versions/:versionId', (_request, params) =>
    s.versions.find((v) => v.versionId === params.versionId) ?? json({ code: 'http.404', detail: 'Version not found.' }, 404),
  );
  mock.on('POST', '/api/v1/jobs/:id/versions', async (request) => {
    const body = (await request.json()) as { name?: string | null };
    s.publishes.push({ key: request.headers.get('Idempotency-Key'), body: body as Record<string, unknown> });
    const version = {
      versionId: 'dsv_1',
      jobId: '1001',
      datasetId: 'ds_1',
      datasetName: 'Street',
      number: s.versions.length + 1,
      name: body.name ?? `v${s.versions.length + 1}`,
      notes: '',
      createdAt: '2026-11-19T00:00:00+00:00',
      source: 'draft',
      state: 'publishing',
      frameCount: 0,
      classCounts: {},
      split: {},
    };
    s.versions = [version, ...s.versions];
    return json(version, 202);
  });
  return s;
}

async function open(s: Server) {
  const view = await renderApp('/jobs/1001/publish', s.mock);
  await screen.findByRole('heading', { name: 'Publish a version' });
  return view;
}

describe('the publish step', () => {
  it('shows the blocked checklist with a link to the step that fixes each blocker, and disables the button', async () => {
    const s = server({
      check: {
        ready: false,
        blockers: [
          { code: 'objects_not_tracked', message: '2 objects need tracking.', step: 'track' },
          { code: 'flagged_pending', message: '1 flagged frame needs a decision.', step: 'review' },
        ],
      },
    });
    await open(s);
    const checklist = await screen.findByLabelText('Publish checklist');
    expect(await within(checklist).findByText('2 objects need tracking.')).toBeInTheDocument();
    expect(await within(checklist).findByText('1 flagged frame needs a decision.')).toBeInTheDocument();
    // Each blocker links to the step that fixes it.
    expect(await within(checklist).findByRole('link', { name: 'Track' })).toHaveAttribute('href', '/jobs/1001/track');
    expect(await within(checklist).findByRole('link', { name: 'Review' })).toHaveAttribute('href', '/jobs/1001/review');
    // The button is disabled, with the first blocker as its title.
    const publish = screen.getByRole('button', { name: 'Publish' });
    expect(publish).toBeDisabled();
    expect(publish).toHaveAttribute('title', '2 objects need tracking.');
    expect(s.publishes).toHaveLength(0);
  });

  it('publishes with an idempotency key, the dataset name and the form values, and stays on the page', async () => {
    const s = server();
    const { router } = await open(s);
    // The name defaults to the next version number; the first publish asks for the dataset's name.
    expect(screen.getByLabelText('Name')).toHaveValue('v1');
    expect(screen.queryByRole('group', { name: 'Publish to' })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Dataset name'), 'Street');
    await userEvent.clear(screen.getByLabelText('Name'));
    await userEvent.type(screen.getByLabelText('Name'), 'v1-final');
    await userEvent.type(screen.getByLabelText('Notes'), 'first cut');
    await userEvent.clear(screen.getByLabelText('Validation share'));
    await userEvent.type(screen.getByLabelText('Validation share'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(s.publishes).toHaveLength(1));
    expect(s.publishes[0]!.key).toMatch(/[0-9a-f-]{36}/);
    expect(s.publishes[0]!.body).toEqual({ name: 'v1-final', notes: 'first cut', target: { newDataset: 'Street' }, split: { val: 0.1 } });
    // It toasts and stays: a job ends at Publish.
    expect(await screen.findByText(/Published Street v1-final/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/jobs/1001/publish');
  });

  it('leaves the dataset to the server on the first publish when no name is typed', async () => {
    const s = server();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(s.publishes).toHaveLength(1));
    expect(s.publishes[0]!.body).toMatchObject({ target: {} });
  });

  it('publishes the next version of the job\'s dataset by default', async () => {
    const s = server({
      versions: [{ versionId: 'dsv_9', datasetId: 'ds_1', datasetName: 'Street', number: 3, name: 'v3', state: 'ready', frameCount: 100, createdAt: '2026-11-19T00:00:00+00:00' }],
    });
    s.mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: s.versions, draftChangedSince: true }));
    await open(s);
    const target = await screen.findByRole('group', { name: 'Publish to' });
    expect(within(target).getByRole('radio', { name: /Street \(next version\)/ })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(s.publishes).toHaveLength(1));
    expect(s.publishes[0]!.body).toMatchObject({ target: { dataset: 'ds_1' } });
  });

  it('publishes into a new dataset only once it has a name', async () => {
    const s = server({
      versions: [{ versionId: 'dsv_9', datasetId: 'ds_1', datasetName: 'Street', number: 3, name: 'v3', state: 'ready', frameCount: 100, createdAt: '2026-11-19T00:00:00+00:00' }],
    });
    s.mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: s.versions, draftChangedSince: true }));
    await open(s);
    const target = await screen.findByRole('group', { name: 'Publish to' });
    await userEvent.click(within(target).getByRole('radio', { name: 'A new dataset' }));
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Dataset name'), 'Harbour');
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(s.publishes).toHaveLength(1));
    expect(s.publishes[0]!.body).toMatchObject({ target: { newDataset: 'Harbour' }, name: 'v1' });
  });

  it('shows the blockers the server returns when a publish is refused with 409', async () => {
    const s = server();
    s.mock.on('POST', '/api/v1/jobs/:id/versions', () =>
      json({ code: 'publish.blocked', detail: 'Publishing is blocked. 2 objects need tracking.' }, 409),
    );
    const { router } = await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    // The refusal is surfaced as an error toast, and the user stays on the page.
    expect(await screen.findByText('Publishing is blocked. 2 objects need tracking.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/jobs/1001/publish');
  });

  it('says what the job was published as, links to the dataset, and notes when nothing changed since', async () => {
    const s = server({
      versions: [{ versionId: 'dsv_9', datasetId: 'ds_1', datasetName: 'Street', number: 3, name: 'v3', state: 'ready', frameCount: 100, createdAt: '2026-11-19T00:00:00+00:00' }],
    });
    s.mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: s.versions, draftChangedSince: false }));
    await open(s);
    const banner = (await screen.findByText(/Published as Street v3/)).closest('p')!;
    expect(banner).toHaveTextContent('Published as Street v3. Nothing has changed since.');
    expect(within(banner).getByRole('link', { name: 'Open dataset' })).toHaveAttribute('href', '/datasets/ds_1?version=dsv_9');
    // The name defaults to the next number after the newest.
    expect(screen.getByLabelText('Name')).toHaveValue('v4');
  });
});
