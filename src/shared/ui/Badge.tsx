import type { ReactNode } from 'react';

export type Tone = 'neutral' | 'info' | 'success' | 'warn' | 'danger';

/** Job status colours of the first client: completed (green), progress (accent), failed, cancelled, draft. */
const VARIANT: Record<Tone, string> = {
  success: 'completed',
  info: 'progress',
  danger: 'failed',
  warn: 'cancelled',
  neutral: 'draft',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`job-badge job-badge--${VARIANT[tone]}`}>{children}</span>;
}
