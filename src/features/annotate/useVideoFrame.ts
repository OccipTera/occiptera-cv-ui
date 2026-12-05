import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { FrameTable } from './frameTable.ts';
import { frameAtTime, frameToTime } from './geometry.ts';
import type { FrameMode } from './useFrameTable.ts';

/** Approximate mode only. Half a frame: seeking to the exact frame time can land on the previous frame. */
const SEEK_NUDGE = 0.5;
/** A seek that shows the frame already on screen may present nothing new; a step waits this long after `seeked` at most. */
const STEP_RELEASE_MS = 200;
/** How long to wait for the first picture before asking for it with a seek to the start. */
const CALIBRATE_MS = 500;

interface Options {
  fps: number;
  mode: FrameMode;
  /** The frame table as the server sent it (not yet lined up with this browser). */
  table: FrameTable | null;
  /** The link on the `<video>`; the element is looked at again when it changes. */
  src: string | undefined;
  onFrame?: (frame: number) => void;
}

/**
 * The frame the video is showing, and how to move it.
 *
 * With a frame table the frame comes only from the picture the browser presented (`requestVideoFrameCallback`'s `mediaTime`),
 * never from what was asked for. Without one (`approximate`) it is the average frame rate's arithmetic. While `indexing`
 * no frame is reported at all.
 *
 * At most one seek is in flight; the latest target wins when `seeked` fires. Nothing runs while the video is idle: the frame
 * callback only fires when a new picture is presented.
 */
export function useVideoFrame(ref: RefObject<HTMLVideoElement | null>, { fps, mode, table, src, onFrame }: Options) {
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [seeking, setSeeking] = useState(false);
  /** The media time the browser reports for frame 0. */
  const [origin, setOrigin] = useState<number | null>(null);

  const lined = useMemo(() => (table && origin !== null ? table.calibrate(origin) : null), [table, origin]);
  const effective: FrameMode = mode === 'exact' && !lined ? 'indexing' : mode;

  // What the event handlers read, so they are registered once.
  const now = useRef({ mode: effective, lined, fps, onFrame });
  const originRef = useRef(origin);
  const lastPresented = useRef<number | null>(null);
  const busy = useRef(false);
  const queued = useRef<number | null>(null);
  const stepping = useRef(false);
  const stepTimer = useRef(0);
  /** True once the video has been played or sought: from then on only a position of 0 is known to show frame 0. */
  const moved = useRef(false);
  /** Where to go back to after seeking to the start to see frame 0. */
  const returnTo = useRef<number | null>(null);

  useEffect(() => {
    now.current = { mode: effective, lined, fps, onFrame };
  });

  const seek = useCallback(
    (to: number) => {
      const video = ref.current;
      if (!video) return;
      moved.current = true;
      if (busy.current) {
        queued.current = to;
        return;
      }
      // Before the metadata there is no seek to wait for: the browser just keeps the starting position.
      if (video.readyState > 0) {
        busy.current = true;
        setSeeking(true);
      }
      video.currentTime = to;
    },
    [ref],
  );

  const release = useCallback(() => {
    window.clearTimeout(stepTimer.current);
    stepping.current = false;
  }, []);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const frameCallbacks = typeof video.requestVideoFrameCallback === 'function';
    let handle = 0;
    let animation = 0;
    let stopped = false;

    /** The frame shown, judged from a media time (the presented one when the browser tells it). */
    const report = (mediaTime: number) => {
      const { mode: m, lined: t, fps: rate, onFrame: tell } = now.current;
      if (m === 'exact' && t) tell?.(t.frameAt(mediaTime));
      else if (m === 'approximate') tell?.(frameAtTime(video.currentTime, rate));
    };

    const presented = (_when: number, meta: { mediaTime: number }) => {
      if (stopped) return;
      handle = video.requestVideoFrameCallback(presented);
      lastPresented.current = meta.mediaTime;
      setTime(video.currentTime);
      // A video whose first frame is later than 0 opens at that frame's own time.
      const atStart = video.currentTime === 0 || (!moved.current && video.currentTime <= meta.mediaTime + 0.001);
      if (originRef.current === null && video.paused && !video.seeking && atStart) {
        originRef.current = meta.mediaTime;
        setOrigin(meta.mediaTime);
        const back = returnTo.current;
        returnTo.current = null;
        if (back !== null && back > 0) seek(back);
      }
      if (!video.seeking) release();
      report(meta.mediaTime);
    };
    if (frameCallbacks) handle = video.requestVideoFrameCallback(presented);

    // Without frame callbacks, an animation loop reads the time, and only while playing.
    const loop = () => {
      if (stopped || video.paused || video.ended) return;
      setTime(video.currentTime);
      report(video.currentTime);
      animation = requestAnimationFrame(loop);
    };
    const onPlay = () => {
      moved.current = true;
      setPlaying(true);
      if (!frameCallbacks) loop();
    };
    const onPause = () => {
      setPlaying(false);
      cancelAnimationFrame(animation);
      setTime(video.currentTime);
      // With frame callbacks the last presented picture has already been reported.
      if (!frameCallbacks || now.current.mode === 'approximate') report(video.currentTime);
    };
    const onSeeked = () => {
      busy.current = false;
      setTime(video.currentTime);
      const next = queued.current;
      queued.current = null;
      if (next !== null) {
        seek(next);
        return;
      }
      setSeeking(false);
      if (stepping.current) stepTimer.current = window.setTimeout(release, STEP_RELEASE_MS);
      if (!frameCallbacks || now.current.mode === 'approximate') {
        release();
        report(video.currentTime);
      }
    };
    /** A new link or a failed one: the seek in flight will never finish. */
    const onReset = () => {
      busy.current = false;
      queued.current = null;
      release();
      setSeeking(false);
    };
    const onTime = () => setTime(video.currentTime);
    const onMeta = () => {
      setDuration(video.duration || 0);
      // Without frame callbacks the browser's timeline is taken to be the table's.
      if (!frameCallbacks) setOrigin(0);
    };

    const listeners: Array<[string, () => void]> = [
      ['play', onPlay],
      ['pause', onPause],
      ['ended', onPause],
      ['seeked', onSeeked],
      ['emptied', onReset],
      ['error', onReset],
      ['timeupdate', onTime],
      ['loadedmetadata', onMeta],
      ['durationchange', onMeta],
    ];
    for (const [name, listener] of listeners) video.addEventListener(name, listener);
    setDuration(video.duration || 0);
    return () => {
      stopped = true;
      for (const [name, listener] of listeners) video.removeEventListener(name, listener);
      if (frameCallbacks) video.cancelVideoFrameCallback?.(handle);
      cancelAnimationFrame(animation);
    };
  }, [ref, src, seek, release]);

  useEffect(() => () => window.clearTimeout(stepTimer.current), []);

  // The table arrived but no first picture was seen at the start (the user had already moved): go there, look, come back.
  useEffect(() => {
    if (!table || origin !== null) return;
    const id = window.setInterval(() => {
      const video = ref.current;
      if (!video || video.readyState < 1 || !video.paused || busy.current) return;
      if (typeof video.requestVideoFrameCallback !== 'function') {
        setOrigin(0);
        return;
      }
      returnTo.current ??= video.currentTime;
      // Seeking to where the video already is presents nothing: from the start, go away first and come back next time round.
      seek(video.currentTime > 0 ? 0 : (video.duration || 2) / 2);
    }, CALIBRATE_MS);
    return () => window.clearInterval(id);
  }, [ref, table, origin, seek]);

  // The table was lined up after the picture was already there: say which frame that is.
  useEffect(() => {
    const video = ref.current;
    if (!lined || !video) return;
    const shown = lastPresented.current ?? video.currentTime;
    now.current.onFrame?.(lined.frameAt(shown));
  }, [ref, lined]);

  /** Seek to a frame. The label follows the picture; in approximate mode it is the target itself. */
  const seekToFrame = useCallback(
    (frame: number) => {
      const video = ref.current;
      const { mode: m, lined: t, fps: rate, onFrame: tell } = now.current;
      if (!video) return;
      if (m === 'exact' && t) {
        video.pause();
        seek(t.seekTimeFor(frame));
        return;
      }
      if (m !== 'approximate' || rate <= 0) return;
      const length = video.duration || 0;
      const last = length > 0 ? Math.max(0, Math.floor(length * rate) - 1) : Number.POSITIVE_INFINITY;
      const target = Math.min(Math.max(0, frame), last);
      video.pause();
      seek(frameToTime(target, rate) + SEEK_NUDGE / rate);
      tell?.(target);
    },
    [ref, seek],
  );

  /** Seek to the frame at a point of the timeline. */
  const seekToTime = useCallback(
    (seconds: number) => {
      const video = ref.current;
      const { mode: m, lined: t, fps: rate } = now.current;
      if (!video) return;
      if (m === 'exact' && t) seekToFrame(t.frameAt(seconds));
      else if (m === 'approximate') seekToFrame(Math.round(seconds * rate));
      else {
        video.pause();
        seek(seconds);
      }
    },
    [ref, seek, seekToFrame],
  );

  /** Move `delta` frames from `from`. A held key moves at most once for each picture shown. */
  const step = useCallback(
    (from: number, delta: number) => {
      const { mode: m, lined: t } = now.current;
      if (m !== 'exact' || !t) {
        seekToFrame(from + delta);
        return;
      }
      const target = t.clamp(from + delta);
      if (stepping.current || target === from) return;
      stepping.current = true;
      seekToFrame(target);
    },
    [seekToFrame],
  );

  const toggle = useCallback(() => {
    const video = ref.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }, [ref]);

  return { mode: effective, table: lined, playing, duration, time, seeking, seekToFrame, seekToTime, step, toggle };
}
