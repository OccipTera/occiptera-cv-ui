import { useNavigate } from '@tanstack/react-router';
import { DISPLAY_STEPS, displayState, type Place } from './displaySteps.ts';
import type { Workflow } from './workflow.ts';

interface Props {
  jobId: string;
  workflow: Workflow;
  /** The page in view. */
  place: Place | null;
  /** True while the annotate page has unsaved edits: later steps wait until they are saved. */
  unsaved?: boolean;
}

const ICON = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" strokeWidth="3" {...ICON}>
      <path d="M5 13l4 4L19 7" />
    </svg>
  );
}

/**
 * The horizontal workflow strip under the top bar: four numbered steps (a check once done, a dimmed lock until
 * reachable) joined by lines, each with the short count the server reports for it. Everything shown comes from the
 * server's workflow; nothing about the steps is kept in the browser.
 */
export function StepStrip({ jobId, workflow, place, unsaved = false }: Props) {
  const navigate = useNavigate();

  return (
    <nav className="step-strip" aria-label="Workflow steps">
      <div className="step-strip-steps">
        <div className="step-strip-main">
          {DISPLAY_STEPS.map((step, index) => {
            const state = displayState(step, workflow, place);
            const locked = state.locked || (unsaved && index > 0);
            const count = step.count(workflow);
            const classes = ['step-strip-item', state.active ? 'active' : '', state.completed ? 'completed' : '', state.attention ? 'attention' : '', locked ? 'locked' : '']
              .filter(Boolean)
              .join(' ');
            return (
              <span key={step.label} style={{ display: 'contents' }}>
                <button
                  type="button"
                  className={classes}
                  aria-current={state.active ? 'step' : undefined}
                  aria-disabled={locked || undefined}
                  title={count ? `${step.label}: ${count}` : step.label}
                  onClick={() => {
                    if (locked || state.active) return;
                    void navigate({ to: step.entry, params: { jobId } });
                  }}
                >
                  <span className="step-strip-number">{state.completed ? <CheckIcon /> : index + 1}</span>
                  <span className="step-strip-label">{step.label}</span>
                  {count ? <span className="step-strip-count">{count}</span> : null}
                </button>
                {index < DISPLAY_STEPS.length - 1 ? <span className="step-strip-connector" aria-hidden="true" /> : null}
              </span>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
