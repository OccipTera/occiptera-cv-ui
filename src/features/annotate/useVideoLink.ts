import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useServices } from '@/app/services.tsx';
import { MediaLinkKeeper, swapVideoSource } from '@/shared/lib/mediaLink.ts';

/**
 * The link the video plays from, kept working for as long as the page is open (Q26).
 *
 * The video plays from the API with a short-lived ticket in the query string
 * (the `<video>` element cannot send a bearer token). A ticket is minted as
 * soon as the job's video path is known, shortly before it expires, and when
 * the player reports an error; each fresh link is swapped in at the same
 * position and play state.
 *
 * Returns the link to put on the `<video>` element's `src`: `undefined` until
 * the first ticket is minted, so the element never requests the bare path.
 */
/** The wait before loading a failed player again; the last one repeats. Tests may shorten them. */
export const videoRetry = { delays: [500, 1000, 2000, 4000, 8000, 15_000, 30_000], healthyMs: 30_000 };

/** Tickets already minted this session, by job and video path. */
const tickets = new Map<string, { src: string; expiresAt: number }>();
const SPARE_MS = 60_000;

function cachedTicket(jobId: string, url: string): { src: string; expiresAt: number } | undefined {
  const entry = tickets.get(`${jobId}|${url}`);
  return entry && entry.expiresAt - Date.now() > SPARE_MS ? entry : undefined;
}

export function useVideoLink(ref: RefObject<HTMLVideoElement | null>, jobId: string, current: string | undefined) {
  const { api, config } = useServices();
  // The first video path seen for this job; a refetch of the workspace (which
  // may bring a new path) never restarts playback of the same job.
  // (Set during render, as React allows for derived state.)
  const [held, setHeld] = useState<{ jobId: string; url: string | undefined }>({ jobId, url: current });
  if (held.jobId !== jobId || (held.url === undefined && current !== undefined)) setHeld({ jobId, url: current });
  const url = held.jobId === jobId ? held.url : current;

  // The ticketed link the element plays from, held per video path: switching jobs (or the path) drops the old ticket so the element
  // never plays a link minted for another video. A ticket is kept for the rest of its life, so coming back to this page (after another
  // step) plays the same link again: no new ticket, and the browser can reuse what it already fetched.
  const [minted, setMinted] = useState<{ url: string; src: string } | undefined>(undefined);
  const cached = url ? cachedTicket(jobId, url)?.src : undefined;
  const src = minted && minted.url === url ? minted.src : cached;
  // The path whose player has failed and not yet come back.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const retryNow = useRef<() => void>(() => undefined);

  useEffect(() => {
    const video = ref.current;
    if (!video || !url) return;
    const mint = async () => {
      const { data } = await api.POST('/api/v1/jobs/{job_id}/video-ticket', { params: { path: { job_id: jobId } } });
      if (!data?.ticket) return { url: '', expiresAt: null };
      // The player asks the API directly, so the link is absolute (the web app may be served from another address).
      const absolute = /^https?:\/\//.test(url) ? url : `${config.apiBaseUrl.replace(/\/$/, '')}${url}`;
      const link = `${absolute}?ticket=${encodeURIComponent(data.ticket)}`;
      const expiresAt = Date.now() + (data.expiresIn ?? 30) * 1000;
      tickets.set(`${jobId}|${url}`, { src: link, expiresAt });
      return { url: link, expiresAt };
    };
    // Only a renewal re-points the player (after an error); the first link is simply what the element renders.
    const keeper = new MediaLinkKeeper({
      mint,
      onFresh: (fresh) => {
        setMinted({ url, src: fresh });
        // A failed player is put back by the retry below, at the position it had before it failed.
        if (!broken) swapVideoSource(video, fresh);
      },
    });
    let alive = true;
    // A player that failed (a refused or cut request ends in a MediaError and a black picture) is loaded again, waiting
    // longer each time, and put back where it was.
    let broken = false;
    let position = 0;
    let attempts = 0;
    let recoveredAt = 0;
    let timer = 0;
    // The first link is renewed before it runs out too, whether it was just minted or kept from an earlier visit.
    const kept = cachedTicket(jobId, url);
    if (kept) keeper.start({ url: kept.src, expiresAt: kept.expiresAt });
    else {
      void mint()
        .then((link) => {
          if (!alive || !link.url) return;
          setMinted({ url, src: link.url });
          keeper.start(link);
        })
        .catch((): void => undefined);
    }
    const reload = async () => {
      window.clearTimeout(timer);
      // A fresh ticket when one can be had; the link in hand otherwise.
      const link = await mint().catch(() => null);
      if (!alive || !broken) return;
      if (link?.url && link.url !== video.getAttribute('src')) {
        keeper.start(link);
        setMinted({ url, src: link.url });
      } else {
        const same = video.getAttribute('src');
        if (same) video.src = same;
      }
    };
    const wait = () => {
      window.clearTimeout(timer);
      const delay = videoRetry.delays[Math.min(attempts, videoRetry.delays.length - 1)]!;
      attempts += 1;
      timer = window.setTimeout(() => void reload(), delay);
    };
    const onError = () => {
      tickets.delete(`${jobId}|${url}`);
      if (!broken) {
        broken = true;
        position = video.currentTime || position;
        if (performance.now() - recoveredAt > videoRetry.healthyMs) attempts = 0;
        setBrokenUrl(url);
      }
      wait();
    };
    const onPosition = () => {
      if (!broken && video.readyState > 0) position = video.currentTime;
    };
    const recovered = () => {
      broken = false;
      recoveredAt = performance.now();
      window.clearTimeout(timer);
      setBrokenUrl(null);
    };
    const onMetadata = () => {
      if (broken && position > 0) video.currentTime = position;
    };
    const onData = () => {
      if (broken && position <= 0) recovered();
    };
    const onSeeked = () => {
      if (broken) recovered();
    };
    retryNow.current = () => {
      if (broken) void reload();
    };
    const listeners: Array<[string, () => void]> = [
      ['error', onError],
      ['seeking', onPosition],
      ['timeupdate', onPosition],
      ['loadedmetadata', onMetadata],
      ['loadeddata', onData],
      ['seeked', onSeeked],
    ];
    for (const [name, listener] of listeners) video.addEventListener(name, listener);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      for (const [name, listener] of listeners) video.removeEventListener(name, listener);
      keeper.stop();
      setBrokenUrl(null);
    };
  }, [api, config.apiBaseUrl, jobId, ref, url]);

  const retry = useCallback(() => retryNow.current(), []);
  return { src, broken: Boolean(url) && brokenUrl === url, retry };
}
