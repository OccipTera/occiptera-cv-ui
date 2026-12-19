import { ApiError } from '@/shared/api/problem.ts';
import { UploadHttpError, UploadNetworkError, UploadRejected } from './blockUploader.ts';

// The codes the server's video check rejects: no retry of the same file can help, the person
// must choose a different one. They all get " Choose a different video."
export const NEEDS_NEW_FILE = new Set(['upload.invalid_codec', 'upload.invalid_container', 'upload.too_large_dimensions', 'upload.too_long', 'upload.too_many_frames', 'media.bad_index']);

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
export function describeUploadError(error: unknown, fileSize: number): { message: string; code?: string } {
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
