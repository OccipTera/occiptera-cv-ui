const KEY = 'cvf.notifyWhenHidden';

/** Whether the person asked for a browser notification when a run ends while this tab is hidden. Per browser (the permission is too). */
export function readNotifyPreference(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted';
  } catch {
    return false;
  }
}

/** Switches the preference. Turning it on asks the browser for permission once; if refused it stays off. Returns what is now in effect. */
export async function writeNotifyPreference(enabled: boolean): Promise<boolean> {
  try {
    if (!enabled) {
      window.localStorage.removeItem(KEY);
      return false;
    }
    if (typeof Notification === 'undefined') return false;
    const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (permission !== 'granted') return false;
    window.localStorage.setItem(KEY, '1');
    return true;
  } catch {
    return false;
  }
}
