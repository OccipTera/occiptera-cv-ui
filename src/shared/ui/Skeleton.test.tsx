import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Skeleton } from './Skeleton.tsx';

describe('Skeleton', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('draws nothing for a load that is quick, then the placeholder after the delay', () => {
    const { container } = render(<Skeleton label="Loading jobs" />);
    expect(screen.getByRole('status', { name: 'Loading jobs' })).toHaveAttribute('aria-busy', 'true');
    expect(container.querySelector('.skeleton')).toBeNull();
    act(() => void vi.advanceTimersByTime(299));
    expect(container.querySelector('.skeleton')).toBeNull();
    act(() => void vi.advanceTimersByTime(2));
    expect(container.querySelector('.skeleton')).not.toBeNull();
  });

  it('is gone with the content: unmounting before the delay never draws it', () => {
    const { container, unmount } = render(<Skeleton />);
    unmount();
    act(() => void vi.advanceTimersByTime(1000));
    expect(container.querySelector('.skeleton')).toBeNull();
  });

  it('draws the requested number of lines or cards', () => {
    const { container, rerender } = render(<Skeleton shape="lines" count={4} delayMs={0} />);
    expect(container.querySelectorAll('.skeleton-line')).toHaveLength(4);
    rerender(<Skeleton shape="grid" count={6} height={90} delayMs={0} />);
    expect(container.querySelectorAll('.skeleton-card')).toHaveLength(6);
  });
});
