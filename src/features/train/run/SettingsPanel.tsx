import { useState, type ReactNode } from 'react';
import { ChevronRight, Lock, PanelRightClose, SlidersHorizontal } from 'lucide-react';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { Select } from '@/shared/ui/Select.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { relativeTimeLine, type ContractParameter, type ContractPreset } from '../contract.ts';
import { ParameterField } from '../ParameterField.tsx';
import { PresetCards } from '../PresetCards.tsx';
import './SettingsPanel.css';

/** Where the strip's choice lives: this browser, so the run page remembers it. */
const STRIP_KEY = 'occiplab.run.settingsStrip';
const NOT_RECORDED = 'Not recorded';

/** The strip's choice, read once per mount; a storage that refuses (private mode) simply does not remember. */
function readStripHidden(): boolean {
  try {
    return window.localStorage.getItem(STRIP_KEY) === 'hidden';
  } catch {
    return false;
  }
}

function writeStripHidden(hidden: boolean): void {
  try {
    window.localStorage.setItem(STRIP_KEY, hidden ? 'hidden' : 'shown');
  } catch {
    // Nothing to do: the choice just is not remembered.
  }
}

/** The value of one contract parameter as the locked panel words it: a choice by its label, an automatic learning rate as "Automatic". */
function lineValue(parameter: ContractParameter, values: Record<string, string>): string {
  const raw = values[parameter.id];
  if (raw == null || raw === '') return NOT_RECORDED;
  if (parameter.type === 'choice') return parameter.choices.find((choice) => choice.id === raw)?.label ?? raw;
  if (parameter.type === 'autoFloat') return raw === 'auto' ? 'Automatic' : raw;
  return raw;
}

export interface SettingsPanelProps {
  /** True on the run page: the values are read-only lines of what the run used, never controls. */
  locked?: boolean;
  /** The heading; the run page titles it "Settings used". */
  title?: string;
  /** The contract parameters to show, plain first then advanced (parametersForFamily). */
  parameters?: ContractParameter[];
  /** The value per parameter id, as text; a missing one reads "Not recorded". */
  values?: Record<string, string>;
  /** The unlocked mode's change handler: the parameter id and the new text. */
  onValueChange?: (id: string, value: string) => void;
  /** The chosen preset's id; the locked panel shows its label, the unlocked one selects it. */
  preset?: string | null;
  /** The unlocked mode's preset change. */
  onPresetChange?: (id: string) => void;
  /** The contract's presets, for the unlocked mode's radio cards. */
  presets?: ContractPreset[];
  /** The chosen base model's id; the locked panel shows its name, the unlocked one selects it. */
  model?: string | null;
  /** The unlocked mode's base model change. */
  onModelChange?: (id: string) => void;
  /** The base model options, for the unlocked mode's list. */
  modelOptions?: Array<{ value: string; label: string }>;
  /** The "Where to run" lines, in words. */
  where?: Array<{ key: string; value: string }>;
  /** The panel footer: the run page's "Change and train again". */
  footer?: ReactNode;
  /** True while the contract or the models load: the body shows skeletons instead of controls. */
  loading?: boolean;
  /** The unlocked mode's "Custom, from …" line with its Reset, in the head beside the title. */
  customNote?: ReactNode;
  /** The unlocked mode's base model control (the searchable list), in place of the plain select. */
  modelControl?: ReactNode;
  /** The licence note under the base model control, in the unlocked mode. */
  modelNote?: ReactNode;
  /** The unlocked mode's where-to-run control, in place of the read-only lines. */
  whereControl?: ReactNode;
  /** The recommended value of a parameter, in words, for the "Recommended:" line under its field. */
  recommendedFor?: (parameter: ContractParameter) => string | undefined;
  /** The error of one parameter's value, in the unlocked mode, under its field. */
  errors?: Partial<Record<string, string>>;
  /** True on the Train tool page: the panel column runs the full height of the content area, down to the
   *  window bottom, with a single divider on its left instead of the card's border (the mock's panel). */
  fullHeight?: boolean;
}

/** One read-only line of the locked panel: its key in the muted column, its value in the tabular one. */
function Line({ k, v }: { k: string; v: string }) {
  return (
    <div className="setpanel-line">
      <span className="setpanel-key">{k}</span>
      <span className="setpanel-value">{v}</span>
    </div>
  );
}

/**
 * The one settings panel: on the run page it is locked and shows, as read-only lines, the settings the run
 * used; the Train page will use it unlocked, with editable controls whose values and changes the parent supplies.
 * It hides to a narrow strip and remembers that in this browser.
 */
export function SettingsPanel({
  locked = false,
  title = 'Settings used',
  parameters = [],
  values = {},
  onValueChange,
  preset,
  onPresetChange,
  presets = [],
  model,
  onModelChange,
  modelOptions = [],
  where = [],
  footer,
  loading = false,
  customNote,
  modelControl,
  modelNote,
  whereControl,
  recommendedFor,
  errors,
  fullHeight = false,
}: SettingsPanelProps) {
  const [hidden, setHidden] = useState(readStripHidden);
  const toggle = () => {
    const next = !hidden;
    setHidden(next);
    writeStripHidden(next);
  };
  const plain = parameters.filter((parameter) => !parameter.advanced);
  const advanced = parameters.filter((parameter) => parameter.advanced);
  const chosenPreset = presets.find((entry) => entry.id === preset);
  // The preset the contract marks as the default: the relative-time line of a preset is measured against it.
  const baseline = presets.find((entry) => entry.default);

  if (hidden) {
    return (
      <div className="setpanel-strip">
        <IconButton label="Show settings used" aria-expanded={false} onClick={toggle}>
          <SlidersHorizontal />
        </IconButton>
      </div>
    );
  }

  const field = (parameter: ContractParameter) => (
    <ParameterField
      key={parameter.id}
      parameter={parameter}
      value={values[parameter.id] ?? ''}
      recommended={recommendedFor?.(parameter)}
      error={errors?.[parameter.id]}
      disabled={locked}
      onChange={(next) => onValueChange?.(parameter.id, next)}
    />
  );

  return (
    <aside className={fullHeight ? 'setpanel setpanel-page' : 'setpanel'} aria-label={title}>
      <div className="setpanel-head">
        {locked ? <Lock aria-hidden="true" /> : <SlidersHorizontal aria-hidden="true" />}
        <h2>{title}</h2>
        {customNote}
        <IconButton label="Hide settings used" aria-expanded onClick={toggle}>
          <PanelRightClose />
        </IconButton>
      </div>
      <div className="setpanel-body">
        {loading ? (
          <Skeleton shape="lines" count={6} label="Loading the settings" delayMs={0} />
        ) : (
          <>
            <section className="setpanel-section">
              <h3 className="setpanel-heading">Preset</h3>
              {locked || !onPresetChange ? (
                <p className="setpanel-value setpanel-plain">{chosenPreset ? chosenPreset.label : NOT_RECORDED}</p>
              ) : (
                <PresetCards
                  value={preset ?? ''}
                  onChange={onPresetChange}
                  label="Preset"
                  variant="segmented"
                  cards={presets.map((entry) => ({
                    id: entry.id,
                    label: entry.label,
                    description: (
                      <>
                        {entry.help}
                        {relativeTimeLine(entry, baseline) ? <span className="preset-time">{relativeTimeLine(entry, baseline)}</span> : null}
                      </>
                    ),
                  }))}
                />
              )}
            </section>
            <section className="setpanel-section">
              <h3 className="setpanel-heading">Base model</h3>
              {locked || !onModelChange ? (
                <p className="setpanel-value setpanel-plain">{model ?? NOT_RECORDED}</p>
              ) : (
                modelControl ?? <Select aria-label="Base model" value={model ?? ''} onChange={onModelChange} options={modelOptions} />
              )}
              {modelNote}
            </section>
            <section className="setpanel-section">
              <h3 className="setpanel-heading">Training</h3>
              {locked
                ? plain.map((parameter) => <Line key={parameter.id} k={parameter.label} v={lineValue(parameter, values)} />)
                : plain.map(field)}
            </section>
            {advanced.length > 0 ? (
              <details className="setpanel-advanced">
                <summary>
                  <ChevronRight aria-hidden="true" />
                  Advanced <span className="muted">{advanced.map((parameter) => parameter.label).join(', ')}</span>
                </summary>
                <div className="setpanel-advanced-body">
                  {locked ? advanced.map((parameter) => <Line key={parameter.id} k={parameter.label} v={lineValue(parameter, values)} />) : advanced.map(field)}
                </div>
              </details>
            ) : null}
            <section className="setpanel-section">
              <h3 className="setpanel-heading">Where to run</h3>
              {whereControl ??
                where.map((line) => (
                  <Line key={line.key} k={line.key} v={line.value} />
                ))}
            </section>
          </>
        )}
      </div>
      {footer != null ? <div className="setpanel-foot">{footer}</div> : null}
    </aside>
  );
}
