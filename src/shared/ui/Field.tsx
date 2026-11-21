import { Search } from 'lucide-react';
import { cloneElement, useId, type InputHTMLAttributes, type ReactElement, type ReactNode } from 'react';
import './Field.css';

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  /** One control (TextInput, Select, Slider…); it gets the label's id and the hint and error as its description. */
  children: ReactElement<{ id?: string; 'aria-describedby'?: string; invalid?: boolean }>;
}

/** A label above a control, with a hint and an error under it. */
export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {cloneElement(children, { id, 'aria-describedby': describedBy, ...(error ? { invalid: true } : {}) })}
      {hint ? (
        <span id={`${id}-hint`} className="field-hint">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={`${id}-error`} className="field-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  invalid?: boolean;
}

/** A single-line text input, 32 px high. */
export function TextInput({ invalid, className, disabled, ...rest }: InputProps) {
  return (
    <span className={['input', className].filter(Boolean).join(' ')} data-invalid={invalid || undefined} data-disabled={disabled || undefined}>
      <input type="text" {...rest} disabled={disabled} aria-invalid={invalid || undefined} />
    </span>
  );
}

/** A search box with its icon inside; a `searchbox` for assistive technology. */
export function SearchInput({ className, disabled, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'>) {
  return (
    <span className={['input', className].filter(Boolean).join(' ')} data-disabled={disabled || undefined}>
      <Search aria-hidden="true" />
      <input type="search" {...rest} disabled={disabled} />
    </span>
  );
}
