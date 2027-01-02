import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, CircleX, Hexagon, Info, Square, Tag } from 'lucide-react';
import { useApi } from '@/app/services.tsx';
import { DEFAULT_PALETTE } from '@/shared/lib/color.ts';
import { PredictionOverlay } from '@/shared/predictions/PredictionOverlay.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { trainingRunPredictionsOptions, type PredictionLink, type SampleClassesDocument, type SampleMasksDocument } from '../runs.ts';
import './RunSamples.css';

type Toggle = 'masks' | 'boxes' | 'labels';

const TOGGLES: Array<{ key: Toggle; label: string; icon: typeof Hexagon }> = [
  { key: 'masks', label: 'Masks', icon: Hexagon },
  { key: 'boxes', label: 'Boxes', icon: Square },
  { key: 'labels', label: 'Labels', icon: Tag },
];

const colourOf = (classId: number) => DEFAULT_PALETTE[classId % DEFAULT_PALETTE.length]!;

/**
 * The run page's sample-prediction row (#843): one row of six across the full width, three by two on a
 * phone. A click opens one large in a dialog that walks the pictures with Previous and Next buttons and
 * the arrow keys; the dialog traps the focus, Escape closes it and the focus returns to the picture
 * that opened it.
 *
 * The data is the model page's (SamplePredictions): the same documents, the same switches, the same
 * captions and the same quiet notes; only the larger view differs - it walks the pictures.
 */
export function RunSamples({
  runId,
  title,
  help,
  masks,
  masksListed,
  classes,
  classesListed,
}: {
  runId: string;
  title: string;
  help: string;
  /** The run's sample-masks document: the outlines, boxes and confidences drawn over the frames. */
  masks?: SampleMasksDocument;
  /** The run's documents record has a `sample-masks` key at all, readable or not. */
  masksListed?: boolean;
  /** The run's sample-classes document: the true class and the best guesses captioned under each picture. */
  classes?: SampleClassesDocument;
  /** The run's documents record has a `sample-classes` key at all, readable or not. */
  classesListed?: boolean;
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

  // The larger view walks the pictures: the buttons clamp at the ends, and the arrow keys do the same.
  const step = useCallback(
    (delta: number) => setOpen((current) => (current == null ? current : Math.min(links.length - 1, Math.max(0, current + delta)))),
    [links.length],
  );

  // The arrow keys walk the pictures while the dialog is open, wherever the focus sits inside it (the
  // app's hotkey pattern: a document listener that lives only while the dialog is open).
  useEffect(() => {
    if (open == null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      step(event.key === 'ArrowLeft' ? -1 : 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, step]);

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
    const classItem = classes?.items.find((candidate) => candidate.index === links[i]!.index);
    if (classItem) {
      const top = classItem.top[0]!;
      return `Sample ${i + 1} of ${links.length}: true class ${classes!.classes[classItem.trueClassId]}, top guess ${classes!.classes[top.classId]} ${Math.round(top.confidence * 100)}%`;
    }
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

  const maskClasses = masks?.classes ?? [];
  // The items joined to a picture: an item with no picture is ignored, and the legend lists only these.
  const shownItems = masks ? masks.items.filter((item) => links.some((link) => link.index === item.index)) : [];
  const legend = masks
    ? masks.classes.map((name, classId) => ({ name, classId })).filter(({ classId }) => shownItems.some((item) => item.detections.some((detection) => detection.classId === classId)))
    : [];

  /** The overlay and the labels of one item: the svg in normalised 0..1 coordinates, the labels in percent of the frame. */
  const overlayOf = (item: SampleMasksDocument['items'][number], labels: boolean) => (
    <PredictionOverlay
      labels={labels}
      items={item.detections.map((detection) => ({
        box: detection.box,
        polygon: detection.polygon,
        colour: colourOf(detection.classId),
        label: `${maskClasses[detection.classId]} ${detection.confidence.toFixed(2)}`,
      }))}
    />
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
  const openClassItem = open != null ? classes?.items.find((candidate) => candidate.index === links[open]!.index) : undefined;

  /** The caption under a classification picture: the true class (with the "Wrong" mark when the top guess is not it) and the best guesses. */
  const captionOf = (item: SampleClassesDocument['items'][number]) => {
    const wrong = item.top[0]!.classId !== item.trueClassId;
    return (
      <p className="res-cap">
        <span className="res-cap-true">
          True: {classes!.classes[item.trueClassId]}
          {wrong ? (
            <span className="res-cap-wrong">
              <CircleX aria-hidden="true" />
              Wrong
            </span>
          ) : null}
        </span>
        <span className="res-cap-top">
          {item.top.map((guess, k) => (
            <Fragment key={k}>
              {k > 0 ? <span aria-hidden="true"> · </span> : null}
              {classes!.classes[guess.classId]} {Math.round(guess.confidence * 100)}%
            </Fragment>
          ))}
        </span>
      </p>
    );
  };

  return (
    <section ref={card} className={`res-card res-card-wide${masksListed ? ' res-scope' : ''}`} aria-label={title} {...(masksListed ? scope : {})}>
      <h3 className="chart-title">{title}</h3>
      {masks ? toggleBar : null}
      <ul className={`res-samples${classes ? ' res-samples-cls' : ''}`}>
        {links.map((link, i) => {
          const item = classes ? classes.items.find((candidate) => candidate.index === link.index) : undefined;
          return (
            <li key={link.index}>
              <button type="button" className="res-sample" data-wrong={item != null && item.top[0]!.classId !== item.trueClassId ? '' : undefined} onClick={() => setOpen(i)}>
                {frameOf(link, i)}
              </button>
              {item ? captionOf(item) : null}
            </li>
          );
        })}
      </ul>
      {masksListed && !masks ? (
        <p className="res-quiet" role="status">
          <Info aria-hidden="true" />
          <span>The outlines for this run could not be read, so the frames are shown without them.</span>
        </p>
      ) : null}
      {classesListed && !classes ? (
        <p className="res-quiet" role="status">
          <Info aria-hidden="true" />
          <span>The captions for this run could not be read, so the pictures are shown without them.</span>
        </p>
      ) : null}
      <p className="chart-desc">{help}</p>
      {open != null && links[open] ? (
        <Modal title={`Sample prediction ${open + 1} of ${links.length}`} onClose={() => setOpen(null)} size="xwide">
          <div className="run-samples-lightbox">
            <div className="run-samples-nav">
              <Button size="sm" icon={<ChevronLeft aria-hidden="true" />} disabled={open === 0} onClick={() => step(-1)}>
                Previous
              </Button>
              <Button size="sm" trailingIcon={<ChevronRight aria-hidden="true" />} disabled={open === links.length - 1} onClick={() => step(1)}>
                Next
              </Button>
            </div>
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
                        {maskClasses[detection.classId]}, confidence {detection.confidence.toFixed(2)}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : (
              <>
                <img className="res-sample-large" alt={alt(open)} src={links[open]!.url} onError={imageFailed} />
                {openClassItem ? captionOf(openClassItem) : null}
              </>
            )}
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
