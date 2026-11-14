import { useNavigate, useParams } from '@tanstack/react-router';
import { Button } from '@/shared/ui/Button.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { getDatasetPath, MAX_LOCKED_DATASET_PATHS, useDatasetPaths, type DatasetPathId } from './datasetPaths.ts';

/** "Lock step" keeps the current path open in the step strip (up to three), so it is still there when you come back to Use dataset. */
export function DatasetPathLockControl({ jobId, pathId }: { jobId: string; pathId: DatasetPathId }) {
  const locked = useDatasetPaths((s) => s.locked[jobId]) ?? [];
  const toggle = useDatasetPaths((s) => s.toggle);
  const path = getDatasetPath(pathId);
  const isLocked = locked.includes(pathId);
  const full = !isLocked && locked.length >= MAX_LOCKED_DATASET_PATHS;
  const message = `Maximum of ${MAX_LOCKED_DATASET_PATHS} steps reached. Unlock a step before locking another.`;

  return (
    <div className="dataset-path-lock">
      <span className="dataset-lock-control" title={full ? message : undefined}>
        <Button
          size="sm"
          disabled={full}
          aria-label={`${isLocked ? 'Unlock' : 'Lock'} ${path?.title ?? pathId}`}
          title={full ? message : isLocked ? 'Unlock this step so it can be replaced.' : 'Keep this step when returning to Use dataset.'}
          onClick={() => {
            if (!toggle(jobId, pathId)) toast.info(message, 'lock-limit');
          }}
        >
          {isLocked ? 'Unlock step' : 'Lock step'}
        </Button>
      </span>
      <span className="dataset-lock-count">
        {locked.length} of {MAX_LOCKED_DATASET_PATHS} steps locked
      </span>
    </div>
  );
}

/** The page for a dataset path that has no workspace yet (everything except Train): says so, and offers the way back. */
export function DatasetOptionPage() {
  const { jobId, pathId } = useParams({ strict: false }) as { jobId: string; pathId: string };
  const navigate = useNavigate();
  const path = getDatasetPath(pathId);

  return (
    <section className="view dataset-option-view">
      <div className="dataset-path-toolbar">
        <div>
          <p className="dataset-path-eyebrow">USE DATASET</p>
          <h2 className="dataset-path-title">{path?.title ?? 'Choose a dataset path'}</h2>
        </div>
        {path ? <DatasetPathLockControl jobId={jobId} pathId={path.id} /> : null}
      </div>
      <div className="panel dataset-option-empty">
        <span className="dataset-option-glyph">{path?.glyph ?? '...'}</span>
        <h3>{path?.title ?? 'No path selected'}</h3>
        <p className="muted">
          {path ? 'This step is ready to be configured. Its workspace will be added in a future update.' : 'Select an option from Use dataset to open its workspace.'}
        </p>
      </div>
      <div className="step-nav">
        <Button onClick={() => void navigate({ to: '/jobs/$jobId/dataset', params: { jobId } })}>Back to Use dataset</Button>
      </div>
    </section>
  );
}
