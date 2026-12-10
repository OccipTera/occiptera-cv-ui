import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useServices } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';
import { isApiError } from '@/shared/api/problem.ts';
import { isAway, whenBack } from '@/shared/lib/idleAway.ts';
import { MediaLinkKeeper, swapVideoSource } from '@/shared/lib/mediaLink.ts';

/** Which file a link plays: the smooth copy made for playback, or the uploaded original. */
export type Rendition = 'playback' | 'source';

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
export const videoRetry = { delays: [500, 1000, 2000, 4000, 8000, 15_000, 30_000], healthyMs: 30_000, prefetchMs: 15_000 };

/** Tickets already minted this session, by job, video path and rendition. */
const tickets = new Map<string, { src: string; expiresAt: number }>();
const SPARE_MS = 60_000;
const ticketKey = (jobId: string, url: string, rendition: Rendition) => `${jobId}|${url}|${rendition}`;

function cachedTicket(jobId: string, url: string, rendition: Rendition): { src: string; expiresAt: number } | undefined {
  const entry = tickets.get(ticketKey(jobId, url, rendition));
  return entry && entry.expiresAt - Date.now() > SPARE_MS ? entry : undefined;
}

/** Forget every ticket in hand (tests start from none; the app never needs this). */
export function forgetTickets(): void {
  tickets.clear();
}

/** The server says the copy is not there (yet): the original has to do. */
export const isCopyNotReady = (error: unknown): boolean => isApiError(error) && error.code === 'video.playback_not_ready';

/** A fresh ticket, as a link the player can load. The player asks the API directly, so the link is absolute. */
async function mintTicket(api: Api, apiBaseUrl: string, jobId: string, url: string, rendition: Rendition) {
  // A hidden, idle tab asks for nothing: a renewal or retry that falls due then waits until the tab is shown.
  if (isAway()) await whenBack();
  const { data } = await api.POST('/api/v1/jobs/{job_id}/video-ticket', { params: { path: { job_id: jobId } }, body: { rendition } });
  if (!data?.ticket) return { url: '', expiresAt: null };
  const absolute = /^https?:\/\//.test(url) ? url : `${apiBaseUrl.replace(/\/$/, '')}${url}`;
  const link = `${absolute}?ticket=${encodeURIComponent(data.ticket)}`;
  const expiresAt = Date.now() + (data.expiresIn ?? 30) * 1000;
  tickets.set(ticketKey(jobId, url, rendition), { src: link, expiresAt });
  return { url: link, expiresAt };
}

/** A working link to the original, for the full-resolution picture of a paused frame: the one in hand, or a new ticket. */
export async function sourceLink(api: Api, apiBaseUrl: string, jobId: string, url: string): Promise<string> {
  const kept = cachedTicket(jobId, url, 'source');
  if (kept) return kept.src;
  const link = await mintTicket(api, apiBaseUrl, jobId, url, 'source');
  if (!link.url) throw new Error('No ticket for the original.');
  return link.url;
}

/** Forget the original's ticket (the picture it fed failed to load). */
export function dropSourceLink(jobId: string, url: string): void {
  tickets.delete(ticketKey(jobId, url, 'source'));
}

export function useVideoLink(ref: RefObject<HTMLVideoElement | null>, jobId: string, current: string | undefined, wanted: Rendition = 'source') {
  const { api, config } = useServices();
  // The first video path seen for this job, and the rendition played from it; a refetch of the workspace (which may bring a new
  // path) never restarts playback of the same job. The rendition changes only through `applySwitch`.
  // (Set during render, as React allows for derived state.)
  const [held, setHeld] = useState<{ jobId: string; url: string | undefined; rendition: Rendition }>({ jobId, url: current, rendition: wanted });
  if (held.jobId !== jobId || (held.url === undefined && current !== undefined)) setHeld({ jobId, url: current, rendition: wanted });
  const same = held.jobId === jobId;
  const url = same ? held.url : current;
  const rendition = same ? held.rendition : wanted;

  // The ticketed link the element plays from, held per video path: switching jobs (or the path) drops the old ticket so the element
  // never plays a link minted for another video. A ticket is kept for the rest of its life, so coming back to this page (after another
  // step) plays the same link again: no new ticket, and the browser can reuse what it already fetched.
  const [minted, setMinted] = useState<{ url: string; rendition: Rendition; src: string } | undefined>(undefined);
  const cached = url ? cachedTicket(jobId, url, rendition)?.src : undefined;
  const src = minted && minted.url === url && minted.rendition === rendition ? minted.src : cached;
  // The path whose player has failed and not yet come back.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const retryNow = useRef<() => void>(() => undefined);
  // A rendition the server would not give a ticket for, or whose file the player could not load.
  const [refusedFor, setRefusedFor] = useState<{ jobId: string; rendition: Rendition } | null>(null);
  const refused = refusedFor?.jobId === jobId ? refusedFor.rendition : null;
  // The ticket for the rendition `wanted` is minted ahead, so the switch itself waits for nothing.
  const [ready, setReady] = useState<{ url: string; rendition: Rendition } | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!url || wanted === rendition || refused === wanted || cachedTicket(jobId, url, wanted)) return;
    let alive = true;
    let retry = 0;
    mintTicket(api, config.apiBaseUrl, jobId, url, wanted)
      .then((link) => {
        if (alive && link.url) setReady({ url, rendition: wanted });
      })
      .catch((error: unknown) => {
        if (!alive) return;
        if (isCopyNotReady(error)) setRefusedFor({ jobId, rendition: wanted });
        // A network error or a 5xx is not an answer: ask again after a while.
        else retry = window.setTimeout(() => setNonce((n) => n + 1), videoRetry.prefetchMs);
      });
    return () => {
      alive = false;
      window.clearTimeout(retry);
    };
  }, [api, config.apiBaseUrl, jobId, url, wanted, rendition, refused, nonce]);

  const switchReady =
    Boolean(url) && wanted !== rendition && refused !== wanted && Boolean((ready !== null && ready.url === url && ready.rendition === wanted) || (url && cachedTicket(jobId, url, wanted)));
  const applySwitch = useCallback(() => {
    if (!url || wanted === rendition) return;
    const ticket = cachedTicket(jobId, url, wanted);
    if (!ticket) {
      // The ticket ran out while waiting for a pause: ask for another.
      setReady(null);
      setNonce((n) => n + 1);
      return;
    }
    setMinted({ url, rendition: wanted, src: ticket.src });
    setHeld({ jobId, url, rendition: wanted });
    setReady(null);
  }, [url, jobId, wanted, rendition]);

  useEffect(() => {
    const video = ref.current;
    if (!video || !url) return;
    const mint = async () => mintTicket(api, config.apiBaseUrl, jobId, url, rendition);
    // Only a renewal re-points the player (after an error); the first link is simply what the element renders.
    const keeper = new MediaLinkKeeper({
      mint,
      onFresh: (fresh) => {
        setMinted({ url, rendition, src: fresh });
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
    const kept = cachedTicket(jobId, url, rendition);
    if (kept) keeper.start({ url: kept.src, expiresAt: kept.expiresAt });
    else {
      void mint()
        .then((link) => {
          if (!alive || !link.url) return;
          setMinted({ url, rendition, src: link.url });
          keeper.start(link);
        })
        .catch((error: unknown) => {
          // No copy to play: the page is told and plays the original.
          if (alive && isCopyNotReady(error)) setRefusedFor({ jobId, rendition });
        });
    }
    const reload = async () => {
      window.clearTimeout(timer);
      // A fresh ticket when one can be had; the link in hand otherwise.
      const link = await mint().catch(() => null);
      if (!alive || !broken) return;
      if (link?.url && link.url !== video.getAttribute('src')) {
        keeper.start(link);
        setMinted({ url, rendition, src: link.url });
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
      tickets.delete(ticketKey(jobId, url, rendition));
      // A copy that keeps failing is given up: the original plays instead.
      if (rendition === 'playback' && attempts >= 2) setRefusedFor({ jobId, rendition });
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
  }, [api, config.apiBaseUrl, jobId, ref, url, rendition]);

  const retry = useCallback(() => retryNow.current(), []);
  return { src, rendition, broken: Boolean(url) && brokenUrl === url, retry, refused, switchReady, applySwitch };
}
