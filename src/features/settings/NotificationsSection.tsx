import { useId, useState } from 'react';
import { readNotifyPreference, writeNotifyPreference } from '@/features/activity/notifyPreference.ts';
import { Switch } from '@/shared/ui/Switch.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { NOTIFICATION_ROWS, rowState, useSetNotificationChoice, type NotificationColumn, type NotificationRow } from './notificationChoices.ts';
import type { Preferences } from './preferences.ts';
import { SettingsCard, SettingsRow } from './parts.tsx';

const COLUMNS: { id: NotificationColumn; label: string; name: string }[] = [
  { id: 'bell', label: 'In OccipLab', name: 'in OccipLab' },
  { id: 'browser', label: 'Browser', name: 'browser' },
];

/** One box, named by its row and column. A row that holds several kinds shows a dash when they disagree; a click then turns all of them on. */
function Choice({ row, column, state, onChange }: { row: NotificationRow; column: (typeof COLUMNS)[number]; state: 'on' | 'off' | 'mixed'; onChange: (value: boolean) => void }) {
  return (
    <input
      type="checkbox"
      className="settings-check"
      aria-label={`${row.title}, ${column.name}`}
      checked={state === 'on'}
      ref={(input) => {
        if (input) input.indeterminate = state === 'mixed';
      }}
      onChange={() => onChange(state !== 'on')}
    />
  );
}

/** Notifications: what to be told about, in the bell and in the browser, and whether this browser shows anything at all. */
export function NotificationsSection({ saved }: { saved: Preferences }) {
  const setChoice = useSetNotificationChoice();
  const ids = { browser: useId(), failures: useId() };
  const supported = typeof Notification !== 'undefined';
  const [browserOn, setBrowserOn] = useState(() => readNotifyPreference());
  const blocked = supported && Notification.permission === 'denied';

  // The browser asks for permission once. If it is refused the switch goes back off and says why.
  const changeBrowser = (wanted: boolean) => {
    setBrowserOn(wanted);
    void writeNotifyPreference(wanted).then((inEffect) => {
      setBrowserOn(inEffect);
      if (!wanted || inEffect) return;
      if (supported && Notification.permission === 'denied') {
        toast.info('Notifications are blocked for this site in your browser. Allow them in the browser’s site settings.', 'notify-blocked');
      } else {
        toast.info('Browser notifications stay off until you allow them when your browser asks.', 'notify-not-allowed');
      }
    });
  };

  return (
    <>
      <SettingsCard title="What to tell you about">
        <div className="settings-table-wrap">
          <table className="settings-table">
            <thead>
              <tr>
                <th scope="col" className="settings-col-event">
                  Event
                </th>
                {COLUMNS.map((column) => (
                  <th scope="col" className="settings-col-check" key={column.id}>
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {NOTIFICATION_ROWS.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    <b>{row.title}</b>
                    <span>{row.hint}</span>
                  </th>
                  {COLUMNS.map((column) => (
                    <td className="settings-col-check" key={column.id}>
                      <Choice row={row} column={column} state={rowState(saved.notifications, row, column.id)} onChange={(value) => setChoice(saved.notifications, row, column.id, value)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="settings-note" id={ids.failures}>
          A failure always comes through, whatever is off here.
        </p>
      </SettingsCard>
      <SettingsCard title="When">
        <SettingsRow
          title="Browser notifications"
          hint={
            !supported
              ? 'This browser cannot show notifications.'
              : blocked
                ? 'Blocked for this site. The permission belongs to this browser: allow it in the browser’s site settings.'
                : 'Shown when this tab is hidden. Your browser asks for permission once, and the permission stays in this browser.'
          }
          hintId={ids.browser}
        >
          <Switch aria-label="Browser notifications" aria-describedby={ids.browser} checked={browserOn} disabled={!supported} onChange={changeBrowser} />
        </SettingsRow>
      </SettingsCard>
    </>
  );
}
