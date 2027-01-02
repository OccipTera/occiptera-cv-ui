import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PresetCards } from './PresetCards.tsx';

const cards = [
  { id: 'fast', label: 'Fast', description: 'A quick first try, to see whether the data works.' },
  { id: 'balanced', label: 'Balanced', description: 'A good result for most datasets.' },
];

describe('the segmented variant of the preset cards', () => {
  it('is one row of the labels, named for the group, with the chosen preset\'s sentence under it', async () => {
    const onChange = vi.fn();
    render(<PresetCards value="balanced" onChange={onChange} cards={cards} label="Preset" variant="segmented" />);
    // The group carries the name; no second "Preset" label row is drawn beside the row.
    expect(screen.getByRole('radiogroup', { name: 'Preset' })).toBeInTheDocument();
    expect(screen.queryByText('Preset')).toBeNull();
    expect(screen.getByText('A good result for most datasets.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Fast' }));
    expect(onChange).toHaveBeenCalledWith('fast');
  });

  it('the default variant still draws its label row and the radio cards', () => {
    render(<PresetCards value="fast" onChange={() => undefined} cards={cards} label="Preset" />);
    expect(screen.getByText('Preset')).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.getByText('A quick first try, to see whether the data works.')).toBeInTheDocument();
  });
});
