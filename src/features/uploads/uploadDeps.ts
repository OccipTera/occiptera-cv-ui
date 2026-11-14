import type { Api } from '@/shared/api/client.ts';
import {
  UploadCancelled,
  UploadHttpError,
  blockId,
  blockListXml,
  parseStoredBlocks,
  type UploadDeps,
} from './blockUploader.ts';

type ServerStatus = { uploadId: string; status?: string | null; reasonCode?: string | null; reason?: string | null };

/** The server's status document, with the fields the uploader relies on filled in. */
function toStatus(data: ServerStatus) {
  return { uploadId: data.uploadId, status: data.status ?? 'unknown', reasonCode: data.reasonCode ?? null, reason: data.reason ?? null };
}

function withQuery(url: string, query: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}

/**
 * One block straight to storage. `XMLHttpRequest` is used (not `fetch`) because it reports
 * how many bytes of the block have left the browser, which drives the progress bar.
 */
export function putBlockXhr(
  url: string,
  index: number,
  body: Blob,
  onBytes: (sent: number) => void,
  signal: AbortSignal,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', withQuery(url, `comp=block&blockid=${encodeURIComponent(blockId(index))}`));
    xhr.upload.onprogress = (event) => onBytes(event.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new UploadHttpError(xhr.status, `Block ${index} failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed (network error)'));
    xhr.ontimeout = () => reject(new Error('Upload failed (timeout)'));
    xhr.onabort = () => reject(new UploadCancelled());
    signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

export interface DepsOptions {
  fetch?: typeof fetch;
  putBlock?: UploadDeps['putBlock'];
}

/**
 * The block uploader's outside world for one job: the API calls go through the typed
 * client (so auth, retries and error handling are shared), the block traffic goes
 * straight to Blob Storage with the short-lived link the API handed out.
 */
export function createUploadDeps(api: Api, jobId: string, options: DepsOptions = {}): UploadDeps {
  const fetchFn = options.fetch ?? fetch;
  const path = { job_id: jobId };
  return {
    createUpload: async ({ name, size }) =>
      (await api.POST('/api/v1/jobs/{job_id}/video-uploads', { params: { path }, body: { fileName: name, sizeBytes: size } })).data!,
    renewLink: async (id) =>
      (await api.POST('/api/v1/jobs/{job_id}/video-uploads/{upload_id}/sas', { params: { path: { ...path, upload_id: id } } })).data!,
    listStoredBlocks: async (blobUrl) => {
      const response = await fetchFn(withQuery(blobUrl, 'comp=blocklist&blocklisttype=uncommitted'));
      return response.ok ? parseStoredBlocks(await response.text()) : [];
    },
    putBlock: options.putBlock ?? putBlockXhr,
    putBlockList: async (blobUrl, indexes, contentType, signal) => {
      const response = await fetchFn(withQuery(blobUrl, 'comp=blocklist'), {
        method: 'PUT',
        body: blockListXml(indexes),
        headers: { 'Content-Type': 'application/xml', 'x-ms-blob-content-type': contentType },
        signal,
      });
      if (!response.ok) throw new UploadHttpError(response.status, `Could not finish the upload (${response.status})`);
    },
    complete: async (id) =>
      toStatus((await api.POST('/api/v1/jobs/{job_id}/video-uploads/{upload_id}/complete', { params: { path: { ...path, upload_id: id } } })).data!),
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
