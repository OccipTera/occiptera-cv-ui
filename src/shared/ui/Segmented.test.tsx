import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Segmented } from './Segmented.tsx';

const segments = [
  { value: 'all', label: 'All', count: 120 },
  { value: 'flagged', label: 'Flagged', count: 4 },
  { value: 'clean', label: 'Clean' },
];

describe('Segmented', () => {
  it('names the group and marks the chosen segment', () => {
    render(<Segmented value="all" onChange={vi.fn()} segments={segments} label="Frames" />);
    expect(screen.getByRole('radiogroup', { name: 'Frames' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'All 120' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Flagged 4' })).toHaveAttribute('aria-checked', 'false');
  });

  it('shows the count of each segment', () => {
    render(<Segmented value="all" onChange={vi.fn()} segments={segments} label="Frames" />);
    expect(screen.getByText('120')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('calls onChange with the value when a segment is chosen by mouse', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Segmented value="all" onChange={onChange} segments={segments} label="Frames" />);
    await user.click(screen.getByRole('radio', { name: 'Flagged 4' }));
    expect(onChange).toHaveBeenCalledWith('flagged');
  });

  it('calls onChange with the value when a segment is chosen by keyboard', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Segmented value="all" onChange={onChange} segments={segments} label="Frames" />);
    // A toggle group moves focus with the arrows and commits the choice with Space (unlike a radio group).
    screen.getByRole('radio', { name: 'All 120' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Flagged 4' })).toHaveFocus();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenCalledWith('flagged');
  });

  it('does not clear the chosen segment when it is clicked again', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Segmented value="all" onChange={onChange} segments={segments} label="Frames" />);
    await user.click(screen.getByRole('radio', { name: 'All 120' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('locks every segment when the group is disabled', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Segmented value="all" onChange={onChange} segments={segments} label="Frames" disabled />);
    for (const name of ['All 120', 'Flagged 4', 'Clean']) {
      expect(screen.getByRole('radio', { name })).toBeDisabled();
    }
    await user.click(screen.getByRole('radio', { name: 'Flagged 4' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
