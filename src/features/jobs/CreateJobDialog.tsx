import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useBlocker, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useApi } from '@/app/services.tsx';
import { usePreferences } from '@/features/settings/preferences.ts';
import { readVideoFacts, type VideoFacts } from '@/features/uploads/videoFacts.ts';
import { readVideoPoster } from '@/features/uploads/videoPoster.ts';
import { isFileRefusal, sizeText, useVideoUpload } from '@/features/uploads/useVideoUpload.ts';
import { nextPaletteColor } from '@/shared/lib/color.ts';
import { FileVideo, Info, Plus, Upload, X } from 'lucide-react';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { TextInput } from '@/shared/ui/Field.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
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

/** The rules for a new job's name, labels and video; the same wording the old dialog used. */
export function validateNewJob(name: string, labels: Array<{ name: string }>, file: File | null): LabelErrors {
  const errors: LabelErrors = {};
  const trimmedName = name.trim();
  if (trimmedName.length === 0) errors.name = 'Give the job a name.';
  else if (trimmedName.length > 80) errors.name = 'The job name can be at most 80 characters.';
  const names = labels.map((label) => label.name.trim());
  if (labels.length < 1) errors.labels = 'Add at least one label.';
  else if (names.some((name) => !name)) errors.labels = 'Every label needs a name.';
  else if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) errors.labels = 'Label names must be unique.';
  if (!file) errors.video = 'Attach a video to create the job.';
  return errors;
}

let nextKey = 1;
const newRow = (index: number, palette?: readonly string[]): LabelRow => ({ key: nextKey++, name: '', color: nextPaletteColor(index, palette) });

// The server's default tunable accepts these extensions; a file with any other one is
// refused as soon as it is chosen or dropped, before a job is made.
const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm'];
const UNSUPPORTED_TYPE = 'That file type is not supported. MP4, MOV or WebM only.';

function isSupportedVideo(file: File): boolean {
  const name = file.name.toLowerCase();
  return VIDEO_EXTENSIONS.some((extension) => name.endsWith(extension));
}

/**
 * Create a job: name the labels, pick the video, and the video uploads in blocks straight
 * to storage while this dialog shows progress. A failed upload keeps the new (draft) job,
 * so "Try again" resumes it instead of making another one; a file the server refuses for
 * what it is removes the empty job at once — unless an earlier upload to that job may
 * have stored a video, in which case the job is kept — and the form is ready for a
 * different file.
 */
export function CreateJobDialog({ onClose, initialFile }: { onClose: () => void; initialFile?: File }) {
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const upload = useVideoUpload();
  const palette = usePreferences().classPalette;
  const [name, setName] = useState('');
  const [labels, setLabels] = useState<LabelRow[]>([]);
  // A file dropped on the page arrives here already chosen: refuse it at once if it is not a
  // video, so no job is ever made from it.
  const [file, setFile] = useState<File | null>(initialFile && isSupportedVideo(initialFile) ? initialFile : null);
  const [errors, setErrors] = useState<LabelErrors>(initialFile && !isSupportedVideo(initialFile) ? { video: UNSUPPORTED_TYPE } : {});
  const [jobId, setJobId] = useState<string | null>(null);
  // The job whose upload ended after every byte was sent: the server may hold that video,
  // so a later refusal of another file must not delete the job. Never cleared by a later
  // failed attempt on the same job.
  const mayHoldVideo = useRef<string | null>(null);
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
  // A ref, not state: submit() navigates before React has rendered again, so the blocker must see this at once.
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

  const state = upload.state;
  // A file the server refuses for what it is (type, codec, container, dimensions, length,
  // frame count, index, size) can never work: it is gone from the form and the empty job is
  // removed — kept only when an earlier upload to that job may have stored a video — so the
  // person picks another file and closing the dialog leaves nothing behind.
  // Cleared during render (not in an effect), so the refused file is never shown as attached.
  const refused = state.phase === 'error' && isFileRefusal(state.code);
  const uploading = state.phase === 'uploading' || state.phase === 'verifying';
  const working = createJob.isPending || uploading;

  async function submit() {
    const found = validateNewJob(name, labels, file);
    setErrors(found);
    // After a server refusal the error state still holds the server's message: reset it, so
    // pressing the button again shows only the form's own message.
    if (refused && (found.name || found.labels || found.video || !file)) upload.reset();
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
    const result = await upload.start(id, file);
    // An attempt that ended after the last byte may have left the video on the server:
    // remember it, so a later refusal of another file does not delete the job.
    if (result.mayBeStored) mayHoldVideo.current = id;
    void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
    if (result.ok) {
      // The video arrived after the person chose to leave: they stay on the page they went to.
      if (abandoned.current) return;
      // A ref, not state: submit() navigates before React has rendered again, so the blocker must see this at once.
      finished.current = true;
      onClose();
      void navigate({ to: '/jobs/$jobId/annotate', params: { jobId: id } });
      return;
    }
    // The server refused the file itself: the empty job is removed at once, so the jobs list
    // keeps no draft nobody can fill, the labels become editable again, and closing the
    // dialog leaves nothing behind — unless an earlier upload to this job may have stored a
    // video: then the job is kept and the person is told to check the jobs list. A failure
    // worth retrying keeps the job and "Try again".
    if (isFileRefusal(result.code)) {
      setJobId(null);
      if (mayHoldVideo.current === id) {
        toast.info('The earlier upload may have reached the server, so its job was kept. You can check it in the jobs list.', 'job-kept');
      } else {
        try {
          await api.DELETE('/api/v1/jobs/{job_id}', { params: { path: { job_id: id } } });
        } catch {
          toast.error('The empty job could not be removed. You can delete it from the jobs list.', 'empty-job-not-removed');
        }
      }
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
    }
  }

  function choose(picked: File | undefined) {
    if (!picked) return;
    if (!isSupportedVideo(picked)) {
      setErrors((e) => ({ ...e, video: UNSUPPORTED_TYPE }));
      // After a server refusal the error state still holds the server's message: reset it, so
      // only the type message shows and there is no "Try again".
      if (refused) upload.reset();
      return;
    }
    setFile(picked);
    setErrors((e) => ({ ...e, video: undefined }));
    upload.reset();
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
    // While an upload runs a dropped file must not replace the video or reset the upload.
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
  const question = uploading
    ? { title: 'Leave and stop the upload?', text: 'The job stays in your jobs list as a draft; open it to add the video.', confirmLabel: 'Leave', danger: true }
    : jobId || createJob.isPending
      ? { title: 'Close without finishing the upload?', text: 'The job stays in your jobs list as a draft; open it to add the video.', confirmLabel: 'Close anyway', danger: false }
      : { title: 'Discard this new job?', text: 'The video and labels you entered will be lost.', confirmLabel: 'Discard', danger: true };
  return (
    <>
    <Modal
      title="New job"
      dismissible={!working}
      onClose={requestClose}
      footer={
        <>
          {uploading ? (
            <Button onClick={upload.cancel}>Cancel upload</Button>
          ) : (
            <Button className="create-job-cancel" onClick={requestClose} disabled={working}>
              {jobId ? 'Close' : 'Cancel'}
            </Button>
          )}
          <Button variant="primary" className="create-job-create" busy={working} onClick={() => void submit()}>
            {(state.phase === 'error' && !refused) || (state.phase === 'idle' && jobId) ? 'Try again' : 'Create & start'}
          </Button>
        </>
      }
    >
      <div className="create-job-form">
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
          {state.phase === 'uploading' ? (
            <ProgressBar percent={(100 * state.sent) / Math.max(1, state.total)} label={`Uploading ${sizeText(state.sent)} of ${sizeText(state.total)}`} />
          ) : null}
          {state.phase === 'verifying' ? <ProgressBar percent={100} label="Checking the video…" /> : null}
          {state.phase === 'error' ? (
            <div className="create-job-error" role="alert">
              <span className="create-job-error-item">&#10005; {state.message}</span>
            </div>
          ) : null}
          <input ref={picker} type="file" accept="video/*" aria-label="Video file" className="create-job-file-input" hidden onChange={(e) => choose(e.target.files?.[0])} />
        </div>
        <div className={`create-job-section${errors.labels ? ' create-job-section--invalid' : ''}`}>
          <div className="create-job-section-head">
            <h3 className="create-job-section-title">
              Labels <span className="create-job-required">*</span>
            </h3>
            <Button size="sm" variant="ghost" icon={<Plus />} className="create-job-add-class" disabled={locked} onClick={addLabel}>
              Add label
            </Button>
          </div>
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
          {labels.length === 0 ? <p className="create-job-class-hint muted">Add a label for each kind of object you will box (car, person…).</p> : null}
          <div className="create-job-error" role="alert" aria-live="polite">
            {errors.labels ? <span className="create-job-error-item">&#10005; {errors.labels}</span> : null}
          </div>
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
