/**
 * The suggested fix for a failed training run, from the error text the API saved. The needles are the
 * core's known failure signatures (`cvf_core/domain/training_errors.py`); an error holding none of them
 * has no known cause, and the page shows the real error and no suggestion.
 */
const FIXES: ReadonlyArray<readonly [needle: string, fix: string]> = [
  ['out of memory', 'Reduce the batch size or image size and retry.'],
  ['timed out', 'Retry with fewer epochs or a smaller image size.'],
  ['unsupported yolo task type', 'Update the connector, or try again once the update is out.'],
];

/** The suggested fix for a known cause, or null when the error names none. Matching ignores case, as the core's does. */
export function failureAdvice(error: string | null | undefined): string | null {
  const text = (error ?? '').toLowerCase();
  for (const [needle, fix] of FIXES) {
    if (text.includes(needle)) return fix;
  }
  return null;
}
