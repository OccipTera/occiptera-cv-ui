import { useNavigate } from '@tanstack/react-router';
import { useLayoutEffect, useRef, useState } from 'react';
import { getDatasetPath, useDatasetPaths, type DatasetPathId } from '@/features/dataset/datasetPaths.ts';
import { DISPLAY_STEPS, displayState, type Place } from './displaySteps.ts';
import type { Workflow } from './workflow.ts';

interface Props {
  jobId: string;
  workflow: Workflow;
  /** The page in view. */
  place: Place | null;
  /** The dataset path in view (train, export, ...), when the Use dataset step is open on one. */
  activePath: DatasetPathId | null;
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

function ForkIcon() {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" strokeWidth="3" {...ICON}>
      <path d="M6 4l6 8 6-8M12 12v8" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 16 16" width="10" height="10" strokeWidth="1.6" {...ICON}>
      <path d="M5 7V5a3 3 0 0 1 6 0v2" />
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
    </svg>
  );
}

function UnlockIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" strokeWidth="1.6" {...ICON}>
      <path d="M11 7V5a3 3 0 0 0-5.8-1" />
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
    </svg>
  );
}

/**
 * The horizontal workflow strip under the top bar, as in the first client: four numbered steps
 * (a check once done, a dimmed lock until reachable) joined by lines; the last one, Use dataset,
 * opens branches for the paths you keep open (Train, Export, ...).
 */
export function StepStrip({ jobId, workflow, place, activePath, unsaved = false }: Props) {
  const navigate = useNavigate();
  const lockedPaths = useDatasetPaths((s) => s.locked[jobId]) ?? [];
  const unlock = useDatasetPaths((s) => s.unlock);
  const pathNodes = activePath && !lockedPaths.includes(activePath) ? [...lockedPaths, activePath] : [...lockedPaths];
  const stepsEl = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<{ d: string; width: number; height: number }[]>([]);

  // Curved lines from the Use dataset step to each open path.
  useLayoutEffect(() => {
    const root = stepsEl.current;
    const source = root?.querySelector('.fork-has-paths');
    const targets = root ? Array.from(root.querySelectorAll('.dataset-path-item')) : [];
    if (!root || !source || targets.length === 0) {
      setLines([]);
      return;
    }
    const draw = () => {
      const bounds = root.getBoundingClientRect();
      if (bounds.width === 0 || bounds.height === 0) return;
      const from = source.getBoundingClientRect();
      const startX = from.right - bounds.left;
      const startY = from.top + from.height / 2 - bounds.top;
      setLines(
        targets.map((target) => {
          const to = target.getBoundingClientRect();
          const endX = to.left - bounds.left;
          const endY = to.top + to.height / 2 - bounds.top;
          const bend = Math.max(24, (endX - startX) * 0.52);
          return { d: `M ${startX} ${startY} C ${startX + bend} ${startY}, ${endX - bend} ${endY}, ${endX} ${endY}`, width: bounds.width, height: bounds.height };
        }),
      );
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(draw);
    observer.observe(root);
    return () => observer.disconnect();
  }, [pathNodes.join(','), place]); // eslint-disable-line react-hooks/exhaustive-deps

  function goToPath(id: DatasetPathId) {
    if (id === 'train') void navigate({ to: '/jobs/$jobId/train', params: { jobId } });
    else void navigate({ to: '/jobs/$jobId/option/$pathId', params: (prev) => ({ ...prev, jobId, pathId: id }) });
  }

  return (
    <nav className="step-strip" aria-label="Workflow steps">
      <div className="step-strip-steps" ref={stepsEl}>
        <svg className="step-strip-branch-lines" aria-hidden="true" {...(lines[0] ? { viewBox: `0 0 ${lines[0].width} ${lines[0].height}`, width: lines[0].width, height: lines[0].height } : {})}>
          {lines.map((line) => (
            <path key={line.d} d={line.d} className="step-strip-branch-line" />
          ))}
        </svg>
        <div className="step-strip-main">
          {DISPLAY_STEPS.map((step, index) => {
            const state = displayState(step, workflow, place);
            const locked = state.locked || (unsaved && index > 0);
            const forkWithPaths = step.fork && pathNodes.length > 0;
            const classes = [
              'step-strip-item',
              step.fork ? 'fork' : '',
              state.active ? 'active' : '',
              state.completed ? 'completed' : '',
              state.attention ? 'attention' : '',
              locked ? 'locked' : '',
              forkWithPaths ? 'fork-has-paths' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <span key={step.label} style={{ display: 'contents' }}>
                <button
                  type="button"
                  className={classes}
                  aria-current={state.active ? 'step' : undefined}
                  aria-disabled={locked || undefined}
                  title={state.attention ? 'The quality check flagged frames that still need a look' : step.label}
                  onClick={() => {
                    if (locked) return;
                    // Opening the step you are on does nothing, except the fork, which goes back to its hub.
                    if (state.active && !(step.fork && place !== 'dataset')) return;
                    void navigate({ to: step.entry, params: { jobId } });
                  }}
                >
                  <span className="step-strip-number">{state.completed ? <CheckIcon /> : step.fork ? <ForkIcon /> : index + 1}</span>
                  <span className="step-strip-label">{step.label}</span>
                </button>
                {index < DISPLAY_STEPS.length - 1 ? <span className="step-strip-connector" aria-hidden="true" /> : null}
              </span>
            );
          })}
        </div>
        {pathNodes.length > 0 ? (
          <div className="step-strip-branch-group">
            <div className="step-strip-paths" aria-label="Use dataset paths">
              {pathNodes.map((id) => {
                const path = getDatasetPath(id);
                if (!path) return null;
                const locked = lockedPaths.includes(id);
                const active = id === activePath;
                return (
                  <div className="step-strip-path-row" key={id}>
                    <button
                      type="button"
                      className={`step-strip-item dataset-path-item${active ? ' active' : ''}${locked ? ' pinned' : ''}`}
                      aria-current={active ? 'step' : undefined}
                      aria-label={`${path.title}${locked ? ', locked' : ''}`}
                      title={`${path.title}${locked ? ' (locked)' : ''}`}
                      onClick={() => !active && goToPath(id)}
                    >
                      {locked ? <LockIcon /> : <UnlockIcon />}
                      <span className="step-strip-label">{path.title}</span>
                    </button>
                    <button
                      type="button"
                      className="dataset-path-remove"
                      aria-label={`Unlock and remove ${path.title}`}
                      title={`Unlock and remove ${path.title}`}
                      onClick={() => {
                        unlock(jobId, id);
                        if (active) void navigate({ to: '/jobs/$jobId/dataset', params: { jobId } });
                      }}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    </nav>
  );
}
