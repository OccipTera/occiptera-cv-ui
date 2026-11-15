import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast, useToasts } from './toast.ts';
import { ToastViewport } from './ToastViewport.tsx';

beforeEach(() => {
  // The store is module-level; start every test with no toasts.
  useToasts.getState().toasts.forEach((t) => useToasts.getState().dismiss(t.id));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the toast store', () => {
  it('adds a toast when one is shown', () => {
    act(() => toast.info('Saved'));
    expect(useToasts.getState().toasts).toHaveLength(1);
    expect(useToasts.getState().toasts[0]).toMatchObject({ tone: 'info', message: 'Saved' });
  });

  it('keeps the tone of each helper', () => {
    act(() => {
      toast.success('Done');
      toast.error('Failed');
    });
    expect(useToasts.getState().toasts.map((t) => t.tone)).toEqual(['success', 'error']);
  });

  it('shows a repeated key only once', () => {
    act(() => {
      toast.error('Upload failed', 'upload-failed');
      toast.error('Upload failed', 'upload-failed');
    });
    expect(useToasts.getState().toasts).toHaveLength(1);
  });

  it('treats different messages as different toasts', () => {
    act(() => {
      toast.info('First');
      toast.info('Second');
    });
    expect(useToasts.getState().toasts).toHaveLength(2);
  });

  it('removes a toast when dismissed', () => {
    act(() => toast.info('Saved'));
    const id = useToasts.getState().toasts[0]!.id;
    act(() => useToasts.getState().dismiss(id));
    expect(useToasts.getState().toasts).toHaveLength(0);
  });

  it('disappears on its own after the default timeout', () => {
    vi.useFakeTimers();
    act(() => toast.info('Saved'));
    expect(useToasts.getState().toasts).toHaveLength(1);
    act(() => vi.advanceTimersByTime(3999));
    expect(useToasts.getState().toasts).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1));
    expect(useToasts.getState().toasts).toHaveLength(0);
  });
});

describe('ToastViewport', () => {
  it('renders nothing while there are no toasts', () => {
    render(<ToastViewport />);
    expect(screen.getByRole('region', { name: 'Notifications' })).toBeInTheDocument();
    expect(screen.queryAllByRole('status')).toHaveLength(0);
  });

  it('shows a pushed toast and hides it after the timeout', () => {
    vi.useFakeTimers();
    render(<ToastViewport />);
    act(() => toast.info('Saved'));
    const toastEl = screen.getByText('Saved');
    expect(toastEl).toHaveAttribute('role', 'status');
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.queryByText('Saved')).toBeNull();
  });

  it('marks an error toast as an alert', () => {
    render(<ToastViewport />);
    act(() => toast.error('Upload failed'));
    const toastEl = screen.getByText('Upload failed');
    expect(toastEl).toHaveAttribute('role', 'alert');
    expect(toastEl).toHaveClass('toast-error');
  });

  it('shows several toasts at once', () => {
    render(<ToastViewport />);
    act(() => {
      toast.info('First');
      toast.success('Second');
    });
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
  });
});
