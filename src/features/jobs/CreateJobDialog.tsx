import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useApi } from '@/app/services.tsx';
import { usePreferences } from '@/features/settings/preferences.ts';
import { readVideoFacts, type VideoFacts } from '@/features/uploads/videoFacts.ts';
import { readVideoPoster } from '@/features/uploads/videoPoster.ts';
import { useUploadManager } from '@/features/uploads/UploadManagerProvider.tsx';
import { isFileRefusal, sizeText } from '@/features/uploads/useVideoUpload.ts';
import { nextPaletteColor } from '@/shared/lib/color.ts';
import { FileVideo, Info, Plus, Upload, X } from 'lucide-react';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { TextInput } from '@/shared/ui/Field.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { jobKeys } from './queries.ts';

interface LabelRow {
  key: number;
  name: string;
  color: string;
}

interface LabelErrors {
  name?: string;
  labels?: string;
  video?: string;
}

/** The rules for a new job's name, labels and video; the same wording the old dialog used. `requireLabels` is false for the try variant: no label is fine there, but a row that exists is still checked. */
export function validateNewJob(name: string, labels: Array<{ name: string }>, file: File | null, requireLabels = true): LabelErrors {
  const errors: LabelErrors = {};
  const trimmedName = name.trim();
  if (trimmedName.length === 0) errors.name = 'Give the job a name.';
  else if (trimmedName.length > 80) errors.name = 'The job name can be at most 80 characters.';
  const names = labels.map((label) => label.name.trim());
  if (requireLabels && labels.length < 1) errors.labels = 'Add at least one label.';
  else if (names.some((name) => !name)) errors.labels = 'Every label needs a name.';
  else if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) errors.labels = 'Label names must be unique.';
  if (!file) errors.video = 'Attach a video to create the job.';
  return errors;
}

let nextKey = 1;
const newRow = (index: number, palette?: readonly string[]): LabelRow => ({ key: nextKey++, name: '', color: nextPaletteColor(index, palette) });

/** The file name without its extension, trimmed and cut to the name's 80-character limit: the try variant's prefilled job name. */
function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').slice(0, 80).trim();
}

// The server's default tunable accepts these extensions; a file with any other one is
// refused as soon as it is chosen or dropped, before a job is made.
const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm'];
const UNSUPPORTED_TYPE = 'That file type is not supported. MP4, MOV or WebM only.';

function isSupportedVideo(file: File): boolean {
  const name = file.name.toLowerCase();
  return VIDEO_EXTENSIONS.some((extension) => name.endsWith(extension));
}

/**
 * Create a job: name the labels, pick the video. "Create & start" makes the job and hands the
 * video to the app's upload manager; the dialog closes as soon as the server accepted the upload,
 * and the upload carries on in the background. What the server refuses at once (type, size, quota)
 * is shown here with the form intact; a file it refuses for what it is takes the empty job with it
 * (the manager removes it, unless an earlier upload to that job may have stored a video), and a
 * failure worth retrying keeps the job so "Try again" does not make another one.
 * `initialName` and `initialLabels` fill the form for "Start again".
 * `variant="try"` is the light form the Try page opens: its own title, an "Upload" button, optional
 * labels in a collapsed section, and a job name prefilled from the chosen file until the person types their own.
 */
export function CreateJobDialog({
  onClose,
  initialFile,
  initialName,
  initialLabels,
  variant = 'default',
}: {
  onClose: () => void;
  initialFile?: File;
  initialName?: string;
  initialLabels?: Array<{ name: string; color: string }>;
  variant?: 'default' | 'try';
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const manager = useUploadManager();
  const palette = usePreferences().classPalette;
  // The try variant fills the name from the file; an initialName counts as the person's own name.
  const nameTyped = useRef(Boolean(initialName));
  const [name, setName] = useState(initialName ?? (variant === 'try' && initialFile && isSupportedVideo(initialFile) ? baseName(initialFile.name) : ''));
  const [labels, setLabels] = useState<LabelRow[]>(() => (initialLabels ?? []).map((label) => ({ key: nextKey++, name: label.name, color: label.color })));
  // A file dropped on the page arrives here already chosen: refuse it at once if it is not a
  // video, so no job is ever made from it.
  const [file, setFile] = useState<File | null>(initialFile && isSupportedVideo(initialFile) ? initialFile : null);
  const [errors, setErrors] = useState<LabelErrors>(initialFile && !isSupportedVideo(initialFile) ? { video: UNSUPPORTED_TYPE } : {});
  // The try variant keeps its labels in a collapsed section; it opens for "Start again" labels and when a label error needs showing.
  const [labelsOpen, setLabelsOpen] = useState((initialLabels?.length ?? 0) > 0);
  const [jobId, setJobId] = useState<string | null>(null);
  // What the server said when it did not accept the upload (the dialog is still open then).
  const [failure, setFailure] = useState<{ message: string; code?: string } | null>(null);
  // True from the moment the upload is handed to the manager until the server accepted or refused it.
  const [starting, setStarting] = useState(false);
  const [dragging, setDragging] = useState(false);
  // What the chosen video says about itself (length, pixel size): a note under the file row when it
  // goes beyond what this feature tests for. A newly chosen file resets it.
  const [read, setRead] = useState<{ file: File; facts: VideoFacts | null } | null>(null);
  // The poster frame of the chosen video: best effort, so the file row shows the icon until one
  // arrives. Like the facts, it belongs to one file: a late answer for an earlier choice, or for
  // a removed file, says nothing.
  const [poster, setPoster] = useState<{ file: File; src: string | null } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  // Facts belong to one file: a late answer for an earlier choice, or for a removed file, says nothing.
  const facts = file && read?.file === file ? read.facts : null;
  const thumb = file && poster?.file === file ? poster.src : null;
  const lastName = useRef<HTMLInputElement | null>(null);
  // Something to lose: a chosen video or a label. Every way of leaving the dialog asks first while it is true.
  const dirty = file !== null || labels.length > 0;
  // The question shows when the person asked to close (asking) or the router blocked a navigation.
  const [asking, setAsking] = useState(false);
  // A ref, not state: submit() closes before React has rendered again, so the blocker must see this at once.
  const finished = useRef(false);
  // True once the person confirmed leaving, or once this dialog unmounted: a job created after that starts no upload.
  const abandoned = useRef(false);
  useEffect(() => {
    abandoned.current = false;
    return () => {
      abandoned.current = true;
    };
  }, []);
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => !finished.current && dirty && current.pathname !== next.pathname,
    withResolver: true,
    enableBeforeUnload: dirty,
  });

  // All four close controls (header, Escape, backdrop, footer) go through here: ask when there is
  // something to lose, close at once when the form is untouched.
  function requestClose() {
    if (dirty) setAsking(true);
    else onClose();
  }

  const createJob = useMutation({
    mutationFn: async () =>
      (await api.POST('/api/v1/jobs', { body: { name: name.trim(), classes: labels.map((l) => ({ name: l.name.trim(), color: l.color })) } })).data!,
  });

  // A file the server refuses for what it is (type, codec, container, dimensions, length,
  // frame count, index, size) can never work: it is gone from the form and the empty job is
  // removed by the manager, so the person picks another file and closing the dialog leaves
  // nothing behind. Cleared during render (not in an effect), so the refused file is never shown as attached.
  const refused = failure !== null && isFileRefusal(failure.code);
  const working = createJob.isPending || starting;

  async function submit() {
    const found = validateNewJob(name, labels, file, variant === 'default');
    setErrors(found);
    if (found.labels) setLabelsOpen(true);
    // After a server refusal the error still holds the server's message: reset it, so
    // pressing the button again shows only the form's own message.
    if (refused && (found.name || found.labels || found.video || !file)) setFailure(null);
    if (found.name || found.labels || found.video || !file) return;
    // Still here and starting: an earlier "leave" that never took the dialog away no longer counts.
    abandoned.current = false;
    let id = jobId;
    if (!id) {
      const created = await createJob.mutateAsync().catch(() => null);
      if (!created) return; // the failure is already shown as a toast
      // The person left while the job was being created: start no upload for it.
      if (abandoned.current) {
        void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
        return;
      }
      id = created.jobId;
      setJobId(id);
    }
    setFailure(null);
    setStarting(true);
    const { accepted } = manager.start(id, file, {
      jobName: name.trim(),
      labels: labels.map((l) => ({ name: l.name.trim(), color: l.color })),
      ownsEmptyJob: true,
    });
    const result = await accepted;
    setStarting(false);
    void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
    if (result.ok) {
      // A ref, not state: the blocker must see this before React has rendered again.
      finished.current = true;
      toast.info('Upload started. You can keep working; progress is in the top bar.', 'upload-started');
      if (!abandoned.current) onClose();
      return;
    }
    // The server did not accept it. A refused file's empty job is already removed (or kept, and said so)
    // by the manager: the form is ready for a different file. A failure worth retrying keeps the job
    // and "Try again" starts the same job again.
    setFailure({ message: result.message ?? 'The upload failed.', ...(result.code !== undefined ? { code: result.code } : {}) });
    if (isFileRefusal(result.code)) setJobId(null);
  }

  function choose(picked: File | undefined) {
    if (!picked) return;
    if (!isSupportedVideo(picked)) {
      setErrors((e) => ({ ...e, video: UNSUPPORTED_TYPE }));
      // After a server refusal the error state still holds the server's message: reset it, so
      // only the type message shows and there is no "Try again".
      if (refused) setFailure(null);
      return;
    }
    setFile(picked);
    // The try variant fills the name from the file, until the person has typed their own.
    if (variant === 'try' && !nameTyped.current) setName(baseName(picked.name));
    setErrors((e) => ({ ...e, video: undefined }));
    setFailure(null);
    // The facts are read in the background: they never block or delay the upload.
    void readVideoFacts(picked).then((found) => setRead((cur) => (cur?.file === picked ? { file: picked, facts: found } : cur)));
    setRead({ file: picked, facts: null });
    // The poster frame is read in the background too: it never blocks or delays the upload.
    void readVideoPoster(picked).then((src) => setPoster((cur) => (cur?.file === picked ? { file: picked, src } : cur)));
    setPoster({ file: picked, src: null });
  }

  const [clearedFor, setClearedFor] = useState<string | null>(null);
  if (refused && clearedFor !== 'refused') {
    setClearedFor('refused');
    setFile(null);
  } else if (!refused && clearedFor !== null) {
    setClearedFor(null);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    // While the job is being made a dropped file must not replace the video.
    if (working) return;
    choose(event.dataTransfer.files[0]);
  }

  function addLabel() {
    setLabels((all) => [...all, newRow(all.length, palette)]);
    setErrors((e) => ({ ...e, labels: undefined }));
    // The new row's name box takes focus once it exists.
    setTimeout(() => lastName.current?.focus(), 0);
  }

  const locked = working || Boolean(jobId);
  // The one question, shown when the person asked to close or the router blocked a navigation.
  // Its wording follows the state: an upload in flight, a draft job that exists, or nothing yet.
  const ask = asking || blocker.status === 'blocked';
  const question =
    jobId || createJob.isPending
      ? { title: 'Close without finishing the upload?', text: 'The job stays in your jobs list as a draft; open it to add the video.', confirmLabel: 'Close anyway', danger: false }
      : { title: 'Discard this new job?', text: 'The video and labels you entered will be lost.', confirmLabel: 'Discard', danger: true };
  // The label rows and their error, shared by both variants: the try variant collapses them into a <details>.
  const labelRows = (
    <div className="create-job-classes classes-list">
      {labels.map((row, index) => (
        <div key={row.key} className="class-row create-job-class-chip" style={{ ['--chip-color' as string]: row.color }}>
          <input
            type="color"
            className="create-job-class-color"
            value={row.color}
            disabled={locked}
            aria-label={`Class color for ${row.name || index + 1}`}
            onChange={(e) => setLabels((all) => all.map((r) => (r.key === row.key ? { ...r, color: e.target.value } : r)))}
          />
          <input
            type="text"
            className="create-job-class-name"
            placeholder="Label name"
            value={row.name}
            disabled={locked}
            aria-label={`Class name ${index + 1}`}
            ref={index === labels.length - 1 ? lastName : undefined}
            onChange={(e) => {
              setLabels((all) => all.map((r) => (r.key === row.key ? { ...r, name: e.target.value } : r)));
              setErrors((prev) => ({ ...prev, labels: undefined }));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault();
            }}
          />
          <IconButton label={`Remove class ${row.name || index + 1}`} size="sm" disabled={locked} onClick={() => setLabels((all) => all.filter((r) => r.key !== row.key))}>
            <X />
          </IconButton>
        </div>
      ))}
    </div>
  );
  const labelError = (
    <div className="create-job-error" role="alert" aria-live="polite">
      {errors.labels ? <span className="create-job-error-item">&#10005; {errors.labels}</span> : null}
    </div>
  );
  return (
    <>
    <Modal
      title={variant === 'try' ? 'Upload a video to try a model' : 'New job'}
      dismissible={!working}
      onClose={requestClose}
      footer={
        <>
          <Button className="create-job-cancel" onClick={requestClose} disabled={working}>
            {jobId ? 'Close' : 'Cancel'}
          </Button>
          <Button variant="primary" className="create-job-create" busy={working} onClick={() => void submit()}>
            {jobId && !refused ? 'Try again' : variant === 'try' ? 'Upload' : 'Create & start'}
          </Button>
        </>
      }
    >
      <div className="create-job-form">
        {variant === 'try' ? <p className="create-job-note">This creates a job in your jobs list. You can delete it later.</p> : null}
        <div className={`create-job-section${errors.name ? ' create-job-section--invalid' : ''}`}>
          <div className="create-job-section-head">
            <h3 className="create-job-section-title">
              Job name <span className="create-job-required">*</span>
            </h3>
          </div>
          <TextInput
            className="create-job-name-input"
            aria-label="Job name"
            value={name}
            invalid={Boolean(errors.name)}
            disabled={locked}
            onChange={(e) => {
              // A name the person types is theirs: the try variant's file prefill stops for good.
              nameTyped.current = true;
              setName(e.target.value);
              setErrors((prev) => ({ ...prev, name: undefined }));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault();
            }}
          />
          <div className="create-job-error" role="alert" aria-live="polite">
            {errors.name ? <span className="create-job-error-item">&#10005; {errors.name}</span> : null}
          </div>
        </div>
        <div className={`create-job-section${errors.video || refused ? ' create-job-section--invalid' : ''}`}>
          <div
            className={`create-job-video-zone${dragging && !working ? ' create-job-video-zone--dragover' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              // While an upload runs the zone refuses the drag: no highlight, and the drop is refused too.
              if (working) {
                e.dataTransfer.dropEffect = 'none';
                return;
              }
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <Upload className="create-job-video-icon" aria-hidden="true" />
            <p className="create-job-video-hint">Drop a video here</p>
            <p className="create-job-video-formats muted">MP4, MOV or WebM, up to 20 GB. Tested up to 60 minutes at 4K, 60 fps.</p>
            <Button size="sm" className="create-job-choose-file" disabled={working} onClick={() => picker.current?.click()}>
              Choose file
            </Button>
          </div>
          <div className="create-job-video-row">
            {file ? (
              <div className="create-job-video-attached">
                {thumb ? <img className="create-job-video-thumb" alt="" src={thumb} /> : <FileVideo className="create-job-video-thumb" aria-hidden="true" />}
                <span className="create-job-video-name">
                  {file.name} ({sizeText(file.size)})
                </span>
                {!working ? (
                  <Button variant="ghost" size="xs" className="create-job-video-remove" aria-label="Remove video" onClick={() => setFile(null)}>
                    &times;
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
          {facts && (facts.duration > 3600 || facts.height > 2160) ? (
            <div className="create-job-note" role="status">
              <Info aria-hidden="true" />
              <span>
                {facts.duration > 3600
                  ? 'Longer than we test for (60 minutes). It will work, but may take a while.'
                  : 'Larger than we test for (3840 × 2160). It will work, but full resolution when paused may not be available.'}
              </span>
            </div>
          ) : null}
          <div className="create-job-error" role="alert" aria-live="polite">
            {errors.video ? <span className="create-job-error-item">&#10005; {errors.video}</span> : null}
          </div>
          {failure ? (
            <div className="create-job-error" role="alert">
              <span className="create-job-error-item">&#10005; {failure.message}</span>
            </div>
          ) : null}
          <input ref={picker} type="file" accept="video/*" aria-label="Video file" className="create-job-file-input" hidden onChange={(e) => choose(e.target.files?.[0])} />
        </div>
        <div className={`create-job-section${errors.labels ? ' create-job-section--invalid' : ''}`}>
          {variant === 'try' ? (
            <details className="create-job-labels-details" open={labelsOpen} onToggle={(e) => setLabelsOpen(e.currentTarget.open)}>
              <summary className="create-job-section-title">Labels (optional)</summary>
              <Button size="sm" variant="ghost" icon={<Plus />} className="create-job-add-class" disabled={locked} onClick={addLabel}>
                Add label
              </Button>
              {labelRows}
              {labelError}
            </details>
          ) : (
            <>
              <div className="create-job-section-head">
                <h3 className="create-job-section-title">
                  Labels <span className="create-job-required">*</span>
                </h3>
                <Button size="sm" variant="ghost" icon={<Plus />} className="create-job-add-class" disabled={locked} onClick={addLabel}>
                  Add label
                </Button>
              </div>
              {labelRows}
              {labels.length === 0 ? <p className="create-job-class-hint muted">Add a label for each kind of object you will box (car, person…).</p> : null}
              {labelError}
            </>
          )}
        </div>

      </div>
    </Modal>
    {ask ? (
      <ConfirmDialog
        title={question.title}
        cancelLabel="Keep editing"
        confirmLabel={question.confirmLabel}
        danger={question.danger}
        onConfirm={() => {
          // The person confirmed leaving: no upload may start for a job made from here on.
          abandoned.current = true;
          setAsking(false);
          if (blocker.status === 'blocked') blocker.proceed();
          else onClose();
        }}
        onCancel={() => {
          setAsking(false);
          if (blocker.status === 'blocked') blocker.reset();
        }}
      >
        <p>{question.text}</p>
      </ConfirmDialog>
    ) : null}
    </>
  );
}
