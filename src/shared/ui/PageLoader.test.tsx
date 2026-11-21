import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PageLoader } from './PageLoader.tsx';

describe('PageLoader', () => {
  it('shows nothing until its delay has passed, so a quick load never flashes it', () => {
    vi.useFakeTimers();
    try {
      render(<PageLoader delayMs={3000} />);
      expect(screen.queryByRole('status')).toBeNull();
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(screen.getByRole('status', { name: 'Loading job' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });


  it('renders a status region over the view slot', () => {
    render(<PageLoader delayMs={0} />);
    const loader = screen.getByRole('status', { name: 'Loading job' });
    expect(loader).toHaveClass('page-loader');
    expect(loader.closest('.view-slot')).not.toBeNull();
  });

  it('shows the animated logo without alt text', () => {
    render(<PageLoader delayMs={0} />);
    const logo = screen.getByRole('status', { name: 'Loading job' }).querySelector('.page-loader-logo');
    expect(logo).not.toBeNull();
    expect(logo).toHaveAttribute('src', '/occiptera_loader.svg');
    expect(logo).toHaveAttribute('alt', '');
  });
});
