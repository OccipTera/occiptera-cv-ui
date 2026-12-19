import { render, screen, within } from '@testing-library/react';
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

  it('renders the groups with their labels, and selecting an item in a group works', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const groups = [
      { label: 'Object detection', options: [{ value: 'yolo', label: 'YOLO' }, { value: 'retina', label: 'Retina' }] },
      { label: 'Instance segmentation', options: [{ value: 'yolo-seg', label: 'YOLO seg' }] },
    ];
    render(<Select value={undefined} onChange={onChange} options={[]} groups={groups} aria-label="Format" />);
    await user.click(screen.getByRole('combobox', { name: 'Format' }));
    // Each group carries its label as its accessible name, and its items are options of the one list.
    expect(screen.getByRole('group', { name: 'Object detection' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Instance segmentation' })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Object detection' })).getAllByRole('option').map((option) => option.textContent)).toEqual(['YOLO', 'Retina']);
    expect(within(screen.getByRole('group', { name: 'Instance segmentation' })).getAllByRole('option')[0]).toHaveTextContent('YOLO seg');
    await user.click(await screen.findByRole('option', { name: 'YOLO seg' }));
    expect(onChange).toHaveBeenCalledWith('yolo-seg');
  });
});
