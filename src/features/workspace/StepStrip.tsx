import { Link } from '@tanstack/react-router';
import { STEPS, STEP_LABELS, type Step } from '@/features/jobs/paths.ts';
import { isUnlocked, stateOf, type Workflow } from './workflow.ts';
import styles from './StepStrip.module.css';

interface Props {
  jobId: string;
  workflow: Workflow;
  current: Step | null;
}

/** The five steps. A locked step is shown but not a link, so it cannot be opened by mistake. */
export function StepStrip({ jobId, workflow, current }: Props) {
  return (
    <nav aria-label="Workflow steps" className={styles.strip}>
      <ol>
        {STEPS.map((step, index) => {
          const state = stateOf(workflow, step);
          const open = isUnlocked(workflow, step);
          const label = (
            <>
              <span className={styles.number}>{state === 'done' ? '✓' : index + 1}</span>
              {STEP_LABELS[step]}
            </>
          );
          return (
            <li key={step} data-state={state} aria-current={current === step ? 'step' : undefined}>
              {open ? (
                <Link to={`/jobs/$jobId/${step}` as const} params={{ jobId }} className={styles.item}>
                  {label}
                </Link>
              ) : (
                <span className={`${styles.item} ${styles.locked}`} aria-disabled="true" title="Finish the earlier steps first">
                  {label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
