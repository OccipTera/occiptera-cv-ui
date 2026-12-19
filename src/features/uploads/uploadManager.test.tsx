import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { useToasts } from '@/shared/ui/toast.ts';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import type { UploadDeps } from './blockUploader.ts';
import { UploadManagerProvider, useUpload } from './UploadManagerProvider.tsx';
import { TOAST_VERDICT, createUploadManager, type UploadManager } from './uploadManager.ts';

const TICKET = { uploadId: 'u1', expiresAt: '', blockSizeBytes: 4, maxConcurrency: 1, sizeBytes: 8, resumed: false };
const REJECTED = { uploadId: 'u1', status: 'rejected', reasonCode: 'upload.invalid_codec', reason: 'That video format is not supported.' };
const file = (name = 'clip.mp4') => new File(['12345678'], name, { type: 'video/mp4' });
const toasts = () => useToasts.getState().toasts;
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

interface Setup {
  mock: MockApi;
  manager: UploadManager;
  queryClient: QueryClient;
  invalidated: unknown[][];
  putBlocks: number[];
  /** Makes the next `n` block sends fail with a network error. */
  failBlocks(n: number): void;
}

function setup(verdicts: Array<Record<string, unknown>> = [{ uploadId: 'u1', status: 'ready' }]): Setup {
  const mock = mockApi();
  mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json(TICKET, 201));
  mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'probing' }));
  mock.on('GET', '/api/v1/jobs/:id/video-uploads/:upload', () => verdicts.shift() ?? { uploadId: 'u1', status: 'ready' });
  mock.on('DELETE', '/api/v1/jobs/:id/video-uploads/:upload', () => new Response(null, { status: 204 }));
  mock.on('DELETE', '/api/v1/jobs/:id', () => ({ orphanedArtifacts: [] }));
  const putBlocks: number[] = [];
  let failures = 0;
  const putBlock: UploadDeps['putBlock'] = async (_id, index, _body, onBytes) => {
    if (failures > 0) {
      failures -= 1;
      throw new TypeError('network');
    }
    onBytes(4);
    putBlocks.push(index);
  };
  const queryClient = new QueryClient();
  const invalidated: unknown[][] = [];
  vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(((filters: { queryKey: unknown[] }) => {
    invalidated.push(filters.queryKey);
    return Promise.resolve();
  }) as never);
  const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
  const manager = createUploadManager({ api, auth: noAuth, deps: { putBlock }, queryClient });
  return { mock, manager, queryClient, invalidated, putBlocks, failBlocks: (n) => { failures = n; } };
}

const deletesOfJob = (mock: MockApi, id: string) => mock.calls.filter((c) => c.method === 'DELETE' && c.url.pathname === `/api/v1/jobs/${id}`);
const creates = (mock: MockApi, id: string) => mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === `/api/v1/jobs/${id}/video-uploads`);

beforeEach(() => {
  useToasts.setState({ toasts: [] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the upload manager', () => {
  it('does not toast the check verdict while owner decision 1 stands', () => {
    expect(TOAST_VERDICT).toBe(false);
  });

  it('runs an upload to the end: accepted, uploading, done, and refreshes the lists and the workspace', async () => {
    const { manager, invalidated, putBlocks } = setup();
    const { accepted, finished } = manager.start('7', file(), { jobName: 'Street', labels: [{ name: 'Car', color: '#fff' }] });
    expect(manager.get('7')).toMatchObject({ phase: 'starting', jobName: 'Street', total: 8, mayHoldVideo: false });
    expect(await accepted).toEqual({ ok: true });
    expect(manager.get('7')?.phase).toBe('uploading');
    expect(await finished).toEqual({ ok: true });
    expect(putBlocks.sort()).toEqual([0, 1]);
    expect(manager.get('7')).toMatchObject({ phase: 'done', sent: 8, total: 8, labels: [{ name: 'Car', color: '#fff' }] });
    expect(invalidated).toContainEqual(['jobs', 'workspace', '7']);
    expect(invalidated.some((key) => key.join('/') === 'jobs/list')).toBe(true);
    // The verdict is the server's to announce: no toast from the manager.
    expect(toasts()).toHaveLength(0);
    expect(manager.list()).toHaveLength(1);
  });

  it('allows one upload per job at a time and sends nothing for the second start', async () => {
    const { manager, mock } = setup();
    const first = manager.start('7', file(), { jobName: 'Street' });
    const second = manager.start('7', file('other.mp4'), { jobName: 'Street' });
    expect(await second.accepted).toMatchObject({ ok: false });
    expect(await second.finished).toMatchObject({ ok: false });
    expect(manager.get('7')?.file.name).toBe('clip.mp4');
    await first.finished;
    expect(creates(mock, '7')).toHaveLength(1);
    expect(manager.list()).toHaveLength(1);
  });

  it('runs uploads of different jobs side by side', async () => {
    const { manager } = setup();
    const a = manager.start('1', file(), { jobName: 'A' });
    const b = manager.start('2', file(), { jobName: 'B' });
    expect((await Promise.all([a.finished, b.finished])).every((r) => r.ok)).toBe(true);
    expect(manager.list().map((e) => e.jobId)).toEqual(['1', '2']);
  });

  it('keeps the job and the file after a failure worth retrying, and retry resumes the same job without a new file', async () => {
    const { manager, mock, failBlocks, putBlocks } = setup();
    failBlocks(100);
    const { accepted, finished } = manager.start('7', file(), { jobName: 'Street', ownsEmptyJob: true });
    expect(await accepted).toEqual({ ok: true });
    const result = await finished;
    expect(result).toMatchObject({ ok: false });
    expect(manager.get('7')).toMatchObject({ phase: 'error', jobId: '7' });
    expect(manager.get('7')?.file.name).toBe('clip.mp4');
    expect(deletesOfJob(mock, '7')).toHaveLength(0);
    // One error toast for a failure before the check started.
    expect(toasts().filter((t) => t.tone === 'error')).toHaveLength(1);
    failBlocks(0);
    const retried = manager.retry('7');
    expect(retried).not.toBeNull();
    expect((await retried!).ok).toBe(true);
    expect(manager.get('7')?.phase).toBe('done');
    expect(putBlocks.sort()).toEqual([0, 1]);
    // The same job, asked for the same upload again: never a second job (the manager cannot make one).
    expect(creates(mock, '7').length).toBe(2);
    expect(mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/api/v1/jobs')).toHaveLength(0);
    expect(deletesOfJob(mock, '7')).toHaveLength(0);
  }, 20000);

  it('removes the empty job when the check refuses the file after the dialog closed, and does not toast the verdict', async () => {
    const { manager, mock } = setup([REJECTED]);
    const { accepted, finished } = manager.start('7', file(), { jobName: 'Street', ownsEmptyJob: true });
    expect((await accepted).ok).toBe(true);
    const result = await finished;
    expect(result).toMatchObject({ ok: false, code: 'upload.invalid_codec', jobRemoved: true });
    expect(deletesOfJob(mock, '7')).toHaveLength(1);
    expect(manager.get('7')).toMatchObject({ phase: 'error', code: 'upload.invalid_codec', refusedAndRemoved: true });
    expect(manager.get('7')?.message).toMatch(/Choose a different video/);
    expect(toasts()).toHaveLength(0);
    // Nothing to retry: the file is refused and the job is gone.
    expect(manager.retry('7')).toBeNull();
  });

  it('keeps the job and says so when an earlier attempt may have stored the video', async () => {
    const { manager, mock } = setup([REJECTED]);
    // First attempt: the answer to "complete" is lost after every byte was sent.
    mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => json({ code: 'server.error', detail: 'x' }, 500));
    const first = manager.start('7', file(), { jobName: 'Street', ownsEmptyJob: true });
    await first.finished;
    expect(manager.get('7')).toMatchObject({ phase: 'error', mayHoldVideo: true });
    // A later file for the same job is refused for what it is: the job is kept.
    mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'probing' }));
    const second = manager.start('7', file('again.mp4'), { jobName: 'Street', ownsEmptyJob: true });
    expect(manager.get('7')?.mayHoldVideo).toBe(true);
    const result = await second.finished;
    expect(result).toMatchObject({ ok: false, jobKept: true });
    expect(result.jobRemoved).toBeUndefined();
    expect(deletesOfJob(mock, '7')).toHaveLength(0);
    expect(manager.get('7')).toMatchObject({ phase: 'error', mayHoldVideo: true });
    expect(manager.get('7')?.refusedAndRemoved).toBeUndefined();
    expect(toasts().some((t) => t.message.includes('its job was kept'))).toBe(true);
  }, 20000);

  it('removes the empty job when an earlier failure happened before the last byte', async () => {
    const { manager, mock, failBlocks } = setup([REJECTED]);
    failBlocks(100);
    await manager.start('7', file(), { jobName: 'Street', ownsEmptyJob: true }).finished;
    expect(manager.get('7')?.mayHoldVideo).toBe(false);
    failBlocks(0);
    const result = await manager.start('7', file(), { jobName: 'Street', ownsEmptyJob: true }).finished;
    expect(result.jobRemoved).toBe(true);
    expect(deletesOfJob(mock, '7')).toHaveLength(1);
  }, 20000);

  it('tells the dialog about a refusal at the create step, removes the empty job, and leaves no entry', async () => {
    const { manager, mock } = setup();
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json({ code: 'upload.unsupported_type', detail: 'That file type is not supported.' }, 415));
    const { accepted, finished } = manager.start('7', file(), { jobName: 'Street', ownsEmptyJob: true });
    expect(await accepted).toMatchObject({ ok: false, code: 'upload.unsupported_type', message: 'That file type is not supported.', jobRemoved: true });
    await finished;
    expect(deletesOfJob(mock, '7')).toHaveLength(1);
    expect(manager.get('7')).toBeUndefined();
    // The dialog shows this one itself: no toast.
    expect(toasts()).toHaveLength(0);
  });

  it('answers the dialog before the empty job is removed', async () => {
    const { manager, mock } = setup();
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json({ code: 'upload.unsupported_type', detail: 'x' }, 415));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    mock.on('DELETE', '/api/v1/jobs/:id', async () => { await gate; return { orphanedArtifacts: [] }; });
    const { accepted, finished } = manager.start('7', file(), { jobName: 'Street', ownsEmptyJob: true });
    expect((await accepted).ok).toBe(false);
    let done = false;
    void finished.then(() => { done = true; });
    await settle();
    expect(done).toBe(false);
    release();
    await finished;
  });

  it('keeps a job it did not make: a refusal from the "no video yet" panel shows on the entry and removes nothing', async () => {
    const { manager, mock } = setup([REJECTED]);
    const { accepted, finished } = manager.start('7', file(), { jobName: 'Street' });
    expect((await accepted).ok).toBe(true);
    await finished;
    expect(deletesOfJob(mock, '7')).toHaveLength(0);
    expect(manager.get('7')).toMatchObject({ phase: 'error', code: 'upload.invalid_codec' });
    // The panel offers a different file, not the same one again.
    expect(manager.retry('7')).toBeNull();
    const again = manager.start('7', file('better.mp4'), { jobName: 'Street' });
    expect(manager.get('7')).toMatchObject({ phase: 'starting', file: expect.objectContaining({ name: 'better.mp4' }) });
    await again.finished;
  });

  it('raises one error toast for a failure after the dialog closed, and none when the check refuses the file', async () => {
    const { manager, mock } = setup();
    mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => json({ code: 'server.error', detail: 'x' }, 500));
    await manager.start('7', file(), { jobName: 'Street' }).finished;
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toMatchObject({ tone: 'error', message: 'The upload failed because of a server error. Try again.' });
    useToasts.setState({ toasts: [] });
    mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'rejected', reasonCode: 'upload.invalid_codec', reason: 'x' }));
    await manager.start('8', file(), { jobName: 'Other' }).finished;
    expect(toasts()).toHaveLength(0);
  }, 20000);

  it('cancel stops the upload, drops it on the server, keeps the job and clears the entry', async () => {
    const mock = mockApi();
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json(TICKET, 201));
    mock.on('DELETE', '/api/v1/jobs/:id/video-uploads/:upload', () => new Response(null, { status: 204 }));
    const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
    const manager = createUploadManager({
      api,
      auth: noAuth,
      queryClient: new QueryClient(),
      deps: { putBlock: (_id, _i, _b, onBytes, signal) => new Promise<void>((_resolve, reject) => { onBytes(1); signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); }) },
    });
    const { accepted, finished } = manager.start('7', file(), { jobName: 'Street', ownsEmptyJob: true });
    await accepted;
    manager.cancel('7');
    expect(await finished).toEqual({ ok: false });
    expect(manager.get('7')).toBeUndefined();
    expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/v1/jobs/7/video-uploads/u1')).toBe(true);
    expect(deletesOfJob(mock, '7')).toHaveLength(0);
    expect(toasts()).toHaveLength(0);
  });

  it('shows time left only after 3 seconds of data, from the recent speed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const mock = mockApi();
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json({ ...TICKET, blockSizeBytes: 1000, sizeBytes: 10_000 }, 201));
    mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'ready' }));
    const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
    const gates: Array<() => void> = [];
    const big = new File([new Uint8Array(10_000)], 'big.mp4', { type: 'video/mp4' });
    const manager = createUploadManager({
      api,
      auth: noAuth,
      queryClient: new QueryClient(),
      deps: { putBlock: (_id, _i, _b, onBytes) => new Promise<void>((resolve) => { onBytes(1000); gates.push(resolve); }) },
    });
    const { accepted } = manager.start('7', big, { jobName: 'Big' });
    await accepted;
    const step = async (ms: number) => {
      vi.setSystemTime(Date.now() + ms);
      gates.shift()?.();
      await settle();
    };
    await settle();
    expect(manager.get('7')?.secondsLeft).toBeUndefined();
    await step(1000);
    expect(manager.get('7')?.secondsLeft).toBeUndefined();
    // 1000 bytes per second for 4 seconds: 4000 sent... 6000 left at 1000 B/s is 6 s.
    await step(1000);
    await step(1000);
    await step(1000);
    const left = manager.get('7')?.secondsLeft;
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(7);
    expect(manager.get('7')?.phase).toBe('uploading');
  });

  it('dismisses a finished entry but not a running one, and keeps at most ten finished', async () => {
    const { manager, mock } = setup();
    mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'ready' }));
    const running = manager.start('1', file(), { jobName: 'One' });
    manager.dismiss('1');
    expect(manager.get('1')).toBeDefined();
    await running.finished;
    manager.dismiss('1');
    expect(manager.get('1')).toBeUndefined();
    for (let i = 10; i < 23; i += 1) await manager.start(String(i), file(), { jobName: `J${i}` }).finished;
    expect(manager.list()).toHaveLength(10);
    expect(manager.get('10')).toBeUndefined();
    expect(manager.get('22')).toBeDefined();
  });

  it('notifies subscribers on every change', async () => {
    const { manager } = setup();
    const listener = vi.fn();
    const off = manager.subscribe(listener);
    await manager.start('7', file(), { jobName: 'Street' }).finished;
    expect(listener).toHaveBeenCalled();
    const calls = listener.mock.calls.length;
    off();
    manager.dismiss('7');
    expect(listener.mock.calls.length).toBe(calls);
  });
});

function Probe({ jobId }: { jobId: string }) {
  const entry = useUpload(jobId);
  return <p>{entry ? entry.phase : 'none'}</p>;
}

describe('the provider', () => {
  const leave = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('warns before the tab closes while an upload is starting, sending or checked, and not otherwise', async () => {
    const mock = mockApi();
    mock.on('POST', '/api/v1/jobs/:id/video-uploads', () => json(TICKET, 201));
    mock.on('POST', '/api/v1/jobs/:id/video-uploads/:upload/complete', () => ({ uploadId: 'u1', status: 'ready' }));
    const api = createApi({ baseUrl: 'http://api.test', fetch: mock.fetch as typeof fetch });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const services: Services = { api, config: { apiBaseUrl: 'http://api.test' }, auth: noAuth, session: null, uploads: { putBlock: async (_i, _x, _b, onBytes) => { await gate; onBytes(4); } } };
    const queryClient = new QueryClient();
    const manager = createUploadManager({ api, auth: noAuth, deps: services.uploads!, queryClient });
    expect(leave()).toBe(false);
    const shown = render(
      <ServicesProvider services={services}>
        <QueryClientProvider client={queryClient}>
          <UploadManagerProvider manager={manager}>
            <Probe jobId="7" />
          </UploadManagerProvider>
        </QueryClientProvider>
      </ServicesProvider>,
    );
    expect(shown.getByText('none')).toBeInTheDocument();
    let run!: ReturnType<UploadManager['start']>;
    act(() => {
      run = manager.start('7', file(), { jobName: 'Street' });
    });
    expect(shown.getByText('starting')).toBeInTheDocument();
    expect(leave()).toBe(true);
    await act(async () => { await run.accepted; });
    expect(shown.getByText('uploading')).toBeInTheDocument();
    expect(leave()).toBe(true);
    await act(async () => {
      release();
      await run.finished;
    });
    expect(shown.getByText('done')).toBeInTheDocument();
    expect(leave()).toBe(false);
  });
});
