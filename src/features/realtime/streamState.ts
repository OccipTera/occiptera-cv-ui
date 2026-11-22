/**
 * Whether the live stream (`/api/v1/me/job-updates`) is open right now. Data the stream also delivers (a publish ending, a notification,
 * a card changing) is read on a timer only as a safety net while it is open, and on the usual short timer while it is not.
 */
let open = false;

export function setUserStreamLive(live: boolean): void {
  open = live;
}

/** How often to read again data the stream also delivers: slowly while the stream is open, at `fastMs` while it is not. */
export function pollMs(fastMs: number, slowMs: number = 30_000): number {
  return open ? Math.max(fastMs, slowMs) : fastMs;
}
