import { useRef } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { isFileRefusal, sizeText } from './useVideoUpload.ts';
import { useUpload, useUploadManager } from './UploadManagerProvider.tsx';
import styles from './ContinueUpload.module.css';

/** "about 12 min left": minutes from a minute up, seconds below. */
export function timeLeftText(seconds: number): string {
  if (seconds < 60) return 'less than a minute left';
  return `about ${Math.round(seconds / 60)} min left`;
}

/**
 * For a job whose video never finished uploading (the tab was closed, the connection dropped).
 * A browser cannot remember a file between visits, so the person picks the same video again; the
 * server knows which blocks of it already arrived, and only the rest is sent. The upload itself
 * runs in the app's upload manager, so leaving this page does not stop it.
 */
export function ContinueUpload({ jobId, jobName }: { jobId: string; jobName?: string }) {
  const manager = useUploadManager();
  const entry = useUpload(jobId);
  const picker = useRef<HTMLInputElement>(null);

  function choose(file: File | undefined) {
    if (!file) return;
    void manager.start(jobId, file, { jobName: jobName ?? entry?.jobName ?? `Job ${jobId}` }).finished;
  }

  const input = (
    <input
      ref={picker}
      type="file"
      accept="video/*"
      hidden
      data-testid="continue-picker"
      onChange={(event) => {
        choose(event.target.files?.[0]);
        event.target.value = '';
      }}
    />
  );

  if (entry && (entry.phase === 'starting' || entry.phase === 'uploading')) {
    return (
      <div className={styles.panel} aria-label="Continue the upload">
        <h3>Uploading the video</h3>
        <ProgressBar
          percent={(entry.sent / Math.max(1, entry.total)) * 100}
          label={`Uploading ${sizeText(entry.sent)} of ${sizeText(entry.total)}`}
          {...(entry.secondsLeft !== undefined ? { detail: timeLeftText(entry.secondsLeft) } : {})}
        />
        <Button onClick={() => manager.cancel(jobId)}>Cancel upload</Button>
        <p className={styles.note}>You can leave this page; the upload carries on while this tab is open.</p>
      </div>
    );
  }
  if (entry && (entry.phase === 'verifying' || entry.phase === 'done')) {
    return (
      <div className={styles.panel} aria-label="Continue the upload">
        <h3>Checking the video…</h3>
        <ProgressBar percent={100} label="Checking the video…" />
        <p className={styles.note}>You can leave this page; the check carries on while this tab is open.</p>
      </div>
    );
  }
  if (entry && entry.phase === 'error') {
    const canRetry = !entry.refusedAndRemoved && !isFileRefusal(entry.code);
    return (
      <div className={styles.panel} aria-label="Continue the upload">
        <h3>The upload stopped</h3>
        <p className={styles.file}>
          {entry.file.name} · {sizeText(entry.file.size)}
        </p>
        <p role="alert" className={styles.error}>
          {entry.message}
        </p>
        {input}
        <div className={styles.actions}>
          {canRetry ? (
            <Button variant="primary" onClick={() => void manager.retry(jobId)}>
              Try again
            </Button>
          ) : null}
          <Button variant={canRetry ? 'secondary' : 'primary'} onClick={() => picker.current?.click()}>
            Choose a different file
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className={styles.panel} aria-label="Continue the upload">
      <h3>This job has no video yet</h3>
      <p>The upload did not finish. Choose the same video file again to carry on; what already arrived is not sent twice.</p>
      {input}
      <Button variant="primary" onClick={() => picker.current?.click()}>
        Choose the video
      </Button>
    </div>
  );
}
