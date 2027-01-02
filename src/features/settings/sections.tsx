import { Bell, SlidersHorizontal, Tag } from 'lucide-react';
import type { ComponentType } from 'react';
import { GeneralSection } from './GeneralSection.tsx';
import { LabelsSection } from './LabelsSection.tsx';
import { NotificationsSection } from './NotificationsSection.tsx';
import type { Preferences } from './preferences.ts';

/** The addresses of the Settings page, one for each section (the routes for all of them are registered in app/routes.tsx). */
export type SettingsPath = '/settings' | '/settings/notifications' | '/settings/labels';

export interface SettingsSection {
  id: string;
  label: string;
  path: SettingsPath;
  /** The heading of the list it stands under. The Account group holds Profile, Sign-in and security, Plan and billing and Usage when they exist. */
  group: 'Account' | 'OccipLab';
  icon: ComponentType;
  /** The section's content; it gets the saved preferences once they have loaded. */
  Component: ComponentType<{ saved: Preferences }>;
}

/**
 * The one list of the Settings page: its entries, their addresses and their content. Only entries that exist are listed, and a
 * group with no entry is not shown. A new section is one line here and its route: Access tokens (#750), and the Account
 * group (#795, #796).
 */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'general', label: 'General', path: '/settings', group: 'OccipLab', icon: SlidersHorizontal, Component: GeneralSection },
  { id: 'notifications', label: 'Notifications', path: '/settings/notifications', group: 'OccipLab', icon: Bell, Component: NotificationsSection },
  { id: 'labels', label: 'Labels', path: '/settings/labels', group: 'OccipLab', icon: Tag, Component: LabelsSection },
];

/** The groups in the order the list shows them. */
export const SETTINGS_GROUPS: SettingsSection['group'][] = ['Account', 'OccipLab'];
