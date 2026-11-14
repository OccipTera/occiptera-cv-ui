import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState, type DragEvent } from 'react';
import { useApi } from '@/app/services.tsx';
import { useVideoUpload } from '@/features/uploads/useVideoUpload.ts';
import { usePreferences } from '@/features/settings/preferences.ts';
import { nextPaletteColor } from '@/shared/lib/color.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { jobKeys } from './queries.ts';
import styles from './CreateJobDialog.module.css';

interface LabelRow {
  key: number;
  name: string;
  color: string;
}

export interface LabelErrors {
  labels?: string;
  video?: string;
}

/** The rules for a new job's labels and video; the same wording the old dialog used. */
export function validateNewJob(labels: Array<{ name: string }>, file: File | null): LabelErrors {
  const errors: LabelErrors = {};
  const names = labels.map((label) => label.name.trim());
  if (labels.length < 1) errors.labels = 'Add at least one label.';
  else if (names.some((name) => !name)) errors.labels = 'Every label needs a name.';
  else if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) errors.labels = 'Label names must be unique.';
  if (!file) errors.video = 'Choose a video to upload.';
  return errors;
}

function sizeText(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

let nextKey = 1;
const newRow = (index: number, palette?: readonly string[]): LabelRow => ({ key: nextKey++, name: '', color: nextPaletteColor(index, palette) });

/**
 * Create a job: name the labels, pick the video, and the video uploads in blocks straight
 * to storage while this dialog shows progress. A failed upload keeps the new (draft) job,
 * so "Try again" resumes it instead of making another one.
 */
export function CreateJobDialog({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const upload = useVideoUpload();
  const palette = usePreferences().classPalette;
  const [labels, setLabels] = useState<LabelRow[]>(() => [newRow(0, palette)]);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<LabelErrors>({});
  const [jobId, setJobId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const createJob = useMutation({
    mutationFn: async () =>
      (await api.POST('/api/v1/jobs', { body: { classes: labels.map((l) => ({ name: l.name.trim(), color: l.color })) } })).data!,
  });

  const working = createJob.isPending || upload.state.phase === 'uploading' || upload.state.phase === 'verifying';

  async function submit() {
    const found = validateNewJob(labels, file);
    setErrors(found);
    if (found.labels || found.video || !file) return;
    let id = jobId;
    if (!id) {
      const created = await createJob.mutateAsync().catch(() => null);
      if (!created) return; // the failure is already shown as a toast
      id = created.jobId;
      setJobId(id);
    }
    const ok = await upload.start(id, file);
    void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
    if (ok) {
      onClose();
      void navigate({ to: '/jobs/$jobId/annotate', params: { jobId: id } });
    }
  }

  function choose(picked: File | undefined) {
    if (!picked) return;
    setFile(picked);
    setErrors((e) => ({ ...e, video: undefined }));
    upload.reset();
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files[0]);
  }

  const state = upload.state;
  return (
    <Modal
      title="New job"
      dismissible={!working}
      onClose={onClose}
      footer={
        <>
          {state.phase === 'uploading' || state.phase === 'verifying' ? (
            <Button onClick={upload.cancel}>Cancel upload</Button>
          ) : (
            <Button onClick={onClose} disabled={working}>
              {jobId ? 'Close' : 'Cancel'}
            </Button>
          )}
          <Button variant="primary" busy={working} onClick={() => void submit()}>
            {state.phase === 'error' || state.phase === 'idle' && jobId ? 'Try again' : 'Create job'}
          </Button>
        </>
      }
    >
      <fieldset className={styles.section} disabled={working || Boolean(jobId)}>
        <legend>Labels</legend>
        {labels.map((row, index) => (
          <div key={row.key} className={styles.row}>
            <input
              type="color"
              aria-label={`Colour for label ${index + 1}`}
              value={row.color}
              onChange={(e) => setLabels((all) => all.map((r) => (r.key === row.key ? { ...r, color: e.target.value } : r)))}
            />
            <input
              aria-label={`Label ${index + 1} name`}
              placeholder="Label name"
              value={row.name}
              onChange={(e) => {
                setLabels((all) => all.map((r) => (r.key === row.key ? { ...r, name: e.target.value } : r)));
                setErrors((prev) => ({ ...prev, labels: undefined }));
              }}
            />
            <Button
              variant="ghost"
              aria-label={`Remove label ${index + 1}`}
              onClick={() => setLabels((all) => all.filter((r) => r.key !== row.key))}
            >
              ×
            </Button>
          </div>
        ))}
        <Button onClick={() => setLabels((all) => [...all, newRow(all.length, palette)])}>Add label</Button>
        {errors.labels ? <p role="alert" className={styles.error}>{errors.labels}</p> : null}
      </fieldset>

      <section className={styles.section}>
        <h3 className={styles.heading}>Video</h3>
        <div
          className={`${styles.drop} ${dragging ? styles.dragging : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <input
            ref={picker}
            type="file"
            accept="video/*"
            aria-label="Video file"
            className="visually-hidden"
            onChange={(e) => choose(e.target.files?.[0])}
          />
          {file ? (
            <span>
              {file.name} <span className={styles.muted}>({sizeText(file.size)})</span>
            </span>
          ) : (
            <span className={styles.muted}>Drop a video here</span>
          )}
          <Button disabled={working} onClick={() => picker.current?.click()}>
            Choose file
          </Button>
        </div>
        {errors.video ? <p role="alert" className={styles.error}>{errors.video}</p> : null}
        {state.phase === 'uploading' ? (
          <ProgressBar percent={(100 * state.sent) / Math.max(1, state.total)} label={`Uploading ${sizeText(state.sent)} of ${sizeText(state.total)}`} />
        ) : null}
        {state.phase === 'verifying' ? <ProgressBar percent={100} label="Checking the video…" /> : null}
        {state.phase === 'error' ? <p role="alert" className={styles.error}>{state.message}</p> : null}
      </section>
    </Modal>
  );
}
