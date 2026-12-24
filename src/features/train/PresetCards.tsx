import * as RadioGroup from '@radix-ui/react-radio-group';
import { useId, type ReactNode } from 'react';
import '@/shared/ui/RadioCards.css';

interface Card {
  id: string;
  label: string;
  /** The sentence and the relative-time line, as one node. */
  description: ReactNode;
  disabled?: boolean;
}

/**
 * The preset cards of the Setup column: one radio card per preset, with its label, its sentence and
 * its relative-time line. The cards come from the contract, so no preset is named here.
 */
export function PresetCards({ value, onChange, cards, label, custom }: { value: string; onChange: (id: string) => void; cards: Card[]; label: string; custom?: ReactNode }) {
  const labelId = useId();
  return (
    <div className="field">
      <div className="field-label-row">
        <span className="field-label" id={labelId}>
          {label}
        </span>
        {custom}
      </div>
      <RadioGroup.Root className="radio-cards" value={value} onValueChange={onChange} aria-labelledby={labelId}>
        {cards.map((card) => (
          <RadioGroup.Item key={card.id} value={card.id} className="radio-card" disabled={card.disabled}>
            <span className="radio-card-dot" aria-hidden="true" />
            <span className="radio-card-title">{card.label}</span>
            <span className="radio-card-description">{card.description}</span>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
    </div>
  );
}
