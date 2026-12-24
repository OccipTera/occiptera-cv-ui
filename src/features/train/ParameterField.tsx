import { Field, TextInput } from '@/shared/ui/Field.tsx';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { Select } from '@/shared/ui/Select.tsx';
import type { ContractParameter } from './contract.ts';

interface Props {
  parameter: ContractParameter;
  /** The value in the form, as text ("auto" for an automatic learning rate). */
  value: string;
  /** The chosen preset's value for this parameter, in words, when the preset has one. */
  recommended?: string;
  error?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

/** The sentence under a field: the contract's help, and the recommended value of the chosen preset. */
function Hint({ parameter, recommended, extra }: { parameter: ContractParameter; recommended?: string; extra?: string }) {
  return (
    <>
      {parameter.help}
      {recommended != null ? (
        <span className="rec">
          Recommended: <b>{recommended}</b>
          {extra}
        </span>
      ) : null}
    </>
  );
}

/**
 * One setting of the training contract, rendered by its type: a number field for `int` and `float`,
 * a segmented choice for `choice`, and "Automatic or a number" for `autoFloat`. No parameter is named
 * here: the label, the sentence, the bounds and the choices all come from the contract.
 */
export function ParameterField({ parameter, value, recommended, error, disabled, onChange }: Props) {
  if (parameter.type === 'choice') {
    return (
      <Field label={parameter.label} hint={<Hint parameter={parameter} recommended={recommended} />} error={error}>
        <Segmented
          label={parameter.label}
          value={value}
          onChange={onChange}
          disabled={disabled}
          segments={parameter.choices.map((choice) => ({ value: choice.id, label: choice.label }))}
        />
      </Field>
    );
  }

  if (parameter.type === 'autoFloat') {
    const automatic = value === 'auto';
    return (
      <div className="field">
        <span className="field-label">{parameter.label}</span>
        <Select
          aria-label={parameter.label}
          value={automatic ? 'auto' : 'number'}
          onChange={(next) => onChange(next === 'auto' ? 'auto' : '')}
          options={[
            { value: 'auto', label: 'Automatic (recommended)' },
            { value: 'number', label: 'A number' },
          ]}
          disabled={disabled}
        />
        {automatic ? null : (
          <TextInput
            aria-label={parameter.label}
            type="number"
            inputMode="decimal"
            min={parameter.min}
            max={parameter.max}
            step={parameter.step ?? 'any'}
            value={value}
            disabled={disabled}
            invalid={Boolean(error)}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
        <span className="field-hint">
          <Hint
            parameter={parameter}
            recommended={recommended}
            extra={automatic ? undefined : parameter.min != null && parameter.max != null ? `. A number must be ${parameter.min} to ${parameter.max}` : undefined}
          />
        </span>
        {error ? (
          <span className="field-error" role="alert">
            {error}
          </span>
        ) : null}
      </div>
    );
  }

  // int and float: one number field with the contract's bounds.
  return (
    <Field label={parameter.label} hint={<Hint parameter={parameter} recommended={recommended} />} error={error}>
      <TextInput
        type="number"
        inputMode={parameter.type === 'float' ? 'decimal' : 'numeric'}
        min={parameter.min}
        max={parameter.max}
        step={parameter.step}
        value={value}
        disabled={disabled}
        invalid={Boolean(error)}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}
