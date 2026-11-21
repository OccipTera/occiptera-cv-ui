import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Package } from 'lucide-react';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { workspaceOptions } from '@/features/jobs/queries.ts';
import { parseWorkflow } from '@/features/workspace/workflow.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { PublishDialog } from './PublishPage.tsx';

/**
 * The Publish button of the Review step. It opens the publish dialog; the old Publish address (and a link that asks for it) opens
 * Review with the dialog already open. A small count says how many things still block a publish.
 */
export function PublishButton({ jobId }: { jobId: string }) {
  const api = useApi();
  const navigate = useNavigate();
  const asked = (useSearch({ strict: false }) as { publish?: unknown }).publish;
  const [open, setOpen] = useState(asked === true || asked === 'true' || asked === 1);
  const workflow = parseWorkflow(useQuery(workspaceOptions(api, jobId)).data?.workflow);
  const left = workflow.publishBlockers.length;

  function close() {
    setOpen(false);
    if (asked) void navigate({ to: '/jobs/$jobId/review', params: { jobId }, search: (prev: Record<string, unknown>) => ({ ...prev, publish: undefined }), replace: true } as never);
  }

  return (
    <>
      <Button variant="primary" size="sm" icon={<Package />} onClick={() => setOpen(true)} title={left > 0 ? `${left} ${left === 1 ? 'thing' : 'things'} left before you can publish` : 'Publish a version'}>
        Publish{left > 0 ? ` · ${left} left` : ''}
      </Button>
      {open ? <PublishDialog jobId={jobId} onClose={close} /> : null}
    </>
  );
}
