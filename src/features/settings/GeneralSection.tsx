import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { useApi } from '@/app/services.tsx';
import { useRememberedPanel } from '@/app/usePanel.ts';
import { defaultPreset, trainingContractOptions } from '@/features/train/contract.ts';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { Select } from '@/shared/ui/Select.tsx';
import { Switch } from '@/shared/ui/Switch.tsx';
import { useUpdatePreferences, type Preferences } from './preferences.ts';
import { SettingsCard, SettingsRow } from './parts.tsx';

type PresetId = NonNullable<NonNullable<Preferences['trainingDefaults']>['preset']>;

/** General: how the app looks and where work starts. Every change is saved as it is made. */
export function GeneralSection({ saved }: { saved: Preferences }) {
  const save = useUpdatePreferences();
  const panel = useRememberedPanel();
  const api = useApi();
  const contract = useQuery(trainingContractOptions(api));
  const ids = { theme: useId(), panel: useId(), run: useId(), preset: useId(), output: useId() };

  // The names of the presets come from the training contract; until it has answered there is nothing to choose from.
  const presets = contract.data?.presets ?? [];
  const presetValue = saved.trainingDefaults?.preset ?? defaultPreset(contract.data)?.id;
  const presetHint = contract.isError ? 'The presets could not be loaded.' : 'Filled in on the Train page.';

  return (
    <>
      <SettingsCard title="Appearance">
        <SettingsRow title="Theme" hint="Match your device, or pick one." hintId={ids.theme}>
          <Segmented
            label="Theme"
            describedBy={ids.theme}
            value={saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : 'system'}
            onChange={(theme) => save.mutate({ theme })}
            segments={[
              { value: 'system', label: 'Device' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </SettingsRow>
        <SettingsRow title="Side panel" hint="Annotate and Review always start collapsed, so the video gets the room." hintId={ids.panel}>
          <Segmented
            label="Side panel"
            describedBy={ids.panel}
            value={panel.choice}
            onChange={panel.set}
            segments={[
              { value: 'open', label: 'Open' },
              { value: 'collapsed', label: 'Collapsed' },
            ]}
          />
        </SettingsRow>
      </SettingsCard>
      <SettingsCard title="Jobs and training">
        <SettingsRow title="Where to run first" hint="Chosen for you when you track or train. You can change it each time." hintId={ids.run}>
          <Select
            aria-label="Where to run first"
            aria-describedby={ids.run}
            value={saved.runFirst ?? 'last'}
            onChange={(runFirst) => save.mutate({ runFirst: runFirst as NonNullable<Preferences['runFirst']> })}
            options={[
              { value: 'last', label: 'The last place I used' },
              { value: 'cloud', label: 'Cloud GPU' },
              { value: 'machine', label: 'Linked Resources' },
            ]}
          />
        </SettingsRow>
        <SettingsRow title="Training preset" hint={presetHint} hintId={ids.preset}>
          <Select
            aria-label="Training preset"
            aria-describedby={ids.preset}
            value={presetValue}
            placeholder={contract.isPending ? 'Loading…' : 'Not available'}
            disabled={presets.length === 0}
            onChange={(preset) => save.mutate({ trainingDefaults: { preset: preset as PresetId } })}
            options={presets.map((preset) => ({ value: preset.id, label: preset.label }))}
          />
        </SettingsRow>
        <SettingsRow title="Keep the Output closed" hint="Inside a job or run it stays one line until you open it." hintId={ids.output}>
          <Switch
            aria-label="Keep the Output closed"
            aria-describedby={ids.output}
            checked={saved.terminalDockCollapsed ?? true}
            onChange={(checked) => save.mutate({ terminalDockCollapsed: checked })}
          />
        </SettingsRow>
      </SettingsCard>
    </>
  );
}
