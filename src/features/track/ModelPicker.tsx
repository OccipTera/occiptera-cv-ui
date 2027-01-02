import type { ReactNode } from 'react';
import { RadioCards } from '@/shared/ui/RadioCards.tsx';

interface Model {
  id: string;
  name: string;
  description?: string;
}

interface Props {
  /** The tracking models the catalog sent, in the order the catalog sent them. */
  models: Model[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  /** Room below the list for the fields a later piece adds (the SAM 3.1 model choice, #743). */
  children?: ReactNode;
}

/**
 * The tracking model list: one card per model, arrow keys move and choose, as the compute picker's rows.
 * Its own component so a later piece can add fields under the list (#743 adds the SAM 3.1 choice) without
 * rewriting the panel around it.
 */
export function ModelPicker({ models, value, onChange, disabled = false, children }: Props) {
  return (
    <div className="track-models">
      <RadioCards
        label="Model"
        value={value}
        onChange={onChange}
        cards={models.map((model) => ({ value: model.id, title: model.name, description: model.description, disabled }))}
      />
      {children}
    </div>
  );
}