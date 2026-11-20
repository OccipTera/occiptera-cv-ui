import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobKeys } from '@/features/jobs/queries.ts';
import { STEP_LABELS } from '@/features/jobs/paths.ts';
import { versionsKey, versionsOptions } from '@/features/dataset/versions.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { isApiError } from '@/shared/api/problem.ts';

/** The step a blocker points at, and where that step lives in the job's pages. */
const STEP_ROUTES: Record<string, { to: '/jobs/$jobId/annotate' | '/jobs/$jobId/track' | '/jobs/$jobId/review'; label: string }> = {
  annotate: { to: '/jobs/$jobId/annotate', label: STEP_LABELS.annotate },
  track: { to: '/jobs/$jobId/track', label: STEP_LABELS.track },
  review: { to: '/jobs/$jobId/review', label: STEP_LABELS.review },
};

const SPLIT_MIN = 5;
const SPLIT_MAX = 45;
const SPLIT_DEFAULT = 20;

/**
 * The Publish step: the checklist of what blocks a publish (with a link to the step that fixes each
 * blocker), the version's name and notes, the train/validation split, and the publish button.
 * After a successful publish it toasts and leads to the Dataset tab.
 */
export function PublishPage() {
  const { jobId } = useParams({ strict: false }) as { jobId: string };
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const versions = useQuery(versionsOptions(api, jobId));
  const check = useQuery({
    queryKey: ['publish-check', jobId],
    queryFn: async ({ signal }) => (await api.GET('/api/v1/jobs/{job_id}/publish-check', { params: { path: { job_id: jobId } }, signal })).data!,
    // What blocks a publish changes on other pages: read it again whenever this page opens.
    refetchOnMount: 'always',
  });

  const items = versions.data?.items ?? [];
  const newest = items[0] ?? null;
  const publishing = items.find((v) => v.state === 'publishing') ?? null;
  const nextNumber = (newest?.number ?? 0) + 1;
  const draftChangedSince = versions.data?.draftChangedSince ?? false;

  // The checklist comes from the server's publish-check; the workflow carries the same shape.
  const blockers = check.data?.blockers ?? [];
  const ready = check.data?.ready ?? false;

  // Form values.
  const [name, setName] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [split, setSplit] = useState(String(SPLIT_DEFAULT));

  const nameValue = name ?? `v${nextNumber}`;
  const splitNum = Number(split);
  const splitError = !Number.isFinite(splitNum) || splitNum < SPLIT_MIN || splitNum > SPLIT_MAX ? `Enter a whole number from ${SPLIT_MIN} to ${SPLIT_MAX}.` : null;

  // One key per attempt, so retrying a request that may have arrived cannot start a second publish.
  const attemptKey = useRef<string | null>(null);
  const publish = useMutation({
    mutationFn: async () => {
      attemptKey.current ??= crypto.randomUUID();
      return (
        await api.POST('/api/v1/jobs/{job_id}/versions', {
          params: { path: { job_id: jobId }, header: { 'Idempotency-Key': attemptKey.current } },
          body: { name: nameValue, notes, split: { val: splitNum / 100 } },
        })
      ).data!;
    },
    onSuccess: async (version) => {
      attemptKey.current = null;
      void queryClient.invalidateQueries({ queryKey: versionsKey(jobId) });
      // The Dataset step opens only once the server's workflow says so: wait for the fresh one, or the route guard still sees it locked.
      await queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      toast.success(`Published ${version.name}.`, `published-${version.versionId}`);
      void navigate({ to: '/jobs/$jobId/dataset', params: { jobId } });
    },
    onError: (error) => {
      // The app-wide mutation handler toasts the error; here we only reset the key and, when the
      // server re-checked and found new blockers, re-read the checklist so it shows them.
      attemptKey.current = null;
      if (isApiError(error) && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ['publish-check', jobId] });
      }
    },
  });

  // The fields are editable until a version is publishing; the button also waits for the check and the split.
  const fieldsDisabled = Boolean(publishing) || publish.isPending;
  const blocked = !ready || Boolean(publishing);
  const blockerTitle = blockers[0]?.message ?? (publishing ? 'A version is still being published.' : null);
  const canPublish = !check.isPending && !blocked && !splitError;
  const buttonTitle = canPublish ? undefined : check.isPending ? 'Checking…' : (blockerTitle ?? splitError ?? undefined);

  return (
    <section className="view" aria-label="Publish a version">
      <div className="dataset-path-toolbar">
        <div>
          <p className="dataset-path-eyebrow">PUBLISH</p>
          <h2 className="dataset-path-title">Publish a version</h2>
        </div>
      </div>

      {versions.data && !draftChangedSince && newest ? (
        <p className="publish-banner" role="status">
          No changes since {newest.name}.
        </p>
      ) : null}

      <div className="publish-body">
        <div className="panel publish-card" aria-label="Publish checklist">
          <div className="train-card-title">Checklist</div>
          {check.isPending ? (
            <Skeleton shape="lines" count={3} label="Loading checklist" />
          ) : publishing ? (
            <p className="muted" role="status">
              Publishing {publishing.name}…
            </p>
          ) : blockers.length === 0 ? (
            <p className="muted">Everything is ready to publish.</p>
          ) : (
            <ul className="publish-checklist">
              {blockers.map((blocker) => {
                const step = STEP_ROUTES[blocker.step];
                return (
                  <li key={blocker.code} className="publish-checklist-item">
                    <span className="publish-checklist-message">{blocker.message}</span>
                    {step ? (
                      <Link to={step.to} params={{ jobId }} className="publish-checklist-link">
                        {step.label}
                      </Link>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="panel publish-card" aria-label="Version details">
          <div className="train-card-title">Version</div>
          <div className="settings-grid">
            <label className="settings-field">
              <span>Name</span>
              <input
                type="text"
                value={nameValue}
                disabled={fieldsDisabled}
                aria-label="Name"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="settings-field">
              <span>Validation share</span>
              <input
                type="number"
                inputMode="numeric"
                min={SPLIT_MIN}
                max={SPLIT_MAX}
                value={split}
                disabled={fieldsDisabled}
                aria-label="Validation share"
                aria-invalid={splitError ? true : undefined}
                onChange={(event) => setSplit(event.target.value)}
              />
              {splitError ? (
                <span role="alert" style={{ color: 'var(--danger)' }}>
                  {splitError}
                </span>
              ) : (
                <span className="muted">
                  {SPLIT_MIN} to {SPLIT_MAX}%
                </span>
              )}
            </label>
            <label className="settings-field publish-notes-field">
              <span>Notes</span>
              <input
                type="text"
                value={notes}
                disabled={fieldsDisabled}
                aria-label="Notes"
                placeholder="Optional"
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
          </div>
          <div className="train-run-actions">
            <Button
              variant="primary"
              busy={publish.isPending || Boolean(publishing)}
              disabled={!canPublish}
              title={buttonTitle}
              onClick={() => publish.mutate()}
            >
              Publish
            </Button>
            {blockerTitle && !check.isPending && !publish.isPending && !publishing ? (
              <span className="muted" style={{ alignSelf: 'center', fontSize: 13 }}>
                {blockerTitle}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
