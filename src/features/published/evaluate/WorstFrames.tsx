import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Eye } from 'lucide-react';
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { useApi } from '@/app/services.tsx';
import { PredictionOverlay, type OverlayItem } from '@/shared/predictions/PredictionOverlay.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { count, outcomeLine } from './format.ts';
import { evaluationFramesOptions, type DrawnBox, type EvaluationDocument, type WorstFrame } from './queries.ts';

const PAGE_SIZE = 12;

type Switch = 'truths' | 'predictions' | 'names';
const SWITCHES: Array<{ key: Switch; label: string }> = [
  { key: 'truths', label: 'Labels' },
  { key: 'predictions', label: 'Predictions' },
  { key: 'names', label: 'Names' },
];

const iou = (a: readonly number[], b: readonly number[]) => {
  const w = Math.min(a[2]!, b[2]!) - Math.max(a[0]!, b[0]!);
  const h = Math.min(a[3]!, b[3]!) - Math.max(a[1]!, b[1]!);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / ((a[2]! - a[0]!) * (a[3]! - a[1]!) + (b[2]! - b[0]!) * (b[3]! - b[1]!) - inter);
};

/** The boxes of one frame as overlay items: the labelled ones dashed, the model's solid, both in the outcome's colour. */
function overlayItems(frame: WorstFrame, classNames: readonly string[]): OverlayItem[] {
  const name = (classId: number) => classNames[classId] ?? `Class ${classId}`;
  const wrongTruths = frame.truths.filter((truth) => truth.outcome === 'wrong-class');
  const truthOf = (prediction: DrawnBox): string | undefined => {
    let best: DrawnBox | undefined;
    let bestIou = 0;
    for (const truth of wrongTruths) {
      const overlap = iou(truth.box, prediction.box);
      if (overlap > bestIou) {
        best = truth;
        bestIou = overlap;
      }
    }
    return best ? name(best.classId) : undefined;
  };
  const truths = frame.truths.map<OverlayItem>((truth) => ({
    box: truth.box,
    outcome: truth.outcome,
    kind: 'truth',
    // A found or wrong-class truth is named by the model's box on it; only a missed one carries its own name.
    ...(truth.outcome === 'missed' ? { label: name(truth.classId) } : {}),
  }));
  const predictions = frame.predictions.map<OverlayItem>((prediction) => {
    const confidence = prediction.confidence != null ? ` ${prediction.confidence.toFixed(2)}` : '';
    const was = prediction.outcome === 'wrong-class' ? truthOf(prediction) : undefined;
    return {
      box: prediction.box,
      outcome: prediction.outcome,
      kind: 'prediction',
      label: was ? `${name(prediction.classId)} (is ${was})` : `${name(prediction.classId)}${confidence}`,
    };
  });
  return [...truths, ...predictions];
}

/** "2 missed, 1 false alarm" from the boxes of a frame, falling back to the frame's own counts. */
function captionOf(frame: WorstFrame): string {
  const missed = frame.truths.filter((box) => box.outcome === 'missed').length;
  const wrong = frame.truths.filter((box) => box.outcome === 'wrong-class').length;
  const alarms = frame.predictions.filter((box) => box.outcome === 'false-alarm').length;
  return outcomeLine(missed, alarms, wrong) || outcomeLine(frame.misses, frame.falseAlarms, 0);
}

/** The key under the switches: what each colour and line style means. */
function Legend() {
  const swatch = (outcome: string, dashed: boolean) => (
    <svg viewBox="0 0 22 10" aria-hidden="true">
      <rect x="1" y="1" width="20" height="8" rx="1" fill="none" strokeWidth="2" strokeDasharray={dashed ? '4 2.5' : undefined} className="res-box" data-outcome={outcome} />
    </svg>
  );
  return (
    <ul className="ev-legend" aria-label="Outcome key">
      <li>{swatch('found', false)}Found</li>
      <li>{swatch('missed', true)}Missed</li>
      <li>{swatch('false-alarm', false)}False alarm</li>
      <li>{swatch('wrong-class', false)}Wrong class</li>
    </ul>
  );
}

/** One frame's picture with the boxes drawn over it, in the aspect ratio the document gives. */
function Picture({ frame, url, items, names, onFailed }: { frame: WorstFrame; url: string | undefined; items: OverlayItem[]; names: boolean; onFailed: () => void }) {
  return (
    <span className="ev-picture" style={{ aspectRatio: `${frame.width} / ${frame.height}` } as CSSProperties}>
      {url ? <img src={url} alt="" onError={onFailed} /> : null}
      <PredictionOverlay items={items} labels={names} />
    </span>
  );
}

/**
 * The worst frames of a completed evaluation: up to 24, twelve to a page, each with the labelled boxes and the model's boxes drawn in the
 * browser over a clean picture, coloured by outcome. Three switches hide labels, predictions and names; a click opens a larger view; and
 * "Open in Review" goes to that frame while the version's job exists (and tells the API, for its audit line).
 *
 * The picture links are short-lived. A picture that fails to load asks for a new set: one request per burst of failures, and never more
 * than two for the card's lifetime, so a dead link cannot loop.
 */
export function WorstFrames({
  datasetId,
  versionId,
  evaluationId,
  doc,
  jobId,
  help,
}: {
  datasetId: string;
  versionId: string;
  evaluationId: string;
  doc: EvaluationDocument;
  /** The job the version came from while it exists, else null (Review cannot open). */
  jobId: string | null;
  /** The contract's sentence about the card. */
  help: string;
}) {
  const api = useApi();
  const links = useQuery(evaluationFramesOptions(api, datasetId, versionId, evaluationId, doc.worst.length > 0));
  const [page, setPage] = useState(0);
  const [shown, setShown] = useState<Record<Switch, boolean>>({ truths: true, predictions: true, names: true });
  const [open, setOpen] = useState<number | null>(null);
  const refetches = useRef(0);
  const refetching = useRef(false);

  const classNames = useMemo(() => doc.classes.map((entry) => entry.name), [doc.classes]);
  const linkOf = (index: number) => links.data?.find((link) => link.index === index)?.url;
  const pages = Math.max(1, Math.ceil(doc.worst.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const frames = doc.worst.slice(at * PAGE_SIZE, at * PAGE_SIZE + PAGE_SIZE);
  const withErrors = doc.errorFrames.length;

  const imageFailed = () => {
    if (refetches.current >= 2 || refetching.current) return;
    refetching.current = true;
    refetches.current += 1;
    void links.refetch().finally(() => {
      refetching.current = false;
    });
  };

  const reviewOpened = useMutation({
    mutationFn: async () => {
      await api.POST('/api/v1/datasets/{dataset_id}/versions/{version_id}/evaluations/{evaluation_id}/review-opened', {
        params: { path: { dataset_id: datasetId, version_id: versionId, evaluation_id: evaluationId } },
      });
    },
    // It is an audit line only: nothing about it is worth a message.
    meta: { inlineStatuses: [400, 401, 403, 404, 409, 429, 500, 502, 503] },
  });

  const reviewLink = (frame: WorstFrame, className?: string) =>
    jobId ? (
      <Link to="/jobs/$jobId/review" params={{ jobId }} search={{ filter: 'all', frame: frame.frame }} className={className} onClick={() => reviewOpened.mutate()}>
        Open in Review
      </Link>
    ) : (
      <span className="ev-nolink" title="The job this version came from was deleted, so its frames cannot be opened in Review.">
        Open in Review
        <span className="visually-hidden"> (unavailable: the job was deleted)</span>
      </span>
    );

  const scope = { 'data-truths': shown.truths ? 'on' : 'off', 'data-predictions': shown.predictions ? 'on' : 'off' };
  const toggles = (
    <div className="res-toggles" role="group" aria-label="Show on the frames">
      {SWITCHES.map(({ key, label }) => (
        <button key={key} type="button" className="res-toggle" aria-pressed={shown[key]} onClick={() => setShown((prev) => ({ ...prev, [key]: !prev[key] }))}>
          <Eye aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );

  const openFrame = open != null ? doc.worst.find((frame) => frame.index === open) : undefined;

  return (
    <section className="res-card res-card-wide" aria-label="Frames with the most errors">
      <div className="res-card-head ev-worst-head">
        <h3 className="ev-card-title">Frames with the most errors</h3>
        <span className="ev-line">
          {count(withErrors)} of {count(doc.frames.evaluated)} frames have at least one error. The worst {doc.worst.length} {doc.worst.length === 1 ? 'is' : 'are'} listed.
        </span>
      </div>
      {doc.worst.length === 0 ? (
        <p className="ev-line">No frame has an error at this confidence.</p>
      ) : (
        <>
          <div className="ev-barrow">
            {toggles}
            <Legend />
          </div>
          <p className="ev-line">
            {help ? `${help} ` : ''}Dashed box: what was labelled. Solid box: what the model predicted. Colour shows the outcome.
          </p>
          <ul className="ev-frames ev-scope" {...scope}>
            {frames.map((frame) => (
              <li key={frame.index} className="ev-frame">
                <button type="button" className="ev-pic" aria-label={`Frame ${count(frame.frame)}: ${captionOf(frame)}. Open a larger view`} onClick={() => setOpen(frame.index)}>
                  <Picture frame={frame} url={linkOf(frame.index)} items={overlayItems(frame, classNames)} names={shown.names} onFailed={imageFailed} />
                </button>
                <div className="ev-cap">
                  <b>Frame {count(frame.frame)}</b> · {captionOf(frame)}
                  <br />
                  {reviewLink(frame)}
                </div>
              </li>
            ))}
          </ul>
          {pages > 1 ? (
            <div className="ev-pager">
              <span>
                {at * PAGE_SIZE + 1}–{at * PAGE_SIZE + frames.length} of {doc.worst.length}
              </span>
              <Button size="sm" icon={<ChevronLeft aria-hidden="true" />} disabled={at === 0} onClick={() => setPage(at - 1)}>
                Previous
              </Button>
              <Button size="sm" trailingIcon={<ChevronRight aria-hidden="true" />} disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}
      {openFrame ? (
        <Modal title={`Frame ${count(openFrame.frame)}: ${captionOf(openFrame)}`} onClose={() => setOpen(null)} size="xwide">
          <div className="ev-scope" {...scope}>
            <div className="ev-barrow">
              {toggles}
              <Legend />
            </div>
            <div className="ev-large" style={{ '--ratio': openFrame.width / openFrame.height } as CSSProperties}>
              <Picture frame={openFrame} url={linkOf(openFrame.index)} items={overlayItems(openFrame, classNames)} names={shown.names} onFailed={imageFailed} />
            </div>
            <p className="ev-cap">{reviewLink(openFrame, 'ev-open')}</p>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
