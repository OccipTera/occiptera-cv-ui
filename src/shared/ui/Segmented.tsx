import * as ToggleGroup from '@radix-ui/react-toggle-group';
import type { ReactNode } from 'react';
import './Segmented.css';

interface Segment<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  count?: number | string;
  /** Not choosable (it would show nothing). */
  disabled?: boolean;
}

/** A choice between a few options, one always chosen. Arrow keys move, and the chosen one stays chosen when clicked again. */
export function Segmented<T extends string>({
  value,
  onChange,
  segments,
  label,
  disabled,
  describedBy,
}: {
  value: T;
  onChange: (value: T) => void;
  segments: Segment<T>[];
  /** Names the group for assistive technology. */
  label: string;
  /** Locks every segment while the form around it is locked. */
  disabled?: boolean;
  /** The id of the text that explains the group, read after its name. */
  describedBy?: string;
}) {
  return (
    <ToggleGroup.Root
      type="single"
      className="segmented"
      value={value}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onValueChange={(next) => {
        if (next) onChange(next as T);
      }}
    >
      {segments.map((segment) => (
        <ToggleGroup.Item key={segment.value} value={segment.value} className="segmented-item" disabled={segment.disabled ?? false}>
          {segment.icon}
          {segment.label}
          {segment.count !== undefined ? <span className="segmented-count">{segment.count}</span> : null}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
