import { useState, type MouseEvent } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { DatasetBrowser } from './DatasetBrowser.tsx';

/** The "Export" button on a job card: opens the job's dataset as a tree with file previews. */
export function ExportDatasetButton({ jobId, name, onClick }: { jobId: string; name: string; onClick?: (event: MouseEvent) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        className="job-card-export"
        aria-label={`Export ${name}`}
        onClick={(event) => {
          onClick?.(event);
          setOpen(true);
        }}
      >
        Export
      </Button>
      {open ? (
        <Modal title={`Export dataset — ${name}`} size="wide" onClose={() => setOpen(false)}>
          <DatasetBrowser jobId={jobId} name={name} />
        </Modal>
      ) : null}
    </>
  );
}
