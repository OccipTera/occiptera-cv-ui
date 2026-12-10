import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from '@/app/services.tsx';
import { ApiError } from '@/shared/api/problem.ts';
import { useUnloadWarning } from '@/shared/hooks/useUnloadWarning.ts';
import { UploadCancelled, UploadHttpError, UploadNetworkError, UploadRejected, uploadInBlocks } from './blockUploader.ts';
import { createUploadDeps } from './uploadDeps.ts';

type UploadState =
  | { phase: 'idle' }
  | { phase: 'uploading'; sent: number; total: number }
  | { phase: 'verifying'; total: number }
  | { phase: 'done' }
  | { phase: 'error'; message: string; code?: string };

const NEEDS_NEW_FILE = new Set(['upload.invalid_codec', 'upload.invalid_container', 'upload.too_large_dimensions']);

/** A file size the way the upload screen shows it: bytes under 1 KB, whole KB under 1 MB, whole MB under 1 GB, one decimal place in GB above that. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
  if (Math.round(bytes / 1024) < 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

const tooLargeMessage = (fileSize: number) =>
  `This file is ${sizeText(fileSize)}. The most we accept is 20 GB. Split or trim the recording, then upload the parts as separate jobs.`;

/** A reason fit for the person, from the server's stable rejection code. `fileSize` is the refused file's size in bytes. */
function describeUploadError(error: unknown, fileSize: number): { message: string; code?: string } {
  if (error instanceof UploadRejected) {
    return {
      code: error.code,
      message: NEEDS_NEW_FILE.has(error.code) ? `${error.message} Choose a different video.` : error.message,
    };
  }
  if (error instanceof UploadNetworkError || error instanceof TypeError) {
    return { message: 'Could not reach the server. Check your connection and try again.' };
  }
  const status = error instanceof ApiError || error instanceof UploadHttpError ? error.status : undefined;
  if (status !== undefined && status >= 500) {
    const traceId = (error as ApiError | UploadHttpError).traceId;
    const sentence = 'The upload failed because of a server error. Try again.';
    return { message: traceId ? `${sentence} (ref ${traceId})` : sentence };
  }
  if (error instanceof ApiError) {
    // The server refuses a file over the limit before any byte is sent: say what it is and what is accepted.
    if (error.code === 'upload.too_large') {
      return { code: error.code, message: tooLargeMessage(fileSize) };
    }
    return { message: error.message, code: error.code };
  }
  if (error instanceof UploadHttpError) {
    // Below 500 the message is the problem's detail, or the fallback sentence putBlockXhr built.
    if (error.code === 'upload.too_large') {
      return { code: error.code, message: tooLargeMessage(fileSize) };
    }
    return { message: error.message, ...(error.code !== undefined ? { code: error.code } : {}) };
  }
  return { message: error instanceof Error ? error.message : 'The upload failed.' };
}

/**
 * Upload one video to a job and report progress. Starting while an upload runs is ignored;
 * leaving the page (unmount) cancels the upload and removes it on the server.
 */
export function useVideoUpload() {
  const { api, auth, uploads, config } = useServices();
  const deps = uploads;
  const [state, setState] = useState<UploadState>({ phase: 'idle' });
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);
  // Closing the tab while the video is still being sent would lose it: ask first.
  useUnloadWarning(state.phase === 'uploading' || state.phase === 'verifying');

  const start = useCallback(
    async (jobId: string, file: File): Promise<boolean> => {
      if (controller.current) return false;
      const abort = new AbortController();
      controller.current = abort;
      setState({ phase: 'uploading', sent: 0, total: file.size });
      try {
        await uploadInBlocks(file, createUploadDeps(api, jobId, auth, { ...(deps ?? {}), baseUrl: config.apiBaseUrl }), {
          signal: abort.signal,
          onProgress: (sent, total) =>
            setState(sent >= total ? { phase: 'verifying', total } : { phase: 'uploading', sent, total }),
        });
        setState({ phase: 'done' });
        return true;
      } catch (error) {
        setState(error instanceof UploadCancelled ? { phase: 'idle' } : { phase: 'error', ...describeUploadError(error, file.size) });
        return false;
      } finally {
        controller.current = null;
      }
    },
    [api, auth, deps, config.apiBaseUrl],
  );

  const cancel = useCallback(() => controller.current?.abort(), []);
  const reset = useCallback(() => setState({ phase: 'idle' }), []);

  return { state, start, cancel, reset };
}
