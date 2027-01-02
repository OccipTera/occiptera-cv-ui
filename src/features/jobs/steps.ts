/** The API's step words for the jobs list, in the order the filter strip draws them. A job is in exactly one. */
export const STEP_ORDER = ['needs_video', 'needs_boxes', 'ready_to_track', 'tracking', 'to_review', 'ready_to_publish', 'published'] as const;

export type StepWord = (typeof STEP_ORDER)[number];

/** The word each filter carries, as the mock draws it. */
export const STEP_LABELS: Record<StepWord, string> = {
  needs_video: 'Needs a video',
  needs_boxes: 'Needs boxes',
  ready_to_track: 'Ready to track',
  tracking: 'Tracking',
  to_review: 'To review',
  ready_to_publish: 'Ready to publish',
  published: 'Published',
};

/** Old address values open the nearest new filter; failed, cancelled and anything unknown open All jobs. */
const LEGACY: Record<string, string> = {
  progress: 'tracking',
  completed: 'published',
  draft: 'needs_boxes',
  failed: 'all',
  cancelled: 'all',
};

export function isStepWord(value: string): value is StepWord {
  return (STEP_ORDER as readonly string[]).includes(value);
}

/** The filter an address names: `all` or a step word; an old or unknown value opens the nearest new filter. */
export function normalizeStatus(raw: string | undefined): string {
  if (raw === undefined || raw === '') return 'all';
  if (raw === 'all' || isStepWord(raw)) return raw;
  return LEGACY[raw] ?? 'all';
}

/** How full each of the three bars (Annotate, Track, Review) is for a step: done steps full, the step in progress at the live percent, the rest empty. */
export function stepSegments(step: string | null | undefined, percent: number): number[] {
  const fills: Record<StepWord, number[]> = {
    needs_video: [0, 0, 0],
    needs_boxes: [0, 0, 0],
    ready_to_track: [100, 0, 0],
    tracking: [100, -1, 0],
    to_review: [100, 100, 0],
    ready_to_publish: [100, 100, 100],
    published: [100, 100, 100],
  };
  const fill = step != null && isStepWord(step) ? fills[step] : null;
  if (!fill) return [0, 0, 0];
  return fill.map((width) => (width === -1 ? percent : width));
}

/** Where a step's next-step button goes: the job itself, one of its three steps, Review with the publish dialog, or the published dataset. */
export type NextTarget =
  | { label: string; to: '/jobs/$jobId'; params: { jobId: string }; search?: Record<string, never> }
  | { label: string; to: '/jobs/$jobId/annotate'; params: { jobId: string }; search?: Record<string, never> }
  | { label: string; to: '/jobs/$jobId/track'; params: { jobId: string }; search?: Record<string, never> }
  | { label: string; to: '/jobs/$jobId/review'; params: { jobId: string }; search?: { publish?: boolean } }
  | { label: string; to: '/datasets/$datasetId'; params: { datasetId: string }; search?: { version?: string } };

/** The button that names the next step, from the card's step. Null while an upload runs in this tab, and for a step the app does not know. */
export function nextStepFor(card: { jobId: string; step?: string | null; published?: { datasetId: string; versionId: string } | null }, uploading: boolean): NextTarget | null {
  if (uploading) return null;
  const step = card.step;
  if (step == null || !isStepWord(step)) return null;
  const params = { jobId: card.jobId };
  switch (step) {
    case 'needs_video':
      return { label: 'Choose video', to: '/jobs/$jobId', params };
    case 'needs_boxes':
      return { label: 'Annotate', to: '/jobs/$jobId/annotate', params };
    case 'ready_to_track':
      return { label: 'Track', to: '/jobs/$jobId/track', params };
    case 'tracking':
      return { label: 'Open', to: '/jobs/$jobId', params };
    case 'to_review':
      return { label: 'Review', to: '/jobs/$jobId/review', params };
    case 'ready_to_publish':
      return { label: 'Publish', to: '/jobs/$jobId/review', params, search: { publish: true } };
    case 'published':
      return card.published ? { label: 'Open dataset', to: '/datasets/$datasetId', params: { datasetId: card.published.datasetId }, search: { version: card.published.versionId } } : { label: 'Open', to: '/jobs/$jobId', params };
  }
}
