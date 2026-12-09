import { useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { jobKeys } from '@/features/jobs/queries.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { useVideoUpload } from './useVideoUpload.ts';
import styles from './ContinueUpload.module.css';

/**
 * For a job whose video never finished uploading (the tab was closed, the connection dropped).
 * A browser cannot remember a file between visits, so the person picks the same video again; the
 * server knows which blocks of it already arrived, and only the rest is sent.
 */
export function ContinueUpload({ jobId }: { jobId: string }) {
  const queryClient = useQueryClient();
  const upload = useVideoUpload();
  const picker = useRef<HTMLInputElement>(null);
  const { state } = upload;
  const working = state.phase === 'uploading' || state.phase === 'verifying';

  async function choose(file: File | undefined) {
    if (!file) return;
    const { ok } = await upload.start(jobId, file);
    if (ok) {
      void queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });
    }
  }

  return (
    <div className={styles.panel} aria-label="Continue the upload">
      <h3>This job has no video yet</h3>
      <p>
        The upload did not finish. Choose the same video file again to carry on; what already arrived is not sent twice.
      </p>
      <input
        ref={picker}
        type="file"
        accept="video/*"
        hidden
        data-testid="continue-picker"
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {working ? (
        <>
          <ProgressBar
            percent={state.phase === 'uploading' ? (state.sent / Math.max(1, state.total)) * 100 : 100}
            label={state.phase === 'uploading' ? 'Uploading…' : 'Checking the video…'}
          />
          <Button onClick={upload.cancel}>Cancel upload</Button>
        </>
      ) : (
        <Button variant="primary" onClick={() => picker.current?.click()}>
          {state.phase === 'error' ? 'Try again' : 'Choose the video'}
        </Button>
      )}
      {state.phase === 'error' ? (
        <p role="alert" className={styles.error}>
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
