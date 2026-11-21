import { useEffect, useRef, useState } from 'react';
import { usePreferences, useUpdatePreferences } from '@/features/settings/preferences.ts';
import { useJobLogs } from './useJobLogs.ts';
import { useRunRefresh } from './useRunRefresh.ts';
import { useLogStore } from './logStore.ts';
import { Terminal } from './Terminal.tsx';

const KEY = 'cvf.terminalCollapsed';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== '0'; // closed until someone opens it
  } catch {
    return true; // storage blocked: the dock starts closed
  }
}

/**
 * The output dock under a job's steps. It follows the job in view: opening it starts the
 * history and live stream for that job only, and leaving the job stops the stream (the lines are
 * kept for when you come back). It can be collapsed to a slim bar, and stays that way.
 */
export function TerminalDock({ jobId }: { jobId: string }) {
  useJobLogs(jobId, useRunRefresh(jobId));
  const connection = useLogStore((s) => s.jobs[jobId]?.connection ?? 'idle');
  const saved = usePreferences().terminalDockCollapsed;
  const savePreference = useUpdatePreferences();
  // What I just chose wins; else the saved choice (follows me between browsers); else this browser's last choice.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const collapsed = chosen ?? saved ?? readCollapsed();
  const toggleRef = useRef<() => void>(() => undefined);

  // The backtick key opens and closes the output (not while typing in a field).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== '`' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      event.preventDefault();
      toggleRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  function toggle() {
    const next = !collapsed;
    setChosen(next);
    try {
      window.localStorage.setItem(KEY, next ? '1' : '0');
    } catch {
      // not remembered locally; it still works for this visit
    }
    savePreference.mutate({ terminalDockCollapsed: next });
  }

  useEffect(() => {
    toggleRef.current = toggle;
  });

  return (
    <div className={`terminal-dock${collapsed ? ' collapsed' : ''}`}>
      <Terminal jobId={jobId} collapsed={collapsed} onToggle={toggle} connection={connection} />
    </div>
  );
}
