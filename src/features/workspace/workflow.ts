import { z } from 'zod';
import { STEPS, type Step } from '@/features/jobs/paths.ts';

/**
 * The server derives the workflow from the job's real state (plan 05): which steps are
 * done, open, running or locked. The client only reads it; there is no client-side
 * step state to drift (the old stepper's guard flags are gone).
 */
const stepState = z.enum(['done', 'available', 'running', 'locked', 'failed', 'attention']).catch('locked');

export const workflowSchema = z.object({
  steps: z.record(z.string(), stepState).catch({}),
  unlockedUpTo: z.string().catch('annotate'),
  next: z.string().nullable().optional().catch(null),
  trackingOutOfDate: z.boolean().catch(false),
});

export type Workflow = z.infer<typeof workflowSchema>;
export type StepState = z.infer<typeof stepState>;

export function parseWorkflow(raw: unknown): Workflow {
  const parsed = workflowSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : { steps: {}, unlockedUpTo: 'annotate', next: null, trackingOutOfDate: false };
}

export function stateOf(workflow: Workflow, step: Step): StepState {
  return workflow.steps[step] ?? 'locked';
}

export function isUnlocked(workflow: Workflow, step: Step): boolean {
  return step === 'annotate' || stateOf(workflow, step) !== 'locked';
}

/** Where to send someone who opened a locked step: the furthest step they may use. */
export function furthestUnlocked(workflow: Workflow): Step {
  const named = STEPS.find((step) => step === workflow.unlockedUpTo);
  if (named) return named;
  return [...STEPS].reverse().find((step) => isUnlocked(workflow, step)) ?? 'annotate';
}
