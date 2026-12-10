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

// The codes the server's video check rejects: no retry of the same file can help, the person
// must choose a different one. They all get " Choose a different video."
const NEEDS_NEW_FILE = new Set(['upload.invalid_codec', 'upload.invalid_container', 'upload.too_large_dimensions', 'upload.too_long', 'upload.too_many_frames', 'media.bad_index']);

// The server's stable codes for a file it refuses for what it is: NEEDS_NEW_FILE plus
// `unsupported_type` and `too_large`, which are refused before any byte is sent.
const FILE_REFUSALS = new Set([...NEEDS_NEW_FILE, 'upload.unsupported_type', 'upload.too_large']);

/** True when the server refused the file itself (type, codec, container, dimensions, length, frame count, index, size). */
export function isFileRefusal(code: string | undefined): boolean {
  return code !== undefined && FILE_REFUSALS.has(code);
}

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
 * `start` reports `mayBeStored` when the attempt ended after every byte was sent: the
 * server may hold the whole video even though the answer was lost or the attempt failed.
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
    async (jobId: string, file: File): Promise<{ ok: boolean; code?: string; mayBeStored?: boolean }> => {
      if (controller.current) return { ok: false };
      const abort = new AbortController();
      controller.current = abort;
      setState({ phase: 'uploading', sent: 0, total: file.size });
      // True once every byte has been sent: after that the server may hold the whole
      // video, even when the attempt ends with an error.
      let allSent = false;
      try {
        await uploadInBlocks(file, createUploadDeps(api, jobId, auth, { ...(deps ?? {}), baseUrl: config.apiBaseUrl }), {
          signal: abort.signal,
          onProgress: (sent, total) => {
            if (sent >= total) allSent = true;
            setState(sent >= total ? { phase: 'verifying', total } : { phase: 'uploading', sent, total });
          },
        });
        setState({ phase: 'done' });
        return { ok: true };
      } catch (error) {
        if (error instanceof UploadCancelled) {
          setState({ phase: 'idle' });
          return { ok: false, mayBeStored: allSent };
        }
        const described = describeUploadError(error, file.size);
        setState({ phase: 'error', ...described });
        // A refused file was not kept by the server; any other failure after the last
        // byte may have stored the whole video.
        const mayBeStored = allSent && !(error instanceof UploadRejected) && !isFileRefusal(described.code);
        return { ok: false, code: described.code, mayBeStored };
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
