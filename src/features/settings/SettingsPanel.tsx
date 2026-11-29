import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Monitor, Moon, Plus, RotateCcw, SlidersHorizontal, Sun, Tag, X, BrainCircuit } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { readNotifyPreference, writeNotifyPreference } from '@/features/activity/notifyPreference.ts';
import { LIMITS, validateForm, type FormValues } from '@/features/train/runs.ts';
import { DEFAULT_PALETTE } from '@/shared/lib/color.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { Field, TextInput } from '@/shared/ui/Field.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { Switch } from '@/shared/ui/Switch.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { preferencesOptions, useUpdatePreferences, type Preferences } from './preferences.ts';
import './SettingsPanel.css';

type Section = 'general' | 'labels' | 'training';
const MAX_COLORS = 32;
const SAVE_DELAY_MS = 500;

const SECTIONS: { id: Section; label: string; icon: ReactNode }[] = [
  { id: 'general', label: 'General', icon: <SlidersHorizontal /> },
  { id: 'labels', label: 'Labels', icon: <Tag /> },
  { id: 'training', label: 'Training', icon: <BrainCircuit /> },
];

/** One setting: its name and what it does on the left, its control on the right. */
function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <span>
        <b>{title}</b>
        {hint ? <small>{hint}</small> : null}
      </span>
      <div className="settings-row-control">{children}</div>
    </div>
  );
}

function trainingFrom(saved: Preferences): FormValues {
  return {
    epochs: String(saved.trainingDefaults?.epochs ?? LIMITS.epochs.fallback),
    batchSize: String(saved.trainingDefaults?.batchSize ?? LIMITS.batchSize.fallback),
    imageSize: String(saved.trainingDefaults?.imageSize ?? LIMITS.imageSize.fallback),
  };
}

function Editor({ saved }: { saved: Preferences }) {
  const save = useUpdatePreferences();
  const [section, setSection] = useState<Section>('general');
  const [notify, setNotify] = useState(() => readNotifyPreference());
  const [training, setTraining] = useState<FormValues>(() => trainingFrom(saved));
  const [confirmReset, setConfirmReset] = useState(false);
  const palette = saved.classPalette ?? [...DEFAULT_PALETTE];
  const errors = validateForm(training);

  // Typed values (the training numbers) are saved a moment after the last keystroke, and only when they are valid.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  function typeTraining(next: FormValues) {
    setTraining(next);
    if (timer.current) clearTimeout(timer.current);
    if (Object.keys(validateForm(next)).length > 0) return;
    timer.current = setTimeout(
      () => save.mutate({ trainingDefaults: { epochs: Number(next.epochs), batchSize: Number(next.batchSize), imageSize: Number(next.imageSize) } }),
      SAVE_DELAY_MS,
    );
  }

  const setPalette = (next: string[]) => save.mutate({ classPalette: next.map((c) => c.toLowerCase()) });
  const state = save.isPending ? 'Saving…' : save.isError ? 'Not saved' : save.isSuccess ? 'Saved' : '';
  const rows: Array<[keyof FormValues, string]> = [
    ['epochs', 'Epochs'],
    ['batchSize', 'Batch size'],
    ['imageSize', 'Image size (px)'],
  ];

  return (
    <div className="settings">
      <div className="settings-head">
        <span className="settings-state" role="status">
          {state}
        </span>
      </div>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((item) => (
            <button key={item.id} type="button" className={section === item.id ? 'on' : ''} aria-current={section === item.id ? 'page' : undefined} onClick={() => setSection(item.id)}>
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>

        <div className="panel settings-body">
          {section === 'general' ? (
            <>
              <Row title="Theme" hint="Match your device, or pick one.">
                <Segmented
                  label="Theme"
                  value={saved.theme ?? 'system'}
                  onChange={(theme) => save.mutate({ theme })}
                  segments={[
                    { value: 'system', label: 'Device', icon: <Monitor /> },
                    { value: 'light', label: 'Light', icon: <Sun /> },
                    { value: 'dark', label: 'Dark', icon: <Moon /> },
                  ]}
                />
              </Row>
              <Row title="Keep the output panel closed" hint="Inside a job, the output stays a single line until you open it.">
                <Switch aria-label="Keep the output panel closed" checked={saved.terminalDockCollapsed ?? true} onChange={(checked) => save.mutate({ terminalDockCollapsed: checked })} />
              </Row>
              <Row title="Linked Resources" hint="Run tracking and training on your own NVIDIA GPU.">
                <Link to="/settings/machines" className="btn btn-sm">
                  Open
                </Link>
              </Row>
              <Row title="Tell me when a run ends" hint="A browser notification when this tab is hidden.">
                <Switch
                  aria-label="Tell me when a run ends"
                  checked={notify}
                  disabled={typeof Notification === 'undefined'}
                  onChange={(wanted) => {
                    setNotify(wanted);
                    // The browser asks for permission once; if it is refused the switch goes back off.
                    void writeNotifyPreference(wanted).then((inEffect) => {
                      setNotify(inEffect);
                      if (wanted && !inEffect) toast.info('Notifications are blocked for this site in your browser.', 'notify-blocked');
                    });
                  }}
                />
              </Row>
            </>
          ) : null}

          {section === 'labels' ? (
            <Row title="Label colours" hint="Used in order for new labels.">
              <ul className="settings-colours" aria-label="Label colours">
                {palette.map((color, index) => (
                  <li key={index}>
                    <input type="color" value={color} aria-label={`Colour ${index + 1}`} onChange={(event) => setPalette(palette.map((c, i) => (i === index ? event.target.value : c)))} />
                    <IconButton label={`Remove colour ${index + 1}`} size="sm" disabled={palette.length <= 1} onClick={() => setPalette(palette.filter((_, i) => i !== index))}>
                      <X />
                    </IconButton>
                  </li>
                ))}
              </ul>
              <div className="settings-colour-actions">
                <Button size="sm" icon={<Plus />} disabled={palette.length >= MAX_COLORS} onClick={() => setPalette([...palette, '#3b82f6'])}>
                  Add a colour
                </Button>
                <Button size="sm" icon={<RotateCcw />} onClick={() => setConfirmReset(true)}>
                  Reset to the standard colours
                </Button>
              </div>
            </Row>
          ) : null}

          {section === 'training' ? (
            <>
              {rows.map(([key, label]) => (
                <Row key={key} title={label}>
                  <Field label={label} error={errors[key]}>
                    <TextInput
                      type="number"
                      min={LIMITS[key].min}
                      max={LIMITS[key].max}
                      value={training[key]}
                      aria-label={label}
                      onChange={(event) => typeTraining({ ...training, [key]: event.target.value })}
                    />
                  </Field>
                </Row>
              ))}
              <p className="muted settings-note">These fill the form on the Train page. You can still change them for each run.</p>
            </>
          ) : null}
        </div>
      </div>

      {confirmReset ? (
        <ConfirmDialog
          title="Reset label colours"
          confirmLabel="Reset colours"
          onConfirm={() => {
            setPalette([...DEFAULT_PALETTE]);
            setConfirmReset(false);
          }}
          onCancel={() => setConfirmReset(false)}
        >
          <p>Go back to the standard colours? Labels you already made keep the colours they have.</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

/** Preferences that follow a person between browsers (kept on the server). Each change is saved as it is made. */
export function SettingsPanel(_props: { onClose?: () => void } = {}) {
  const query = useQuery(preferencesOptions(useApi()));
  if (query.isPending) return <p className="muted">Loading your settings…</p>;
  if (query.isError) return <p role="alert">Your settings could not be loaded.</p>;
  return <Editor saved={query.data} />;
}
