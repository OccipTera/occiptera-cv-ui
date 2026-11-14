import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { DEFAULT_PALETTE } from '@/shared/lib/color.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { LIMITS, validateForm, type FormValues } from '@/features/train/runs.ts';
import { preferencesOptions, useUpdatePreferences, type Preferences } from './preferences.ts';
import styles from './SettingsPage.module.css';

type Tab = 'general' | 'training';
const MAX_COLORS = 32;

function GeneralTab({ prefs }: { prefs: Preferences }) {
  const save = useUpdatePreferences();
  // What is being edited; null means "as saved", so a late answer from the server shows up unless I changed it.
  const [palette, setPalette] = useState<string[] | null>(null);
  const colors = palette ?? prefs.classPalette ?? [...DEFAULT_PALETTE];
  const changed = palette !== null;

  return (
    <div className={styles.panel}>
      <fieldset className={styles.group}>
        <legend>Theme</legend>
        {(['system', 'light', 'dark'] as const).map((choice) => (
          <label key={choice} className={styles.radio}>
            <input
              type="radio"
              name="theme"
              value={choice}
              checked={(prefs.theme ?? 'system') === choice}
              onChange={() => save.mutate({ theme: choice })}
            />
            {choice === 'system' ? 'Match my device' : choice === 'light' ? 'Light' : 'Dark'}
          </label>
        ))}
      </fieldset>

      <label className={styles.radio}>
        <input
          type="checkbox"
          checked={prefs.terminalDockCollapsed ?? false}
          onChange={(event) => save.mutate({ terminalDockCollapsed: event.target.checked })}
        />
        Keep the output panel under a job collapsed
      </label>

      <fieldset className={styles.group}>
        <legend>Label colours</legend>
        <p className={styles.hint}>New labels take these colours in order.</p>
        <ul className={styles.swatches} aria-label="Label colours">
          {colors.map((color, index) => (
            <li key={index}>
              <input
                type="color"
                value={color}
                aria-label={`Colour ${index + 1}`}
                onChange={(event) => setPalette(colors.map((c, i) => (i === index ? event.target.value : c)))}
              />
              <button
                type="button"
                aria-label={`Remove colour ${index + 1}`}
                disabled={colors.length <= 1}
                onClick={() => setPalette(colors.filter((_, i) => i !== index))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        <div className={styles.row}>
          <Button disabled={colors.length >= MAX_COLORS} onClick={() => setPalette([...colors, '#3b82f6'])}>
            Add a colour
          </Button>
          <Button
            onClick={() => {
              setPalette(null);
              save.mutate({ classPalette: [...DEFAULT_PALETTE] });
            }}
          >
            Reset to the standard colours
          </Button>
          <Button
            variant="primary"
            disabled={!changed}
            busy={save.isPending}
            onClick={() =>
              save.mutate(
                { classPalette: colors.map((c) => c.toLowerCase()) },
                { onSuccess: () => { setPalette(null); toast.success('Colours saved.', 'palette-saved'); } },
              )
            }
          >
            Save colours
          </Button>
        </div>
      </fieldset>
    </div>
  );
}

function TrainingTab({ prefs }: { prefs: Preferences }) {
  const save = useUpdatePreferences();
  const [typed, setTyped] = useState<Partial<FormValues>>({});
  const saved = prefs.trainingDefaults;
  const values: FormValues = {
    epochs: typed.epochs ?? String(saved?.epochs ?? LIMITS.epochs.fallback),
    batchSize: typed.batchSize ?? String(saved?.batchSize ?? LIMITS.batchSize.fallback),
    imageSize: typed.imageSize ?? String(saved?.imageSize ?? LIMITS.imageSize.fallback),
  };
  const errors = validateForm(values);
  const invalid = Object.keys(errors).length > 0;
  const rows: Array<[keyof FormValues, string]> = [
    ['epochs', 'Epochs'],
    ['batchSize', 'Batch size'],
    ['imageSize', 'Image size'],
  ];

  return (
    <div className={styles.panel}>
      <p className={styles.hint}>These fill the form on the Train step. You can still change them for each run.</p>
      <div className={styles.fields}>
        {rows.map(([key, label]) => (
          <label key={key} className={styles.field}>
            {label}
            <input
              type="number"
              min={LIMITS[key].min}
              max={LIMITS[key].max}
              value={values[key]}
              aria-invalid={errors[key] ? true : undefined}
              onChange={(event) => setTyped((prev) => ({ ...prev, [key]: event.target.value }))}
            />
            {errors[key] ? (
              <span role="alert" className={styles.error}>
                {errors[key]}
              </span>
            ) : null}
          </label>
        ))}
      </div>
      <div className={styles.row}>
        <Button
          variant="primary"
          disabled={invalid || Object.keys(typed).length === 0}
          busy={save.isPending}
          onClick={() =>
            save.mutate(
              { trainingDefaults: { epochs: Number(values.epochs), batchSize: Number(values.batchSize), imageSize: Number(values.imageSize) } },
              { onSuccess: () => { setTyped({}); toast.success('Training defaults saved.', 'training-defaults-saved'); } },
            )
          }
        >
          Save defaults
        </Button>
      </div>
    </div>
  );
}

/** Preferences that follow a person between browsers (kept on the server, never only in this browser). */
export function SettingsPage() {
  const query = useQuery(preferencesOptions(useApi()));
  const prefs: Preferences = query.data ?? {};
  const [tab, setTab] = useState<Tab>('general');
  return (
    <section className={styles.page}>
      <h2>Settings</h2>
      <div role="tablist" aria-label="Settings" className={styles.tabs}>
        {(['general', 'training'] as const).map((id) => (
          <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(id)}>
            {id === 'general' ? 'General' : 'Training'}
          </button>
        ))}
      </div>
      {query.isPending ? <p className={styles.hint}>Loading your settings…</p> : query.isError ? <p role="alert">Your settings could not be loaded.</p> : tab === 'general' ? <GeneralTab prefs={prefs} /> : <TrainingTab prefs={prefs} />}
    </section>
  );
}
