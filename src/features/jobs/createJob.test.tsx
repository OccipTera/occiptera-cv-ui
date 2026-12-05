import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { UploadHttpError, type UploadDeps } from '@/features/uploads/blockUploader.ts';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { card, renderApp } from '@/test/renderApp.tsx';
import { validateNewJob } from './CreateJobDialog.tsx';

const TICKET = {
  uploadId: 'u1', expiresAt: '', blockSizeBytes: 4, maxConcurrency: 2,
  sizeBytes: 8, resumed: false,
};

/** A fake API for the block traffic: the block PUTs succeed or fail as the test says. */
function storage(over: { failBlocks?: number } = {}) {
  let failures = over.failBlocks ?? 0;
  const putBlocks: number[] = [];
  const putBlock: UploadDeps['putBlock'] = async (_uploadId, index, _body, onBytes) => {
    if (failures > 0) {
      failures -= 1;
      throw new Error('network');
    }
    onBytes(4);
    putBlocks.push(index);
  };
  return { options: { putBlock }, putBlocks };
}

function uploadApi(mock: MockApi, verdicts: Array<Record<string, unknown>> = [{ uploadId: 'u1', status: 'ready' }]) {
  mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
  mock.on('POST', '/api/v1/jobs', () => json({ jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0 }, 201));
  mock.on('GET', '/api/v1/jobs/:id', () => ({ job: { jobId: '2001', videoFile: 'clip.mp4' }, workflow: { steps: { annotate: 'available' }, unlockedUpTo: 'annotate' } }));
  mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json(TICKET, 201));
  mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'probing' }));
  mock.on('GET', '/api/v1/jobs/:id/video-uploads/:upload', () => verdicts.shift() ?? { uploadId: 'u1', status: 'ready' });
  mock.on('DELETE', '/api/v1/jobs/:id/video-uploads/:upload', () => new Response(null, { status: 204 }));
}

const video = () => new File(['12345678'], 'clip.mp4', { type: 'video/mp4' });

/** The New job button is in the sidebar; the dialog it opens is titled "New job". */
async function openDialog(mock: MockApi, options: ReturnType<typeof storage>['options']) {
  const view = await renderApp('/jobs', mock, { uploads: options });
  await userEvent.click(await screen.findByRole('button', { name: 'New job' }));
  await screen.findByRole('dialog', { name: 'New job' });
  return view;
}

describe('the rules for a new job', () => {
  it('needs a label, a name on every label, unique names, and a video', () => {
    const file = video();
    expect(validateNewJob([], file).labels).toBe('Add at least one label.');
    expect(validateNewJob([{ name: ' ' }], file).labels).toBe('Every label needs a name.');
    expect(validateNewJob([{ name: 'Car' }, { name: 'car ' }], file).labels).toBe('Label names must be unique.');
    expect(validateNewJob([{ name: 'Car' }], null).video).toBe('Attach a video to create the job.');
    expect(validateNewJob([{ name: 'Car' }, { name: 'Bus' }], file)).toEqual({});
  });
});

describe('creating a job', () => {
  it('creates the job, uploads the video in blocks and opens the job', async () => {
    const mock = mockApi();
    uploadApi(mock);
    const store = storage();
    const { router } = await openDialog(mock, store.options);

    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/2001/annotate'), { timeout: 4000 });
    expect(store.putBlocks.sort()).toEqual([0, 1]); // 8 bytes in 4-byte blocks
    const created = mock.callsTo('/api/v1/jobs').find((c) => c.method === 'POST');
    expect(created).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sends the label names and colours with the new job', async () => {
    const mock = mockApi();
    uploadApi(mock);
    let body: unknown;
    mock.on('POST', '/api/v1/jobs', async (request) => {
      body = await request.json();
      return json({ jobId: '2001', status: 'QUEUED', draft: true, objectsCount: 0 }, 201);
    });
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), '  Car ');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    await waitFor(() => expect(body).toBeTruthy(), { timeout: 4000 });
    expect(body).toEqual({ classes: [{ name: 'Car', color: '#ef4444' }] });
  });

  it('stops with a message and creates nothing when the form is incomplete', async () => {
    const mock = mockApi();
    uploadApi(mock);
    await openDialog(mock, storage().options);
    expect(screen.getByText(/Add a label for each kind of object you will box/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Add at least one label\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Every label needs a name\./)).toBeInTheDocument();
    expect(screen.getByText(/Attach a video to create the job\./)).toBeInTheDocument();
    expect(mock.callsTo('/api/v1/jobs').filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('shows the reason a video is rejected and keeps the job so a different file can be tried', async () => {
    const mock = mockApi();
    uploadApi(mock, [{ uploadId: 'u1', status: 'rejected', reasonCode: 'upload.invalid_codec', reason: 'That video format is not supported.' }]);
    const store = storage();
    await openDialog(mock, store.options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));

    expect(await screen.findByText(/That video format is not supported\. Choose a different video\./, {}, { timeout: 5000 })).toBeInTheDocument();
    // The job exists; trying again must not create a second one.
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(mock.callsTo('/api/v1/jobs/2001/video-uploads').length).toBeGreaterThan(1), { timeout: 5000 });
    expect(mock.callsTo('/api/v1/jobs').filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('says the upload failed because of a server error, quoting the trace id', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () =>
      json({ code: 'server.error', detail: 'Something broke on the server.', traceId: 'trace-abc' }, 500));
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/The upload failed because of a server error\. Try again\. \(ref trace-abc\)/, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('says it could not reach the server when the upload gets no answer', async () => {
    const mock = mockApi();
    uploadApi(mock);
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => {
      throw new TypeError('Failed to fetch');
    });
    await openDialog(mock, storage().options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/Could not reach the server\. Check your connection and try again\./, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('shows the server\'s reason when a block is refused for good', async () => {
    const mock = mockApi();
    uploadApi(mock);
    const store = storage();
    store.options.putBlock = async () => {
      throw new UploadHttpError(413, 'That block is too large.');
    };
    await openDialog(mock, store.options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    expect(await screen.findByText(/That block is too large\./, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('cancelling the upload removes it on the server and leaves the dialog open', async () => {
    const mock = mockApi();
    uploadApi(mock);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const store = storage();
    store.options.putBlock = async (_u, _i, _b, onBytes, signal) => {
      onBytes(1);
      await new Promise<void>((resolve, reject) => {
        void gate.then(resolve);
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
      });
    };
    await openDialog(mock, store.options);
    await userEvent.click(screen.getByRole('button', { name: 'Add label' }));
    await userEvent.type(screen.getByLabelText('Class name 1'), 'Car');
    await userEvent.upload(screen.getByLabelText('Video file'), video());
    await userEvent.click(screen.getByRole('button', { name: 'Create & start' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel upload' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(true), { timeout: 4000 });
    expect(screen.getByRole('dialog', { name: 'New job' })).toBeInTheDocument();
    release();
  });
});

/** The delete lives in the card's menu: open it, then choose "Delete job…". */
async function openDeleteMenu(name: string) {
  await userEvent.click(await screen.findByRole('button', { name: `More actions for ${name}` }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete job…' }));
  return screen.findByRole('dialog', { name: 'Delete job' });
}

describe('deleting a job', () => {
  it('asks first, then deletes and refreshes the list', async () => {
    const mock = mockApi();
    let jobs = [card({ jobId: '7', videoFile: 'old.mp4' })];
    mock.on('GET', '/api/v1/jobs', () => ({ items: jobs, total: jobs.length, nextCursor: null }));
    mock.on('DELETE', '/api/v1/jobs/:id', () => {
      jobs = [];
      return { orphanedArtifacts: [] };
    });
    await renderApp('/jobs', mock);
    await openDeleteMenu('old');
    expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(false); // nothing happens before confirming
    await userEvent.click(screen.getByRole('button', { name: 'Delete job' }));
    await waitFor(() => expect(screen.queryByRole('row', { name: /old/ })).toBeNull());
    expect(await screen.findByText('Deleted old.')).toBeInTheDocument();
  });

  it('says that what was published from the job stays, and keeps it unless the box is ticked', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [card({ jobId: '7', videoFile: 'old.mp4' })], total: 1, nextCursor: null }));
    mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: [{ versionId: 'dsv_1', datasetId: 'ds_1', datasetName: 'Street', number: 1, name: 'v1', state: 'ready' }], draftChangedSince: false }));
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    await renderApp('/jobs', mock);
    await openDeleteMenu('old');
    expect(await screen.findByText(/The dataset Street and the models trained on it stay/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete job' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(mock.calls.find((c) => c.method === 'DELETE')!.url.searchParams.get('keepPublished')).toBe('true');
  });

  it('also deletes the published datasets and models when asked to', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [card({ jobId: '7', videoFile: 'old.mp4' })], total: 1, nextCursor: null }));
    mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: [{ versionId: 'dsv_1', datasetId: 'ds_1', datasetName: 'Street', number: 1, name: 'v1', state: 'ready' }], draftChangedSince: false }));
    mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
    await renderApp('/jobs', mock);
    await openDeleteMenu('old');
    await userEvent.click(await screen.findByRole('checkbox', { name: /Also delete its published datasets and models/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete job' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(mock.calls.find((c) => c.method === 'DELETE')!.url.searchParams.get('keepPublished')).toBe('false');
  });

  it('offers no choice for a job that published nothing', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [card({ jobId: '7', videoFile: 'old.mp4' })], total: 1, nextCursor: null }));
    mock.on('GET', '/api/v1/jobs/:id/versions', () => ({ items: [], draftChangedSince: true }));
    await renderApp('/jobs', mock);
    await openDeleteMenu('old');
    await screen.findByRole('button', { name: 'Delete job' });
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('leaves the job alone when the delete is cancelled, and reports a refusal', async () => {
    const mock = mockApi();
    mock.on('GET', '/api/v1/jobs', () => ({ items: [card({ jobId: '7', videoFile: 'busy.mp4' })], total: 1, nextCursor: null }));
    mock.on('DELETE', '/api/v1/jobs/:id', () => json({ code: 'job.running', detail: 'The job is running; stop it first.' }, 409));
    await renderApp('/jobs', mock);
    await openDeleteMenu('busy');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(false);

    await openDeleteMenu('busy');
    await userEvent.click(screen.getByRole('button', { name: 'Delete job' }));
    expect(await screen.findByText(/The job is running; stop it first/)).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /busy/ })).toBeInTheDocument();
  });
});
