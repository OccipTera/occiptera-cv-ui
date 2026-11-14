/** Wait `ms`, or until `signal` aborts (then reject, so the caller stops polling). */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('aborted', 'AbortError'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

/**
 * Read something until it reports it is finished: call `read`, hand each answer to `onUpdate`
 * (for progress), stop on the first answer `isDone` accepts and return it. Aborting `signal`
 * (leaving the page) ends the loop with an AbortError.
 */
export async function pollUntil<T>(
  read: () => Promise<T>,
  isDone: (value: T) => boolean,
  options: { intervalMs: number; signal?: AbortSignal; onUpdate?: (value: T) => void },
): Promise<T> {
  for (;;) {
    const value = await read();
    options.onUpdate?.(value);
    if (isDone(value)) return value;
    await sleep(options.intervalMs, options.signal);
  }
}
