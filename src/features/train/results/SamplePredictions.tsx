import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Hexagon, Info, Square, Tag } from 'lucide-react';
import { useApi } from '@/app/services.tsx';
import { DEFAULT_PALETTE, contrastText } from '@/shared/lib/color.ts';
import { Modal } from '@/shared/ui/Modal.tsx';
import { trainingRunPredictionsOptions, type PredictionLink, type SampleMasksDocument } from '../runs.ts';

type Toggle = 'masks' | 'boxes' | 'labels';

const TOGGLES: Array<{ key: Toggle; label: string; icon: typeof Hexagon }> = [
  { key: 'masks', label: 'Masks', icon: Hexagon },
  { key: 'boxes', label: 'Boxes', icon: Square },
  { key: 'labels', label: 'Labels', icon: Tag },
];

const colourOf = (classId: number) => DEFAULT_PALETTE[classId % DEFAULT_PALETTE.length]!;
const four = (n: number) => n.toFixed(4);

/** The overlay's points from numbers only: one non-finite coordinate would take the whole polygon down. */
const pointsOf = (polygon: readonly (readonly [number, number])[]) =>
  polygon
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
    .map(([x, y]) => `${four(x)},${four(y)}`)
    .join(' ');

/**
 * The run's sample-prediction pictures: one wide card under the confusion matrix, shown only once the
 * short-lived links have come back (nothing while they load or when none arrive). A picture that fails
 * to load asks for a new set of links: one refetch per burst of failures, and never more than two per
 * mounted card, so a dead link cannot loop.
 *
 * When the run left a `sample-masks` document, the model's outlines, boxes and labels are drawn over the
 * frames (in normalised 0..1 coordinates) and three switches hide them; when the document is listed but
 * cannot be read, the frames stay plain and a quiet note says so.
 */
export function SamplePredictions({
  runId,
  title,
  help,
  masks,
  masksListed,
}: {
  runId: string;
  title: string;
  help: string;
  /** The run's sample-masks document: the outlines, boxes and confidences drawn over the frames. */
  masks?: SampleMasksDocument;
  /** The run's documents record has a `sample-masks` key at all, readable or not. */
  masksListed?: boolean;
}) {
  const api = useApi();
  const { data, refetch } = useQuery(trainingRunPredictionsOptions(api, runId));
  const [open, setOpen] = useState<number | null>(null);
  const [shown, setShown] = useState<Record<Toggle, boolean>>({ masks: true, boxes: true, labels: true });
  const [narrow, setNarrow] = useState<ReadonlySet<number>>(() => new Set());
  const refetches = useRef(0);
  const refetching = useRef(false);
  const card = useRef<HTMLElement>(null);

  const links = useMemo(() => data ?? [], [data]);

  // A frame too narrow to read hides its labels; jsdom has no ResizeObserver, and there every frame is wide.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const root = card.current;
    if (!root) return;
    const observer = new ResizeObserver((entries) => {
      setNarrow((prev) => {
        const next = new Set(prev);
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.frameIndex);
          if (entry.contentRect.width < 240) next.add(index);
          else next.delete(index);
        }
        return next.size === prev.size && [...next].every((index) => prev.has(index)) ? prev : next;
      });
    });
    for (const frame of root.querySelectorAll<HTMLElement>('.res-frame')) observer.observe(frame);
    return () => observer.disconnect();
  }, [links]);

  if (links.length === 0) return null;
  const alt = (i: number) => {
    const item = masks?.items.find((candidate) => candidate.index === links[i]!.index);
    const listed = item ? item.detections.map((detection) => `${masks!.classes[detection.classId]} ${detection.confidence.toFixed(2)}`).join(', ') : '';
    return `Sample prediction ${i + 1} of ${links.length}${listed ? `: ${listed}` : ''}`;
  };

  // Several pictures failing together are one burst: they ask for one new set of links, not six.
  const imageFailed = () => {
    if (refetches.current >= 2 || refetching.current) return;
    refetching.current = true;
    refetches.current += 1;
    void refetch().finally(() => {
      refetching.current = false;
    });
  };

  const classes = masks?.classes ?? [];
  // The items joined to a picture: an item with no picture is ignored, and the legend lists only these.
  const shownItems = masks ? masks.items.filter((item) => links.some((link) => link.index === item.index)) : [];
  const legend = masks
    ? masks.classes.map((name, classId) => ({ name, classId })).filter(({ classId }) => shownItems.some((item) => item.detections.some((detection) => detection.classId === classId)))
    : [];

  /** The overlay and the labels of one item: the svg in normalised 0..1 coordinates, the labels in percent of the frame. */
  const overlayOf = (item: SampleMasksDocument['items'][number], labels: boolean) => (
    <>
      <svg className="res-overlay" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        {item.detections.map((detection, k) => {
          const colour = colourOf(detection.classId);
          const points = pointsOf(detection.polygon);
          return (
            <Fragment key={k}>
              {points ? <polygon className="res-mask" points={points} fill={colour} stroke={colour} vectorEffect="non-scaling-stroke" /> : null}
              <rect
                className="res-box"
                x={four(detection.box[0])}
                y={four(detection.box[1])}
                width={four(detection.box[2] - detection.box[0])}
                height={four(detection.box[3] - detection.box[1])}
                stroke={colour}
                vectorEffect="non-scaling-stroke"
              />
            </Fragment>
          );
        })}
      </svg>
      {labels
        ? item.detections.map((detection, k) => {
            const colour = colourOf(detection.classId);
            return (
              <span
                key={k}
                className="res-label"
                data-inside={detection.box[1] < 0.05 ? '' : undefined}
                aria-hidden="true"
                style={{ left: `${(detection.box[0] * 100).toFixed(2)}%`, top: `${(detection.box[1] * 100).toFixed(2)}%`, '--c': colour, '--ct': contrastText(colour) } as CSSProperties}
              >
                {classes[detection.classId]} {detection.confidence.toFixed(2)}
              </span>
            );
          })
        : null}
    </>
  );

  /** One frame: the picture alone, or the picture with its overlay when the run left outlines to draw. */
  const frameOf = (link: PredictionLink, i: number) => {
    const img = <img src={link.url} alt={alt(i)} onError={imageFailed} />;
    if (!masksListed) return img;
    const item = masks?.items.find((candidate) => candidate.index === link.index);
    return (
      <span className="res-frame" data-frame-index={i} style={{ aspectRatio: item ? `${item.width} / ${item.height}` : '16 / 9' }}>
        {img}
        {masks && item ? overlayOf(item, !narrow.has(i)) : null}
      </span>
    );
  };

  const toggleBar = (
    <div className="res-overlay-bar">
      <div className="res-toggles" role="group" aria-label="Show on the frames">
        {TOGGLES.map(({ key, label, icon: Icon }) => (
          <button key={key} type="button" className="res-toggle" aria-pressed={shown[key]} onClick={() => setShown((prev) => ({ ...prev, [key]: !prev[key] }))}>
            <Icon aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      <ul className="res-classkey" aria-label="Classes">
        {legend.map(({ name, classId }) => (
          <li key={classId}>
            <span className="res-chip" style={{ '--c': colourOf(classId) } as CSSProperties} aria-hidden="true" />
            {name}
          </li>
        ))}
      </ul>
    </div>
  );

  const scope = {
    'data-masks': shown.masks ? 'on' : 'off',
    'data-boxes': shown.boxes ? 'on' : 'off',
    'data-labels': shown.labels ? 'on' : 'off',
  };

  const openItem = open != null ? masks?.items.find((candidate) => candidate.index === links[open]!.index) : undefined;

  return (
    <section ref={card} className={`res-card res-card-wide${masksListed ? ' res-scope' : ''}`} aria-label={title} {...(masksListed ? scope : {})}>
      <h3 className="chart-title">{title}</h3>
      {masks ? toggleBar : null}
      <ul className="res-samples">
        {links.map((link, i) => (
          <li key={link.index}>
            <button type="button" className="res-sample" onClick={() => setOpen(i)}>
              {frameOf(link, i)}
            </button>
          </li>
        ))}
      </ul>
      {masksListed && !masks ? (
        <p className="res-quiet" role="status">
          <Info aria-hidden="true" />
          <span>The outlines for this run could not be read, so the frames are shown without them.</span>
        </p>
      ) : null}
      <p className="chart-desc">{help}</p>
      {open != null && links[open] ? (
        <Modal title={alt(open)} onClose={() => setOpen(null)} size="xwide">
          {masksListed ? (
            <div className="res-scope" {...scope}>
              {masks ? toggleBar : null}
              <div className="res-sample-large-wrap" style={{ '--ratio': openItem ? openItem.width / openItem.height : 16 / 9 } as CSSProperties}>
                <span className="res-frame" style={{ aspectRatio: openItem ? `${openItem.width} / ${openItem.height}` : '16 / 9' }}>
                  <img className="res-sample-large" alt={alt(open)} src={links[open]!.url} onError={imageFailed} />
                  {masks && openItem ? overlayOf(openItem, true) : null}
                </span>
              </div>
              {masks && openItem ? (
                <ul className="visually-hidden" aria-label="Detections">
                  {openItem.detections.map((detection, k) => (
                    <li key={k}>
                      {classes[detection.classId]}, confidence {detection.confidence.toFixed(2)}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : (
            <img className="res-sample-large" alt={alt(open)} src={links[open]!.url} onError={imageFailed} />
          )}
        </Modal>
      ) : null}
    </section>
  );
}
