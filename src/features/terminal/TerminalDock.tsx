import { useState } from 'react';
import { usePreferences, useUpdatePreferences } from '@/features/settings/preferences.ts';
import { useJobLogs } from './useJobLogs.ts';
import { useRunRefresh } from './useRunRefresh.ts';
import { useLogStore, type Connection } from './logStore.ts';
import { Terminal } from './Terminal.tsx';
import styles from './TerminalDock.module.css';

const KEY = 'cvf.terminalCollapsed';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false; // storage blocked: the dock simply starts open
  }
}

const STATUS: Record<Connection, string> = {
  idle: 'Not connected',
  connecting: 'Connecting…',
  live: 'Live',
  offline: 'Reconnecting…',
  unavailable: 'Live updates are off on this server',
};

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

  return (
    <div className={styles.dock}>
      <button type="button" className={styles.bar} aria-expanded={!collapsed} onClick={toggle}>
        <span>Backend output</span>
        <span className={`${styles.state} ${styles[connection]}`}>
          {STATUS[connection]}
        </span>
        <span aria-hidden="true">{collapsed ? '▲' : '▼'}</span>
      </button>
      {collapsed ? null : <Terminal jobId={jobId} />}
    </div>
  );
}
