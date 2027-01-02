import { useMutationState, useQuery } from '@tanstack/react-query';
import { Link, Navigate, Outlet } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { HeaderNote } from '@/app/frame.tsx';
import { useApi } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { preferenceKeys, preferencesOptions } from './preferences.ts';
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from './sections.tsx';
import './SettingsPage.css';

/** How long "Saved" stays beside the title. "Not saved" stays until the next change. */
const SAVED_FOR_MS = 4000;

type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/**
 * What happened to the last change made since this page opened, from the one mutation key every preference change shares, so a
 * change made in any section (or in the header) is reported the same way.
 */
function useSaveState(): SaveState {
  const [since] = useState(() => Date.now());
  const last = useMutationState({
    filters: { mutationKey: preferenceKeys.update },
    select: (mutation) => ({ status: mutation.state.status, at: mutation.state.submittedAt }),
  })
    .filter((item) => item.at >= since)
    .sort((a, b) => a.at - b.at)
    .at(-1);
  const [expired, setExpired] = useState<number | null>(null);
  const at = last?.at ?? null;
  const status = last?.status;

  useEffect(() => {
    if (status !== 'success' || at === null) return undefined;
    const timer = window.setTimeout(() => setExpired(at), SAVED_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [status, at]);

  if (!last) return 'idle';
  if (last.status === 'pending') return 'saving';
  if (last.status === 'error') return 'failed';
  if (last.status === 'success') return expired === last.at ? 'idle' : 'saved';
  return 'idle';
}

const SAY: Record<SaveState, string> = { idle: '', saving: 'Saving…', saved: 'Saved', failed: 'Not saved' };

/** The page: its own list of sections on the left, the current section on the right. The sections are the registry in `sections.tsx`. */
export function SettingsLayout() {
  const state = useSaveState();
  const nav = useRef<HTMLElement>(null);

  // Under 800 px the list is one row that scrolls sideways; keep the current entry in view.
  useEffect(() => {
    const list = nav.current;
    const on = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !on) return;
    list.scrollLeft = Math.max(0, on.offsetLeft - (list.clientWidth - on.offsetWidth) / 2);
  });

  return (
    <div className="settings-page">
      <PageHeader title="Settings" />
      <HeaderNote>
        <span className={`settings-state${state === 'failed' ? ' failed' : ''}`} role="status">
          {SAY[state]}
        </span>
      </HeaderNote>
      <nav className="settings-nav" aria-label="Settings sections" ref={nav}>
        {SETTINGS_GROUPS.map((group) => {
          const entries = SETTINGS_SECTIONS.filter((section) => section.group === group);
          if (entries.length === 0) return null;
          return (
            <div className="settings-nav-group" key={group}>
              <h2>{group}</h2>
              {entries.map((section) => (
                <Link key={section.id} to={section.path} activeOptions={{ exact: true }} className="settings-nav-item" activeProps={{ className: 'on' }}>
                  <section.icon />
                  {section.label}
                </Link>
              ))}
            </div>
          );
        })}
      </nav>
      <div className="settings-scroll">
        <div className="settings-inner">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

/**
 * One section of the page. An address whose section does not exist yet (its route is registered, its entry is not in the list) goes
 * to General. The section gets the saved preferences once they have loaded; until then, and when they cannot be loaded, it says so.
 */
export function SettingsSectionPage({ id }: { id: string }) {
  const api = useApi();
  const query = useQuery(preferencesOptions(api));
  const section = SETTINGS_SECTIONS.find((item) => item.id === id);
  if (!section) return <Navigate to="/settings" replace />;
  if (query.isPending) return <Skeleton shape="lines" count={5} label="Loading your settings" />;
  if (query.isError) {
    return (
      <div className="settings-error" role="alert">
        <span>Your settings could not be loaded.</span>
        <Button size="sm" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  return <section.Component saved={query.data} />;
}
