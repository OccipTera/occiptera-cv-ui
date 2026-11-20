import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { readNotifyPreference, writeNotifyPreference } from '@/features/activity/notifyPreference.ts';
import { LIMITS, validateForm, type FormValues } from '@/features/train/runs.ts';
import { DEFAULT_PALETTE } from '@/shared/lib/color.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { preferencesOptions, useUpdatePreferences, type Preferences } from './preferences.ts';

type Tab = 'general' | 'training';
const MAX_COLORS = 32;

interface Draft {
  theme: 'light' | 'dark' | 'system';
  terminalDockCollapsed: boolean;
  palette: string[];
  training: FormValues;
}

function fromSaved(saved: Preferences): Draft {
  return {
    theme: saved.theme ?? 'system',
    terminalDockCollapsed: saved.terminalDockCollapsed ?? false,
    palette: saved.classPalette ?? [...DEFAULT_PALETTE],
    training: {
      epochs: String(saved.trainingDefaults?.epochs ?? LIMITS.epochs.fallback),
      batchSize: String(saved.trainingDefaults?.batchSize ?? LIMITS.batchSize.fallback),
      imageSize: String(saved.trainingDefaults?.imageSize ?? LIMITS.imageSize.fallback),
    },
  };
}

/** Only what the person actually changed goes to the server. */
function changes(draft: Draft, saved: Preferences): Preferences {
  const before = fromSaved(saved);
  const patch: Preferences = {};
  if (draft.theme !== before.theme) patch.theme = draft.theme;
  if (draft.terminalDockCollapsed !== before.terminalDockCollapsed) patch.terminalDockCollapsed = draft.terminalDockCollapsed;
  if (draft.palette.join() !== before.palette.join()) patch.classPalette = draft.palette.map((c) => c.toLowerCase());
  if (JSON.stringify(draft.training) !== JSON.stringify(before.training)) {
    patch.trainingDefaults = { epochs: Number(draft.training.epochs), batchSize: Number(draft.training.batchSize), imageSize: Number(draft.training.imageSize) };
  }
  return patch;
}

function Editor({ saved, onClose }: { saved: Preferences; onClose: () => void }) {
  const save = useUpdatePreferences();
  const [tab, setTab] = useState<Tab>('general');
  const [draft, setDraft] = useState<Draft>(() => fromSaved(saved));
  const [notify, setNotify] = useState(() => readNotifyPreference());
  const errors = validateForm(draft.training);
  const invalid = Object.keys(errors).length > 0;
  const patch = changes(draft, saved);
  const dirty = Object.keys(patch).length > 0;
  const rows: Array<[keyof FormValues, string]> = [
    ['epochs', 'Epochs'],
    ['batchSize', 'Batch size'],
    ['imageSize', 'Image size (px)'],
  ];

  function submit() {
    if (!dirty) return onClose();
    save.mutate(patch, {
      onSuccess: () => {
        toast.success('Settings saved.', 'settings-saved');
        onClose();
      },
    });
  }

  return (
    <div className="settings-panel">
      <div className="settings-tabs" role="tablist" aria-label="Settings">
        {(['general', 'training'] as const).map((id) => (
          <button key={id} type="button" role="tab" className={`settings-tab${tab === id ? ' active' : ''}`} aria-selected={tab === id} onClick={() => setTab(id)}>
            {id === 'general' ? 'General' : 'Training'}
          </button>
        ))}
      </div>

      <div className="settings-body">
        {tab === 'general' ? (
          <div className="settings-grid">
            <fieldset className="settings-field" style={{ border: 'none', padding: 0, margin: 0 }}>
              <legend style={{ padding: 0, marginBottom: 4 }}>Theme</legend>
              {(['system', 'light', 'dark'] as const).map((choice) => (
                <label key={choice} style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text)', fontSize: 13 }}>
                  <input type="radio" name="theme" value={choice} checked={draft.theme === choice} onChange={() => setDraft({ ...draft, theme: choice })} />
                  {choice === 'system' ? 'Match my device' : choice === 'light' ? 'Light' : 'Dark'}
                </label>
              ))}
            </fieldset>
            <label className="settings-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'start' }}>
              <input type="checkbox" checked={draft.terminalDockCollapsed} onChange={(event) => setDraft({ ...draft, terminalDockCollapsed: event.target.checked })} />
              <span>Keep the output panel under a job collapsed</span>
            </label>
            <label className="settings-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'start' }}>
              <input
                type="checkbox"
                checked={notify}
                disabled={typeof Notification === 'undefined'}
                onChange={(event) => {
                  const wanted = event.target.checked;
                  setNotify(wanted);
                  // The browser asks for permission once; if it is refused the switch goes back off.
                  void writeNotifyPreference(wanted).then((inEffect) => {
                    setNotify(inEffect);
                    if (wanted && !inEffect) toast.info('Notifications are blocked for this site in your browser.', 'notify-blocked');
                  });
                }}
              />
              <span>Tell me when a run ends while this tab is hidden</span>
            </label>
            <div className="settings-field" style={{ gridColumn: '1 / -1' }}>
              <span>Label colours</span>
              <ul className="classes-list" aria-label="Label colours" style={{ flexDirection: 'row', flexWrap: 'wrap', listStyle: 'none', padding: 0 }}>
                {draft.palette.map((color, index) => (
                  <li key={index} className="class-row" style={{ gap: 2 }}>
                    <input
                      type="color"
                      value={color}
                      aria-label={`Colour ${index + 1}`}
                      onChange={(event) => setDraft({ ...draft, palette: draft.palette.map((c, i) => (i === index ? event.target.value : c)) })}
                    />
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={`Remove colour ${index + 1}`}
                      disabled={draft.palette.length <= 1}
                      onClick={() => setDraft({ ...draft, palette: draft.palette.filter((_, i) => i !== index) })}
                    >
                      &times;
                    </Button>
                  </li>
                ))}
              </ul>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button size="sm" disabled={draft.palette.length >= MAX_COLORS} onClick={() => setDraft({ ...draft, palette: [...draft.palette, '#3b82f6'] })}>
                  Add a colour
                </Button>
                <Button size="sm" onClick={() => setDraft({ ...draft, palette: [...DEFAULT_PALETTE] })}>
                  Reset to the standard colours
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="settings-grid">
            {rows.map(([key, label]) => (
              <label key={key} className="settings-field">
                <span>{label}</span>
                <input
                  type="number"
                  min={LIMITS[key].min}
                  max={LIMITS[key].max}
                  value={draft.training[key]}
                  aria-label={label}
                  aria-invalid={errors[key] ? true : undefined}
                  onChange={(event) => setDraft({ ...draft, training: { ...draft.training, [key]: event.target.value } })}
                />
                {errors[key] ? (
                  <span role="alert" style={{ color: 'var(--danger)' }}>
                    {errors[key]}
                  </span>
                ) : null}
              </label>
            ))}
            <p className="muted" style={{ gridColumn: '1 / -1', margin: 0 }}>
              These fill the form on the Train step. You can still change them for each run.
            </p>
          </div>
        )}
      </div>

      <div className="settings-footer" style={{ gap: 8 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={save.isPending} disabled={invalid} onClick={submit}>
          Save
        </Button>
      </div>
    </div>
  );
}

/** Preferences that follow a person between browsers (kept on the server, never only in this browser). Nothing is saved until Save. */
export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const query = useQuery(preferencesOptions(useApi()));
  if (query.isPending) return <p className="muted">Loading your settings…</p>;
  if (query.isError) return <p role="alert">Your settings could not be loaded.</p>;
  return <Editor saved={query.data} onClose={onClose} />;
}
