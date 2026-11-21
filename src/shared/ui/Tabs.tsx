import * as RadixTabs from '@radix-ui/react-tabs';
import type { ReactNode } from 'react';
import './Tabs.css';

export interface TabDef {
  value: string;
  label: string;
  content: ReactNode;
}

/** For content that is really separate (not for a filter: that is Segmented). Arrow keys move between tabs. */
export function Tabs({ value, onChange, tabs, label }: { value: string; onChange: (value: string) => void; tabs: TabDef[]; label: string }) {
  return (
    <RadixTabs.Root value={value} onValueChange={onChange}>
      <RadixTabs.List className="tabs-list" aria-label={label}>
        {tabs.map((tab) => (
          <RadixTabs.Trigger key={tab.value} value={tab.value} className="tabs-trigger">
            {tab.label}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {tabs.map((tab) => (
        <RadixTabs.Content key={tab.value} value={tab.value} className="tabs-content">
          {tab.content}
        </RadixTabs.Content>
      ))}
    </RadixTabs.Root>
  );
}
