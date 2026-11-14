/**
 * Signed links for dataset files (QC previews, review frames, export preview).
 *
 * An `<img>` cannot send a bearer token, so dataset images are loaded from
 * short-lived links straight to storage. Many images are usually wanted at the
 * same moment (the flagged-frame strip), so requests made in the same tick are
 * sent as one call, and a link is reused until shortly before it expires.
 */

import { sasExpiresAt } from '@/shared/lib/mediaLink.ts';

export type LinkFetcher = (jobId: string, paths: string[]) => Promise<Record<string, string | null>>;

interface Pending {
  resolve(url: string | null): void;
  reject(error: unknown): void;
}

const REUSE_MARGIN_MS = 2 * 60_000;
const MAX_BATCH = 200;

export class DatasetLinks {
  private cache = new Map<string, string>();
  private waiting = new Map<string, Map<string, Pending[]>>();
  private scheduled = false;

  private readonly fetchLinks: LinkFetcher;
  private readonly now: () => number;
  private readonly schedule: (fn: () => void) => void;

  constructor(
    fetchLinks: LinkFetcher,
    now: () => number = Date.now,
    schedule: (fn: () => void) => void = (fn) => { void Promise.resolve().then(fn); },
  ) {
    this.fetchLinks = fetchLinks;
    this.now = now;
    this.schedule = schedule;
  }

  /** A usable link for `path`, or null when the server will not sign it. */
  get(jobId: string, path: string, options: { fresh?: boolean } = {}): Promise<string | null> {
    const cacheKey = `${jobId}\u0000${path}`;
    if (!options.fresh) {
      const cached = this.cache.get(cacheKey);
      if (cached && this.usable(cached)) return Promise.resolve(cached);
    }
    return new Promise<string | null>((resolve, reject) => {
      const forJob = this.waiting.get(jobId) ?? new Map<string, Pending[]>();
      forJob.set(path, [...(forJob.get(path) ?? []), { resolve, reject }]);
      this.waiting.set(jobId, forJob);
      if (!this.scheduled) {
        this.scheduled = true;
        this.schedule(() => { void this.flush(); });
      }
    });
  }

  /** Forget a job's links (for example after its dataset changed). */
  forget(jobId: string): void {
    const prefix = `${jobId}\u0000`;
    for (const key of [...this.cache.keys()]) if (key.startsWith(prefix)) this.cache.delete(key);
  }

  private usable(url: string): boolean {
    const expiry = sasExpiresAt(url);
    return expiry === null || expiry - REUSE_MARGIN_MS > this.now();
  }

  private async flush(): Promise<void> {
    this.scheduled = false;
    const batches = this.waiting;
    this.waiting = new Map();
    for (const [jobId, byPath] of batches) {
      const paths = [...byPath.keys()];
      for (let i = 0; i < paths.length; i += MAX_BATCH) {
        const slice = paths.slice(i, i + MAX_BATCH);
        try {
          const links = await this.fetchLinks(jobId, slice);
          for (const path of slice) {
            const url = links[path] ?? null;
            if (url) this.cache.set(`${jobId}\u0000${path}`, url);
            for (const waiter of byPath.get(path) ?? []) waiter.resolve(url);
          }
        } catch (error) {
          for (const path of slice) for (const waiter of byPath.get(path) ?? []) waiter.reject(error);
        }
      }
    }
  }
}
