import { afterEach, describe, expect, it, vi } from 'vitest';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { mockApi } from '@/test/mockApi.ts';
import { UploadHttpError, UploadNetworkError } from './blockUploader.ts';
import { createUploadDeps } from './uploadDeps.ts';

afterEach(() => vi.unstubAllGlobals());

/** A stand-in for XMLHttpRequest: the test sets the answer and fires the handlers. */
class FakeXhr {
  status = 0;
  responseText = '';
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  upload = { onprogress: null as ((event: { loaded: number }) => void) | null };
  readonly headers: Record<string, string> = {};
  open(): void { /* a fake has nothing to open */ }
  setRequestHeader(name: string, value: string): void { this.headers[name.toLowerCase()] = value; }
  getResponseHeader(name: string): string | null { return this.headers[name.toLowerCase()] ?? null; }
  send(): void { created.push(this); }
}

let created: FakeXhr[] = [];
afterEach(() => { created = []; });

const lastXhr = (): FakeXhr => created[created.length - 1]!;

/** The real deps, with only the block traffic stubbed (the test does that per case). */
function deps() {
  const api = createApi({ baseUrl: 'http://api.test', fetch: mockApi().fetch as typeof fetch });
  return createUploadDeps(api, '1001', noAuth);
}

const sendOneBlock = (): Promise<void> =>
  deps().putBlock('u1', 0, new Blob(['block']), () => undefined, new AbortController().signal);

/** The token await inside putBlock settles on the next microtask, which is when the XHR exists. */
const settled = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('putBlock', () => {
  it('turns a problem body into an UploadHttpError with its detail, code and traceId', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const promise = sendOneBlock();
    await settled();
    const xhr = lastXhr();
    xhr.status = 413;
    xhr.responseText = JSON.stringify({ code: 'upload.block_too_large', detail: 'That block is too large.', traceId: 'trace-1' });
    xhr.onload!();
    const error = await promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UploadHttpError);
    expect((error as UploadHttpError).status).toBe(413);
    expect((error as UploadHttpError).message).toBe('That block is too large.');
    expect((error as UploadHttpError).code).toBe('upload.block_too_large');
    expect((error as UploadHttpError).traceId).toBe('trace-1');
  });

  it('reads a whole number of seconds from Retry-After as retryAfterMs, and ignores anything else', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const whole = sendOneBlock();
    await settled();
    lastXhr().status = 429;
    lastXhr().headers['retry-after'] = '7';
    lastXhr().responseText = JSON.stringify({ code: 'rate_limited' });
    lastXhr().onload!();
    expect((await whole.catch((e: unknown) => e) as UploadHttpError).retryAfterMs).toBe(7000);

    const date = sendOneBlock();
    await settled();
    lastXhr().status = 429;
    lastXhr().headers['retry-after'] = 'Wed, 21 Oct 2015 07:28:00 GMT';
    lastXhr().responseText = JSON.stringify({ code: 'rate_limited' });
    lastXhr().onload!();
    expect((await date.catch((e: unknown) => e) as UploadHttpError).retryAfterMs).toBeUndefined();
  });

  it('falls back to a plain sentence when the answer is not JSON', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const promise = sendOneBlock();
    await settled();
    const xhr = lastXhr();
    xhr.status = 413;
    xhr.responseText = '<html>not json</html>';
    xhr.onload!();
    const error = await promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UploadHttpError);
    expect((error as UploadHttpError).message).toBe('The server refused part of the upload (HTTP 413).');
    expect((error as UploadHttpError).code).toBeUndefined();
    expect((error as UploadHttpError).traceId).toBeUndefined();
  });

  it('reports a network error and a timeout as UploadNetworkError', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    const network = sendOneBlock();
    await settled();
    lastXhr().onerror!();
    expect(await network.catch((e: unknown) => e)).toBeInstanceOf(UploadNetworkError);

    const timeout = sendOneBlock();
    await settled();
    lastXhr().ontimeout!();
    expect(await timeout.catch((e: unknown) => e)).toBeInstanceOf(UploadNetworkError);
  });
});
