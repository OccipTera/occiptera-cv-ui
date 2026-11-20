import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from '@/app/services.tsx';
import { useUnloadWarning } from '@/shared/hooks/useUnloadWarning.ts';
import { UploadCancelled, UploadRejected, uploadInBlocks } from './blockUploader.ts';
import { createUploadDeps } from './uploadDeps.ts';

type UploadState =
  | { phase: 'idle' }
  | { phase: 'uploading'; sent: number; total: number }
  | { phase: 'verifying'; total: number }
  | { phase: 'done' }
  | { phase: 'error'; message: string; code?: string };

const NEEDS_NEW_FILE = new Set(['upload.invalid_codec', 'upload.invalid_container', 'upload.too_large_dimensions']);

/** A reason fit for the person, from the server's stable rejection code. */
function describeUploadError(error: unknown): { message: string; code?: string } {
  if (error instanceof UploadRejected) {
    return {
      code: error.code,
      message: NEEDS_NEW_FILE.has(error.code) ? `${error.message} Choose a different video.` : error.message,
    };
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
        setState(error instanceof UploadCancelled ? { phase: 'idle' } : { phase: 'error', ...describeUploadError(error) });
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
