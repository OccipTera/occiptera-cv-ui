import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Select } from './Select.tsx';

const options = [
  { value: 'yolo', label: 'YOLO' },
  { value: 'coco', label: 'COCO', description: 'Instances + segmentation' },
  { value: 'voc', label: 'VOC XML' },
];

describe('Select', () => {
  it('shows the placeholder until a value is chosen', () => {
    render(<Select value={undefined} onChange={vi.fn()} options={options} placeholder="Choose a format" aria-label="Format" />);
    expect(screen.getByRole('combobox', { name: 'Format' })).toHaveTextContent('Choose a format');
  });

  it('shows the chosen option when closed', () => {
    render(<Select value="coco" onChange={vi.fn()} options={options} aria-label="Format" />);
    expect(screen.getByRole('combobox', { name: 'Format' })).toHaveTextContent('COCO');
  });

  it('calls onChange with the value when an option is chosen by mouse', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Select value={undefined} onChange={onChange} options={options} aria-label="Format" />);
    await user.click(screen.getByRole('combobox', { name: 'Format' }));
    await user.click(await screen.findByRole('option', { name: /COCO/ }));
    expect(onChange).toHaveBeenCalledWith('coco');
  });

  it('calls onChange with the value when an option is chosen by keyboard', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Select value={undefined} onChange={onChange} options={options} aria-label="Format" />);
    await user.click(screen.getByRole('combobox', { name: 'Format' }));
    await screen.findByRole('option', { name: /COCO/ });
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('coco');
  });

  it('marks the chosen option and shows its description in the list', async () => {
    const user = userEvent.setup();
    render(<Select value="coco" onChange={vi.fn()} options={options} aria-label="Format" />);
    await user.click(screen.getByRole('combobox', { name: 'Format' }));
    const option = await screen.findByRole('option', { name: /COCO/ });
    expect(option).toHaveAttribute('data-state', 'checked');
    expect(screen.getByText('Instances + segmentation')).toBeInTheDocument();
  });
});
