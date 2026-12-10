import { useEffect, useRef, useState, type RefObject } from 'react';
import type { FrameTable } from './frameTable.ts';

/** How long a frame stays on screen before its full-resolution picture is asked for, and how long that may take. Tests shorten them. */
export const detailTiming = { delayMs: 400, timeoutMs: 5000, settleMs: 150 };

/*
 * A seek goes by decode time, so with B-frames the frames just before a keyframe cannot be sought to: the browser shows a later
 * frame. As in the player (`useVideoFrame`), such a frame is reached by seeking a few frames earlier and playing slowly up to it.
 */
const RUN_UP_MARGINS = [4, 8] as const;
/** A further attempt would not finish in the time allowed (8 frames at this rate is already about 4 s). */
const KEYFRAME_WINDOW = 16;
const RUN_UP_RATE = 0.0625;

/** `loading`: asked for, not here yet. `shown`: on screen. `failed`: it did not come, so the copy's picture stays. */
export type DetailStatus = 'off' | 'loading' | 'shown' | 'failed';

interface Options {
  /** The element the smooth copy plays in. */
  video: RefObject<HTMLVideoElement | null>;
  /** A hidden second element, loaded from the original, that takes the copy's place under the overlay. */
  detail: RefObject<HTMLVideoElement | null>;
  /** The copy is what plays, the setting is on and the frame table is lined up. */
  enabled: boolean;
  /** The picture is still: paused, no seek under way, and the frame on it is known. */
  idle: boolean;
  /** The frame on screen. */
  frame: number;
  /** The frame table as the server sent it. The original's own first-frame time lines it up here. */
  table: FrameTable | null;
  /** The original's first-frame time, when the player has already seen it. */
  knownOrigin: () => number | null;
  /** A working link to the original. */
  link: () => Promise<string>;
  /** The link failed to load: do not use it again. */
  dropLink: () => void;
}

/**
 * The paused frame in the original's full resolution.
 *
 * A moment after the picture stops, a second element (never played, `preload="none"`) is pointed at the original and seeks to the
 * frame on screen. Only when it reports having presented that very frame (`requestVideoFrameCallback`'s `mediaTime`, through the
 * frame table lined up to the original) does it take the copy's place; playing, seeking or any other frame hides it at once. If it
 * has not come in time, the copy stays and nothing new is shown.
 */
export function useSourceDetail({ video, detail, enabled, idle, frame, table, knownOrigin, link, dropLink }: Options): DetailStatus {
  // What happened to the frame asked for. It belongs to that frame alone: any change of frame, or of what may be shown, starts over.
  const asked = enabled && idle && table ? frame : null;
  const [outcome, setOutcome] = useState<{ asked: number | null; status: DetailStatus }>({ asked, status: 'off' });
  if (outcome.asked !== asked) setOutcome({ asked, status: 'off' });
  const latest = useRef({ knownOrigin, link, dropLink });
  useEffect(() => {
    latest.current = { knownOrigin, link, dropLink };
  });
  /** The original's first-frame time, from the picture this element itself first showed. */
  const ownOrigin = useRef<number | null>(null);
  /** The media time of the last picture the element presented: what is on it, even if a seek brought nothing new. */
  const lastMedia = useRef<number | null>(null);
  const loadedLink = useRef<string | null>(null);

  // The copy plays, or a seek or a jump begins: the detail goes at once, before any new picture can be presented.
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const hide = () => detail.current?.setAttribute('data-shown', 'false');
    element.addEventListener('seeking', hide);
    element.addEventListener('play', hide);
    return () => {
      element.removeEventListener('seeking', hide);
      element.removeEventListener('play', hide);
    };
  }, [video, detail]);

  useEffect(() => {
    const element = detail.current;
    if (!element) return;
    element.setAttribute('data-shown', 'false');
    if (!enabled || !idle || !table) {
      // Nothing to show: an element left loading from the original is let go.
      if (!enabled && loadedLink.current !== null) {
        element.removeAttribute('src');
        element.load();
        loadedLink.current = null;
        lastMedia.current = null;
      }
      return;
    }
    const wanted = frame;
    const setStatus = (to: DetailStatus, frameAsked: number) => setOutcome((o) => (o.asked === frameAsked ? { asked: frameAsked, status: to } : o));
    let alive = true;
    let handle = 0;
    let settle = 0;
    let giveUp = 0;
    const listeners: Array<[string, () => void]> = [];

    let running = false;
    /** Stop a slow run-up (the picture it stopped on stays). */
    const endRun = () => {
      if (!running) return;
      running = false;
      element.pause();
      element.playbackRate = 1;
    };
    const stop = () => {
      alive = false;
      window.clearTimeout(timer);
      window.clearTimeout(settle);
      window.clearTimeout(giveUp);
      if (handle) element.cancelVideoFrameCallback?.(handle);
      for (const [name, listener] of listeners) element.removeEventListener(name, listener);
      endRun();
      // Whatever ended the try, the element is left paused and at its normal rate.
      element.pause();
      element.playbackRate = 1;
    };
    const finish = (to: DetailStatus) => {
      if (!alive) return;
      window.clearTimeout(giveUp);
      window.clearTimeout(settle);
      setStatus(to, wanted);
      if (to === 'shown') element.setAttribute('data-shown', 'true');
    };

    const begin = () => {
      if (!alive) return;
      setStatus('loading', wanted);
      giveUp = window.setTimeout(() => {
        finish('failed');
        stop(); // a picture that comes after this is not shown
      }, detailTiming.timeoutMs);
      let lined: FrameTable | null = null;
      const calibrate = (origin: number) => {
        lined = table.calibrate(origin);
      };
      const known = latest.current.knownOrigin() ?? ownOrigin.current;
      if (known !== null) calibrate(known);

      const seekToWanted = () => {
        if (lined) element.currentTime = lined.seekTimeFor(wanted);
      };
      let phase: 'seek' | 'run' = 'seek';
      let attempt = 0;
      /** The seek in hand has finished: only then is a later picture a seek that fell past the frame. */
      let landed = false;
      const runUp = () => {
        if (wanted === 0) return; // the first frame is always reachable: a later picture is not a seek that fell short
        const margin = RUN_UP_MARGINS[attempt];
        if (margin === undefined || !lined) {
          finish('failed');
          stop();
          return;
        }
        attempt += 1;
        window.clearTimeout(settle);
        endRun();
        phase = 'run';
        landed = false;
        const keyframe = lined.keyframeAfter(wanted);
        const anchor = keyframe !== undefined && keyframe - wanted <= KEYFRAME_WINDOW ? keyframe : wanted;
        element.muted = true;
        element.playbackRate = RUN_UP_RATE;
        element.currentTime = lined.seekTimeFor(Math.max(0, Math.min(wanted, anchor - margin)));
      };
      const present = (_when: number, meta: { mediaTime: number }) => {
        if (!alive) return;
        handle = element.requestVideoFrameCallback(present);
        lastMedia.current = meta.mediaTime;
        if (!lined) {
          // The first picture of the original is its first frame: that is where its times start.
          if (element.seeking || element.currentTime > meta.mediaTime + 0.001) return;
          ownOrigin.current = meta.mediaTime;
          calibrate(meta.mediaTime);
          seekToWanted();
          return;
        }
        if (element.seeking) return;
        const shownFrame = lined.frameAt(meta.mediaTime);
        if (shownFrame === wanted) {
          endRun();
          finish('shown');
        } else if (shownFrame > wanted && ((phase === 'seek' && landed) || phase === 'run')) runUp();
      };
      // A seek to the picture already there presents nothing new: when it has finished, the last picture shown is looked at.
      const onSeeked = () => {
        landed = true;
        if (phase === 'run') {
          running = true;
          const mine = attempt;
          void Promise.resolve(element.play()).catch((error: unknown) => {
            // A play() cut short by a pause or a new attempt is not a failure.
            if (!alive || mine !== attempt || (error as { name?: string } | null)?.name === 'AbortError') return;
            finish('failed');
            stop();
          });
          return;
        }
        window.clearTimeout(settle);
        settle = window.setTimeout(() => {
          if (!alive || !lined || lastMedia.current === null || element.seeking) return;
          const shownFrame = lined.frameAt(lastMedia.current);
          if (shownFrame === wanted) finish('shown');
          else if (shownFrame > wanted) runUp();
        }, detailTiming.settleMs);
      };
      const onError = () => {
        latest.current.dropLink();
        loadedLink.current = null;
        finish('failed');
        stop();
      };
      for (const entry of [['seeked', onSeeked], ['error', onError]] as Array<[string, () => void]>) {
        element.addEventListener(entry[0], entry[1]);
        listeners.push(entry);
      }
      handle = element.requestVideoFrameCallback(present);

      latest.current
        .link()
        .then((href) => {
          if (!alive) return;
          if (loadedLink.current !== href) {
            loadedLink.current = href;
            lastMedia.current = null;
            element.src = href;
            element.load();
          } else if (!lined) {
            // Loaded before but never lined up (that try ran out of time): the first picture is looked at again.
            element.currentTime = 0;
          }
          seekToWanted();
        })
        .catch(() => {
          finish('failed');
          stop();
        });
    };

    const timer = window.setTimeout(begin, detailTiming.delayMs);
    return () => {
      stop();
      element.setAttribute('data-shown', 'false');
    };
  }, [detail, enabled, idle, frame, table]);

  return outcome.asked === asked ? outcome.status : 'off';
}
