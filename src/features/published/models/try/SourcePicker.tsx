import { useInfiniteQuery } from '@tanstack/react-query';
import { CircleAlert, Image as ImageIcon, Video, X } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { useApi } from '@/app/services.tsx';
import { useRovingFocus } from '@/shared/a11y/rovingFocus.tsx';
import { jobDisplayName } from '@/shared/lib/format.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { EmptyState } from '@/shared/ui/EmptyState.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { sizeText } from '@/features/uploads/useVideoUpload.ts';
import { shortDate } from '@/features/published/evaluate/format.ts';
import { CreateJobDialog } from '@/features/jobs/CreateJobDialog.tsx';
import { DEFAULT_FILTERS, jobsListOptions } from '@/features/jobs/queries.ts';
import './TryModelPage.css';

export type TrySourceType = 'video' | 'image';

/** The picture rules `try/queries.ts` refuses a start with; kept here so a wrong file is refused before anything is sent. */
const MAX_PICTURE = 10 * 1024 * 1024;
function pictureRefusal(file: File): string | null {
  if (file.size > MAX_PICTURE) return 'The picture is larger than 10 MB.';
  if (file.type !== 'image/jpeg' && file.type !== 'image/png') return 'Choose a JPEG or PNG picture.';
  return null;
}

/**
 * What the model runs on: one of the user's videos, or one picture. The video list is the user's jobs that have a video,
 * as radios; the picture is a drop zone. A picture that is not a JPEG or PNG, or is over 10 MB, is refused here, before
 * anything is sent.
 */
export function SourcePicker({
  sourceType,
  onSourceType,
  videoJobId,
  onVideoJob,
  imageFile,
  onImageFile,
}: {
  sourceType: TrySourceType;
  onSourceType: (sourceType: TrySourceType) => void;
  /** The chosen video job, or null when nothing is chosen yet. */
  videoJobId: string | null;
  onVideoJob: (jobId: string | null) => void;
  imageFile: File | null;
  onImageFile: (file: File | null) => void;
}) {
  const api = useApi();
  const jobs = useInfiniteQuery(jobsListOptions(api, DEFAULT_FILTERS));
  const [refusal, setRefusal] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dims, setDims] = useState<string | null>(null);
  const dimsToken = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The chosen picture's own size, read from the file so the row can say what the mock's row says: "1920 × 1080, 1.8 MB".
  // The token keeps a late load of a picture that has since been removed from setting the row's words; the mounted
  // flag keeps a load that lands after the picker went away from setting state.
  function readDims(file: File | null) {
    const token = (dimsToken.current += 1);
    if (!file) {
      setDims(null);
      return;
    }
    const url = URL.createObjectURL(file);
    const picture = new Image();
    picture.onload = () => {
      URL.revokeObjectURL(url);
      if (mounted.current && token === dimsToken.current && picture.naturalWidth > 0) setDims(`${picture.naturalWidth} × ${picture.naturalHeight}`);
    };
    picture.onerror = () => {
      URL.revokeObjectURL(url);
      if (mounted.current && token === dimsToken.current) setDims(null);
    };
    picture.src = url;
  }

  const videos = (jobs.data?.pages.flatMap((page) => page.items) ?? []).filter((card) => Boolean(card.videoFile));
  // The first video of the list stands for the choice until the person picks one.
  const chosen = videos.some((card) => card.jobId === videoJobId) ? videoJobId : (videos[0]?.jobId ?? null);
  useEffect(() => {
    if (chosen !== videoJobId) onVideoJob(chosen);
  }, [chosen, videoJobId, onVideoJob]);

  const activeIndex = Math.max(0, videos.findIndex((card) => card.jobId === chosen));
  const { setItemRef, onKeyDown } = useRovingFocus({
    direction: 'vertical',
    count: videos.length,
    activeIndex,
    onMove: () => undefined,
    onSelect: (index) => onVideoJob(videos[index]!.jobId),
  });

  const objectUrl = useObjectUrl(imageFile);

  function choose(file: File | undefined) {
    if (!file) return;
    const wrong = pictureRefusal(file);
    setRefusal(wrong);
    onImageFile(wrong ? null : file);
    readDims(wrong ? null : file);
    // Cleared so choosing the same file again still fires a change.
    if (picker.current) picker.current.value = '';
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files[0]);
  }

  function onZoneKey(event: KeyboardEvent) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      picker.current?.click();
    }
  }

  return (
    <>
      <div className="try-source">
        <Segmented
          label="What to run the model on"
          value={sourceType}
          onChange={onSourceType}
          segments={[
            { value: 'video', label: 'A video you have' },
            { value: 'image', label: 'An image' },
          ]}
        />
      </div>
      {sourceType === 'video' ? (
        jobs.isPending ? (
          <Skeleton shape="lines" count={3} label="Loading your videos" />
        ) : videos.length === 0 ? (
          <EmptyState
            icon={<Video size={28} />}
            action={
              <Button onClick={() => setUploading(true)}>
                Upload a new video
              </Button>
            }
          >
            You have no video yet.
          </EmptyState>
        ) : (
          <>
            <div className="try-videos" role="radiogroup" aria-label="A video you have" onKeyDown={onKeyDown}>
              {videos.map((card, index) => (
                <button
                  key={card.jobId}
                  ref={setItemRef(index)}
                  type="button"
                  role="radio"
                  aria-checked={card.jobId === chosen}
                  tabIndex={index === activeIndex ? 0 : -1}
                  className="try-video"
                  onClick={() => onVideoJob(card.jobId)}
                >
                  <span className="try-dot" aria-hidden="true" />
                  {card.thumbnailUrl ? (
                    <AuthedImage className="jc-thumb" src={card.thumbnailUrl} alt="" />
                  ) : (
                    <span className="jc-thumb jc-thumb--empty" aria-hidden="true">
                      <Video />
                    </span>
                  )}
                  <span className="try-name">
                    <b>{jobDisplayName(card)}</b>
                    {card.createdAt || card.lastAccessedAt ? <span>Added {shortDate(card.createdAt ?? card.lastAccessedAt)}</span> : null}
                  </span>
                </button>
              ))}
            </div>
            {jobs.hasNextPage ? (
              <Button onClick={() => void jobs.fetchNextPage()}>
                Show more
              </Button>
            ) : null}
            <button type="button" className="try-link try-upload" onClick={() => setUploading(true)}>
              Upload a new video
            </button>
          </>
        )
      ) : (
        <>
          <div
            className={`jc-drop try-drop${dragging ? ' jc-drop--dragover' : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => picker.current?.click()}
            onKeyDown={onZoneKey}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <ImageIcon aria-hidden="true" />
            <p className="jc-drop-title">Drop an image here or choose a file</p>
            <p>JPEG or PNG, up to 10 MB</p>
            <Button
              size="sm"
              onClick={(event) => {
                event.stopPropagation();
                picker.current?.click();
              }}
            >
              Choose a picture
            </Button>
          </div>
          <input ref={picker} type="file" accept="image/jpeg,image/png" aria-label="Picture file" hidden onChange={(event) => choose(event.target.files?.[0])} />
          {refusal ? (
            <p className="try-alert" role="alert">
              <CircleAlert aria-hidden="true" />
              <span>{refusal}</span>
            </p>
          ) : null}
          {imageFile ? (
            <div className="try-file">
              {objectUrl ? <img className="try-thumb" src={objectUrl} alt="" /> : <ImageIcon className="try-thumb" aria-hidden="true" />}
              <span className="try-name">
                <b>{imageFile.name}</b>
                <span>{dims ? `${dims}, ` : ''}{sizeText(imageFile.size)}</span>
              </span>
              <IconButton
                label="Remove the image"
                onClick={() => {
                  onImageFile(null);
                  setRefusal(null);
                  readDims(null);
                }}
              >
                <X />
              </IconButton>
            </div>
          ) : null}
        </>
      )}
      {uploading ? <CreateJobDialog variant="try" onClose={() => setUploading(false)} /> : null}
    </>
  );
}

/**
 * A local object URL for the chosen picture, freed when the choice changes or the picker goes away. The URL is made in
 * the effect and reaches state from a microtask: a synchronous setState in the effect body is what the lint rule
 * `react-hooks/set-state-in-effect` refuses, and the effect (re)running is what keeps a live URL under StrictMode —
 * its mount runs the effect, the cleanup, the effect again, and each run makes a fresh URL the previous one freed.
 */
function useObjectUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    let live = true;
    queueMicrotask(() => {
      if (live) setUrl(objectUrl);
    });
    return () => {
      live = false;
      URL.revokeObjectURL(objectUrl);
      setUrl(null);
    };
  }, [file]);
  return url;
}