import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useApi, useServices } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { meOptions, meKeys } from './queries.ts';
import styles from './UserMenu.module.css';

/**
 * Who is signed in, with Profile and Sign out. A failed `/me` shows a quiet notice; it
 * never signs anyone out (the old client did, on any error).
 */
export function UserMenu() {
  const api = useApi();
  const { session } = useServices();
  const me = useQuery(meOptions(api));
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);

  if (me.isError) return <span className={styles.notice} title="Your profile could not be loaded">Profile unavailable</span>;
  if (!me.data) return null;

  return (
    <div className={styles.menu}>
      <button type="button" className={styles.trigger} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {me.data.displayName}
      </button>
      {open ? (
        <ul role="menu" className={styles.items}>
          <li role="none">
            <button role="menuitem" type="button" onClick={() => { setOpen(false); setEditing(true); }}>
              Profile
            </button>
          </li>
          {session ? (
            <li role="none">
              <button role="menuitem" type="button" onClick={() => void session.signOut()}>
                Sign out
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
      {editing ? <ProfileDialog name={me.data.displayName} onClose={() => setEditing(false)} /> : null}
    </div>
  );
}

function ProfileDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(name);
  const save = useMutation({
    mutationFn: async (displayName: string) => (await api.PATCH('/api/v1/me', { body: { displayName } })).data!,
    onSuccess: (updated) => {
      queryClient.setQueryData(meKeys.me, updated);
      toast.success('Name updated.');
      onClose();
    },
  });
  const trimmed = value.trim();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (trimmed && trimmed !== name) save.mutate(trimmed);
  }

  return (
    <Modal
      title="Your profile"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={!trimmed || trimmed === name} onClick={() => save.mutate(trimmed)}>
            Save
          </Button>
        </>
      }
    >
      <form onSubmit={submit}>
        <label>
          Display name
          <input value={value} maxLength={200} onChange={(event) => setValue(event.target.value)} />
        </label>
      </form>
    </Modal>
  );
}
