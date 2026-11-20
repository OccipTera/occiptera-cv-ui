import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { FixPage } from '@/features/fix/FixPage.tsx';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { parseWorkflow } from '@/features/workspace/workflow.ts';
import { Button } from '@/shared/ui/Button.tsx';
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

  const show = (next: ReviewFilter) => void navigate({ to: '/jobs/$jobId/review', params: { jobId }, search: { filter: next }, replace: true });

  return (
    <section className="view review-step" aria-label="Review step">
      <div className="btn-group" role="group" aria-label="Frames to review">
        <Button className="btn-toggle" aria-pressed={filter === 'flagged'} onClick={() => show('flagged')}>
          Flagged{workflow.flaggedPending > 0 ? ` (${workflow.flaggedPending})` : ''}
        </Button>
        <Button className="btn-toggle" aria-pressed={filter === 'all'} onClick={() => show('all')}>
          All frames
        </Button>
      </div>
      <div className="review-step-body">{filter === 'flagged' ? <FixPage embedded /> : <FrameReview />}</div>
      {filter === 'flagged' ? (
        <div className="step-nav">
          <Button className="next-button-back" onClick={() => void navigate({ to: '/jobs/$jobId/track', params: { jobId } })}>
            Back
          </Button>
          <Button variant="primary" className="next-button" title="Continue to Publish" onClick={() => void navigate({ to: '/jobs/$jobId/publish', params: { jobId } })}>
            Continue to Publish
          </Button>
        </div>
      ) : null}
    </section>
  );
}
