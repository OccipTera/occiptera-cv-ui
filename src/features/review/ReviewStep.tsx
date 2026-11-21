import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { FixPage } from '@/features/fix/FixPage.tsx';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { useNextAction } from '@/features/workspace/nextAction.tsx';
import { parseWorkflow } from '@/features/workspace/workflow.ts';
import { Flag } from 'lucide-react';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { FrameReview } from './ReviewPage.tsx';

export type ReviewFilter = 'flagged' | 'all';

/**
 * The Review step. One page with two views of the same frames: the Flagged ones the quality check wants a decision on
 * (accept, ignore, mark an object not visible, or re-anchor from a better box), and All frames, a walk through every frame
 * to correct a box or leave a frame out. It opens on Flagged while any frame still needs a decision.
 */
export function ReviewPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { filter?: ReviewFilter };
  const workflow = parseWorkflow(useQuery(workspaceOptions(api, jobId)).data?.workflow);
  const filter: ReviewFilter = search.filter ?? (workflow.flaggedPending > 0 ? 'flagged' : 'all');

  useNextAction(filter === 'flagged' ? { label: 'Continue to Publish', onClick: () => void navigate({ to: '/jobs/$jobId/publish', params: { jobId } }) } : null);

  const show = (next: ReviewFilter) => void navigate({ to: '/jobs/$jobId/review', params: { jobId }, search: { filter: next }, replace: true });

  const filterControl = (
    <Segmented
      label="Frames to review"
      value={filter}
      onChange={show}
      segments={[
        { value: 'flagged', label: 'Flagged', icon: <Flag />, ...(workflow.flaggedPending > 0 ? { count: workflow.flaggedPending } : {}) },
        { value: 'all', label: 'All frames' },
      ]}
    />
  );

  return (
    <section className="view review-step" aria-label="Review step">
      <div className="review-step-body">{filter === 'flagged' ? <FixPage embedded lead={filterControl} /> : <FrameReview lead={filterControl} />}</div>
    </section>
  );
}
