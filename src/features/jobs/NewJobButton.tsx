import { useState } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import { CreateJobDialog } from './CreateJobDialog.tsx';

export function NewJobButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        New job
      </Button>
      {open ? <CreateJobDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}
