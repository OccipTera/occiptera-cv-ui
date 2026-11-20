import { z } from 'zod';
import { STEPS, type Step } from '@/features/jobs/paths.ts';

/**
 * The server derives the workflow from the job's real state: which steps are done, open, running or locked, and the
 * counts to show on them. The client only reads it; there is no client-side step state to drift.
 */
const stepState = z.enum(['done', 'available', 'running', 'locked', 'failed', 'attention']).catch('locked');

const blocker = z.object({ code: z.string(), message: z.string(), step: z.string() });

const workflowSchema = z.object({
  steps: z.record(z.string(), stepState).catch({}),
  unlockedUpTo: z.string().catch('annotate'),
  next: z.string().nullable().optional().catch(null),
  trackingOutOfDate: z.boolean().catch(false),
  objectsTotal: z.number().catch(0),
  objectsTracked: z.number().catch(0),
  objectsToTrack: z.number().catch(0),
  flaggedPending: z.number().catch(0),
  versions: z.number().catch(0),
  draftChangedSinceVersion: z.boolean().catch(false),
  publishBlockers: z.array(blocker).catch([]),
});

export type Workflow = z.infer<typeof workflowSchema>;
type StepState = z.infer<typeof stepState>;

const EMPTY: Workflow = {
  steps: {}, unlockedUpTo: 'annotate', next: null, trackingOutOfDate: false, objectsTotal: 0, objectsTracked: 0,
  objectsToTrack: 0, flaggedPending: 0, versions: 0, draftChangedSinceVersion: false, publishBlockers: [],
};

export function parseWorkflow(raw: unknown): Workflow {
  const parsed = workflowSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : EMPTY;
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
