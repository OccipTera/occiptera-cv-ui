import { describe, it, expect, vi } from 'vitest';
import { DatasetLinks } from './datasetLinks.ts';

const T0 = Date.parse('2026-11-14T10:00:00Z');
const signed = (path: string, expires = '2026-11-14T10:15:00Z') =>
  `https://blob/${path}?se=${encodeURIComponent(expires)}&sig=x`;

function make(fetcher?: (jobId: string, paths: string[]) => Promise<Record<string, string | null>>) {
  let now = T0;
  const fetchLinks = vi.fn(fetcher ?? (async (_job: string, paths: string[]) =>
    Object.fromEntries(paths.map((p) => [p, signed(p)]))));
  const links = new DatasetLinks(fetchLinks, () => now);
  return { links, fetchLinks, advance: (ms: number) => { now += ms; } };
}

describe('DatasetLinks', () => {
  it('sends the requests made in the same tick as one call', async () => {
    const { links, fetchLinks } = make();
    const [a, b, c] = await Promise.all([
      links.get('1001', 'previews/000001.jpg'),
      links.get('1001', 'previews/000002.jpg'),
      links.get('1001', 'previews/000001.jpg'),
    ]);
    expect(fetchLinks).toHaveBeenCalledTimes(1);
    expect(fetchLinks).toHaveBeenCalledWith('1001', ['previews/000001.jpg', 'previews/000002.jpg']);
    expect(a).toBe(c);
    expect(b).toContain('000002');
  });

  it('keeps jobs apart', async () => {
    const { links, fetchLinks } = make();
    await Promise.all([links.get('1', 'previews/1.jpg'), links.get('2', 'previews/1.jpg')]);
    expect(fetchLinks).toHaveBeenCalledTimes(2);
  });

  it('reuses a link until two minutes before it expires, then asks again', async () => {
    const { links, fetchLinks, advance } = make();
    await links.get('1001', 'previews/1.jpg');
    advance(5 * 60_000);
    await links.get('1001', 'previews/1.jpg');
    expect(fetchLinks).toHaveBeenCalledTimes(1);
    advance(9 * 60_000); // 14 minutes in: inside the two-minute margin
    await links.get('1001', 'previews/1.jpg');
    expect(fetchLinks).toHaveBeenCalledTimes(2);
  });

  it('can be told to skip the cache', async () => {
    const { links, fetchLinks } = make();
    await links.get('1001', 'previews/1.jpg');
    await links.get('1001', 'previews/1.jpg', { fresh: true });
    expect(fetchLinks).toHaveBeenCalledTimes(2);
  });

  it('gives null for a path the server will not sign, and does not cache it', async () => {
    const { links, fetchLinks } = make(async (_j, paths) => Object.fromEntries(paths.map((p): [string, null] => [p, null])));
    expect(await links.get('1001', 'labels/secret.bin')).toBeNull();
    await links.get('1001', 'labels/secret.bin');
    expect(fetchLinks).toHaveBeenCalledTimes(2);
  });

  it('rejects every waiter when the request fails, and works again afterwards', async () => {
    let fail = true;
    const { links } = make(async (_j, paths) => {
      if (fail) throw new Error('offline');
      return Object.fromEntries(paths.map((p): [string, string] => [p, signed(p)]));
    });
    await expect(Promise.all([links.get('1', 'previews/1.jpg'), links.get('1', 'previews/2.jpg')])).rejects.toThrow('offline');
    fail = false;
    expect(await links.get('1', 'previews/1.jpg')).toContain('previews/1.jpg');
  });

  it('splits very large batches', async () => {
    const { links, fetchLinks } = make();
    await Promise.all(Array.from({ length: 450 }, (_, i) => links.get('1', `previews/${i}.jpg`)));
    expect(fetchLinks.mock.calls.map((c) => c[1].length)).toEqual([200, 200, 50]);
  });

  it('forget drops a job\'s cached links', async () => {
    const { links, fetchLinks } = make();
    await links.get('1', 'previews/1.jpg');
    links.forget('1');
    await links.get('1', 'previews/1.jpg');
    expect(fetchLinks).toHaveBeenCalledTimes(2);
  });
});
