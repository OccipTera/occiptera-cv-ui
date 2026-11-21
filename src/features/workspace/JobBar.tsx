import { useNavigate } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { Button } from '@/shared/ui/Button.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import { DISPLAY_STEPS, displayState, type Place } from './displaySteps.ts';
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
}

/**
 * The one bar at the top of a job: back to Jobs, the three steps in the middle with what the server reports for each, and the button to
 * the next step on the right. Everything about the steps comes from the server's workflow; nothing about them is kept in the browser.
 */
export function JobBar({ jobId, workflow, place, unsaved = false }: Props) {
  const navigate = useNavigate();
  const next = useCurrentNextAction();

  return (
    <header className="job-bar">
      <IconButton label="Back to Jobs" onClick={() => void navigate({ to: '/jobs', search: { status: 'all', q: '' } })}>
        <ArrowLeft />
      </IconButton>
      <nav className="job-bar-steps" aria-label="Workflow steps">
        {DISPLAY_STEPS.map((step, index) => {
          const state = displayState(step, workflow, place);
          const locked = state.locked || (unsaved && index > 0);
          const count = step.count(workflow);
          const classes = ['job-step', state.active ? 'active' : '', state.completed ? 'done' : '', state.attention ? 'attention' : '', locked ? 'locked' : '']
            .filter(Boolean)
            .join(' ');
          return (
            <span key={step.label} className="job-step-wrap">
              <button
                type="button"
                className={classes}
                aria-current={state.active ? 'step' : undefined}
                aria-label={`Step ${index + 1}: ${step.label}${count ? `, ${count}` : ''}`}
                aria-disabled={locked || undefined}
                title={count ? `${step.label}: ${count}` : step.label}
                onClick={() => {
                  if (locked || state.active) return;
                  void navigate({ to: step.entry, params: { jobId } });
                }}
              >
                <span className="job-step-number">{state.completed ? <Check aria-hidden="true" /> : index + 1}</span>
                <span className="job-step-label">{step.label}</span>
                {count ? <em>{count}</em> : null}
              </button>
              {index < DISPLAY_STEPS.length - 1 ? <span className="job-step-connector" aria-hidden="true" /> : null}
            </span>
          );
        })}
      </nav>

      <div className="job-bar-right">
        {place === 'annotate' ? <span className="job-bar-save">{unsaved ? 'Unsaved changes' : 'Saved'}</span> : null}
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
