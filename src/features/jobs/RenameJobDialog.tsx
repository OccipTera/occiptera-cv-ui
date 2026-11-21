import { useState, type FormEvent } from 'react';
import { Button } from '@/shared/ui/Button.tsx';
import { Field, TextInput } from '@/shared/ui/Field.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { MAX_JOB_NAME, useRenameJob } from './rename.ts';

/** A small dialog to give a job another name. Enter saves, Escape cancels. */
export function RenameJobDialog({ jobId, name, onClose }: { jobId: string; name: string; onClose: () => void }) {
  const [value, setValue] = useState(name);
  const rename = useRenameJob(jobId);
  const trimmed = value.trim();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!trimmed || trimmed === name) return;
    rename.mutate(trimmed, { onSuccess: onClose });
  }

  return (
    <Modal title="Rename job" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 16 }}>
        <Field label="Job name" hint={`Up to ${MAX_JOB_NAME} characters.`}>
          <TextInput value={value} maxLength={MAX_JOB_NAME} autoFocus onChange={(event) => setValue(event.target.value)} />
        </Field>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={rename.isPending} disabled={!trimmed || trimmed === name}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}
