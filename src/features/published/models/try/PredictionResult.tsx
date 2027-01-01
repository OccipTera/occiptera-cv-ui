import { useMutation, useQuery } from '@tanstack/react-query';
import { CircleAlert, Download, Trash } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { PredictionOverlay } from '@/shared/predictions/PredictionOverlay.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { Slider } from '@/shared/ui/Slider.tsx';
import { count } from '@/features/published/evaluate/format.ts';
import { classRows, isPastCovered, nothingFound, overlayItems, thresholdRange } from './overlay.ts';
import { useClassColour } from './classColour.ts';
import { ordinal } from './ordinal.ts';
import { PredictionPlayer } from './PredictionPlayer.tsx';
import { predictionDocumentOptions, predictionPictureOptions, savePredictionFile, type Prediction, type PredictionDocument } from './queries.ts';

interface Props {
  prediction: Prediction;
  runId: string;
  /** The page's ConfirmDialog for this result: Delete asks first, and afterwards the page returns to the start part. */
  onDelete: () => void;
}

/** The confidence the boxes are drawn at, in whole percents, until the Confidence slider takes over. */
const START_PERCENT = 25;

/** The plain lines under a video's stage: what the document says about its frames. */
function frameNotes(doc: PredictionDocument, frame: number): string[] {
  const notes: string[] = [];
  if (doc.frames.stride > 1) notes.push(`Predicted on every ${ordinal(doc.frames.stride)} frame. Boxes stay until the next predicted frame.`);
  if (doc.frames.covered < doc.frames.total) notes.push(`The first ${count(doc.frames.covered)} of ${count(doc.frames.total)} frames were used.`);
  if (isPastCovered(doc, frame)) notes.push(`No boxes are drawn after frame ${count(doc.frames.covered)}.`);
  return notes;
}

/**
 * The result of a completed try-out: the picture (an image try-out) or the video's stage (a video try-out, whose
 * player is the `PredictionPlayer` slot Q177 fills) with the model's boxes drawn on it, and the side column that
 * filters, counts, downloads and deletes.
 */
export function PredictionResult({ prediction, runId, onDelete }: Props) {
  const api = useApi();
  const classColour = useClassColour();
  const docQuery = useQuery(predictionDocumentOptions(api, runId, prediction.predictionId, true));
  const doc = docQuery.data ?? null;
  // After five seconds of still waiting for the document, say that a long video's result can take longer.
  const [slowResult, setSlowResult] = useState(false);
  useEffect(() => {
    if (!docQuery.isPending) return;
    const timer = setTimeout(() => setSlowResult(true), 5000);
    return () => clearTimeout(timer);
  }, [docQuery.isPending]);
  const isImage = prediction.source === 'image';
  const range = doc ? thresholdRange(doc) : { min: 5, max: 95, initial: START_PERCENT };
  const [percent, setPercent] = useState<number | null>(null);
  const [frame, setFrame] = useState(0);
  const confidence = percent ?? range.initial;
  const threshold = confidence / 100;
  const save = useMutation({
    mutationFn: (format: 'coco' | 'yolo') => savePredictionFile(api, runId, prediction.predictionId, format, threshold),
  });
  const picture = useQuery(predictionPictureOptions(api, runId, prediction.predictionId, isImage));
  const refetched = useRef(false);
  // A picture link that has expired is asked for once more; a second failure leaves the picture broken.
  const pictureFailed = () => {
    if (refetched.current) return;
    refetched.current = true;
    void picture.refetch();
  };
  const items = useMemo(() => (doc ? overlayItems(doc, isImage ? 0 : frame, threshold, classColour) : []), [doc, frame, isImage, threshold, classColour]);
  const counts = doc ? classRows(doc, isImage ? 0 : frame, threshold) : [];
  const none = doc ? nothingFound(doc, threshold) : false;
  const notes = doc && !isImage ? frameNotes(doc, frame) : [];

  let body: ReactNode;
  if (docQuery.isPending)
    body = (
      <>
        <Skeleton shape="lines" count={3} label="Loading the result" />
        <p className="try-note">Opening the result…</p>
        {slowResult ? <p className="try-note">A long video's result can take a little longer.</p> : null}
      </>
    );
  else if (!doc)
    body = (
      <div className="try-body">
        <p className="try-alert" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>This result could not be read.</span>
        </p>
        <div className="try-actions">
          <Button variant="danger" icon={<Trash aria-hidden="true" />} onClick={onDelete}>
            Delete
          </Button>
        </div>
      </div>
    );
  else
    body = (
      <div className="try-result">
        <div className="try-main">
          {none ? (
            <p className="try-none" role="status">
              {confidence <= range.min
                ? `Nothing found at ${range.min}% confidence, the lowest the slider goes.`
                : `Nothing found at ${confidence}% confidence. Lower the slider to see weaker matches.`}
            </p>
          ) : null}
          {isImage ? (
            <div className="try-stage" style={{ '--ratio': doc.width > 0 && doc.height > 0 ? doc.width / doc.height : 16 / 9 } as CSSProperties}>
              {picture.data ? <img className="try-picture" src={picture.data} alt="The picture the model was run on" onError={pictureFailed} /> : null}
              <PredictionOverlay items={items} />
            </div>
          ) : (
            <PredictionPlayer
              doc={doc}
              runId={runId}
              predictionId={prediction.predictionId}
              sourceJobId={prediction.sourceJobId}
              threshold={threshold}
              frame={frame}
              onFrame={setFrame}
            />
          )}
          {notes.map((note) => (
            <p key={note} className="try-note">
              {note}
            </p>
          ))}
        </div>
        <aside className="try-side">
          <section className="box" aria-label="Confidence">
            <div className="box-head">
              <h2 className="box-title">Confidence</h2>
            </div>
            <div className="box-body">
              <div className="try-conf">
                <Slider value={confidence} onChange={setPercent} min={range.min} max={range.max} aria-label="Confidence" />
                <output>{confidence}%</output>
              </div>
              <p className="try-note">Only boxes at or above this are shown and downloaded.</p>
            </div>
          </section>
          <section className="box" aria-label={isImage ? 'In this picture' : 'In this frame'}>
            <div className="box-head">
              <h2 className="box-title">{isImage ? 'In this picture' : 'In this frame'}</h2>
            </div>
            <div className="box-body">
              <ul className="try-classes">
                {counts.map((row) => (
                  <li key={row.classId} style={{ '--c': classColour(row.classId) } as CSSProperties}>
                    <i aria-hidden="true" />
                    <span>{row.name}</span>
                    <b>{row.count}</b>
                  </li>
                ))}
              </ul>
            </div>
          </section>
          <section className="box" aria-label="Download">
            <div className="box-head">
              <h2 className="box-title">Download</h2>
            </div>
            <div className="box-body">
              <div className="try-downloads">
                <Button icon={<Download aria-hidden="true" />} busy={save.isPending && save.variables === 'coco'} onClick={() => save.mutate('coco')}>
                  COCO JSON
                </Button>
                <Button icon={<Download aria-hidden="true" />} busy={save.isPending && save.variables === 'yolo'} onClick={() => save.mutate('yolo')}>
                  YOLO labels
                </Button>
              </div>
              {save.error ? (
                <p className="try-alert" role="alert">
                  <CircleAlert aria-hidden="true" />
                  <span>{save.error instanceof Error ? save.error.message : 'The file could not be downloaded.'}</span>
                </p>
              ) : null}
            </div>
          </section>
          <Button variant="danger" icon={<Trash aria-hidden="true" />} className="try-delete" onClick={onDelete}>
            Delete
          </Button>
        </aside>
      </div>
    );
  return <div data-testid="prediction-result">{body}</div>;
}