import { useQuery } from '@tanstack/react-query';
import { Pause, Play, StepBack, StepForward } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useApi } from '@/app/services.tsx';
import { useFrameTable } from '@/features/annotate/useFrameTable.ts';
import { useVideoFrame } from '@/features/annotate/useVideoFrame.ts';
import { useVideoLink } from '@/features/annotate/useVideoLink.ts';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { count } from '@/features/published/evaluate/format.ts';
import { isApiError } from '@/shared/api/problem.ts';
import { isTypingTarget, useHotkeys, type KeyEvent } from '@/shared/hooks/useHotkeys.ts';
import { PredictionOverlay } from '@/shared/predictions/PredictionOverlay.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Slider } from '@/shared/ui/Slider.tsx';
import { useClassColour } from './classColour.ts';
import { overlayItems, stepFrame } from './overlay.ts';
import type { PredictionDocument } from './queries.ts';

interface Props {
  doc: PredictionDocument;
  runId: string;
  predictionId: string;
  sourceJobId: string | null | undefined;
  threshold: number;
  frame: number;
  onFrame: (frame: number) => void;
}

/** What the workspace says about the video: its size and its average frame rate. */
interface VideoFacts {
  width: number;
  height: number;
  fps: number;
}

function videoFacts(video: unknown): VideoFacts | null {
  const v = (video ?? {}) as { width?: number | null; height?: number | null; fps?: number | null };
  return v.width && v.height && v.fps && v.fps > 0 ? { width: v.width, height: v.height, fps: v.fps } : null;
}

/**
 * The video player of a video try-out: the user's own video playing with the model's boxes drawn on the frame the
 * browser shows. The Annotate hooks play the video (useFrameTable, useVideoLink, useVideoFrame); the stage keeps the
 * document's aspect ratio so the overlay's 0..1 boxes stay on the picture, and the controls step between the predicted
 * frames (`stepFrame`) and scrub the timeline.
 */
export function PredictionPlayer({ doc, sourceJobId, threshold, frame, onFrame }: Props) {
  const api = useApi();
  const classColour = useClassColour();
  const region = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const workspace = useQuery({ ...workspaceOptions(api, sourceJobId ?? ''), enabled: Boolean(sourceJobId) });
  const media = workspace.data?.media;
  const videoUrl = media?.videoUrl;
  const facts = videoFacts(workspace.data?.video);
  const frameTable = useFrameTable(sourceJobId ?? '', media);
  // The smooth copy plays once it is ready, the original until then; a copy the server will not give is given up.
  const playbackState = media?.playback?.state;
  const [refusedJob, setRefusedJob] = useState<string | null>(null);
  const copyRefused = refusedJob === (sourceJobId ?? '');
  const wanted = playbackState === 'ready' && !copyRefused ? 'playback' : 'source';
  const { src: videoSrc, rendition, broken, refused, switchReady, applySwitch } = useVideoLink(video, sourceJobId ?? '', videoUrl, wanted);
  if (refused === 'playback' && !copyRefused) setRefusedJob(sourceJobId ?? '');
  const player = useVideoFrame(video, { fps: facts?.fps ?? 0, mode: frameTable.mode, table: frameTable.table, src: videoSrc, source: rendition, onFrame });
  // The copy takes over at the next pause, on the frame that is on screen.
  useEffect(() => {
    if (!switchReady) return;
    if (refused === 'playback' || (!player.playing && !player.seeking && player.mode === 'exact' && !broken)) applySwitch();
  }, [switchReady, refused, applySwitch, player.playing, player.seeking, player.mode, broken]);
  // The job is gone or the video will not load: the stage says so and the controls stop.
  const gone = (isApiError(workspace.error) && workspace.error.status === 404) || broken;
  const items = useMemo(() => overlayItems(doc, frame, threshold, classColour), [doc, frame, threshold, classColour]);
  const ratio = doc.width > 0 && doc.height > 0 ? doc.width / doc.height : 16 / 9;

  const onKey = useCallback(
    (event: KeyEvent): boolean => {
      if (event.key !== ' ') return false;
      // A button toggles itself with Space and a slider owns its keys: neither is toggled twice or stolen.
      const target = event.target;
      if (isTypingTarget(target)) return false;
      if (target instanceof HTMLElement && (target.tagName === 'BUTTON' || target.getAttribute('role') === 'slider')) return false;
      if (!gone) player.toggle();
      return true;
    },
    [player, gone],
  );
  useHotkeys(region, onKey);

  return (
    <div ref={region} data-testid="prediction-player" role="group" aria-label="Video player" tabIndex={0}>
      <div className="try-stage" style={{ '--ratio': ratio } as CSSProperties} onMouseDown={() => region.current?.focus({ preventScroll: true })}>
        <video ref={video} src={videoSrc} preload="metadata" playsInline muted aria-label="Video" />
        {gone ? (
          <p className="try-stage-gone">The video is no longer available.</p>
        ) : (
          <PredictionOverlay items={items} />
        )}
      </div>
      <div className="try-controls">
        <div className="try-buttons">
          <IconButton label={player.playing ? 'Pause' : 'Play'} shortcut="Space" disabled={gone} onClick={player.toggle}>
            {player.playing ? <Pause /> : <Play />}
          </IconButton>
          <IconButton label="Previous predicted frame" disabled={gone} onClick={() => player.seekToFrame(stepFrame(doc, frame, -1))}>
            <StepBack />
          </IconButton>
          <IconButton label="Next predicted frame" disabled={gone} onClick={() => player.seekToFrame(stepFrame(doc, frame, 1))}>
            <StepForward />
          </IconButton>
        </div>
        <div className="try-timeline">
          <Slider value={frame} min={0} max={Math.max(0, doc.frames.total - 1)} onChange={(value) => player.seekToFrame(value)} aria-label="Timeline" disabled={gone} />
        </div>
        <span className="try-count">
          Frame {frame} of {count(doc.frames.total)}
        </span>
      </div>
      {frameTable.mode === 'approximate' && media?.frameTableState ? (
        <p className="try-note">Frame positions are approximate for this video.</p>
      ) : null}
    </div>
  );
}