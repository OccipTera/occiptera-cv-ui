import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { renderApp, workspace } from '@/test/renderApp.tsx';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { useToasts } from '@/shared/ui/toast.ts';

afterEach(() => useToasts.setState({ toasts: [] }));

/** A workflow that lets the Review step open the Publish dialog. */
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

/** Publish is a dialog on Review: the old address redirects there with it open. */
async function open(s: Server) {
  const view = await renderApp('/jobs/1001/publish', s.mock);
  await screen.findByRole('heading', { name: 'Publish a version' });
  return view;
}

/** The dialog's own Publish button; the job bar has a button with the same name. */
function dialogPublish() {
  return within(screen.getByRole('dialog', { name: 'Publish a version' })).getByRole('button', { name: 'Publish' });
}

describe('the publish dialog', () => {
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
    const publish = dialogPublish();
    expect(publish).toBeDisabled();
    expect(publish).toHaveAttribute('title', '2 objects need tracking.');
    expect(s.publishes).toHaveLength(0);
  });

  it('publishes with an idempotency key, the dataset name and the form values, and lets go of the dialog', async () => {
    const s = server();
    await open(s);
    const dialog = screen.getByRole('dialog', { name: 'Publish a version' });
    // The name defaults to the next version number; the first publish asks for the dataset's name.
    expect(within(dialog).getByLabelText('Name')).toHaveValue('v1');
    expect(within(dialog).queryByRole('radiogroup', { name: 'Publish to' })).not.toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Dataset name'), 'Street');
    await userEvent.clear(within(dialog).getByLabelText('Name'));
    await userEvent.type(within(dialog).getByLabelText('Name'), 'v1-final');
    await userEvent.type(within(dialog).getByLabelText('Notes'), 'first cut');
    // The validation share is a slider: step it down from the default 20 to 10.
    const slider = within(dialog).getByRole('slider', { name: 'Validation share' });
    slider.focus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    expect(slider).toHaveAttribute('aria-valuenow', '10');
    await userEvent.click(dialogPublish());
    await waitFor(() => expect(s.publishes).toHaveLength(1));
    expect(s.publishes[0]!.key).toMatch(/[0-9a-f-]{36}/);
    expect(s.publishes[0]!.body).toEqual({ name: 'v1-final', notes: 'first cut', target: { newDataset: 'Street' }, split: { val: 0.1 } });
    // The build runs in the background: the dialog closes and a toast says so.
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Publish a version' })).toBeNull());
    expect(await screen.findByText('Publishing Street v1-final in the background. Activity will tell you when it is done.')).toBeInTheDocument();
  });

  it('leaves the dataset to the server on the first publish when no name is typed', async () => {
    const s = server();
    await open(s);
    await userEvent.click(dialogPublish());
    await waitFor(() => expect(s.publishes).toHaveLength(1));
    expect(s.publishes[0]!.body).toMatchObject({ target: {} });
  });

  it('publishes the next version of the job\'s dataset by default', async () => {
    const s = server({
      versions: [{ versionId: 'dsv_9', datasetId: 'ds_1', datasetName: 'Street', number: 3, name: 'v3', state: 'ready', frameCount: 100, createdAt: '2026-11-19T00:00:00+00:00' }],
    });
    s.mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: s.versions, draftChangedSince: true }));
    await open(s);
    const target = await screen.findByRole('radiogroup', { name: 'Publish to' });
    expect(within(target).getByRole('radio', { name: /Street \(next version\)/ })).toBeChecked();
    await userEvent.click(dialogPublish());
    await waitFor(() => expect(s.publishes).toHaveLength(1));
    expect(s.publishes[0]!.body).toMatchObject({ target: { dataset: 'ds_1' } });
  });

  it('publishes into a new dataset only once it has a name', async () => {
    const s = server({
      versions: [{ versionId: 'dsv_9', datasetId: 'ds_1', datasetName: 'Street', number: 3, name: 'v3', state: 'ready', frameCount: 100, createdAt: '2026-11-19T00:00:00+00:00' }],
    });
    s.mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: s.versions, draftChangedSince: true }));
    await open(s);
    const target = await screen.findByRole('radiogroup', { name: 'Publish to' });
    await userEvent.click(within(target).getByRole('radio', { name: /^A new dataset/ }));
    expect(dialogPublish()).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Dataset name'), 'Harbour');
    await userEvent.click(dialogPublish());
    await waitFor(() => expect(s.publishes).toHaveLength(1));
    expect(s.publishes[0]!.body).toMatchObject({ target: { newDataset: 'Harbour' }, name: 'v1' });
  });

  it('shows the blockers the server returns when a publish is refused with 409', async () => {
    const s = server();
    s.mock.on('POST', '/api/v1/jobs/:id/versions', () =>
      json({ code: 'publish.blocked', detail: 'Publishing is blocked. 2 objects need tracking.' }, 409),
    );
    const { router } = await open(s);
    await userEvent.click(dialogPublish());
    // The refusal is surfaced as an error toast, and the dialog stays open.
    expect(await screen.findByText('Publishing is blocked. 2 objects need tracking.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Publish a version' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/jobs/1001/review');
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

  it('closes after a queued publish and says it will publish when the earlier one finishes', async () => {
    const s = server({
      versions: [{ versionId: 'dsv_9', datasetId: 'ds_1', datasetName: 'Street', number: 3, name: 'v3', state: 'publishing', frameCount: 0, createdAt: '2026-11-19T00:00:00+00:00' }],
    });
    s.mock.on('POST', '/api/v1/jobs/:id/versions', async (request) => {
      const body = (await request.json()) as { name?: string | null };
      s.publishes.push({ key: request.headers.get('Idempotency-Key'), body: body as Record<string, unknown> });
      const version = {
        versionId: 'dsv_2',
        jobId: '1001',
        datasetId: 'ds_1',
        datasetName: 'Street',
        number: 4,
        name: body.name ?? 'v4',
        notes: '',
        createdAt: '2026-11-19T00:00:00+00:00',
        source: 'draft',
        state: 'queued',
        frameCount: 0,
        classCounts: {},
        split: {},
      };
      s.versions = [version, ...s.versions];
      return json(version, 202);
    });
    await open(s);
    await userEvent.click(dialogPublish());
    await waitFor(() => expect(s.publishes).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Publish a version' })).toBeNull());
    expect(await screen.findByText('Queued Street v4. It will publish when your earlier one finishes.')).toBeInTheDocument();
  });

  it('shows one note when reopened while a version is publishing, and the form still works', async () => {
    const s = server({
      versions: [{ versionId: 'dsv_9', datasetId: 'ds_1', datasetName: 'Street', number: 3, name: 'v3', state: 'publishing', frameCount: 0, createdAt: '2026-11-19T00:00:00+00:00' }],
    });
    const { router } = await renderApp('/jobs/1001/review', s.mock);
    // The dialog is closed on a plain Review address; the job bar's button opens it.
    expect(screen.queryByRole('dialog', { name: 'Publish a version' })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    const dialog = await screen.findByRole('dialog', { name: 'Publish a version' });
    expect(within(dialog).getByText('v3 is publishing in the background; Activity will tell you when it is done.')).toBeInTheDocument();
    // The note does not freeze the form: the fields are editable and the button is ready.
    expect(within(dialog).getByLabelText('Name')).toBeEnabled();
    expect(dialogPublish()).toBeEnabled();
    // Closing and reopening says the same one note, not two.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Publish a version' })).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    const again = await screen.findByRole('dialog', { name: 'Publish a version' });
    expect(within(again).getAllByText(/is publishing in the background/)).toHaveLength(1);
    expect(router.state.location.pathname).toBe('/jobs/1001/review');
  });
});
