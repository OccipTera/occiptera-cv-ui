import { useState } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import { CreateJobDialog } from './CreateJobDialog.tsx';

/** "+ New job", in the page header. Opens the Create job dialog. */
export function NewJobButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" className="home-new-job" onClick={() => setOpen(true)}>
        + New job
      </Button>
      {open ? <CreateJobDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}
