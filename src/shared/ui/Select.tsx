import * as RadixSelect from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import './Select.css';

interface SelectOption {
  value: string;
  label: string;
  /** A second line in the list (not in the closed control). */
  description?: string;
}

interface Props {
  id?: string;
  value: string | undefined;
  onChange: (value: string) => void;
  options: SelectOption[];
  /** When given, the list renders these groups (each under its label) instead of the flat `options`. */
  groups?: { label: string; options: SelectOption[] }[];
  placeholder?: string;
  disabled?: boolean;
  /** Set by Field when it shows an error. */
  invalid?: boolean;
  /** Names the control when there is no visible label. */
  'aria-label'?: string;
  'aria-describedby'?: string;
}

/** A list of a few to a few dozen choices. Keyboard: Enter or arrows open it, type to jump, Escape closes it. */
export function Select({ id, value, onChange, options, groups, placeholder = 'Choose…', disabled, invalid, ...aria }: Props) {
  const item = (option: SelectOption) => (
    <RadixSelect.Item key={option.value} value={option.value} className="select-item">
      <span>
        <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
        {option.description ? <span className="select-item-description">{option.description}</span> : null}
      </span>
      <RadixSelect.ItemIndicator>
        <Check />
      </RadixSelect.ItemIndicator>
    </RadixSelect.Item>
  );
  return (
    <RadixSelect.Root value={value} onValueChange={onChange} {...(disabled === undefined ? {} : { disabled })}>
      <RadixSelect.Trigger id={id} className="select-trigger" aria-invalid={invalid || undefined} {...aria}>
        <RadixSelect.Value placeholder={placeholder} />
        <RadixSelect.Icon>
          <ChevronDown />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content className="select-content" position="popper" sideOffset={4}>
          <RadixSelect.Viewport className="select-viewport">
            {groups
              ? groups.map((group) => (
                  <RadixSelect.Group key={group.label} className="select-group">
                    <RadixSelect.Label className="select-group-label">{group.label}</RadixSelect.Label>
                    {group.options.map(item)}
                  </RadixSelect.Group>
                ))
              : options.map(item)}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
