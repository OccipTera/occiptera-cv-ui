import * as RadioGroup from '@radix-ui/react-radio-group';
import { useId, type ReactNode } from 'react';
import { Segmented } from '@/shared/ui/Segmented.tsx';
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
 * `variant="segmented"` (the Train tool's panel) is one segmented row of the labels with the chosen
 * preset's sentence under it; the panel's own heading names the group, so no label row is drawn.
 */
export function PresetCards({ value, onChange, cards, label, custom, variant = 'cards' }: { value: string; onChange: (id: string) => void; cards: Card[]; label: string; custom?: ReactNode; variant?: 'cards' | 'segmented' }) {
  const labelId = useId();
  if (variant === 'segmented') {
    const chosen = cards.find((card) => card.id === value);
    return (
      <div className="preset-segmented">
        <Segmented value={value} onChange={onChange} segments={cards.map((card) => ({ value: card.id, label: card.label, disabled: card.disabled }))} label={label} />
        {chosen ? <p className="preset-segmented-note">{chosen.description}</p> : null}
      </div>
    );
  }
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
