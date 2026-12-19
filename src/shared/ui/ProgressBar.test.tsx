import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProgressBar } from './ProgressBar.tsx';

describe('ProgressBar', () => {
  it('shows its width from the value', () => {
    render(<ProgressBar percent={40} label="Tracking" />);
    const bar = screen.getByRole('progressbar', { name: 'Tracking' });
    expect(bar.querySelector('.job-progress-fill')).toHaveStyle({ width: '40%' });
  });

  it('clamps values below zero to an empty bar', () => {
    render(<ProgressBar percent={-20} />);
    const bar = screen.getByRole('progressbar');
    expect(bar.querySelector('.job-progress-fill')).toHaveStyle({ width: '0%' });
    expect(bar).toHaveAttribute('aria-valuenow', '0');
  });

  it('clamps values above one hundred to a full bar', () => {
    render(<ProgressBar percent={140} />);
    const bar = screen.getByRole('progressbar');
    expect(bar.querySelector('.job-progress-fill')).toHaveStyle({ width: '100%' });
    expect(bar).toHaveAttribute('aria-valuenow', '100');
  });

  it('treats a non-finite value as zero', () => {
    render(<ProgressBar percent={Number.NaN} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  });

  it('rounds the aria value for fractional percents', () => {
    render(<ProgressBar percent={33.6} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '34');
  });

  it('exposes the aria range and label', () => {
    render(<ProgressBar percent={10} label="Uploading" />);
    const bar = screen.getByRole('progressbar', { name: 'Uploading' });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(screen.getByText('Uploading')).toBeInTheDocument();
  });

  it('omits the label element when there is none', () => {
    const { container } = render(<ProgressBar percent={10} />);
    expect(container.querySelector('.job-progress-label')).toBeNull();
  });

  it('shows a detail line (e.g. an ETA) under the label', () => {
    render(<ProgressBar percent={40} label="Tracking" detail="2 min left" />);
    expect(screen.getByText('Tracking')).toBeInTheDocument();
    expect(screen.getByText('2 min left')).toBeInTheDocument();
  });

  it('omits the detail line when there is none', () => {
    const { container } = render(<ProgressBar percent={40} label="Tracking" />);
    // Only the label, no second line.
    expect(container.querySelectorAll('.job-progress-label')).toHaveLength(1);
  });

  it('marks a finished bar with the done class', () => {
    render(<ProgressBar percent={100} done />);
    expect(screen.getByRole('progressbar')).toHaveClass('job-progress', 'job-progress--done');
  });

  it('has no aria value when indeterminate, but keeps the range and the label', () => {
    render(<ProgressBar percent={40} label="Checking video" indeterminate />);
    const bar = screen.getByRole('progressbar', { name: 'Checking video' });
    expect(bar).not.toHaveAttribute('aria-valuenow');
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(screen.getByText('Checking video')).toBeInTheDocument();
  });

  it('gives the fill the sliding class and ignores the percent when indeterminate', () => {
    const { container } = render(<ProgressBar percent={40} indeterminate />);
    const fill = container.querySelector('.job-progress-fill');
    expect(fill).toHaveClass('is-indeterminate');
    expect(fill).not.toHaveStyle({ width: '40%' });
  });

  it('keeps the value and the width when it is not indeterminate', () => {
    render(<ProgressBar percent={40} />);
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '40');
    expect(bar.querySelector('.job-progress-fill')).not.toHaveClass('is-indeterminate');
  });
});
