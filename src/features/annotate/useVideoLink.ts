import { useEffect, useState, type RefObject } from 'react';
import { useApi } from '@/app/services.tsx';
import { MediaLinkKeeper, swapVideoSource } from '@/shared/lib/mediaLink.ts';

/**
 * The link the video plays from, kept working for as long as the page is open (plan 07 section 4.4).
 *
 * - The link a job's video starts with is held for that job, so a refetch of the workspace (which
 *   may bring a new signed link) never restarts playback.
 * - Shortly before the link expires, and when the player reports an error, a fresh link is
 *   fetched and swapped in at the same position and play state.
 *
 * Returns the link to put on the `<video>` element's `src`; it only changes when the job does.
 */
export function useVideoLink(ref: RefObject<HTMLVideoElement | null>, jobId: string, current: string | undefined): string | undefined {
  const api = useApi();
  // Held per job: the first link seen for it. (Set during render, as React allows for derived state.)
  const [held, setHeld] = useState<{ jobId: string; url: string | undefined }>({ jobId, url: current });
  if (held.jobId !== jobId || (held.url === undefined && current !== undefined)) setHeld({ jobId, url: current });
  const url = held.jobId === jobId ? held.url : current;

  useEffect(() => {
    const video = ref.current;
    if (!video || !url) return;
    const keeper = new MediaLinkKeeper({
      mint: async () => {
        const { data } = await api.GET('/api/v1/jobs/{job_id}', { params: { path: { job_id: jobId }, query: { include: 'media' } } });
        return (data?.media as { videoUrl?: string } | null | undefined)?.videoUrl ?? '';
      },
      onFresh: (fresh) => swapVideoSource(video, fresh),
    });
    keeper.start(url);
    const onError = () => keeper.playerFailed();
    video.addEventListener('error', onError);
    return () => {
      video.removeEventListener('error', onError);
      keeper.stop();
    };
  }, [api, jobId, ref, url]);

  return url;
}
