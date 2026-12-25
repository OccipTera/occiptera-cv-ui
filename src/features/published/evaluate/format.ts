import type { Evaluation } from './queries.ts';

/** "18 Dec" */
export function shortDate(iso: string | null | undefined): string {
  const time = Date.parse(iso ?? '');
  return Number.isFinite(time) ? new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
}

/** "22 Dec, 14:08" */
export function dateTime(iso: string | null | undefined): string {
  const time = Date.parse(iso ?? '');
  if (!Number.isFinite(time)) return '';
  const date = new Date(time);
  return `${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

export const SPLIT_LABEL: Record<Evaluation['split'], string> = { val: 'Validation', train: 'Training', all: 'All frames' };

/** Where a model ran or was trained: the words the page and the chips use. */
export function placementLabel(placement: string): string {
  return placement === 'machine' ? 'Your machine' : placement === 'cloud' ? 'Cloud GPU' : 'Unknown';
}

export const count = (n: number) => n.toLocaleString('en-US');

/** "2 missed, 1 false alarm" */
export function outcomeLine(missed: number, falseAlarms: number, wrongClass: number): string {
  const parts: string[] = [];
  if (missed > 0) parts.push(`${missed} missed`);
  if (falseAlarms > 0) parts.push(`${falseAlarms} false ${falseAlarms === 1 ? 'alarm' : 'alarms'}`);
  if (wrongClass > 0) parts.push(`${wrongClass} wrong class`);
  return parts.join(', ');
}
