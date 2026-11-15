import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useApi, useServices } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { meOptions, meKeys } from './queries.ts';

/** "Ada Lovelace" -> "AL", "ada" -> "AD". */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

/**
 * Who is signed in: a chip with the initials and name that opens Profile and Sign out. A failed
 * `/me` shows a quiet notice; it never signs anyone out.
 */
export function UserMenu() {
  const api = useApi();
  const { session } = useServices();
  const me = useQuery(meOptions(api));
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);

  // A click anywhere else closes the menu.
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [open]);

  if (me.isError) {
    return (
      <span className="backend-pill" title="Your profile could not be loaded">
        Profile unavailable
      </span>
    );
  }
  if (!me.data) return null;

  const closeAndReturnFocus = () => {
    setOpen(false);
    chip.current?.focus();
  };

  // Menu keyboard behaviour: Escape closes and returns focus to the chip; the arrows (and Home/End)
  // move between the items; Tab leaves the menu as usual.
  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeAndReturnFocus();
      return;
    }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    if (items.length === 0) return;
    const index = items.indexOf(event.target as HTMLButtonElement);
    let next: number | null = null;
    if (event.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next !== null) {
      event.preventDefault();
      items[next]!.focus();
    }
  };

  return (
    <div className="user-menu-wrap" ref={wrap} onKeyDown={open ? onMenuKeyDown : undefined}>
      <button
        ref={chip}
        type="button"
        className="user-chip"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="user-avatar" aria-hidden="true">{initials(me.data.displayName)}</span>
        <span className="user-name">{me.data.displayName}</span>
        <span className="user-caret" aria-hidden="true">▾</span>
      </button>
      {open ? (
        <div className="user-menu" role="menu">
          <button
            type="button"
            role="menuitem"
            className="user-menu-item"
            onClick={() => {
              setOpen(false);
              setEditing(true);
            }}
          >
            Profile
          </button>
          {session ? (
            <button type="button" role="menuitem" className="user-menu-item" onClick={() => void session.signOut()}>
              Sign out
            </button>
          ) : null}
        </div>
      ) : null}
      {editing ? <ProfileDialog me={me.data} onClose={() => setEditing(false)} /> : null}
    </div>
  );
}

function ProfileDialog({ me, onClose }: { me: { displayName: string; email?: string | null; status: string }; onClose: () => void }) {
  const api = useApi();
  const { session } = useServices();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(me.displayName);
  const save = useMutation({
    mutationFn: async (displayName: string) => (await api.PATCH('/api/v1/me', { body: { displayName } })).data!,
    onSuccess: (updated) => {
      queryClient.setQueryData(meKeys.me, updated);
      toast.success('Profile updated.');
    },
  });
  const trimmed = value.trim();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (trimmed && trimmed !== me.displayName) save.mutate(trimmed);
  }

  return (
    <Modal title="Your profile" onClose={onClose}>
      <form className="profile-modal" onSubmit={submit}>
        <div className="profile-row">
          <span className="profile-label">Display name</span>
          <div className="profile-field">
            <input className="profile-input" value={value} maxLength={200} aria-label="Display name" onChange={(event) => setValue(event.target.value)} />
            <Button variant="primary" busy={save.isPending} disabled={!trimmed || trimmed === me.displayName} onClick={() => save.mutate(trimmed)}>
              Save
            </Button>
          </div>
        </div>
        <div className="profile-row">
          <span className="profile-label">Email</span>
          <span className="profile-value">{me.email ?? '—'}</span>
        </div>
        <div className="profile-row">
          <span className="profile-label">Account</span>
          <span className={`profile-value profile-status-${me.status}`}>{me.status}</span>
        </div>
        {session ? (
          <div className="profile-actions">
            <Button variant="ghost" onClick={() => void session.signOut()}>
              Sign out
            </Button>
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
