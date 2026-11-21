import * as RadioGroup from '@radix-ui/react-radio-group';
import './RadioCards.css';

export interface RadioCard {
  value: string;
  title: string;
  description?: string;
  disabled?: boolean;
}

/** One of a few described options, each a card with a title and one line. Arrow keys move and choose. */
export function RadioCards({ value, onChange, cards, label }: { value: string; onChange: (value: string) => void; cards: RadioCard[]; label: string }) {
  return (
    <RadioGroup.Root className="radio-cards" value={value} onValueChange={onChange} aria-label={label}>
      {cards.map((card) => (
        <RadioGroup.Item key={card.value} value={card.value} className="radio-card" disabled={card.disabled}>
          <span className="radio-card-dot" aria-hidden="true" />
          <span className="radio-card-title">{card.title}</span>
          {card.description ? <span className="radio-card-description">{card.description}</span> : null}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
