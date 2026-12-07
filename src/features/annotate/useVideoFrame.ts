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
/** While the timeline is dragged or a key held: at most one seek that has to fetch from the server in this time. */
export const PACE_MS = 400;
/*
 * A seek goes by decode time, so with B-frames the frames just before a keyframe cannot be sought to: the browser shows the
 * keyframe instead. They are reached by seeking earlier and playing slowly up to them.
 */
/** How many frames before that keyframe each try starts. */
const RUN_UP_MARGINS = [4, 8, 16, 32] as const;
/** The slowest rate every browser accepts: each frame stays long enough to stop on. */
const RUN_UP_RATE = 0.0625;
/** How much longer than expected a run-up may take before it is given up. */
const RUN_UP_GRACE_MS = 3000;

/** The frame a seek is meant to show, until the browser is seen to show it. */
interface Goal {
  frame: number;
  /** The frame on screen when it was asked for. */
  from: number;
  /** `seek`: the plain seek. `rewind`: going back to start a run-up. `run`: playing up to it. `check`: paused again. */
  phase: 'seek' | 'rewind' | 'run' | 'check';
  attempt: number;
  /** The user's own playback settings, while a run-up has changed them. */
  restore: { rate: number; muted: boolean } | null;
}

/** True when the browser already holds the video around this time, so a seek there asks the server for nothing. */
function isBuffered(video: HTMLVideoElement, seconds: number): boolean {
  const ranges = video.buffered;
  for (let i = 0; i < (ranges?.length ?? 0); i += 1) if (seconds >= ranges.start(i) && seconds <= ranges.end(i)) return true;
  return false;
}

interface Options {
  fps: number;
  mode: FrameMode;
  /** The frame table as the server sent it (not yet lined up with this browser). */
  table: FrameTable | null;
  /** The link on the `<video>`; the element is looked at again when it changes. */
  src: string | undefined;
  /**
   * Which file the element plays (the original or the smooth copy). Each has its own first-frame time, so the table is lined up
   * again when this changes, and the frame that was on screen is put back.
   */
  source?: string;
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
export function useVideoFrame(ref: RefObject<HTMLVideoElement | null>, { fps, mode, table, src, source = '', onFrame }: Options) {
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [seeking, setSeeking] = useState(false);
  /** True while a run-up is under way: the picture is moving though the user did not press play. */
  const [correcting, setCorrecting] = useState(false);
  /** The media time the browser reports for frame 0. */
  const [origin, setOrigin] = useState<number | null>(null);

  /** True from a change of source until the new one has shown its first picture: nothing may be drawn on a black element. */
  const [recalibrating, setRecalibrating] = useState(false);
  const awaitingPicture = useRef(false);

  const lined = useMemo(() => (table && origin !== null ? table.calibrate(origin) : null), [table, origin]);
  const effective: FrameMode = mode === 'exact' && !lined ? 'indexing' : mode;

  // What the event handlers read, so they are registered once.
  const now = useRef({ mode: effective, lined, fps, onFrame });
  const originRef = useRef(origin);
  const sourceRef = useRef(source);
  /** The first-frame time found for each source, so going back to one needs no new look. */
  const origins = useRef(new Map<string, number>());
  const lastFrame = useRef<number | null>(null);
  /** The frame to put back once a new source is lined up. */
  const restoreFrame = useRef<number | null>(null);
  const lastPresented = useRef<number | null>(null);
  const busy = useRef(false);
  const queued = useRef<number | null>(null);
  const stepping = useRef(false);
  const stepTimer = useRef(0);
  /** Frames asked for while a step was still on its way: nothing the user presses is lost. */
  const waiting = useRef(0);
  const stepTarget = useRef(0);
  const drainTimer = useRef(0);
  const drain = useRef<() => void>(() => undefined);
  const lastPaced = useRef(Number.NEGATIVE_INFINITY);
  const pacedSeek = useRef<(() => void) | null>(null);
  const paceTimer = useRef(0);
  const goal = useRef<Goal | null>(null);
  const goalTimer = useRef(0);
  /** True once the video has been played or sought: from then on only a position of 0 is known to show frame 0. */
  const moved = useRef(false);
  /** Where to go back to after seeking to the start to see frame 0. */
  const returnTo = useRef<number | null>(null);

  useEffect(() => {
    now.current = { mode: effective, lined, fps, onFrame };
  });

  // A different file is playing: its own first frame is looked for again (or remembered), and the frame on screen is kept.
  useEffect(() => {
    if (sourceRef.current === source) return;
    sourceRef.current = source;
    const known = origins.current.get(source) ?? null;
    originRef.current = known;
    setOrigin(known);
    // Only a picture that was already shown has to come back; a source chosen before anything played is just the first one.
    awaitingPicture.current = lastPresented.current !== null;
    setRecalibrating(awaitingPicture.current);
    moved.current = false;
    lastPresented.current = null;
    returnTo.current = null;
    restoreFrame.current = lastFrame.current;
  }, [source]);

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
    if (waiting.current !== 0) {
      window.clearTimeout(drainTimer.current);
      drainTimer.current = window.setTimeout(() => drain.current(), 0);
    }
  }, []);

  /** Forget what was asked for and not yet started: something else has taken over. */
  const forget = useCallback(() => {
    waiting.current = 0;
    window.clearTimeout(drainTimer.current);
    window.clearTimeout(paceTimer.current);
    pacedSeek.current = null;
  }, []);

  /** Stop pursuing a frame: whatever is on screen stays, and the user's playback settings come back. */
  const endGoal = useCallback(() => {
    const aim = goal.current;
    if (!aim) return;
    goal.current = null;
    window.clearTimeout(goalTimer.current);
    const video = ref.current;
    if (video) {
      if (aim.restore) {
        video.pause();
        video.playbackRate = aim.restore.rate;
        video.muted = aim.restore.muted;
      }
      delete video.dataset.settling;
    }
    setCorrecting(false);
    release();
  }, [ref, release]);

  /** The picture came out later than the frame wanted: go back and play up to it, or give up. */
  const rewind = useCallback(
    (shown: number) => {
      const aim = goal.current;
      const t = now.current.lined;
      if (!aim || !t) return;
      window.clearTimeout(goalTimer.current);
      const keyframe = t.keyframeAfter(aim.frame);
      const anchor = keyframe !== undefined && keyframe - aim.frame <= RUN_UP_MARGINS.at(-1)! ? keyframe : aim.frame;
      const margin = RUN_UP_MARGINS[aim.attempt];
      if (margin === undefined || aim.frame === 0) {
        const stuck = aim.frame < aim.from && shown >= aim.from;
        endGoal();
        // A step back must move back, even if not to the very frame: the label says which one is shown.
        if (stuck) seek(t.seekTimeFor(anchor - RUN_UP_MARGINS.at(-1)!));
        return;
      }
      aim.attempt += 1;
      aim.phase = 'rewind';
      setCorrecting(true);
      seek(t.seekTimeFor(Math.min(aim.frame, anchor - margin)));
    },
    [seek, endGoal],
  );

  /** The run-up is over (or the plain seek has had its time): is the frame wanted the one on screen? */
  const check = useCallback(() => {
    const aim = goal.current;
    const t = now.current.lined;
    const shown = lastPresented.current;
    if (!aim || !t || shown === null) return endGoal();
    const n = t.frameAt(shown);
    // A seek or a run-up that missed either way is tried (again) by playing up to the frame: a seek can also fall short, as to
    // the last frame of a video whose start time is not zero.
    if (n === aim.frame) endGoal();
    else rewind(n);
  }, [endGoal, rewind]);

  /** Stop the run-up on the picture now shown, and look at what stayed once the browser has settled. */
  const halt = useCallback(() => {
    const aim = goal.current;
    const video = ref.current;
    if (!aim || !video) return;
    aim.phase = 'check';
    video.pause();
    window.clearTimeout(goalTimer.current);
    goalTimer.current = window.setTimeout(check, STEP_RELEASE_MS);
  }, [ref, check]);

  const runUp = useCallback(() => {
    const aim = goal.current;
    const video = ref.current;
    const t = now.current.lined;
    if (!aim || !video || !t) return;
    aim.phase = 'run';
    aim.restore ??= { rate: video.playbackRate, muted: video.muted };
    video.muted = true;
    video.playbackRate = RUN_UP_RATE;
    const expected = (Math.max(0, t.timeOf(aim.frame) - video.currentTime) / RUN_UP_RATE) * 1000;
    window.clearTimeout(goalTimer.current);
    goalTimer.current = window.setTimeout(halt, expected + RUN_UP_GRACE_MS);
    void Promise.resolve(video.play()).catch(() => {
      if (goal.current === aim && aim.phase === 'run') halt();
    });
  }, [ref, halt]);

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
      if (m === 'exact' && t) {
        lastFrame.current = t.frameAt(mediaTime);
        tell?.(lastFrame.current);
      }
      else if (m === 'approximate') tell?.(frameAtTime(video.currentTime, rate));
    };

    const presented = (_when: number, meta: { mediaTime: number }) => {
      if (stopped) return;
      handle = video.requestVideoFrameCallback(presented);
      lastPresented.current = meta.mediaTime;
      if (awaitingPicture.current) {
        awaitingPicture.current = false;
        setRecalibrating(false);
      }
      setTime(video.currentTime);
      // A video whose first frame is later than 0 opens at that frame's own time.
      const atStart = video.currentTime === 0 || (!moved.current && video.currentTime <= meta.mediaTime + 0.001);
      if (originRef.current === null && video.paused && !video.seeking && atStart) {
        originRef.current = meta.mediaTime;
        origins.current.set(sourceRef.current, meta.mediaTime);
        setOrigin(meta.mediaTime);
        const back = returnTo.current;
        returnTo.current = null;
        if (back !== null && back > 0) seek(back);
      }
      const aim = goal.current;
      if (!aim && !video.seeking) release();
      report(meta.mediaTime);
      const t = now.current.lined;
      if (!aim || !t || video.seeking) return;
      const n = t.frameAt(meta.mediaTime);
      if (aim.phase === 'run') {
        if (n >= aim.frame) halt();
      } else if (aim.phase === 'seek' && !busy.current) {
        if (n === aim.frame) endGoal();
        else if (n > aim.frame) rewind(n);
      }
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
      if (goal.current) return; // a run-up, not the user playing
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
    const onEnded = () => {
      if (goal.current?.phase === 'run') halt();
      onPause();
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
      const aim = goal.current;
      if (aim?.phase === 'rewind') runUp();
      else if (aim?.phase === 'seek') {
        window.clearTimeout(goalTimer.current);
        // The browser often presents the picture before it says `seeked`: then there is nothing left to wait for.
        const shown = lastPresented.current;
        const t = now.current.lined;
        if (shown !== null && t && t.frameAt(shown) === aim.frame) endGoal();
        // A seek to a picture already on screen may present nothing new.
        else goalTimer.current = window.setTimeout(check, STEP_RELEASE_MS);
      } else if (!aim && stepping.current) stepTimer.current = window.setTimeout(release, STEP_RELEASE_MS);
      if (!frameCallbacks || now.current.mode === 'approximate') {
        release();
        report(video.currentTime);
      }
    };
    /** A new link or a failed one: the seek in flight will never finish. */
    const onReset = () => {
      busy.current = false;
      queued.current = null;
      forget();
      endGoal();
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
      ['ended', onEnded],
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
  }, [ref, src, seek, release, forget, endGoal, rewind, check, halt, runUp]);

  useEffect(
    () => () => {
      window.clearTimeout(stepTimer.current);
      window.clearTimeout(goalTimer.current);
      window.clearTimeout(drainTimer.current);
      window.clearTimeout(paceTimer.current);
    },
    [],
  );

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
  const aimAt = useCallback(
    (frame: number) => {
      const video = ref.current;
      const { mode: m, lined: t, fps: rate, onFrame: tell } = now.current;
      if (!video) return;
      if (m === 'exact' && t) {
        // A new target replaces a run-up still under way; the step latch stays as the caller set it.
        const latched = stepping.current;
        endGoal();
        stepping.current = latched;
        video.pause();
        if (typeof video.requestVideoFrameCallback === 'function') {
          const shown = lastPresented.current;
          goal.current = { frame: t.clamp(frame), from: shown === null ? 0 : t.frameAt(shown), phase: 'seek', attempt: 0, restore: null };
          video.dataset.settling = '';
        }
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
    [ref, seek, endGoal],
  );

  // A new source is lined up: show the frame that was on screen.
  useEffect(() => {
    const frame = restoreFrame.current;
    if (frame === null || !lined) return;
    restoreFrame.current = null;
    aimAt(frame);
  }, [lined, aimAt]);

  const seekToFrame = useCallback(
    (frame: number) => {
      forget();
      aimAt(frame);
    },
    [forget, aimAt],
  );

  /** Seek to the frame at a point of the timeline. */
  const goToTime = useCallback(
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

  /**
   * Seek to a point of the timeline. While `dragging`, a point the browser does not hold is asked for at most once every
   * `PACE_MS` (each such seek costs several requests); the latest point wins, and `flushSeek` sends it at once.
   */
  const seekToTime = useCallback(
    (seconds: number, dragging = false) => {
      const video = ref.current;
      if (!video) return;
      window.clearTimeout(paceTimer.current);
      pacedSeek.current = null;
      const go = () => {
        pacedSeek.current = null;
        lastPaced.current = performance.now();
        goToTime(seconds);
      };
      const wait = lastPaced.current + PACE_MS - performance.now();
      if (!dragging || wait <= 0 || isBuffered(video, seconds)) {
        if (dragging) go();
        else {
          forget();
          goToTime(seconds);
        }
        return;
      }
      pacedSeek.current = go;
      paceTimer.current = window.setTimeout(go, wait);
    },
    [ref, goToTime, forget],
  );

  const flushSeek = useCallback(() => {
    window.clearTimeout(paceTimer.current);
    pacedSeek.current?.();
  }, []);

  /**
   * Move `delta` frames from `from`. One step is on its way at a time; presses made meanwhile are added up and taken next.
   * A held key (`repeat`) moves at most once for each picture shown.
   */
  const step = useCallback(
    (from: number, delta: number, repeat = false) => {
      const { mode: m, lined: t } = now.current;
      const video = ref.current;
      if (m !== 'exact' || !t || !video) {
        // A held key moves at most once per `PACE_MS`, the same rule as in exact mode; a single press is never delayed.
        if (repeat && video && now.current.fps > 0) {
          // The time `aimAt` will seek to, so the buffered check and the seek agree.
          const time = frameToTime(Math.max(0, from + delta), now.current.fps) + SEEK_NUDGE / now.current.fps;
          if (performance.now() - lastPaced.current < PACE_MS && !isBuffered(video, time)) return;
          if (!isBuffered(video, time)) lastPaced.current = performance.now();
        }
        seekToFrame(from + delta);
        return;
      }
      if (stepping.current) {
        if (!repeat) waiting.current += delta;
        return;
      }
      const target = t.clamp(from + delta);
      if (target === from) return;
      if (repeat) {
        if (performance.now() - lastPaced.current < PACE_MS && !isBuffered(video, t.seekTimeFor(target))) return;
        if (!isBuffered(video, t.seekTimeFor(target))) lastPaced.current = performance.now();
      }
      stepping.current = true;
      stepTarget.current = target;
      aimAt(target);
    },
    [ref, seekToFrame, aimAt],
  );

  useEffect(() => {
    drain.current = () => {
      const delta = waiting.current;
      if (stepping.current || delta === 0) return;
      waiting.current = 0;
      step(stepTarget.current, delta);
    };
  }, [step]);

  const toggle = useCallback(() => {
    const video = ref.current;
    if (!video) return;
    forget();
    if (goal.current?.restore) endGoal(); // stops a run-up
    else {
      endGoal();
      if (video.paused) void video.play().catch(() => undefined);
      else video.pause();
    }
  }, [ref, forget, endGoal]);

  /** The first-frame time seen on a source, once it has been played here. */
  const originOf = useCallback((name: string) => origins.current.get(name) ?? null, []);

  return { flushSeek, originOf, recalibrating, mode: recalibrating && effective === 'exact' ? 'indexing' : effective, table: lined, playing, duration, time, seeking: seeking || correcting, correcting, seekToFrame, seekToTime, step, toggle };
}
