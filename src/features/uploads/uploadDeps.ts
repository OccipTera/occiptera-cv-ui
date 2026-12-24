import type { AuthProvider } from '@/shared/api/auth.ts';
import type { Api } from '@/shared/api/client.ts';
import {
  UploadCancelled,
  UploadHttpError,
  UploadNetworkError,
  type UploadDeps,
} from './blockUploader.ts';

type ServerStatus = { uploadId: string; status?: string | null; reasonCode?: string | null; reason?: string | null };

/** The server's status document, with the fields the uploader relies on filled in. */
function toStatus(data: ServerStatus) {
  return { uploadId: data.uploadId, status: data.status ?? 'unknown', reasonCode: data.reasonCode ?? null, reason: data.reason ?? null };
}

/**
 * One block to the API. `XMLHttpRequest` is used (not `fetch`) because it reports
 * how many bytes of the block have left the browser, which drives the progress bar.
 * The bearer token is attached like the typed client does; a 401 is reported as an
 * expired link so the uploader renews and retries.
 */
function putBlockXhr(
  url: string,
  body: Blob,
  onBytes: (sent: number) => void,
  signal: AbortSignal,
  token: string | null,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (event) => onBytes(event.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else {
        // The API's errors are problem+json: keep the fields a readable message needs.
        let problem: { detail?: unknown; code?: unknown; traceId?: unknown } = {};
        try {
          problem = JSON.parse(xhr.responseText) as typeof problem;
        } catch {
          problem = {}; // not JSON (a proxy page, an empty body): there are no fields to keep
        }
        const detail = typeof problem?.detail === 'string' ? problem.detail : undefined;
        const code = typeof problem?.code === 'string' ? problem.code : undefined;
        const traceId = typeof problem?.traceId === 'string' ? problem.traceId : undefined;
        const retryAfter = xhr.getResponseHeader('Retry-After');
        const retryAfterMs = retryAfter !== null && /^\d+$/.test(retryAfter.trim()) ? Number(retryAfter) * 1000 : undefined;
        reject(new UploadHttpError(xhr.status, detail ?? `The server refused part of the upload (HTTP ${xhr.status}).`, { code, traceId, retryAfterMs }));
      }
    };
    xhr.onerror = () => reject(new UploadNetworkError('Upload failed (network error)'));
    xhr.ontimeout = () => reject(new UploadNetworkError('Upload failed (timeout)'));
    xhr.onabort = () => reject(new UploadCancelled());
    signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

export interface DepsOptions {
  putBlock?: UploadDeps['putBlock'];
  /** The API's address: blocks are sent to it directly (the web app may be served from another address). */
  baseUrl?: string;
}

/**
 * The block uploader's outside world for one job: every call goes through the API
 * (blocks included), so no storage address or signature ever reaches the browser.
 * The API calls use the typed client (auth, token refresh, problem+json errors);
 * the block traffic uses XHR so the progress bar can follow the bytes in flight.
 */
export function createUploadDeps(api: Api, jobId: string, auth: AuthProvider, options: DepsOptions = {}): UploadDeps {
  const path = { job_id: jobId };
  const blockUrl = (uploadId: string, index: number) =>
    `${(options.baseUrl ?? '').replace(/\/$/, '')}/api/v1/jobs/${encodeURIComponent(jobId)}/video-uploads/${encodeURIComponent(uploadId)}/blocks/${index}`;
  return {
    createUpload: async ({ name, size }) =>
      (await api.POST('/api/v1/jobs/{job_id}/video-uploads', { params: { path }, body: { fileName: name, sizeBytes: size } })).data!,
    renewLink: async (id) =>
      (await api.POST('/api/v1/jobs/{job_id}/video-uploads/{upload_id}/sas', { params: { path: { ...path, upload_id: id } } })).data!,
    listStoredBlocks: async (id) => {
      const { data } = await api.GET('/api/v1/jobs/{job_id}/video-uploads/{upload_id}', { params: { path: { ...path, upload_id: id } } });
      return (data as { storedBlocks?: number[] | null } | null | undefined)?.storedBlocks ?? [];
    },
    putBlock: options.putBlock ?? (async (id, index, body, onBytes, signal) => {
      const token = await auth.getToken();
      await putBlockXhr(blockUrl(id, index), body, onBytes, signal, token);
    }),
    complete: async (id, contentType) =>
      toStatus((await api.POST('/api/v1/jobs/{job_id}/video-uploads/{upload_id}/complete', { params: { path: { ...path, upload_id: id } }, body: { contentType } })).data!),
    status: async (id) =>
      toStatus((await api.GET('/api/v1/jobs/{job_id}/video-uploads/{upload_id}', { params: { path: { ...path, upload_id: id } } })).data!),
    cancel: async (id) => {
      await api.DELETE('/api/v1/jobs/{job_id}/video-uploads/{upload_id}', { params: { path: { ...path, upload_id: id } } });
    },
    sleep: (ms, signal) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new UploadCancelled());
          },
          { once: true },
        );
      }),
    now: () => Date.now(),
  };
}
