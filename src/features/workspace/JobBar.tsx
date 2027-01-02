import { useId } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { JobMenu } from '@/features/jobs/JobMenu.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import { DISPLAY_STEPS, displayState, lockedReason, type DisplayStep, type Place } from './displaySteps.ts';
import { useCurrentNextAction } from './nextAction.tsx';
import type { Workflow } from './workflow.ts';
import './JobBar.css';

interface Props {
  jobId: string;
  workflow: Workflow;
  /** The page in view. */
  place: Place | null;
  /** True while the annotate page has unsaved edits: later steps wait until they are saved. */
  unsaved?: boolean;
  /** The job's name, for its "..." menu. */
  name: string;
  /** Whether the job has a video: the menu offers Export files only then. */
  hasVideo: boolean;
}

/**
 * The one bar at the top of a job: back to Jobs, the three steps in the middle with what the server reports for each, and the button to
 * the next step on the right. Everything about the steps comes from the server's workflow; nothing about them is kept in the browser.
 */
export function JobBar({ jobId, workflow, place, unsaved = false, name, hasVideo }: Props) {
  const navigate = useNavigate();
  const next = useCurrentNextAction();

  return (
    <header className="job-bar">
      <span className="job-bar-left">
        <IconButton label="Back to Jobs" onClick={() => void navigate({ to: '/jobs', search: { status: 'all', q: '' } })}>
          <ArrowLeft />
        </IconButton>
        <JobMenu jobId={jobId} name={name} hasVideo={hasVideo} />
      </span>
      <nav className="job-bar-steps" aria-label="Workflow steps">
        {DISPLAY_STEPS.map((step, index) => (
          <StepButton key={step.label} step={step} index={index} jobId={jobId} workflow={workflow} place={place} unsaved={unsaved} />
        ))}
      </nav>

      <div className="job-bar-right">
        {next ? (
          next.disabled && next.reason ? (
            <Tooltip content={next.reason}>
              <span tabIndex={0}>
                <Button variant="primary" disabled trailingIcon={<ArrowRight />}>
                  {next.label}
                </Button>
              </span>
            </Tooltip>
          ) : (
            <Button variant="primary" disabled={next.disabled} trailingIcon={<ArrowRight />} onClick={next.onClick}>
              {next.label}
            </Button>
          )
        ) : null}
      </div>
    </header>
  );
}

/**
 * One step of the strip. A locked step stays focusable (aria-disabled, not disabled) and says why it is locked:
 * the reason is a tooltip on hover and keyboard focus, and the same words as the step's accessible description.
 */
function StepButton({ step, index, jobId, workflow, place, unsaved }: { step: DisplayStep; index: number; jobId: string; workflow: Workflow; place: Place | null; unsaved: boolean }) {
  const navigate = useNavigate();
  const state = displayState(step, workflow, place);
  const locked = state.locked || (unsaved && index > 0);
  const reason = locked ? lockedReason(step.step, workflow, unsaved) : null;
  const descriptionId = useId();
  const count = step.count(workflow);
  const classes = ['job-step', state.active ? 'active' : '', state.completed ? 'done' : '', state.attention ? 'attention' : '', locked ? 'locked' : '']
    .filter(Boolean)
    .join(' ');
  const button = (
    <button
      type="button"
      className={classes}
      aria-current={state.active ? 'step' : undefined}
      aria-label={`Step ${index + 1}: ${step.label}${count ? `, ${count}` : ''}`}
      aria-disabled={locked || undefined}
      aria-describedby={reason ? descriptionId : undefined}
      title={locked ? undefined : count ? `${step.label}: ${count}` : step.label}
      onClick={() => {
        if (locked || state.active) return;
        void navigate({ to: step.entry, params: { jobId } });
      }}
    >
      <span className="job-step-number">{state.completed ? <Check aria-hidden="true" /> : index + 1}</span>
      <span className="job-step-label">{step.label}</span>
      {count ? <em>{count}</em> : null}
    </button>
  );
  return (
    <span className="job-step-wrap">
      {reason ? <Tooltip content={reason}>{button}</Tooltip> : button}
      {reason ? <span id={descriptionId} className="visually-hidden">{reason}</span> : null}
      {index < DISPLAY_STEPS.length - 1 ? <span className="job-step-connector" aria-hidden="true" /> : null}
    </span>
  );
}
