import { Activity, Boxes, Clapperboard, Database, House, Monitor, Toolbox } from 'lucide-react';
import type { LinkProps } from '@tanstack/react-router';
import type { ComponentType } from 'react';

/** A line under a group: one of its latest items. */
export interface LatestItem {
  key: string;
  label: string;
  /** What is said at the right: a state, a version or a score. Left out when the server does not say. */
  meta?: string;
  link: LinkProps;
}

/** What a group shows under its name: how many there are and the latest few. */
export interface LatestOf {
  count: number | undefined;
  items: LatestItem[];
}

export interface PanelEntry {
  id: string;
  label: string;
  Icon: ComponentType;
  link: LinkProps;
  /** Which addresses mark this line as the current one. */
  match: (path: string) => boolean;
  /** The router's own active rule for the line's link; Datasets narrows it so the dataset tool pages mark Tools, not Datasets. */
  activeOptions?: { exact?: boolean };
  /** `stage` lines fold and list their latest items; `resource` lines carry a short status; the rest are plain links. */
  kind: 'page' | 'stage' | 'resource';
  /** A rule is drawn where the section changes. */
  section: 'home' | 'stages' | 'more';
}

/**
 * Every line of the side panel, in order, between the search button and Help. A new entry (Tools, Runs) is one more line here:
 * the panel, its collapsed icons, its tooltips and the search list read this and nothing else.
 */
/** The dataset tool pages (/datasets/<d>/<v>/export|evaluate-model) mark Tools, not Datasets, as current; the old train address redirects to /tools/train, which marks Tools itself. */
export function isDatasetToolPage(path: string): boolean {
  const parts = path.split('/').filter(Boolean);
  return parts.length === 4 && parts[0] === 'datasets' && ['export', 'evaluate-model'].includes(parts[3]!);
}

export const PANEL_ENTRIES: PanelEntry[] = [
  { id: 'home', label: 'Home', Icon: House, link: { to: '/' }, match: (p) => p === '/', kind: 'page', section: 'home' },
  { id: 'jobs', label: 'Jobs', Icon: Clapperboard, link: { to: '/jobs', search: { status: 'all', q: '' } }, match: (p) => p === '/jobs' || p.startsWith('/jobs/'), kind: 'stage', section: 'stages' },
  { id: 'datasets', label: 'Datasets', Icon: Database, link: { to: '/datasets' }, match: (p) => p.startsWith('/datasets') && !isDatasetToolPage(p), activeOptions: { exact: true }, kind: 'stage', section: 'stages' },
  { id: 'models', label: 'Models', Icon: Boxes, link: { to: '/models' }, match: (p) => p.startsWith('/models'), kind: 'stage', section: 'stages' },
  // Tools is a page of its own; the pins sit under it (Sidebar draws them).
  { id: 'tools', label: 'Tools', Icon: Toolbox, link: { to: '/tools' }, match: (p) => p === '/tools' || p.startsWith('/tools/') || isDatasetToolPage(p), kind: 'page', section: 'more' },
  // Runs is a page of its own; the line carries the number of active runs (Sidebar draws it).
  { id: 'runs', label: 'Runs', Icon: Activity, link: { to: '/runs', search: { kind: '', dataset: '', status: '' } }, match: (p) => p === '/runs' || p.startsWith('/runs/'), kind: 'page', section: 'more' },
  // Linked Resources is a page of its own; its address stays /settings/machines so old links keep working.
  { id: 'resources', label: 'Linked Resources', Icon: Monitor, link: { to: '/settings/machines' }, match: (p) => p.startsWith('/settings/machines'), kind: 'resource', section: 'more' },
];
