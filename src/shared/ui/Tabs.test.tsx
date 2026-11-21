import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Tabs } from './Tabs.tsx';

const tabs = [
  { value: 'tracks', label: 'Tracks', content: <p>Track content</p> },
  { value: 'quality', label: 'Quality', content: <p>Quality content</p> },
];

describe('Tabs', () => {
  it('names the tab list and shows only the chosen tab content', () => {
    render(<Tabs value="tracks" onChange={vi.fn()} tabs={tabs} label="Job" />);
    expect(screen.getByRole('tablist', { name: 'Job' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Tracks' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Quality' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Track content');
    expect(screen.queryByText('Quality content')).not.toBeInTheDocument();
  });

  it('calls onChange with the value when a tab is chosen by mouse', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Tabs value="tracks" onChange={onChange} tabs={tabs} label="Job" />);
    await user.click(screen.getByRole('tab', { name: 'Quality' }));
    expect(onChange).toHaveBeenCalledWith('quality');
  });

  it('calls onChange with the value when a tab is chosen by keyboard', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Tabs value="tracks" onChange={onChange} tabs={tabs} label="Job" />);
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith('quality');
  });

  it('shows the new content after the value changes', () => {
    const { rerender } = render(<Tabs value="tracks" onChange={vi.fn()} tabs={tabs} label="Job" />);
    rerender(<Tabs value="quality" onChange={vi.fn()} tabs={tabs} label="Job" />);
    expect(screen.getByRole('tab', { name: 'Quality' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Quality content');
    expect(screen.queryByText('Track content')).not.toBeInTheDocument();
  });
});
