import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { useNextAction } from '@/features/workspace/nextAction.tsx';
import { parseWorkflow } from '@/features/workspace/workflow.ts';
import { PublishDialog } from './PublishPage.tsx';

/**
 * Publish is the Review step's next action: the button sits where Continue sits on the other steps, and opens the publish dialog. The old
 * Publish address (and a link that asks for it) opens Review with the dialog already open. The label counts what still blocks a publish.
 * Returns the dialog to render (or null).
 */
export function usePublishAction(jobId: string): ReactNode {
  const api = useApi();
  const navigate = useNavigate();
  const asked = (useSearch({ strict: false }) as { publish?: unknown }).publish;
  const [open, setOpen] = useState(asked === true || asked === 'true' || asked === 1);
  const left = parseWorkflow(useQuery(workspaceOptions(api, jobId)).data?.workflow).publishBlockers.length;

  useNextAction({ label: left > 0 ? `Publish · ${left} left` : 'Publish', onClick: () => setOpen(true) });

  function close() {
    setOpen(false);
    if (asked) void navigate({ to: '/jobs/$jobId/review', params: { jobId }, search: (prev: Record<string, unknown>) => ({ ...prev, publish: undefined }), replace: true } as never);
  }
  return open ? <PublishDialog jobId={jobId} onClose={close} /> : null;
}
