import * as RadixSwitch from '@radix-ui/react-switch';
import './Switch.css';

interface Props {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  'aria-label'?: string;
  'aria-describedby'?: string;
}

/** On or off, taking effect at once. Click or Space toggles it. */
export function Switch({ checked, onChange, ...rest }: Props) {
  return (
    <RadixSwitch.Root className="switch" checked={checked} onCheckedChange={onChange} {...rest}>
      <RadixSwitch.Thumb className="switch-thumb" />
    </RadixSwitch.Root>
  );
}
