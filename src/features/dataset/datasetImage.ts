/** The API path that serves one dataset picture (such as `previews/000012.jpg`); read it with `AuthedImage`. */
export function datasetImagePath(jobId: string, path: string): string {
  return `/api/v1/jobs/${encodeURIComponent(jobId)}/dataset/files/content?path=${encodeURIComponent(path).replace(/%2F/g, '/')}`;
}
