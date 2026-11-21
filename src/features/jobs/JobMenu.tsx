import { Copy, Ellipsis, Package, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ExportDatasetDialog } from '@/features/dataset/ExportDatasetModal.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Menu } from '@/shared/ui/Menu.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { DeleteJobDialog } from './DeleteJobDialog.tsx';
import { RenameJobDialog } from './RenameJobDialog.tsx';

/** The ⋯ menu of a job: the things you do now and then (rename, look at the files, copy the id, delete). */
export function JobMenu({ jobId, name, hasVideo }: { jobId: string; name: string; hasVideo: boolean }) {
  const [dialog, setDialog] = useState<'rename' | 'export' | 'delete' | null>(null);

  async function copyId() {
    try {
      await navigator.clipboard.writeText(jobId);
      toast.success('Job id copied.');
    } catch {
      toast.error(`Copy failed. The id is ${jobId}.`);
    }
  }

  // A job card is a link: clicks and keys in the menu (which React bubbles through its portal) must not open the job.
  return (
    <span onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <Menu
        trigger={
          <IconButton label={`More actions for ${name}`} size="sm">
            <Ellipsis />
          </IconButton>
        }
        items={[
          { label: 'Rename', icon: <Pencil />, onSelect: () => setDialog('rename') },
          ...(hasVideo ? [{ label: 'Export files', icon: <Package />, onSelect: () => setDialog('export') }] : []),
          { label: 'Copy job id', icon: <Copy />, onSelect: () => void copyId() },
          null,
          { label: 'Delete job…', icon: <Trash2 />, danger: true, onSelect: () => setDialog('delete') },
        ]}
      />
      {dialog === 'rename' ? <RenameJobDialog jobId={jobId} name={name} onClose={() => setDialog(null)} /> : null}
      {dialog === 'export' ? <ExportDatasetDialog jobId={jobId} name={name} onClose={() => setDialog(null)} /> : null}
      {dialog === 'delete' ? <DeleteJobDialog jobId={jobId} name={name} onClose={() => setDialog(null)} /> : null}
    </span>
  );
}
