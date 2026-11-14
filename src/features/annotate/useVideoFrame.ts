import { useCallback, useEffect, useState, type RefObject } from 'react';
import { frameAtTime, frameToTime } from './geometry.ts';

/** Half a frame: seeking to the exact frame time can land on the previous frame. */
const SEEK_NUDGE = 0.5;

/**
 * The frame the video is showing, and how to move it (plan 11 section 3.7).
 *
 * While the video plays, `requestVideoFrameCallback` reports each presented frame, so there is
 * no polling timer; where that API is missing a `requestAnimationFrame` loop runs only during
 * playback. When paused nothing runs at all. Seeking is by frame number.
 */
export function useVideoFrame(ref: RefObject<HTMLVideoElement | null>, fps: number, onFrame?: (frame: number) => void) {
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);

  const frameNow = useCallback((video: HTMLVideoElement) => frameAtTime(video.currentTime, fps), [fps]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let handle = 0;
    let stopped = false;

    const report = () => onFrame?.(frameNow(video));
    const loop = () => {
      if (stopped || video.paused || video.ended) return;
      report();
      if (typeof video.requestVideoFrameCallback === 'function') handle = video.requestVideoFrameCallback(loop);
      else handle = requestAnimationFrame(loop);
    };
    const onPlay = () => {
      setPlaying(true);
      loop();
    };
    const onPause = () => {
      setPlaying(false);
      if (typeof video.cancelVideoFrameCallback === 'function') video.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
      report();
    };
    const onSeeked = () => report();
    const onMeta = () => setDuration(video.duration || 0);

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('ended', onPause);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('loadedmetadata', onMeta);
    onMeta();
    return () => {
      stopped = true;
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onPause);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('loadedmetadata', onMeta);
      if (typeof video.cancelVideoFrameCallback === 'function') video.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
    };
  }, [ref, frameNow, onFrame]);

  const seekToFrame = useCallback(
    (frame: number) => {
      const video = ref.current;
      if (!video || fps <= 0) return;
      const last = duration > 0 ? Math.max(0, Math.floor(duration * fps) - 1) : Number.POSITIVE_INFINITY;
      const target = Math.min(Math.max(0, frame), last);
      video.pause();
      video.currentTime = frameToTime(target, fps) + SEEK_NUDGE / fps;
      onFrame?.(target);
    },
    [ref, fps, duration, onFrame],
  );

  const toggle = useCallback(() => {
    const video = ref.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }, [ref]);

  return { playing, duration, seekToFrame, toggle };
}
