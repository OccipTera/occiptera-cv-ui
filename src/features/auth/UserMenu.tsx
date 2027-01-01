import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Ellipsis, LogOut, Monitor, Moon, Sun, User } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useFrame } from '@/app/frame.tsx';
import { useApi, useServices } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { usePreferences, useUpdatePreferences } from '@/features/settings/preferences.ts';
import { Menu, type MenuEntry } from '@/shared/ui/Menu.tsx';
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
 * Who is signed in: an avatar that opens a menu with Profile, the theme (match the device, light or dark) and Sign out. A failed
 * `/me` shows a quiet notice; it never signs anyone out.
 */
export function UserMenu() {
  const api = useApi();
  const { session } = useServices();
  const me = useQuery(meOptions(api));
  const [editing, setEditing] = useState(false);
  const theme = usePreferences().theme ?? 'system';
  const savePreference = useUpdatePreferences();
  const open = useFrame()?.panelOpen ?? true;

  if (me.isError) {
    return (
      <span className="connection" title="Your profile could not be loaded">
        Profile unavailable
      </span>
    );
  }
  if (!me.data) return null;

  const themeItem = (value: 'system' | 'light' | 'dark', label: string, icon: ReactNode): MenuEntry => ({
    label,
    icon: theme === value ? <Check /> : icon,
    onSelect: () => savePreference.mutate({ theme: value }),
  });

  return (
    <>
      <Menu
        align="start"
        side="top"
        trigger={
          <button type="button" className="side-item side-account" aria-label={`Account: ${me.data.displayName}`} title={open ? undefined : me.data.displayName}>
            <span className="avatar" aria-hidden="true">
              {initials(me.data.displayName)}
            </span>
            {open ? (
              <>
                <span className="side-label">{me.data.displayName}</span>
                <Ellipsis aria-hidden="true" />
              </>
            ) : null}
          </button>
        }
        items={[
          { heading: me.data.displayName },
          { label: 'Profile', icon: <User />, onSelect: () => setEditing(true) },
          null,
          { heading: 'Theme' },
          themeItem('system', 'Match my device', <Monitor />),
          themeItem('light', 'Light', <Sun />),
          themeItem('dark', 'Dark', <Moon />),
          ...(session ? [null, { label: 'Sign out', icon: <LogOut />, onSelect: () => void session.signOut() }] : []),
        ]}
      />
      {editing ? <ProfileDialog me={me.data} onClose={() => setEditing(false)} /> : null}
    </>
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
