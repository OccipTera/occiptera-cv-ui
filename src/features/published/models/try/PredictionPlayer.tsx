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

/**
 * The slot where a video try-out's player goes. Q177 replaces this stub with the real one: the Annotate hooks
 * (useFrameTable, useVideoLink, useVideoFrame) play the user's video, step between the predicted frames and draw
 * the stage and the overlay. Q175 only reserves the slot, so the result page owns the frame and the threshold.
 */
export function PredictionPlayer(_props: Props) {
  return <div data-testid="prediction-player" />;
}