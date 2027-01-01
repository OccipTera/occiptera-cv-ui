import { Flag } from 'lucide-react';
import { useState } from 'react';
import { boxColor } from '@/features/library/datasetRows.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import type { VersionImage } from './queries.ts';

export const SPLIT_TEXT: Record<string, string> = { train: 'Train', val: 'Val', both: 'Both' };

/** The frame number as the caption shows it: zero-padded to six digits. */
export const frameLabel = (frame: number) => String(frame).padStart(6, '0');

interface PictureProps {
  image: VersionImage;
  /** The version's frame size: the overlay's viewBox and the ground's aspect ratio. */
  size: { width: number; height: number };
  colors?: Record<string, string> | null;
  palette: readonly string[];
  showBoxes: boolean;
  /** Whether the version has pictures at all; without them the boxes sit on a plain ground. */
  picturesAvailable: boolean;
}

/**
 * One frame's picture with the version's boxes drawn over it in the image's own pixels. Without a picture (none sent, one
 * that failed to load, or the version says there are none) the boxes sit on a plain ground of the frame's aspect ratio.
 */
export function Picture({ image, size, colors, palette, showBoxes, picturesAvailable }: PictureProps) {
  const [failed, setFailed] = useState(false);
  const hasPicture = picturesAvailable && Boolean(image.previewUrl) && !failed;
  return (
    <span className="di-pic" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
      {hasPicture ? <AuthedImage src={image.previewUrl} alt="" onFail={() => setFailed(true)} /> : null}
      {showBoxes ? (
        <svg viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" aria-hidden="true">
          {image.boxes.map((box, index) => (
            <rect
              key={`${image.frame}:${image.split}:${index}`}
              x={box.box[0]}
              y={box.box[1]}
              width={box.box[2]}
              height={box.box[3]}
              fill="none"
              style={{ stroke: boxColor(box.className, box.classId, colors, palette) }}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      ) : null}
    </span>
  );
}

interface TileProps {
  image: VersionImage;
  selected: boolean;
  showBoxes: boolean;
  size: { width: number; height: number };
  colors?: Record<string, string> | null;
  palette: readonly string[];
  picturesAvailable: boolean;
  onSelect: () => void;
}

/** One tile of the gallery: the picture with its boxes, then the frame number, the flag when the frame has findings and the split. */
export function ImageTile({ image, selected, showBoxes, size, colors, palette, picturesAvailable, onSelect }: TileProps) {
  return (
    <button type="button" className="di-tile" aria-pressed={selected} aria-label={`Frame ${frameLabel(image.frame)}`} onClick={onSelect}>
      <Picture image={image} size={size} colors={colors} palette={palette} showBoxes={showBoxes} picturesAvailable={picturesAvailable} />
      <span className="di-caption">
        <span className="di-frame mono">{frameLabel(image.frame)}</span>
        {image.findings.length > 0 ? <Flag className="di-flag" aria-hidden="true" /> : null}
        <span className="muted">{SPLIT_TEXT[image.split] ?? image.split}</span>
      </span>
    </button>
  );
}
