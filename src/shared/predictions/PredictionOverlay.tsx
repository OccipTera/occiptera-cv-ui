import { Fragment, type CSSProperties } from 'react';
import { contrastText } from '@/shared/lib/color.ts';
import './PredictionOverlay.css';

/** How a drawn box ended up when a model's boxes are scored against the labelled ones. */
export type Outcome = 'found' | 'missed' | 'false-alarm' | 'wrong-class';

/** One box to draw, in normalised 0..1 coordinates of the picture it lies on. */
export interface OverlayItem {
  /** `[x1, y1, x2, y2]`. */
  box: readonly [number, number, number, number];
  /** An outline (a segmentation mask) drawn under the box; points that are not finite are skipped. */
  polygon?: readonly (readonly [number, number])[];
  /** The colour of the box, its outline and its label (a class colour). Ignored when an `outcome` is given. */
  colour?: string;
  /** The text on the label, shown as text only. Nothing is drawn when it is empty or missing. */
  label?: string;
  /** Scored boxes take the outcome's colour; a labelled (`truth`) box is dashed, a `prediction` is solid. */
  outcome?: Outcome;
  kind?: 'truth' | 'prediction';
}

const four = (n: number) => (Number.isFinite(n) ? n : 0).toFixed(4);

/** The overlay's points from numbers only: one non-finite coordinate would take the whole polygon down. */
const pointsOf = (polygon: readonly (readonly [number, number])[]) =>
  polygon
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
    .map(([x, y]) => `${four(x)},${four(y)}`)
    .join(' ');

/**
 * Boxes, optional outlines and their labels drawn over a picture, from numbers in 0..1. Put it inside a
 * positioned box that has the picture's aspect ratio: the svg and the labels fill it. The labels are plain
 * text (a class name may hold anything), and the colour of a scored box also comes with a line style, so
 * colour is never the only cue. Shared by the sample predictions of a training run and the frames of an
 * evaluation, and by anything else that draws a model's boxes.
 */
export function PredictionOverlay({ items, labels = true }: { items: readonly OverlayItem[]; labels?: boolean }) {
  return (
    <>
      <svg className="res-overlay" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        {items.map((item, k) => {
          const points = item.polygon ? pointsOf(item.polygon) : '';
          const colour = item.outcome ? undefined : item.colour;
          return (
            <Fragment key={k}>
              {points ? <polygon className="res-mask" points={points} fill={colour} stroke={colour} vectorEffect="non-scaling-stroke" /> : null}
              <rect
                className={`res-box${item.kind ? ` res-box-${item.kind}` : ''}`}
                data-outcome={item.outcome}
                x={four(item.box[0])}
                y={four(item.box[1])}
                width={four(item.box[2] - item.box[0])}
                height={four(item.box[3] - item.box[1])}
                stroke={colour}
                vectorEffect="non-scaling-stroke"
              />
            </Fragment>
          );
        })}
      </svg>
      {labels
        ? items.map((item, k) =>
            item.label ? (
              <span
                key={k}
                className={`res-label${item.kind ? ` res-label-${item.kind}` : ''}`}
                data-outcome={item.outcome}
                data-inside={item.box[1] < 0.05 ? '' : undefined}
                aria-hidden="true"
                style={
                  {
                    left: `${(item.box[0] * 100).toFixed(2)}%`,
                    top: `${(item.box[1] * 100).toFixed(2)}%`,
                    ...(item.outcome || !item.colour ? {} : { '--c': item.colour, '--ct': contrastText(item.colour) }),
                  } as CSSProperties
                }
              >
                {item.label}
              </span>
            ) : null,
          )
        : null}
    </>
  );
}
