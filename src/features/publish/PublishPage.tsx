import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight, CircleCheck, Package, TriangleAlert } from 'lucide-react';
import { useRef, useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { jobKeys, workspaceOptions } from '@/features/jobs/queries.ts';
import { STEP_LABELS } from '@/features/jobs/paths.ts';
import { libraryKeys } from '@/features/library/queries.ts';
import { versionsKey, versionsOptions } from './versions.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { Field, TextInput } from '@/shared/ui/Field.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { RadioCards } from '@/shared/ui/RadioCards.tsx';
import { Slider } from '@/shared/ui/Slider.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { isApiError } from '@/shared/api/problem.ts';
import './PublishPage.css';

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
 * Publishing, which ends a job: a dialog opened from the Review step. It holds the checklist of what blocks a publish (with a link to
 * the step that fixes each blocker), which dataset it goes to, the version's name and notes, the train/validation split, and the
 * publish button. After a publish it says what it was published as and links to the dataset, where it is used.
 */
export function PublishDialog({ jobId, onClose }: { jobId: string; onClose: () => void }) {
  const api = useApi();
  const queryClient = useQueryClient();

  const workspace = useQuery(workspaceOptions(api, jobId)).data;
  const frameTotal = (workspace?.video as { frameCount?: number | null } | undefined)?.frameCount ?? null;
  const labelNames = ((workspace?.classes ?? []) as Array<{ name: string }>).map((c) => c.name);
  const objectTotal = ((workspace?.objects ?? []) as unknown[]).length;
  const versions = useQuery(versionsOptions(api, jobId));
  const check = useQuery({
    queryKey: ['publish-check', jobId],
    queryFn: async ({ signal }) => (await api.GET('/api/v1/jobs/{job_id}/publish-check', { params: { path: { job_id: jobId } }, signal })).data!,
    // What blocks a publish changes on other pages: read it again whenever this page opens.
    refetchOnMount: 'always',
  });

  const items = versions.data?.items ?? [];
  const newest = items[0] ?? null;
  const nextNumber = (newest?.number ?? 0) + 1;
  const draftChangedSince = versions.data?.draftChangedSince ?? false;

  // A build waiting or running for this job: the dialog says so when it is opened again.
  const inFlight = items.find((v) => v.state === 'publishing' || v.state === 'queued') ?? null;

  // The checklist comes from the server's publish-check; the workflow carries the same shape.
  const blockers = check.data?.blockers ?? [];
  const ready = check.data?.ready ?? false;

  // Form values.
  const [name, setName] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [split, setSplit] = useState(String(SPLIT_DEFAULT));

  // Which dataset it goes to: the job's own (as its next version), or a new one with a name. The first publish always makes one.
  const ownDataset = newest?.datasetId ? { id: newest.datasetId, name: newest.datasetName ?? 'this dataset' } : null;
  const [where, setWhere] = useState<'same' | 'new'>('same');
  const [datasetName, setDatasetName] = useState('');
  const makesNew = !ownDataset || where === 'new';
  const target = makesNew ? (datasetName.trim() ? { newDataset: datasetName.trim() } : {}) : { dataset: ownDataset.id };
  const needsName = Boolean(ownDataset) && where === 'new' && !datasetName.trim();
  const nameValue = name ?? (makesNew ? 'v1' : `v${nextNumber}`);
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
          body: { name: nameValue, notes, target, split: { val: splitNum / 100 } },
        })
      ).data!;
    },
    onSuccess: async (version) => {
      attemptKey.current = null;
      void queryClient.invalidateQueries({ queryKey: versionsKey(jobId) });
      void queryClient.invalidateQueries({ queryKey: libraryKeys.datasets });
      // The step strip reads the server's workflow: bring it up to date.
      await queryClient.invalidateQueries({ queryKey: jobKeys.workspace(jobId) });
      // The build runs in the background: say so, and let go of the dialog so the person can keep working.
      const label = version.datasetName ? `${version.datasetName} ` : '';
      toast.success(
        version.state === 'queued'
          ? `Queued ${label}${version.name}. It will publish when your earlier one finishes.`
          : `Publishing ${label}${version.name} in the background. Activity will tell you when it is done.`,
        `published-${version.versionId}`,
      );
      onClose();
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

  // A build in flight does not block the form: the user can queue more publishes or keep working.
  // The fields are only frozen while the request itself is in flight.
  const fieldsDisabled = publish.isPending;
  const blocked = !ready;
  const blockerTitle = blockers[0]?.message ?? null;
  const canPublish = !check.isPending && !blocked && !splitError && !needsName;
  const buttonTitle = canPublish ? undefined : check.isPending ? 'Checking…' : (blockerTitle ?? splitError ?? (needsName ? 'Name the new dataset.' : undefined));

  const footer = (
    <>
      {blockerTitle && !check.isPending && !publish.isPending ? <span className="muted publish-why">{blockerTitle}</span> : null}
      <Button onClick={onClose}>Close</Button>
      <Button variant="primary" icon={<Package />} busy={publish.isPending} disabled={!canPublish} title={buttonTitle} onClick={() => publish.mutate()}>
        Publish
      </Button>
    </>
  );

  // What the banner points at: the newest ready version from the list.
  const publishedView = newest?.state === 'ready' ? newest : null;

  return (
    <Modal title="Publish a version" size="xwide" onClose={onClose} footer={footer} loading={publish.isPending}>
    <div className="publish-page" aria-label="Publish a version">
      {inFlight ? (
        <p className="publish-banner publish-banner--pending" role="status">
          <Package aria-hidden="true" />
          <span>
            {inFlight.state === 'queued'
              ? `${inFlight.name} is queued. It publishes when your earlier one finishes; Activity will tell you.`
              : `${inFlight.name} is publishing in the background; Activity will tell you when it is done.`}
          </span>
        </p>
      ) : versions.data && publishedView && ownDataset ? (
        <p className="publish-banner" role="status">
          <CircleCheck aria-hidden="true" />
          <span>
            Published as {ownDataset.name} {publishedView.name}.{draftChangedSince ? ' The draft has changed since.' : ' Nothing has changed since.'}
          </span>
          <Link to="/datasets/$datasetId" params={{ datasetId: ownDataset.id }} search={{ version: publishedView.versionId }} onClick={onClose}>
            Open dataset
            <ArrowRight aria-hidden="true" />
          </Link>
        </p>
      ) : null}

      <div className="publish-layout">
      <div className="publish-column">
        <div className="panel publish-card" aria-label="Publish checklist">
          <h2 className="publish-card-title">Before you publish</h2>
          {check.isPending ? (
            <Skeleton shape="lines" count={3} label="Loading checklist" />
          ) : blockers.length === 0 ? (
            <p className="publish-check ok">
              <CircleCheck aria-hidden="true" />
              Everything is ready to publish.
            </p>
          ) : (
            <ul className="publish-checklist">
              {blockers.map((blocker) => {
                const step = STEP_ROUTES[blocker.step];
                return (
                  <li key={blocker.code} className="publish-check warn">
                    <TriangleAlert aria-hidden="true" />
                    <span className="publish-checklist-message">{blocker.message}</span>
                    {step ? (
                      <Link to={step.to} params={{ jobId }} className="publish-checklist-link" onClick={onClose}>
                        {step.label}
                        <ArrowRight aria-hidden="true" />
                      </Link>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="panel publish-card" aria-label="Version details">
          <h2 className="publish-card-title">Version</h2>
          <div className="publish-fields">
            {ownDataset ? (
              <div className="field">
                <span className="field-label" id="publish-to-label">
                  Publish to
                </span>
                <RadioCards
                  label="Publish to"
                  value={where}
                  onChange={(value) => !fieldsDisabled && setWhere(value as 'same' | 'new')}
                  cards={[
                    { value: 'same', title: `${ownDataset.name} (next version)`, description: 'Earlier versions stay as they are.' },
                    { value: 'new', title: 'A new dataset', description: "This job's data becomes its first version." },
                  ]}
                />
              </div>
            ) : null}
            {makesNew ? (
              <Field label="Dataset name">
                <TextInput
                  value={datasetName}
                  maxLength={80}
                  disabled={fieldsDisabled}
                  placeholder={ownDataset ? '' : 'Named after the video'}
                  onChange={(event) => setDatasetName(event.target.value)}
                />
              </Field>
            ) : null}
            <Field label="Name">
              <TextInput value={nameValue} disabled={fieldsDisabled} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Field
              label={`Validation share · ${Number.isFinite(splitNum) ? splitNum : SPLIT_DEFAULT}%`}
              hint={`${SPLIT_MIN} to ${SPLIT_MAX}% of the frames are kept for validation; the rest train.`}
              error={splitError}
            >
              <Slider
                value={Number.isFinite(splitNum) ? Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, splitNum)) : SPLIT_DEFAULT}
                min={SPLIT_MIN}
                max={SPLIT_MAX}
                disabled={fieldsDisabled}
                aria-label="Validation share"
                onChange={(value) => setSplit(String(value))}
              />
            </Field>
            <Field label="Notes">
              <TextInput value={notes} disabled={fieldsDisabled} placeholder="Optional" onChange={(event) => setNotes(event.target.value)} />
            </Field>
          </div>
        </div>
      </div>

      <aside className="panel publish-card publish-summary" aria-label="What the version will contain">
        <h2 className="publish-card-title">What it will contain</h2>
        <p className="publish-figures">
          <span>
            <b>{frameTotal ?? '–'}</b> frames
          </span>
          <span>
            <b>{labelNames.length}</b> {labelNames.length === 1 ? 'label' : 'labels'}
          </span>
          <span>
            <b>{objectTotal}</b> {objectTotal === 1 ? 'object' : 'objects'}
          </span>
        </p>
        {frameTotal ? (
          <>
            <div className="publish-split" aria-hidden="true">
              <i style={{ width: `${100 - (Number.isFinite(splitNum) ? splitNum : SPLIT_DEFAULT)}%` }} />
            </div>
            <p className="muted publish-split-text">
              {Math.round(frameTotal * (1 - (Number.isFinite(splitNum) ? splitNum : SPLIT_DEFAULT) / 100))} frames to train, {Math.round(frameTotal * ((Number.isFinite(splitNum) ? splitNum : SPLIT_DEFAULT) / 100))} to validate
            </p>
          </>
        ) : null}
        {labelNames.length > 0 ? (
          <ul className="publish-labels" aria-label="Labels">
            {labelNames.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        ) : null}
        <p className="muted publish-split-text">
          Frames you left out in Review are not included. Once published, a version never changes; fixing labels makes the next version.
        </p>
      </aside>
      </div>
    </div>
    </Modal>
  );
}
