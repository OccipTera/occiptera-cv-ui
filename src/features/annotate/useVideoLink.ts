import { useEffect, useState, type RefObject } from 'react';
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
export function useVideoLink(ref: RefObject<HTMLVideoElement | null>, jobId: string, current: string | undefined): string | undefined {
  const { api, config } = useServices();
  // The first video path seen for this job; a refetch of the workspace (which
  // may bring a new path) never restarts playback of the same job.
  // (Set during render, as React allows for derived state.)
  const [held, setHeld] = useState<{ jobId: string; url: string | undefined }>({ jobId, url: current });
  if (held.jobId !== jobId || (held.url === undefined && current !== undefined)) setHeld({ jobId, url: current });
  const url = held.jobId === jobId ? held.url : current;

  // The ticketed link the element plays from, held per video path: switching
  // jobs (or the path) drops the old ticket so the element never plays a link
  // minted for another video.
  const [minted, setMinted] = useState<{ url: string; src: string } | undefined>(undefined);
  const src = minted && minted.url === url ? minted.src : undefined;

  useEffect(() => {
    const video = ref.current;
    if (!video || !url) return;
    const mint = async () => {
      const { data } = await api.POST('/api/v1/jobs/{job_id}/video-ticket', { params: { path: { job_id: jobId } } });
      if (!data?.ticket) return { url: '', expiresAt: null };
      // The player asks the API directly, so the link is absolute (the web app may be served from another address).
      const absolute = /^https?:\/\//.test(url) ? url : `${config.apiBaseUrl.replace(/\/$/, '')}${url}`;
      return { url: `${absolute}?ticket=${encodeURIComponent(data.ticket)}`, expiresAt: Date.now() + (data.expiresIn ?? 30) * 1000 };
    };
    const keeper = new MediaLinkKeeper({
      mint,
      onFresh: (fresh) => {
        setMinted({ url, src: fresh });
        swapVideoSource(video, fresh);
      },
    });
    let alive = true;
    void mint()
      .then((link) => {
        if (!alive || !link.url) return;
        setMinted({ url, src: link.url });
        swapVideoSource(video, link.url);
        // No timer: the ticket outlasts a normal session, and when it does run out the player reports an error and is renewed then
        // (a proactive swap would reload the video, and flash, for nothing).
      })
      .catch((): void => undefined);
    const onError = () => keeper.playerFailed();
    video.addEventListener('error', onError);
    return () => {
      alive = false;
      video.removeEventListener('error', onError);
      keeper.stop();
    };
  }, [api, config.apiBaseUrl, jobId, ref, url]);

  return src;
}
