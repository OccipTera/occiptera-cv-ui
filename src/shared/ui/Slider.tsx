import * as RadixSlider from '@radix-ui/react-slider';
import './Slider.css';

interface Props {
  id?: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  /** Set by Field when it shows an error; a slider has nothing to mark. */
  invalid?: boolean;
  'aria-label'?: string;
  'aria-describedby'?: string;
}

/** A number in a range. Arrow keys change it by one step, Home and End jump to the ends. */
export function Slider({ id, value, onChange, min, max, step = 1, disabled, invalid: _invalid, ...aria }: Props) {
  return (
    <RadixSlider.Root
      className="slider"
      value={[value]}
      min={min}
      max={max}
      step={step}
      onValueChange={([next]) => {
        if (next !== undefined) onChange(next);
      }}
      {...(disabled === undefined ? {} : { disabled })}
    >
      <RadixSlider.Track className="slider-track">
        <RadixSlider.Range className="slider-range" />
      </RadixSlider.Track>
      <RadixSlider.Thumb id={id} className="slider-thumb" {...aria} />
    </RadixSlider.Root>
  );
}
