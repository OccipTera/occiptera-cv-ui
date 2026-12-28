import { useQuery } from '@tanstack/react-query';
import { CircleAlert, Trash } from 'lucide-react';
import { useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { nextPaletteColor } from '@/shared/lib/color.ts';
import { PredictionOverlay } from '@/shared/predictions/PredictionOverlay.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { usePreferences } from '@/features/settings/preferences.ts';
import { nothingFound, overlayItems } from './overlay.ts';
import { predictionDocumentOptions, predictionPictureOptions, type Prediction } from './queries.ts';

interface Props {
  prediction: Prediction;
  runId: string;
  /** The page's ConfirmDialog for this result: Delete asks first, and afterwards the page returns to the start part. */
  onDelete: () => void;
}

/** The confidence the boxes are drawn at, in whole percents, until the Confidence slider takes over. */
const START_PERCENT = 25;

/**
 * The result of a completed try-out: the picture (an image try-out) or the video's stage (a video try-out, whose
 * player is the `PredictionPlayer` slot Q177 fills) with the model's boxes drawn on it, and the side column that
 * filters, counts, downloads and deletes.
 */
export function PredictionResult({ prediction, runId, onDelete }: Props) {
  const api = useApi();
  const palette = usePreferences().classPalette;
  const classColour = useMemo(() => (classId: number) => nextPaletteColor(classId, palette), [palette]);
  const docQuery = useQuery(predictionDocumentOptions(api, runId, prediction.predictionId, true));
  const doc = docQuery.data ?? null;
  const isImage = prediction.source === 'image';
  const threshold = START_PERCENT / 100;
  const picture = useQuery(predictionPictureOptions(api, runId, prediction.predictionId, isImage));
  const refetched = useRef(false);
  // A picture link that has expired is asked for once more; a second failure leaves the picture broken.
  const pictureFailed = () => {
    if (refetched.current) return;
    refetched.current = true;
    void picture.refetch();
  };
  const items = useMemo(() => (doc ? overlayItems(doc, 0, threshold, classColour) : []), [doc, threshold, classColour]);
  const none = doc ? nothingFound(doc, threshold) : false;

  let body: ReactNode;
  if (docQuery.isPending) body = <Skeleton shape="lines" count={3} label="Loading the result" />;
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
              The model found nothing at this confidence. Lower the slider to see weaker matches.
            </p>
          ) : null}
          {isImage ? (
            <div className="try-stage" style={{ '--ratio': doc.width > 0 && doc.height > 0 ? doc.width / doc.height : 16 / 9 } as CSSProperties}>
              {picture.data ? <img className="try-picture" src={picture.data} alt="The picture the model was run on" onError={pictureFailed} /> : null}
              <PredictionOverlay items={items} />
            </div>
          ) : null}
        </div>
      </div>
    );
  return <div data-testid="prediction-result">{body}</div>;
}