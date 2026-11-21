import { Modal } from '@/shared/ui/Modal.tsx';
import { DatasetBrowser } from './DatasetBrowser.tsx';

/** A job's dataset as a tree with file previews, in a dialog. */
export function ExportDatasetDialog({ jobId, name, onClose }: { jobId: string; name: string; onClose: () => void }) {
  return (
    <Modal title={`Export dataset — ${name}`} size="wide" onClose={onClose}>
      <DatasetBrowser jobId={jobId} name={name} />
    </Modal>
  );
}
