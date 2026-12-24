const KEY = 'cvf.annotate.fullResolutionWhenPaused';

/** Whether a paused frame is shown in the original's full resolution. On unless the person turned it off, in this browser. */
export function readFullResolution(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Remember the choice. A browser that will not store it still honours it until the page is left. */
export function writeFullResolution(on: boolean): void {
  try {
    window.localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Storage blocked or full: the choice lasts for this visit only.
  }
}
